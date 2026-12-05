export type Draft = { title: string; body: string }

export type Repository = {
  slug: string
  url: string
  status: 'ready' | 'not_indexed'
  last_sync_at: string | null
  issue_count: number
  example: Draft | null
}

export type Issue = {
  issue_number: number
  title: string
  state: 'open' | 'closed'
  excerpt: string
  url: string
  body?: string
}

type SearchFailure = 'repository' | 'draft' | 'rate_limited' | 'unavailable'

export type SearchState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'error'; reason: SearchFailure; message: string }
  | { status: 'results'; issues: Issue[]; fallback: boolean; draft: Draft; indexVersion: string | null;
      requestId: string; repository: string; source: 'index' | 'github'; incomplete: boolean }

export type IssueDetails = Pick<Issue, 'issue_number' | 'title'> & { body: string }
export type Comparison = { issue: Issue; draft: Draft; indexVersion: string | null }

export class SearchRequestError extends Error {
  constructor(readonly reason: SearchFailure, message: string) {
    super(message)
  }
}

export async function getRepository(signal: AbortSignal) {
  const response = await fetch('/api/v1/repos', { signal })
  if (!response.ok) throw new Error('Repository status could not be loaded')
  const { repos } = await response.json() as { repos?: Repository[] }
  const repository = repos?.[0]
  if (!repository) throw new Error('No repository configured')
  return repository
}

export async function searchIssues(repoSlug: string, draft: Draft, signal: AbortSignal) {
  const response = await fetch('/api/v1/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ repo_slug: repoSlug, ...draft }),
    signal,
  })
  const payload = await response.json() as {
    results?: Issue[]
    index_version?: string | null
    request_id?: string
    fallback?: boolean
    repo_slug?: string
    source?: 'index' | 'github'
    incomplete?: boolean
    error?: { code?: string; message?: string }
  }
  if (!response.ok) {
    const reason = response.status === 429 ? 'rate_limited'
      : ['invalid_repository', 'repository_unavailable', 'issues_disabled'].includes(payload.error?.code ?? '')
        ? 'repository' : response.status === 422 ? 'draft' : 'unavailable'
    throw new SearchRequestError(reason, payload.error?.message ?? 'Try the search again in a moment.')
  }

  if (!Array.isArray(payload.results) || typeof payload.repo_slug !== 'string' ||
      (payload.source !== 'github' && typeof payload.index_version !== 'string') ||
      typeof payload.request_id !== 'string') {
    throw new Error('Unexpected search response')
  }
  return {
    issues: payload.results, fallback: payload.fallback === true, indexVersion: payload.index_version ?? null,
    requestId: payload.request_id, repository: payload.repo_slug, source: payload.source ?? 'index',
    incomplete: payload.incomplete === true,
  }
}

export class IssueDetailsError extends Error {
  constructor(readonly status: number) {
    super('Issue details could not be loaded')
  }
}

export async function getIssueDetails(number: number, indexVersion: string, signal: AbortSignal) {
  const query = new URLSearchParams({ index_version: indexVersion })
  const response = await fetch('/api/v1/issues/' + number + '?' + query, { signal })
  if (!response.ok) throw new IssueDetailsError(response.status)
  const payload = await response.json() as IssueDetails
  if (payload.issue_number !== number || typeof payload.title !== 'string' || typeof payload.body !== 'string') {
    throw new Error('Unexpected issue response')
  }
  return payload
}

export async function saveFeedback(requestId: string, issueNumber: number, duplicate: boolean) {
  const response = await fetch('/api/v1/feedback', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ request_id: requestId, issue_number: issueNumber, duplicate }),
    signal: AbortSignal.timeout(12000),
  })
  if (response.status === 404) return 'expired'
  if (!response.ok) throw new Error('Feedback request failed')
  const payload = await response.json() as { duplicate?: boolean }
  if (payload.duplicate !== duplicate) throw new Error('Unexpected feedback response')
  return 'saved'
}
