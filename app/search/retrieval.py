"""Rank keyword and local MiniLM candidates from the same issue snapshot."""

from collections import defaultdict

from app.search.keyword import COMMENTS, draft_text, format_results, keyword_candidates
from app.search.model import MODEL_REVISION, ModelUnavailable, get_encoder, model_directory

CANDIDATE_DEPTH = 30
METHODS = ("keyword", "semantic", "hybrid")
RANKING_VERSION = "keyword-minilm-rrf60-v1"

DENSE_SQL = """
SELECT issues.issue_number, issues.title, issues.body, issues.state
FROM issues
JOIN issue_embeddings AS vectors ON vectors.issue_number = issues.issue_number
    AND vectors.content_hash = issues.content_hash AND vectors.model_revision = %(revision)s
WHERE cardinality(vectors.embedding) = cardinality(%(vector)s::real[])
  AND (%(before)s::timestamptz IS NULL OR issues.created_at < %(before)s::timestamptz)
  AND (%(exclude)s::integer IS NULL OR issues.issue_number <> %(exclude)s::integer)
ORDER BY {distance}, issues.issue_number ASC
LIMIT %(limit)s
"""

ARRAY_DISTANCE = """
    -(SELECT sum(left_value::double precision * right_value)
      FROM unnest(vectors.embedding, %(vector)s::real[]) AS elements(left_value, right_value))
"""
PGVECTOR_DISTANCE = "vectors.embedding::vector <=> %(vector)s::real[]::vector"


def build_embeddings(connection, *, encoder=None):
    encoder = encoder or get_encoder(model_directory())
    count = 0
    with connection.transaction(), connection.cursor() as cursor:
        cursor.execute("LOCK TABLE issues IN SHARE ROW EXCLUSIVE MODE")
        rows = cursor.execute("""
            SELECT issues.issue_number, issues.content_hash, issues.title, issues.body
            FROM issues
            LEFT JOIN issue_embeddings AS vectors ON vectors.issue_number = issues.issue_number
                AND vectors.model_revision = %s AND vectors.content_hash = issues.content_hash
            WHERE vectors.issue_number IS NULL ORDER BY issues.issue_number
        """, (MODEL_REVISION,)).fetchall()
        for start in range(0, len(rows), 16):
            batch = rows[start:start + 16]
            texts = [f"{title}\n{COMMENTS.sub(' ', body[:24000])}" for _, _, title, body in batch]
            embeddings = encoder(texts)
            if len(embeddings) != len(batch):
                raise ModelUnavailable("The model returned the wrong number of embeddings.")
            cursor.executemany("""
                INSERT INTO issue_embeddings (issue_number, model_revision, content_hash, embedding)
                VALUES (%s, %s, %s, %s)
                ON CONFLICT (issue_number, model_revision) DO UPDATE
                SET content_hash = excluded.content_hash, embedding = excluded.embedding
            """, [(issue, MODEL_REVISION, digest, vector)
                  for (issue, digest, _, _), vector in zip(batch, embeddings, strict=True)])
            count += len(batch)
    return count


def embeddings_ready(connection):
    return connection.execute("""
        SELECT EXISTS (SELECT 1 FROM issues) AND NOT EXISTS (
            SELECT 1 FROM issues
            LEFT JOIN issue_embeddings AS vectors ON vectors.issue_number = issues.issue_number
                AND vectors.model_revision = %s AND vectors.content_hash = issues.content_hash
            WHERE vectors.issue_number IS NULL
        )
    """, (MODEL_REVISION,)).fetchone()[0]


def dense_candidates(connection, draft, *, before, exclude, encoder=None):
    if not embeddings_ready(connection):
        raise ModelUnavailable("Run build-embeddings to complete the active issue index.")
    encoder = encoder or get_encoder(model_directory())
    vector = encoder([draft])[0]
    has_pgvector = connection.execute("SELECT to_regtype('vector') IS NOT NULL").fetchone()[0]
    distance = PGVECTOR_DISTANCE if has_pgvector else ARRAY_DISTANCE
    return connection.execute(DENSE_SQL.format(distance=distance), {
        "revision": MODEL_REVISION, "vector": vector, "before": before, "exclude": exclude,
        "limit": CANDIDATE_DEPTH,
    }).fetchall()


def fuse(keyword, dense):
    rows = {}
    scores = defaultdict(float)
    for ranked in (keyword, dense):
        for rank, row in enumerate(ranked, 1):
            number = row[0]
            rows[number] = row
            scores[number] += 1 / (60 + rank)
    return [rows[number] for number in sorted(rows, key=lambda key: (-scores[key], key))]


def retrieve(connection, title, body="", *, method="keyword", before=None, exclude=None, limit=3,
             encoder=None):
    draft = draft_text(title, body)
    filters = {"before": before, "exclude": exclude}
    if method == "keyword":
        candidates = keyword_candidates(connection, draft, limit=limit, **filters)
    elif method in ("semantic", "hybrid"):
        dense = dense_candidates(connection, draft, encoder=encoder, **filters)
        candidates = dense
        if method == "hybrid":
            candidates = fuse(keyword_candidates(connection, draft, **filters), dense)
    else:
        raise ValueError(f"Unknown ranking method: {method}")
    return format_results(candidates[:limit], draft)
