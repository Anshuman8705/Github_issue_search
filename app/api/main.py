"""Browser and API entry point for GitHub duplicate search."""

import logging
import os
from contextlib import contextmanager
from hashlib import sha256
from ipaddress import ip_address
from pathlib import Path
from time import perf_counter
from typing import Annotated, Literal
from uuid import UUID, uuid4

import psycopg
from fastapi import FastAPI, Path as PathParameter, Query, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field, StrictBool, StringConstraints

from app.ingest.pilot import REPOSITORY
from app.search.model import ModelUnavailable, get_encoder, model_directory
from app.search.public_github import PublicSearchError, public_issue_search, repository_slug
from app.search.retrieval import METHODS, RELIABLE_RANKING_VERSION, embeddings_ready, retrieve

app = FastAPI(title="GitHub Issue Search")
logger = logging.getLogger("uvicorn.error.issue_search")
frontend = Path(__file__).resolve().parents[2] / "frontend" / "dist"
SEARCH_RATE_LIMIT = int(os.environ.get("ISSUE_SEARCH_RATE_LIMIT_PER_MINUTE", "30"))


class SearchDraft(BaseModel):
    repo_slug: Annotated[str, StringConstraints(max_length=300)]
    title: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=3, max_length=200,
                               pattern=r"^[^\x00]*$")
    ]
    body: Annotated[str, StringConstraints(max_length=8000, pattern=r"^[^\x00]*$")] = ""


class IssueResult(BaseModel):
    issue_number: int
    title: str
    state: Literal["open", "closed"]
    excerpt: str
    url: str
    body: str | None = None


class SearchResponse(BaseModel):
    request_id: str
    index_version: str | None = None
    repo_slug: str
    source: Literal["index", "github"] = "index"
    incomplete: bool = False
    ranking_version: str
    method: Literal["keyword", "semantic", "hybrid"]
    fallback: bool = False
    results: list[IssueResult]


class IssueDetails(BaseModel):
    issue_number: int
    title: str
    body: str


class SearchFeedback(BaseModel):
    model_config = ConfigDict(extra="forbid")

    request_id: UUID
    issue_number: Annotated[int, Field(strict=True, ge=1, le=2147483647)]
    duplicate: StrictBool


def error_response(status: int, code: str, message: str, request_id: str) -> JSONResponse:
    return JSONResponse(
        status_code=status,
        content={"error": {"code": code, "message": message}, "request_id": request_id},
        headers={"Cache-Control": "no-store"},
    )


@app.exception_handler(RequestValidationError)
async def invalid_request(request: Request, _error: RequestValidationError) -> JSONResponse:
    if request.url.path.rstrip("/") == "/api/v1/feedback":
        return error_response(422, "invalid_feedback", "Select a valid result and feedback choice.",
                              uuid4().hex)
    if request.method == "GET":
        return error_response(422, "invalid_issue", "The issue number or index version is invalid.",
                              uuid4().hex)
    return error_response(
        422, "invalid_draft",
        "Enter a title of 3 to 200 characters and a description of up to 8,000 characters.",
        uuid4().hex,
    )


@contextmanager
def connect():
    dsn = os.environ.get("DATABASE_URL")
    if not dsn:
        raise psycopg.OperationalError("DATABASE_URL is missing")
    with psycopg.connect(dsn, connect_timeout=5) as db:
        db.execute("SET LOCAL statement_timeout = '5s'")
        yield db


def index_metadata(db):
    version = db.execute("SELECT active_version, activated_at FROM issue_index").fetchone()
    if version is not None:
        return version
    if db.execute("SELECT EXISTS (SELECT 1 FROM issues)").fetchone()[0]:
        return "legacy", None
    return None, None


def search_schema_ready(db):
    return db.execute("""
        SELECT to_regclass('search_requests') IS NOT NULL
           AND to_regclass('search_feedback') IS NOT NULL
           AND to_regclass('search_rate_limits') IS NOT NULL
           AND to_regclass('sync_status') IS NOT NULL
    """).fetchone()[0]


def preferred_method():
    mode = os.environ.get("ISSUE_SEARCH_METHOD", "hybrid")
    return mode if mode in METHODS else "keyword"


def client_address(request):
    if os.environ.get("VERCEL") == "1":
        try:
            return str(ip_address(request.headers.get("x-vercel-forwarded-for", "")))
        except ValueError:
            pass
    return request.client.host if request.client else "unknown"


