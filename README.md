# GitHub Issue Search and Duplicate Finder

Enter a public GitHub repository and a draft report to find up to three related open or closed issues. Paste a repository URL or enter `owner/repo` without signing in. Each result includes the issue number, status, a short passage from the report, and a GitHub link.

![A draft beside the original GitHub issue, with shared wording highlighted](docs/issue-search-demo.jpg)

## Run the web app

For live public search, install the base Python requirements and build the frontend with Node.js 22.12 or later. A database and embedding model are optional for this mode.

```bat
py -3.12 -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt
npm --prefix frontend ci
npm --prefix frontend run build
.venv\Scripts\python.exe -m uvicorn app.api.main:app --host 127.0.0.1 --port 8000
```

Open [Issue Search on localhost](http://127.0.0.1:8000). For a live search, enter a public repository such as `pallets/flask` and a title. The server sends keywords from the title to GitHub's public Issues Search API at request time. The optional description is used for excerpts and comparison and is neither sent to GitHub nor saved in the database. GitHub may rate-limit anonymous searches.

Use **Try a VS Code example** to see the VS Code workflow. When the optional PostgreSQL index is available, VS Code searches use it, and the issue count and last update come from that index. When the index is unavailable, VS Code searches use GitHub too. **Restore my draft** brings back the repository, title, and description you had entered before trying the example.

Choose **Compare with my draft** to read the submitted draft beside the GitHub report, with shared phrases and identifiers highlighted in both panels. It uses the saved index version for indexed results and the report included in the search response for live results.

For indexed results, choose **Duplicate** or **Not a duplicate** and change your choice while viewing that search. PostgreSQL stores one choice per search and result, linked to the index, ranking version, and method used. Feedback records contain no draft text.

On native installations, run `python -m app.cli init-db` when upgrading. Docker Compose applies the schema automatically before starting the app and sync worker. The migration preserves the current issue index.

For frontend development, start FastAPI as above. In a second window, run `npm.cmd --prefix frontend run dev` and open the address Vite prints. Vite proxies the search endpoint to FastAPI on port 8000.

## Run the pilot

Open PowerShell in the project folder. You need Python 3.12 and a dedicated PostgreSQL database. Docker Compose can start a local database on port 55432. If you already have PostgreSQL running, create an empty database for this pilot and set `DATABASE_URL` to its connection URL.

```powershell
docker compose up -d --wait db
$env:DATABASE_URL = 'postgresql://issue_search:issue_search_local@127.0.0.1:55432/issue_search'

python -m venv .venv
$python = '.\.venv\Scripts\python.exe'
& $python -m pip install -r requirements.txt
& $python -m app.cli init-db
& $python -m app.cli load-pilot
& $python -m app.cli search 'Export Chat as Zip fails from a remote session'
& $python -m app.cli evaluate
& $python -m unittest discover -s tests -v
```

The included snapshot lets you run the demo without contacting GitHub. Use a dedicated database because `load-pilot` replaces this pilot's `issues` table contents in one transaction. If loading fails, PostgreSQL keeps the previous contents.

The search command also accepts an optional description using `--body`.

## Enable local search by meaning

Keyword search works as soon as the snapshot is loaded. To enable the hybrid default, install the CPU inference packages and build the vectors. The bundled MiniLM export targets x86-64 CPUs with AVX2.

```powershell
& $python -m pip install -r requirements-semantic.txt
& $python -m app.cli fetch-model
& $python -m app.cli build-embeddings
& $python -m app.cli benchmark
```

`fetch-model` verifies the pinned files in `.models/` and downloads missing or invalid copies. Set `ISSUE_SEARCH_MODEL_DIR` to use a different directory. Searches run entirely on the local model. When the model or vectors are unavailable, the browser displays a keyword-only notice and can still search the active snapshot.

Set `ISSUE_SEARCH_METHOD` to `keyword`, `semantic`, or `hybrid` to choose the server ranking. The CLI also accepts `search "draft title" --method hybrid`. When pgvector is installed and enabled with `CREATE EXTENSION vector;`, dense search uses its cosine operator. Standard PostgreSQL computes the same ranking from normalized vectors with array arithmetic. Both paths use exact search.

## Where the data comes from

`evaluation/pilot_pairs.csv` records five public VS Code duplicates and links to the closure evidence. `evaluation/pilot_snapshot.json` contains those drafts, their known originals, and a sample of bug reports from up to 30 days before each draft. The GitHub response supplied the titles, descriptions, states, and filing times. [GitHub Issues API](https://docs.github.com/en/rest/issues/issues)

The evaluator uses draft titles and excludes the draft issue and any issue filed at or after it. The pilot snapshot captures the current titles and descriptions, which may include edits made after filing. Treat the pilot results as an initial sanity check.

## Pilot results

The benchmark creates an isolated PostgreSQL schema, imports the same frozen data for all three methods, and evaluates five known duplicates plus five authored no-match drafts scoped to the 69-issue corpus. The measured run used Python 3.12, PostgreSQL 18.6, and CPU MiniLM on Windows.

| Method | Original in top 3 | Original in top 5 | Mean reciprocal rank at 5 | No-match drafts with suggestions | Warm retrieval p95 |
|---|---:|---:|---:|---:|---:|
| Keyword | 4/5 | 5/5 | 0.85 | 5/5 | 12.99 ms |
| Semantic | 5/5 | 5/5 | 0.80 | 5/5 | 24.42 ms |
| Hybrid | 5/5 | 5/5 | 1.00 | 5/5 | 22.60 ms |

Hybrid ranked every known original first, including the [terminal-toggle shortcut original](https://github.com/microsoft/vscode/issues/282752) that keyword search ranked fourth. Hybrid is the web default on this evidence. Every method returned suggestions for the five no-match drafts, so users still need to check the original reports. This pilot used no confidence cutoff and is too small for a general accuracy claim.

A separate run of 20 warm localhost HTTP requests measured **279.04 ms p95** for the hybrid API. The table above measures retrieval inside the benchmark and excludes HTTP and database connection setup.

`evaluation/pilot_benchmark.json` records individual ranks and the corpus hash.

## Held-out results

The held-out benchmark contains 60 reports filed from September 13 to November 16, 2026, each with a distinct original issue. Each pair links to the automated GitHub closure comment that names its original. The originals predate the drafts, and none of the 120 paired issues are reused from the pilot. The snapshot adds 100 other bug reports sampled across four filing windows. It uses the titles visible at collection time and leaves descriptions empty because first-filed text was unavailable. The 20 authored no-match drafts are scoped to this snapshot.

Run the same benchmark with Python 3.12, PostgreSQL, and the local MiniLM model enabled as described above.

```powershell
& $python -m app.cli benchmark --snapshot evaluation/heldout_snapshot.json --pairs evaluation/heldout_pairs.csv --no-matches evaluation/heldout_no_matches.txt
```

| Method | Original in top 3 | Original in top 5 | Mean reciprocal rank at 5 | No-match drafts with suggestions | Warm retrieval p95 |
|---|---:|---:|---:|---:|---:|
| Keyword | 42/60 | 47/60 | 0.6239 | 20/20 | 1.08 ms |
| Semantic | 50/60 | 51/60 | 0.7264 | 20/20 | 33.88 ms |
| Hybrid | 48/60 | 49/60 | 0.6894 | 20/20 | 34.69 ms |

Semantic search found the original of the [SSH bootstrap report](https://github.com/microsoft/vscode/issues/346219) at rank 1. Hybrid ranked it fifth and keyword missed it in the top five. All three methods produced suggestions for every authored no-match draft, so the benchmark gives no evidence for an automatic no-match cutoff.

The measured run used Python 3.12, PostgreSQL 18.6, and CPU MiniLM on Windows with an AMD Ryzen 7 7730U. Timings measure warm retrieval inside the evaluator. `evaluation/heldout_benchmark.json` records the input hashes, individual ranks, and suggestions for every no-match draft. The results apply to a title-only sample drawn from reports with explicit duplicate links. The live app still defaults to hybrid search and can use issue descriptions.

### Evidence required by web search

The web app shows **No reliable matches found** when none of the candidates meet its evidence rule. A candidate can qualify through strong MiniLM similarity or matching title terms. Keyword fallback uses the title-term rule. A ranked result is a lead you can verify with the comparison view.

On the frozen holdout, the rule reduced hybrid suggestions on authored no-match drafts from 20/20 to 2/20. It also reduced known originals in the top three from 48/60 to 38/60. The hybrid warm retrieval p95 was 52.07 ms. This is a precision and recall trade-off measured on the title-only sample. See `evaluation/heldout_reliable_benchmark.json` for all three methods.

```powershell
& $python -m app.cli benchmark --reliable-only --snapshot evaluation/heldout_snapshot.json --pairs evaluation/heldout_pairs.csv --no-matches evaluation/heldout_no_matches.txt
```

## Refresh and roll back

To keep a native installation up to date, run the sync worker in another terminal with the same `DATABASE_URL`. It checks GitHub immediately, then every 15 minutes by default. Add `--embed` when the local semantic model is available. Each failed sync leaves the current index searchable and is retried at the next interval.

```powershell
& $python -m app.cli watch --pages 3 --interval 900
```

Use the one-shot commands below for a manual refresh or rollback. Pause the sync worker during rollback to keep the restored version active.

```powershell
& $python -m app.cli refresh --pages 3 --embed
& $python -m app.cli rollback
& $python -m app.cli build-embeddings
```

`refresh` fetches open and closed records from the newest GitHub pages and skips pull requests. Each `--pages` unit covers up to 100 GitHub records, fetched in batches of 25. The active window stays bounded, so issues outside it leave the index. Truncated responses are retried before activating a snapshot, and the sync worker waits for GitHub's rate-limit window when required. With `--embed`, issue changes and new vectors commit together. The previous snapshot is kept until the next distinct activation. After rollback or a refresh without `--embed`, build any missing vectors to restore hybrid coverage.

To fetch a separate sample using the same five pairs:

```powershell
& $python -m app.cli fetch-pilot --output evaluation/pilot_refreshed.json
& $python -m app.cli load-pilot --snapshot evaluation/pilot_refreshed.json
```

GitHub may rate-limit anonymous requests. A wider window or shorter sync interval can exhaust the anonymous quota. Set `GITHUB_TOKEN` for the sync worker when using those settings.

## How it works

The import command writes the public issues to PostgreSQL. The generated search index gives title words more weight than words in the description. The search command ranks matching issues and quotes a passage from the result. The evaluation command reports hits in the top three and five, plus mean reciprocal rank, which rewards finding the answer higher in the list. [PostgreSQL full-text search](https://www.postgresql.org/docs/current/textsearch-controls.html)

## Web architecture

The React and TypeScript UI in `frontend/` uses Material UI and the lavender and orange palette from the project Figma design. Vite builds the assets, and FastAPI serves the built app and the search endpoint on the same origin. The importer and model setup run separately.

```mermaid
flowchart LR
    G[GitHub Issues] --> I[Refresh CLI]
    I --> P[(PostgreSQL)]
    M[Local MiniLM] --> P
    B[React browser UI] --> A[FastAPI]
    A --> M
    A --> P
    P --> R[Keyword and semantic ranking]
    R --> B
```

The API exposes `POST /api/v1/search`, `POST /api/v1/feedback`, `GET /api/v1/issues/{issue_number}?index_version=…`, `GET /api/v1/repos`, and the `/health/live`, `/health/ready`, and `/health/sync` endpoints. Readiness reports the active index and whether semantic search is available. Sync health reports the latest attempt, its outcome and duration timestamps, indexed issue count, and last index update. Search logs include the method and duration without draft text.

Search allows 30 requests per minute per client address by default and returns `429` with `Retry-After` when the limit is reached. Instances share the counters through PostgreSQL. Set `ISSUE_SEARCH_RATE_LIMIT_PER_MINUTE` to tune the limit. Configure Uvicorn's `FORWARDED_ALLOW_IPS` for the specific ingress proxies you trust when running behind a reverse proxy. The app uses the client address resolved by Uvicorn.

## Run both services in Docker

With a running Docker engine and a Compose version that supports `--wait`, start the database and build the app. The `sync` service fetches current issues from GitHub and keeps the index updated while Docker Compose runs.

If a per-user Windows installation of Docker Desktop is missing from PowerShell's PATH, make its CLI and credential helper available in the current shell:

```powershell
$env:Path = "$env:LOCALAPPDATA\Programs\DockerDesktop\resources\bin;$env:Path"
```

```powershell
docker compose --profile app build app
docker compose --profile app up -d --wait app sync
```

Open [the local container app](http://127.0.0.1:8000) once the first sync finishes. Set `ISSUE_SEARCH_SYNC_PAGES` or `ISSUE_SEARCH_SYNC_INTERVAL_SECONDS` before startup to change the default window of 300 GitHub records every 15 minutes. `GITHUB_TOKEN` is optional and is passed to the sync worker. This image uses keyword fallback by default. Run `docker compose --profile app down` to stop the stack and keep the database volume.

For the offline demo, stop `sync`, run `docker compose --profile app up -d app` to initialize the database, then run `docker compose --profile app run --rm --no-deps app python -m app.cli load-pilot`.

Pass `--build-arg INSTALL_SEMANTIC=true` when building an image that should include CPU inference dependencies. For that runtime, mount the checked model files, set `ISSUE_SEARCH_MODEL_DIR` to the mount, and run `build-embeddings` against the active database.

The **Verify** workflow builds the frontend, tests PostgreSQL and pgvector, and starts a fresh Compose stack to check frontend assets, readiness, search, comparison, and feedback. It runs on pushes and pull requests, and can be started manually from the Actions tab.

## Demo walkthrough

Load the offline pilot using the Compose commands above to reproduce these examples. The hosted demo can use the live index and the **Try an example** action.

1. **Find a match.** Search for `Exporting chat as ZIP fails in a remote session`. Open **Compare with my draft** on a result and use the shared wording to make a duplicate decision. [Example original issue](https://github.com/microsoft/vscode/issues/299889)
2. **Check a miss.** Search for `Markdown preview misrenders footnotes with square brackets`. The pilot should show **No reliable matches found** and suggest adding details.
3. **Explain how the ranking was evaluated.** On the held-out SSH bootstrap report, semantic search ranked the linked issue first and hybrid ranked it fifth. Compare the baseline and evidence-rule tables to show how stronger evidence reduces weak suggestions and can also hide genuine duplicates. [SSH bootstrap report](https://github.com/microsoft/vscode/issues/346219)

## Deploy on a private or public host

Use an HTTPS container host with managed PostgreSQL and two processes built from the repository's Dockerfile. Run `python -m app.cli init-db` as a one-off release command. For semantic search, build the image with `INSTALL_SEMANTIC=true`, hydrate the pinned MiniLM files with `python -m app.cli fetch-model`, and make them available to both containers through `ISSUE_SEARCH_MODEL_DIR`.

Start the Dockerfile's default web process on port 8000. Run `python -m app.cli watch --embed` as a separate worker, or schedule `python -m app.cli refresh --embed` as a periodic job. Both processes need the same `DATABASE_URL`. Give `GITHUB_TOKEN` only to the worker. Seed the pilot with `python -m app.cli load-pilot` during an offline setup, or wait for the first live sync. Confirm `/health/ready` returns `200`, then check `/health/sync` for a successful recent refresh before sharing the URL.

### Vercel deployment

Import the repository root as a FastAPI project. The Vercel build compiles the React app and bundles the checksum-verified MiniLM model. Connect a dedicated PostgreSQL database to the production environment with `DATABASE_URL` and a direct connection named `DATABASE_URL_UNPOOLED` or `POSTGRES_URL_NON_POOLING`. The refresh uses the direct connection for its PostgreSQL advisory lock.

Set a randomly generated `CRON_SECRET` in Vercel's production environment before deployment. The configured daily job calls `/api/internal/refresh`, which checks this secret, initializes a fresh database, and refreshes the issue index and embeddings. To initialize a new deployment immediately, send a single `GET` to that route with the same secret in an `Authorization: Bearer` header. Keep the secret in your environment or secret manager. Verify readiness and sync status using the health endpoints above.
