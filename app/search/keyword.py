"""PostgreSQL keyword search for the VS Code pilot."""

import re

ISSUE_URL = "https://github.com/microsoft/vscode/issues/"

SEARCH_SQL = """
WITH query AS (
    SELECT string_agg(quote_literal(term), ' | ' ORDER BY term)::tsquery AS terms
    FROM unnest(tsvector_to_array(to_tsvector('english', %(draft)s))) AS words(term)
)
SELECT issue_number, title, body, state
FROM issues CROSS JOIN query
WHERE search_vector @@ query.terms
  AND (%(before)s::timestamptz IS NULL OR created_at < %(before)s::timestamptz)
  AND (%(exclude)s::integer IS NULL OR issue_number <> %(exclude)s::integer)
ORDER BY ts_rank(search_vector, query.terms, 32) DESC, issue_number ASC
LIMIT %(limit)s
"""

WORDS = re.compile(r"[^\W_]+", re.UNICODE)
COMMENTS = re.compile(r"<!--.*?-->", re.DOTALL)


def excerpt(title, body, draft):
    """Return a short, literal passage, using the title when the body adds no evidence."""
    query_terms = {word.casefold() for word in WORDS.findall(draft) if len(word) >= 3}
    best_passage = title[:200]
    best_score = 0
    for segment in COMMENTS.split(body):
        for line in segment.splitlines():
            matches = [
                match for match in WORDS.finditer(line)
                if match.group().casefold() in query_terms
            ]
            if not matches:
                continue
            start = max(0, matches[0].start() - 40)
            passage = line[start:start + 200].strip()
            score = len({word.casefold() for word in WORDS.findall(passage)} & query_terms)
            if score > best_score:
                best_score = score
                best_passage = passage
    return best_passage


def draft_text(title, body):
    title = title.strip()
    if not 3 <= len(title) <= 200:
        raise ValueError("Enter a title between 3 and 200 characters.")
    if len(body) > 8000:
        raise ValueError("Use at most 8,000 characters of description.")
    return f"{title}\n{body}"


def search(connection, title, body="", *, before=None, exclude=None, limit=3):
    draft = draft_text(title, body)
    rows = keyword_candidates(connection, draft, before=before, exclude=exclude, limit=limit)
    return format_results(rows, draft)


def keyword_candidates(connection, draft, *, before=None, exclude=None, limit=30):
    return connection.execute(
        SEARCH_SQL, {"draft": draft, "before": before, "exclude": exclude, "limit": limit}
    ).fetchall()


def format_results(rows, draft):
    return [
        {
            "issue_number": number,
            "title": issue_title,
            "state": state,
            "excerpt": excerpt(issue_title, issue_body, draft),
            "url": f"{ISSUE_URL}{number}",
        }
        for number, issue_title, issue_body, state in rows
    ]