def search_retry_after(client):
    if SEARCH_RATE_LIMIT < 1:
        return None
    key = sha256(client.encode("utf-8")).digest()
    with connect() as db:
        return db.execute("""
            WITH expired AS (
                DELETE FROM search_rate_limits WHERE window_start < now() - interval '1 hour'
            ), accepted AS (
                INSERT INTO search_rate_limits (window_start, client_key, requests)
                VALUES (date_trunc('minute', now()), %s, 1)
                ON CONFLICT (window_start, client_key) DO UPDATE
                SET requests = search_rate_limits.requests + 1
                WHERE search_rate_limits.requests < %s
                RETURNING requests
            )
            SELECT CASE WHEN EXISTS (SELECT 1 FROM accepted) THEN NULL
                ELSE ceil(extract(epoch FROM date_trunc('minute', now()) + interval '1 minute' - now()))::int
            END
        """, (key, SEARCH_RATE_LIMIT)).fetchone()[0]


@app.get("/health/live")
def live():
    return {"status": "ok"}


@app.get("/health/sync")
def sync_health():
    try:
        with connect() as db:
            db.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
            version, updated = index_metadata(db)
            attempt = db.execute("SELECT status, started_at, finished_at, error_type FROM sync_status").fetchone()
            count = db.execute("SELECT count(*) FROM issues").fetchone()[0]
        status, started, finished, error_type = attempt or ("not_run", None, None, None)
        payload = {"status": status, "index_version": version, "indexed_issues": count,
                   "index_updated_at": updated.isoformat() if updated else None,
                   "started_at": started.isoformat() if started else None,
                   "finished_at": finished.isoformat() if finished else None, "error_type": error_type}
        return JSONResponse(payload, headers={"Cache-Control": "no-store"})
    except psycopg.Error:
        return error_response(503, "sync_status_unavailable", "Sync status is unavailable.", uuid4().hex)


@app.get("/health/ready")
def ready():
    try:
        with connect() as db:
            db.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
            if not search_schema_ready(db):
                return error_response(503, "schema_not_ready", "The database needs to be initialized.",
                                      uuid4().hex)
            version, _ = index_metadata(db)
            if version:
                semantic = False
                if embeddings_ready(db):
                    try:
                        get_encoder(model_directory())
                        semantic = True
                    except ModelUnavailable:
                        pass
                return JSONResponse(
                    {"status": "ready", "index_version": version, "semantic_available": semantic},
                    headers={"Cache-Control": "no-store"},
                )
    except psycopg.Error:
        pass
    return error_response(503, "index_not_ready", "No issue index is ready yet.", uuid4().hex)


@app.get("/api/v1/repos")
def repositories():
    try:
        with connect() as db:
            db.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
            if not search_schema_ready(db):
                return error_response(503, "schema_not_ready", "The database needs to be initialized.",
                                      uuid4().hex)
            version, updated = index_metadata(db)
            count, title = db.execute("""
                SELECT (SELECT count(*) FROM issues), (
                    SELECT btrim(title) FROM issues
                    WHERE char_length(btrim(title)) BETWEEN 3 AND 200
                      AND numnode(websearch_to_tsquery('english', btrim(title))) > 0
                    ORDER BY created_at DESC, issue_number DESC
                    LIMIT 1
                )
            """).fetchone()
        return JSONResponse({"repos": [{
            "slug": REPOSITORY, "status": "ready" if version else "not_indexed",
            "url": f"https://github.com/{REPOSITORY}", "index_version": version,
            "last_sync_at": updated.isoformat() if updated else None, "issue_count": count,
            "example": {"title": title, "body": ""} if title else None,
        }]}, headers={"Cache-Control": "no-store"})
    except psycopg.Error:
        return error_response(503, "search_unavailable", "Search is temporarily unavailable.",
                              uuid4().hex)


@app.get("/api/v1/issues/{issue_number}", response_model=IssueDetails)
def issue_details(
    issue_number: Annotated[int, PathParameter(ge=1, le=2147483647)],
    index_version: Annotated[str, Query(pattern=r"^(legacy|[a-f0-9]{64})$")],
) -> JSONResponse:
    request_id = uuid4().hex
    try:
        with connect() as db:
            db.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
            active, _ = index_metadata(db)
            if active == index_version:
                row = db.execute("SELECT title, body FROM issues WHERE issue_number = %s",
                                 (issue_number,)).fetchone()
            else:
                snapshot = db.execute("""
                    SELECT issue.title, issue.body
                    FROM issue_snapshots AS snapshot
                    LEFT JOIN LATERAL jsonb_to_recordset(snapshot.data->'issues')
                        AS issue(issue_number integer, title text, body text)
                        ON issue.issue_number = %s
                    WHERE snapshot.version = %s
                """, (issue_number, index_version)).fetchone()
                if snapshot is None:
                    return error_response(409, "index_changed",
                                          "Run your search again to compare this issue.", request_id)
                row = snapshot if snapshot[0] is not None else None
            if row is None:
                return error_response(404, "issue_not_found",
                                      "This issue is unavailable in the selected index.", request_id)
            details = IssueDetails(issue_number=issue_number, title=row[0], body=row[1])
            return JSONResponse(details.model_dump(), headers={"Cache-Control": "no-store"})
    except psycopg.Error as error:
        logger.warning("Issue details unavailable request_id=%s sqlstate=%s", request_id, error.sqlstate)
        return error_response(503, "issue_unavailable",
                              "The original report could not be loaded. Try again.", request_id)


