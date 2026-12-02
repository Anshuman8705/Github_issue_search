import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Container from '@mui/material/Container'
import Link from '@mui/material/Link'
import Paper from '@mui/material/Paper'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import useMediaQuery from '@mui/material/useMediaQuery'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { IssueComparison } from './IssueComparison'
import { ExternalArrow, SearchResults } from './SearchResults'
import { getRepository, SearchRequestError, searchIssues } from './search'
import type { Comparison, Draft, Repository, SearchState } from './search'
import { mono, theme } from './theme'

type FieldErrors = Partial<Record<keyof Draft, string>>
const indexDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const issueCount = new Intl.NumberFormat()

export default function App() {
  const [draft, setDraft] = useState<Draft>({ title: '', body: '' })
  const [savedDraft, setSavedDraft] = useState<Draft | null>(null)
  const [state, setState] = useState<SearchState>({ status: 'idle' })
  const [comparison, setComparison] = useState<Comparison | null>(null)
  const [errors, setErrors] = useState<FieldErrors>({})
  const [detailsOpen, setDetailsOpen] = useState(true)
  const [repository, setRepository] = useState<Repository | null>(null)
  const [repoUnavailable, setRepoUnavailable] = useState(false)
  const [repoAttempt, setRepoAttempt] = useState(0)
  const desktop = useMediaQuery(theme.breakpoints.up('md'))
  const titleRef = useRef<HTMLTextAreaElement>(null)
  const detailsRef = useRef<HTMLTextAreaElement>(null)
  const resultsRef = useRef<HTMLHeadingElement>(null)
  const inFlight = useRef(false)
  const loading = state.status === 'loading'
  const canSearch = repository?.status === 'ready' && !loading

  useEffect(() => {
    const controller = new AbortController()
    let timer: number | undefined
    async function updateRepository() {
      let retryDelay = 5000
      try {
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(12000)])
        const data = await getRepository(signal)
        if (controller.signal.aborted) return
        setRepository(data)
        setRepoUnavailable(false)
        if (data.status === 'ready') retryDelay = 60000
      } catch {
        if (!controller.signal.aborted) setRepoUnavailable(true)
      } finally {
        if (!controller.signal.aborted) {
          timer = window.setTimeout(updateRepository, retryDelay)
        }
      }
    }
    void updateRepository()
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [repoAttempt])

  useEffect(() => {
    if (state.status === 'results' || state.status === 'error') resultsRef.current?.focus()
  }, [state])

  function update(field: keyof Draft, value: string) {
    setDraft((current) => ({ ...current, [field]: value }))
    if (errors[field]) setErrors((current) => ({ ...current, [field]: undefined }))
  }

  async function runSearch(value: Draft) {
    if (inFlight.current || repository?.status !== 'ready') return
    const title = value.title.trim()
    const nextErrors: FieldErrors = {}
    const titleLength = [...title].length
    if (titleLength < 3 || titleLength > 200) {
      nextErrors.title = 'Enter a title between 3 and 200 characters.'
    }
    if ([...value.body].length > 8000) nextErrors.body = 'Use at most 8,000 characters.'
    setErrors(nextErrors)
    if (nextErrors.title || nextErrors.body) {
      if (nextErrors.title) titleRef.current?.focus()
      else detailsRef.current?.focus()
      return
    }

    inFlight.current = true
    setState({ status: 'loading' })
    const submitted = { title, body: value.body }
    try {
      const results = await searchIssues(repository.slug, submitted, AbortSignal.timeout(12000))
      if (results.issues.length > 0) setDetailsOpen(false)
      setState({ status: 'results', ...results, draft: submitted })
    } catch (error) {
      setState({ status: 'error', draft: submitted,
        reason: error instanceof SearchRequestError ? error.reason : 'unavailable' })
    } finally {
      inFlight.current = false
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void runSearch(draft)
  }

  function tryExample() {
    if (!repository?.example || !canSearch) return
    if (!savedDraft && (draft.title || draft.body) &&
        (draft.title !== repository.example.title || draft.body !== repository.example.body)) {
      setSavedDraft(draft)
    }
    setDraft(repository.example)
    void runSearch(repository.example)
  }

  function restoreDraft() {
    if (!savedDraft) return
    setDraft(savedDraft)
    setSavedDraft(null)
    setErrors({})
    setDetailsOpen(true)
    setState({ status: 'idle' })
    titleRef.current?.focus()
  }

  return (
    <Container maxWidth={false} sx={{ maxWidth: 1216, px: { xs: 2.5, sm: 4 } }}>
      <Stack component="header" direction="row" justifyContent="space-between" alignItems="center"
        gap={2} sx={{ minHeight: 68, borderBottom: 1, borderColor: 'divider' }}>
        <Typography component="span" variant="h3">Issue Search</Typography>
        {repository && <Link href={repository.url} target="_blank" rel="noreferrer"
          aria-label={`Open ${repository.slug} on GitHub in a new tab`}
          sx={{ display: 'inline-flex', alignItems: 'center', minHeight: 44,
          fontSize: '0.875rem', fontWeight: 700, textUnderlineOffset: '3px' }}>
          Repository <ExternalArrow />
        </Link>}
      </Stack>

      <Box component="main" sx={{ pt: { xs: 4, md: 7 }, pb: { xs: 5, md: 8 } }}>
        <Typography variant="h1" sx={{ fontSize: { xs: '2rem', md: '2.5rem' }, mb: 1.25 }}>
          Find related issues
        </Typography>
        <Typography color="text.secondary" sx={{ mb: { xs: 3.5, md: 4.5 } }}>
          Check GitHub for similar reports before you file.
        </Typography>

        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: '344px minmax(0, 1fr)' },
          gap: { xs: 3.5, md: 5 }, alignItems: 'start' }}>
          <Paper variant="outlined" component="form" onSubmit={submit} noValidate
            aria-labelledby="draft-heading" sx={{ p: { xs: 2.5, md: 3 } }}>
            <Typography component="h2" id="draft-heading" variant="h3" sx={{ mb: 2.5 }}>
              Search this repository
            </Typography>
            <Stack spacing={2.5}>
              <Box>
                <TextField id="repository" label="Repository" value={repository?.slug ?? ''}
                  size="small" fullWidth slotProps={{ input: { readOnly: true }, inputLabel: { shrink: true } }}
                  sx={{ '& input': { fontFamily: mono } }} />
                <Typography variant="body2" role="status" color="text.secondary" sx={{ mt: 0.75 }}>
                  {repository?.status === 'ready'
                    ? `${issueCount.format(repository.issue_count)} ${repository.issue_count === 1 ? 'issue' : 'issues'} indexed`
                    : repository ? 'Waiting for the first issue sync' : repoUnavailable
                      ? 'Repository status is temporarily unavailable' : 'Loading repository…'}
                  {repository?.last_sync_at && (
                    <Box component="span" sx={{ display: 'block' }}>
                      Index updated <time dateTime={repository.last_sync_at}>
                        {indexDate.format(new Date(repository.last_sync_at))}
                      </time>
                    </Box>
                  )}
                  {repository && repoUnavailable && ' · Status refresh unavailable'}
                </Typography>
                {repoUnavailable && <Button type="button" sx={{ px: 0 }} onClick={() => {
                  setRepoUnavailable(false)
                  setRepoAttempt((attempt) => attempt + 1)
                }}>Retry repository status</Button>}
              </Box>
              <TextField id="issue-title" label="Issue title" placeholder="Summarize the issue"
                value={draft.title} onChange={(event) => update('title', event.target.value)}
                disabled={loading} error={Boolean(errors.title)} helperText={errors.title}
                inputRef={titleRef} required fullWidth multiline minRows={1} maxRows={4} />
              <Box id="draft-details" hidden={!desktop && !detailsOpen}>
                <TextField id="issue-description" label="Description (optional)"
                  placeholder="Add an error message or steps to reproduce" value={draft.body}
                  onChange={(event) => update('body', event.target.value)} inputRef={detailsRef}
                  disabled={loading} error={Boolean(errors.body)} helperText={errors.body}
                  fullWidth multiline minRows={3} maxRows={8} />
              </Box>
              {(!desktop && !detailsOpen) && (
                <Button type="button" onClick={() => {
                  setDetailsOpen(true)
                  requestAnimationFrame(() => detailsRef.current?.focus())
                }} disabled={loading}
                  aria-controls="draft-details" aria-expanded={false}
                  sx={{ alignSelf: 'flex-start', px: 0 }}>
                  Edit details{draft.body ? ' · Description included' : ''}
                </Button>
              )}
              <Button variant="contained" type="submit" fullWidth disabled={!canSearch}
                sx={{ minHeight: 48 }}>
                {loading ? 'Searching…' : 'Search issues'}
              </Button>
              {savedDraft ? (
                <Button type="button" disabled={loading} onClick={restoreDraft}
                  sx={{ alignSelf: 'flex-start', px: 0, my: -1 }}>
                  Restore my draft
                </Button>
              ) : repository?.example && (
                <Button type="button" disabled={!canSearch} onClick={tryExample}
                  sx={{ alignSelf: 'flex-start', px: 0, my: -1, textDecoration: 'underline',
                    textUnderlineOffset: '3px' }}>
                  Try an example
                </Button>
              )}
            </Stack>
          </Paper>

          <SearchResults state={state} headingRef={resultsRef}
            onRetry={() => { if (state.status === 'error') void runSearch(state.draft) }}
            onCompare={setComparison} />
        </Box>
      </Box>
      {comparison && <IssueComparison selection={comparison} onClose={() => setComparison(null)} />}
    </Container>
  )
}
