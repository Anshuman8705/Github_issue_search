"""Vercel's FastAPI entry point and authenticated index refresh job."""

import os
from secrets import compare_digest
from uuid import uuid4

import psycopg
from fastapi import Request
from fastapi.responses import JSONResponse

from app.api.main import app as app
from app.api.main import error_response, logger
from app.cli import SCHEMA_LOCK, SNAPSHOT, SYNC_ERRORS, initialize_schema, refresh_index
from app.ingest.pilot import load_snapshot


@app.get("/api/internal/refresh", include_in_schema=False)
def scheduled_refresh(request: Request):
    secret = os.environ.get("CRON_SECRET")
    authorization = request.headers.get("Authorization", "").encode("utf-8")
    if not secret or not compare_digest(authorization, f"Bearer {secret}".encode("utf-8")):
        return error_response(401, "unauthorized", "Authorization is required.", uuid4().hex)

    dsn = os.environ.get("DATABASE_URL_UNPOOLED") or os.environ.get("POSTGRES_URL_NON_POOLING")
    if not dsn and os.environ.get("VERCEL") != "1":
        dsn = os.environ.get("DATABASE_URL")
    if not dsn:
        return error_response(503, "database_unavailable", "The refresh database is unavailable.", uuid4().hex)

    try:
        with psycopg.connect(dsn, autocommit=True, connect_timeout=5) as db:
            with db.transaction():
                db.execute("SELECT pg_advisory_xact_lock(%s)", (SCHEMA_LOCK,))
                if db.execute("SELECT to_regclass('search_rate_limits') IS NULL").fetchone()[0]:
                    initialize_schema(db)
                if not db.execute("SELECT EXISTS (SELECT 1 FROM issues)").fetchone()[0]:
                    load_snapshot(db, SNAPSHOT)
        refresh_index(dsn, pages=3, embed=True)
    except SYNC_ERRORS as error:
        request_id = uuid4().hex
        logger.warning("Hosted sync failed request_id=%s error_type=%s", request_id, type(error).__name__)
        return error_response(503, "refresh_failed", "The refresh could not finish.", request_id)
    return JSONResponse({"status": "ok"}, headers={"Cache-Control": "no-store"})