@app.post("/api/v1/search", response_model=SearchResponse)
def search_issues(draft: SearchDraft, request: Request) -> JSONResponse:
    started = perf_counter()
    search_id = uuid4()
    request_id = search_id.hex
    try:
        slug = repository_slug(draft.repo_slug)
        if slug.casefold() == REPOSITORY:
            indexed = search_index(draft, request, search_id, started)
            if indexed is not None:
                return indexed

        slug, incomplete, matches = public_issue_search(slug, draft.title, draft.body)
        response = SearchResponse(
            request_id=request_id, repo_slug=slug, source="github", incomplete=incomplete,
            ranking_version="github-lexical-v1", method="keyword", results=matches,
        )
        return JSONResponse(response.model_dump(), headers={"Cache-Control": "no-store"})
    except PublicSearchError as error:
        response = error_response(error.status, error.code, str(error), request_id)
        if error.retry_after:
            response.headers["Retry-After"] = error.retry_after
        return response


def search_index(draft, request, search_id, started):
    request_id = search_id.hex
    method = preferred_method()
    fallback = False
    try:
        retry_after = search_retry_after(client_address(request))
        if retry_after is not None:
            response = error_response(429, "search_rate_limited", "Too many searches. Try again shortly.",
                                      request_id)
            response.headers["Retry-After"] = str(retry_after)
            return response
        with connect() as db:
            db.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
            version, _ = index_metadata(db)
            if version is None:
                return None
            try:
                matches = retrieve(db, draft.title, draft.body, method=method, reliable_only=True)
            except ModelUnavailable:
                fallback = True
                method = "keyword"
                matches = retrieve(db, draft.title, draft.body, method=method, reliable_only=True)
            response = SearchResponse(
                request_id=request_id, index_version=version, repo_slug=REPOSITORY,
                ranking_version=RELIABLE_RANKING_VERSION,
                method=method, fallback=fallback, results=matches,
            )
            if response.results:
                db.execute("""
                    INSERT INTO search_requests
                        (request_id, index_version, ranking_version, method, result_numbers)
                    VALUES (%s, %s, %s, %s, %s)
                """, (search_id, version, RELIABLE_RANKING_VERSION, method,
                      [issue.issue_number for issue in response.results]))
            logger.info("Search request_id=%s method=%s index=%s results=%d duration_ms=%.1f",
                        request_id, method, version[:12], len(matches),
                        (perf_counter() - started) * 1000)
            return JSONResponse(response.model_dump(exclude_none=True), headers={"Cache-Control": "no-store"})
    except psycopg.Error as error:
        logger.warning("Search database unavailable request_id=%s sqlstate=%s",
                       request_id, error.sqlstate)

    return None


@app.post("/api/v1/feedback", status_code=200)
def record_feedback(feedback: SearchFeedback) -> JSONResponse:
    request_id = feedback.request_id.hex
    try:
        with connect() as db:
            saved = db.execute("""
                INSERT INTO search_feedback (request_id, issue_number, duplicate)
                SELECT request_id, %s, %s
                FROM search_requests
                WHERE request_id = %s AND %s = ANY(result_numbers)
                ON CONFLICT (request_id, issue_number) DO UPDATE
                SET duplicate = EXCLUDED.duplicate, updated_at = CASE
                    WHEN search_feedback.duplicate = EXCLUDED.duplicate THEN search_feedback.updated_at
                    ELSE now()
                END
                RETURNING duplicate
            """, (feedback.issue_number, feedback.duplicate, feedback.request_id,
                  feedback.issue_number)).fetchone()
        if saved is None:
            return error_response(404, "unknown_search_result",
                                  "Run a new search to rate this result.", request_id)
        return JSONResponse({"duplicate": saved[0]}, headers={"Cache-Control": "no-store"})
    except psycopg.Error as error:
        logger.warning("Feedback unavailable request_id=%s sqlstate=%s", request_id, error.sqlstate)
        return error_response(503, "feedback_unavailable",
                              "Your feedback could not be saved. Try again.", request_id)


if (frontend / "index.html").is_file():
    app.mount("/assets", StaticFiles(directory=frontend / "assets"), name="frontend-assets")

    @app.get("/", include_in_schema=False)
    def search_page() -> FileResponse:
        return FileResponse(frontend / "index.html")
