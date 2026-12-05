"""Find duplicate candidates in a public GitHub repository without credentials."""

import json
import re
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen

from app.search.keyword import WORDS, draft_text, excerpt

API = "https://api.github.com"
REPOSITORY_INPUT = re.compile(
    r"([a-z\d](?:[a-z\d-]{0,37}[a-z\d])?)/([a-z\d_.-]{1,104})/?",
    re.IGNORECASE | re.ASCII,
)
COMMON_WORDS = frozenset(
    "about after again also and are before bug but can cannot could does error for from had has "
    "have how into issue just not only should some than that the their then there these this "
    "those unable using was were when where which while will with would you your".split()
)


class PublicSearchError(Exception):
    def __init__(self, status, code, message, retry_after=None):
        super().__init__(message)
        self.status = status
        self.code = code
        self.retry_after = retry_after


def repository_slug(value):
    value = value.strip()
    if "://" in value:
        try:
            url = urlsplit(value)
            value = (url.path.removeprefix("/") if url.scheme in {"https", "http"}
                     and url.netloc.lower() in {"github.com", "www.github.com"} else "")
        except ValueError:
            value = ""
    match = REPOSITORY_INPUT.fullmatch(value)
    if match:
        owner, repo = match.groups()
        repo = repo.removesuffix(".git")
        if repo not in {"", ".", ".."} and len(repo) <= 100:
            return f"{owner}/{repo}"
    raise PublicSearchError(422, "invalid_repository",
                            "Enter a GitHub repository URL or owner/repo.")


def github_json(path, *, missing_repo=False):
    request = Request(API + path, headers={
        "Accept": "application/vnd.github+json",
        "User-Agent": "GitHub-Issue-Search",
    })
    try:
        with urlopen(request, timeout=5) as response:
            return json.load(response)
    except HTTPError as error:
        try:
            limited = error.code == 429 or (
                error.code == 403 and (error.headers.get("Retry-After")
                                       or error.headers.get("X-RateLimit-Remaining") == "0")
            )
            if limited:
                raise PublicSearchError(429, "github_rate_limited",
                                        "GitHub is limiting public searches. Try again shortly.",
                                        error.headers.get("Retry-After")) from None
            if missing_repo and error.code in {403, 404, 451}:
                raise PublicSearchError(404, "repository_unavailable",
                                        "Check that the repository exists and is public.") from None
        finally:
            error.close()
    except (URLError, OSError, ValueError):
        pass
    raise PublicSearchError(503, "github_unavailable",
                            "GitHub search is temporarily unavailable. Try again.") from None


def public_issue_search(slug, title, body):
    words = list(dict.fromkeys(word.casefold()[:40] for word in WORDS.findall(title)))
    terms = [word for word in words if len(word) >= 2 and word not in COMMON_WORDS] or words
    if not terms:
        raise PublicSearchError(422, "invalid_search_terms",
                                "Add a feature name or an error message to the title.")

    repo = github_json(f"/repos/{slug}", missing_repo=True)
    slug = repository_slug(repo["full_name"])
    if not repo.get("has_issues"):
        raise PublicSearchError(422, "issues_disabled", "This repository has GitHub Issues disabled.")

    def candidates(keywords):
        # Quoting individual words keeps draft text from adding GitHub search operators.
        query = " ".join([f"repo:{slug}", "is:issue", "in:title,body"]
                         + [f'"{word}"' for word in keywords])
        return github_json("/search/issues?" + urlencode({"q": query, "per_page": 10}))

    response = candidates(terms[:5])
    if not response["items"] and not response.get("incomplete_results") and len(terms) > 2:
        response = candidates(sorted(terms, key=len, reverse=True)[:2])

    issue_base = f"https://github.com/{slug}/issues/"
    draft = draft_text(title, body)
    matches = []
    for issue in response["items"]:
        number = issue["number"]
        if ("pull_request" in issue
                or issue.get("html_url", "").casefold() != (issue_base + str(number)).casefold()):
            continue
        issue_body = (issue.get("body") or "")[:24000]
        matches.append({
            "issue_number": number, "title": issue["title"], "state": issue["state"],
            "excerpt": excerpt(issue["title"], issue_body, draft),
            "url": issue_base + str(number), "body": issue_body,
        })
        if len(matches) == 3:
            break
    return slug, bool(response.get("incomplete_results")), matches
