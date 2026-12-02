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
}

export type SearchState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'error'; reason: 'indexing' | 'rate_limited' | 'unavailable'; draft: Draft }
  | { status: 'results'; issues: Issue[]; fallback: boolean; draft: Draft; indexVersion: string; requestId: string }

export type IssueDetails = Pick<Issue, 'issue_number' | 'title'> & { body: string }
export type Comparison = { issue: Issue; draft: Draft; indexVersion: string }

export class SearchRequestError extends Error {
  constructor(readonly reason: 'indexing' | 'rate_limited' | 'unavailable') {
    super('Search request failed')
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
    index_version?: string
    request_id?: string
    fallback?: boolean
    error?: { code?: string }
  }
  if (!response.ok) {
    const reason = response.status === 429 ? 'rate_limited'
      : payload.error?.code === 'index_not_ready' ? 'indexing' : 'unavailable'
    throw new SearchRequestError(reason)
  }

  if (!Array.isArray(payload.results) || typeof payload.index_version !== 'string' ||
      typeof payload.request_id !== 'string') {
    throw new Error('Unexpected search response')
  }
  return {
    issues: payload.results, fallback: payload.fallback === true, indexVersion: payload.index_version,
    requestId: payload.request_id,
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
