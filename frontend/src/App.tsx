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

type FieldErrors = Partial<Record<keyof Draft | 'repository', string>>
const exampleRepository = 'microsoft/vscode'
const defaultExample = { title: 'Export Chat as Zip fails from a remote session', body: '' }
const indexDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const issueCount = new Intl.NumberFormat()

export default function App() {
  const [draft, setDraft] = useState<Draft>({ title: '', body: '' })
  const [repoInput, setRepoInput] = useState(exampleRepository)
  const [savedDraft, setSavedDraft] = useState<{ draft: Draft; repository: string } | null>(null)
  const [state, setState] = useState<SearchState>({ status: 'idle' })
  const [comparison, setComparison] = useState<Comparison | null>(null)
  const [errors, setErrors] = useState<FieldErrors>({})
  const [detailsOpen, setDetailsOpen] = useState(true)
  const [repository, setRepository] = useState<Repository | null>(null)
  const desktop = useMediaQuery(theme.breakpoints.up('md'))
  const titleRef = useRef<HTMLTextAreaElement>(null)
  const repositoryRef = useRef<HTMLInputElement>(null)
  const detailsRef = useRef<HTMLTextAreaElement>(null)
  const resultsRef = useRef<HTMLHeadingElement>(null)
  const inFlight = useRef(false)
  const loading = state.status === 'loading'
  const pilotSelected = repoInput.trim().toLowerCase() === exampleRepository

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
        if (data.status === 'ready') retryDelay = 60000
      } catch {
        // Repository metadata is optional. Search still works through GitHub.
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
  }, [])

  useEffect(() => {
    if (state.status === 'results' || state.status === 'error') resultsRef.current?.focus()
  }, [state])

  function update(field: keyof Draft, value: string) {
    setDraft((current) => ({ ...current, [field]: value }))
    if (errors[field]) setErrors((current) => ({ ...current, [field]: undefined }))
  }

  async function runSearch(value: Draft, selectedRepo: string) {
    if (inFlight.current) return
    const title = value.title.trim()
    const nextErrors: FieldErrors = {}
    if (!selectedRepo.trim()) nextErrors.repository = 'Enter a GitHub repository.'
    const titleLength = [...title].length
    if (titleLength < 3 || titleLength > 200) {
      nextErrors.title = 'Enter a title between 3 and 200 characters.'
    }
    if ([...value.body].length > 8000) nextErrors.body = 'Use at most 8,000 characters.'
    setErrors(nextErrors)
    if (nextErrors.repository || nextErrors.title || nextErrors.body) {
      if (nextErrors.repository) repositoryRef.current?.focus()
      else if (nextErrors.title) titleRef.current?.focus()
      else detailsRef.current?.focus()
      return
    }

    inFlight.current = true
    setState({ status: 'loading' })
    const submitted = { title, body: value.body }
    try {
      const results = await searchIssues(selectedRepo, submitted, AbortSignal.timeout(26000))
      if (results.issues.length > 0) setDetailsOpen(false)
      setState({ status: 'results', ...results, draft: submitted })
    } catch (error) {
      setState({ status: 'error',
        message: error instanceof SearchRequestError ? error.message : 'Try the search again in a moment.',
        reason: error instanceof SearchRequestError ? error.reason : 'unavailable' })
    } finally {
      inFlight.current = false
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void runSearch(draft, repoInput)
  }

  function tryExample() {
    if (loading) return
    const example = repository?.example ?? defaultExample
    if (!savedDraft && (!pilotSelected || ((draft.title || draft.body) &&
        (draft.title !== example.title || draft.body !== example.body)))) {
      setSavedDraft({ draft, repository: repoInput })
    }
    setRepoInput(exampleRepository)
    setDraft(example)
    void runSearch(example, exampleRepository)
  }

  function restoreDraft() {
    if (!savedDraft) return
    setDraft(savedDraft.draft)
    setRepoInput(savedDraft.repository)
    setSavedDraft(null)
    setErrors({})
    setDetailsOpen(true)
    setState({ status: 'idle' })
    titleRef.current?.focus()
  }

  const displayedRepo = state.status === 'results' ? state.repository : pilotSelected ? exampleRepository : null
  return (
    <Container maxWidth={false} sx={{ maxWidth: 1216, px: { xs: 2.5, sm: 4 } }}>
      <Stack component="header" direction="row" justifyContent="space-between" alignItems="center"
        gap={2} sx={{ minHeight: 68, borderBottom: 1, borderColor: 'divider' }}>
        <Typography component="span" variant="h3">Issue Search</Typography>
        {displayedRepo && <Link href={`https://github.com/${displayedRepo}`} target="_blank" rel="noreferrer"
          aria-label={`Open ${displayedRepo} on GitHub in a new tab`}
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
                <TextField id="repository" label="Public GitHub repository" value={repoInput}
                  onChange={(event) => {
                    setRepoInput(event.target.value)
                    setErrors((current) => ({ ...current, repository: undefined }))
                    setState({ status: 'idle' })
                  }}
                  placeholder="owner/repo or GitHub URL" inputRef={repositoryRef}
                  disabled={loading} required fullWidth size="small" error={Boolean(errors.repository)}
                  helperText={errors.repository ?? 'Enter owner/repo or paste a GitHub repository URL.'}
                  slotProps={{ htmlInput: { maxLength: 300, autoCapitalize: 'none', spellCheck: false } }}
                  sx={{ '& input': { fontFamily: mono } }} />
                {pilotSelected && repository?.status === 'ready' &&
                  <Typography variant="body2" color="text.secondary" sx={{ mt: 0.75 }}>
                    {issueCount.format(repository.issue_count)} indexed VS Code issues
                    {repository.last_sync_at && (
                      <Box component="span" sx={{ display: 'block' }}>
                        Index updated <time dateTime={repository.last_sync_at}>
                          {indexDate.format(new Date(repository.last_sync_at))}
                        </time>
                      </Box>
                    )}
                  </Typography>}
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
              <Typography variant="body2" color="text.secondary">
                Live searches send keywords from your title to GitHub.
              </Typography>
              <Button variant="contained" type="submit" fullWidth disabled={loading}
                sx={{ minHeight: 48 }}>
                {loading ? 'Searching…' : 'Search issues'}
              </Button>
              {savedDraft ? (
                <Button type="button" disabled={loading} onClick={restoreDraft}
                  sx={{ alignSelf: 'flex-start', px: 0, my: -1 }}>
                  Restore my draft
                </Button>
              ) : (
                <Button type="button" disabled={loading} onClick={tryExample}
                  sx={{ alignSelf: 'flex-start', px: 0, my: -1, textDecoration: 'underline',
                    textUnderlineOffset: '3px' }}>
                  Try a VS Code example
                </Button>
              )}
            </Stack>
          </Paper>

          <SearchResults state={state} headingRef={resultsRef}
            onRetry={() => { if (state.status === 'error') void runSearch(draft, repoInput) }}
            onCompare={setComparison} />
        </Box>
      </Box>
      {comparison && <IssueComparison selection={comparison} onClose={() => setComparison(null)} />}
    </Container>
  )
}
