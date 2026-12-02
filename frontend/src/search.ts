export const REPOSITORY = 'microsoft/vscode'
export const REPOSITORY_URL = `https://github.com/${REPOSITORY}`

export const EXAMPLE = {
  title: 'Exporting chat as ZIP fails in a remote session',
  body: 'Export fails while connected to a remote workspace.',
}

export type Draft = { title: string; body: string }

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
  | { status: 'error'; indexing: boolean }
  | { status: 'results'; issues: Issue[]; fallback: boolean; draft: Draft; indexVersion: string }

export type IssueDetails = Pick<Issue, 'issue_number' | 'title'> & { body: string }
export type Comparison = { issue: Issue; draft: Draft; indexVersion: string }

export class SearchRequestError extends Error {
  constructor(readonly indexing: boolean) {
    super('Search request failed')
  }
}

export async function searchIssues(draft: Draft, signal: AbortSignal) {
  const response = await fetch('/api/v1/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ repo_slug: REPOSITORY, ...draft }),
    signal,
  })
  const payload = await response.json() as {
    results?: Issue[]
    index_version?: string
    fallback?: boolean
    error?: { code?: string }
  }
  if (!response.ok) throw new SearchRequestError(payload.error?.code === 'index_not_ready')

  if (!Array.isArray(payload.results) || typeof payload.index_version !== 'string') {
    throw new Error('Unexpected search response')
  }
  return {
    issues: payload.results, fallback: payload.fallback === true, indexVersion: payload.index_version,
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
