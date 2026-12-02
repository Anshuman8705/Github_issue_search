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
  | { status: 'results'; issues: Issue[]; fallback: boolean }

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
    fallback?: boolean
    error?: { code?: string }
  }
  if (!response.ok) throw new SearchRequestError(payload.error?.code === 'index_not_ready')

  if (!Array.isArray(payload.results)) throw new Error('Unexpected search response')
  return { issues: payload.results, fallback: payload.fallback === true }
}
