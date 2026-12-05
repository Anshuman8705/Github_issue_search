import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import InputAdornment from '@mui/material/InputAdornment'
import Paper from '@mui/material/Paper'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { AppHeader, UiIcon } from './AppHeader'
import { IssueComparison } from './IssueComparison'
import { SearchResults } from './SearchResults'
import { getRepository, SearchRequestError, searchIssues } from './search'
import type { Comparison, Draft, Repository, SearchState } from './search'
import { mono, palette } from './theme'

type FieldErrors = Partial<Record<keyof Draft | 'repository', string>>
const exampleRepository = 'microsoft/vscode'
const defaultExample = { title: 'Export Chat as Zip fails from a remote session', body: '' }
const indexDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const issueCount = new Intl.NumberFormat()

export default function App() {
  const [draft, setDraft] = useState<Draft>({ title: '', body: '' })
  const [repoInput, setRepoInput] = useState('')
  const [savedDraft, setSavedDraft] = useState<{ draft: Draft; repository: string } | null>(null)
  const [state, setState] = useState<SearchState>({ status: 'idle' })
  const [comparison, setComparison] = useState<Comparison | null>(null)
  const [errors, setErrors] = useState<FieldErrors>({})
  const [repository, setRepository] = useState<Repository | null>(null)
  const titleRef = useRef<HTMLInputElement>(null)
  const repositoryRef = useRef<HTMLInputElement>(null)
  const detailsRef = useRef<HTMLTextAreaElement>(null)
  const resultsRef = useRef<HTMLHeadingElement>(null)
  const inFlight = useRef(false)
  const focusComposer = useRef(false)
  const pilotSelected = repoInput.trim().toLowerCase() === exampleRepository

  useEffect(() => {
    const controller = new AbortController()
    let timer: number | undefined
    async function updateRepository() {
      try {
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(12000)])
        const data = await getRepository(signal)
        if (!controller.signal.aborted) setRepository(data)
      } catch {
        // The built-in example and live GitHub search work without index metadata.
      } finally {
        if (!controller.signal.aborted) timer = window.setTimeout(updateRepository, 60000)
      }
    }
    void updateRepository()
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [])

  useEffect(() => {
    if (state.status !== 'idle') resultsRef.current?.focus()
    else if (focusComposer.current) {
      focusComposer.current = false
      repositoryRef.current?.focus()
    }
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
    const example = repository?.example ?? defaultExample
    const hasDifferentDraft = (draft.title || draft.body) &&
      (draft.title !== example.title || draft.body !== example.body)
    if (!savedDraft && ((repoInput.trim() && !pilotSelected) || hasDifferentDraft)) {
      setSavedDraft({ draft, repository: repoInput })
    }
    setRepoInput(exampleRepository)
    setDraft(example)
    void runSearch(example, exampleRepository)
  }

  function editDraft() {
    focusComposer.current = true
    setErrors({})
    setState({ status: 'idle' })
  }

  function restoreDraft() {
    if (!savedDraft) return
    setDraft(savedDraft.draft)
    setRepoInput(savedDraft.repository)
    setSavedDraft(null)
    editDraft()
  }

  return (
    <>
      <AppHeader />
      <Box component="main" sx={{ width: '100%', maxWidth: 768, mx: 'auto',
        px: { xs: 2, sm: 3 }, pt: { xs: 3, sm: 4 }, pb: 7 }}>
        {state.status === 'idle' ? (
          <Stack spacing={3}>
            <Box>
              <Typography component="h1" variant="h1" sx={{ fontSize: { xs: '1.75rem', sm: '2.25rem' },
                textWrap: 'balance', mb: 1 }}>
                Check for duplicate GitHub issues<Box component="span" sx={{ display: { xs: 'none', sm: 'inline' } }}> before you file</Box>
              </Typography>
              <Typography color="text.secondary">
                Enter any public repository and your draft bug report to find similar open or closed issues.
              </Typography>
            </Box>
            <Paper variant="outlined" component="form" onSubmit={submit} noValidate
              aria-label="Search public repository issues" sx={{ p: { xs: 2, sm: 3 } }}>
              <Stack spacing={{ xs: 2.5, sm: 3 }}>
                <Box sx={{ p: { xs: 1.5, sm: 2 }, bgcolor: palette.inset, border: 1,
                  borderColor: 'divider', borderRadius: '8px' }}>
                  <Typography component="label" htmlFor="repository" variant="body2" sx={{ display: 'block', fontWeight: 700, mb: 0.75 }}>
                    Public GitHub repository <Box component="span" aria-hidden="true" color="error.main">*</Box>
                  </Typography>
                  <TextField id="repository" value={repoInput} required fullWidth size="small"
                    onChange={(event) => {
                      setRepoInput(event.target.value)
                      setErrors((current) => ({ ...current, repository: undefined }))
                    }}
                    placeholder="owner/repo or GitHub URL" inputRef={repositoryRef}
                    error={Boolean(errors.repository)}
                    helperText={errors.repository ?? 'Paste a repository URL or enter owner/repo, such as pallets/flask.'}
                    slotProps={{
                      htmlInput: { maxLength: 300, autoCapitalize: 'none', spellCheck: false },
                      input: { startAdornment: <InputAdornment position="start">
                        <Box component="span" sx={{ color: 'primary.main', display: 'flex' }}><UiIcon name="folder" /></Box>
                      </InputAdornment> },
                    }}
                    sx={{ '& input': { fontFamily: mono, fontSize: { xs: '1rem', sm: '0.875rem' } },
                      '& .MuiFormHelperText-root': { mx: 0 } }} />
                  {pilotSelected && repository?.status === 'ready' &&
                    <Typography variant="body2" color="text.secondary" sx={{ mt: 0.75 }}>
                      {issueCount.format(repository.issue_count)} indexed VS Code issues
                      {repository.last_sync_at && <> · Updated <time dateTime={repository.last_sync_at}>
                        {indexDate.format(new Date(repository.last_sync_at))}
                      </time></>}
                    </Typography>}
                </Box>
                <Box>
                  <Typography component="label" htmlFor="issue-title" variant="body2" sx={{ display: 'block', fontWeight: 700, mb: 0.75 }}>
                    Issue title <Box component="span" aria-hidden="true" color="error.main">*</Box>
                  </Typography>
                  <TextField id="issue-title" placeholder="Summarize the bug in one clear sentence"
                    value={draft.title} onChange={(event) => update('title', event.target.value)}
                    error={Boolean(errors.title)} helperText={errors.title ?? 'Include a feature name, config key, or error message.'}
                    inputRef={titleRef} required fullWidth size="small" sx={{ '& .MuiFormHelperText-root': { mx: 0 } }} />
                </Box>
                <Box>
                  <Typography component="label" htmlFor="issue-description" variant="body2" sx={{ display: 'block', fontWeight: 700, mb: 0.75 }}>
                    Description <Box component="span" color="text.secondary" sx={{ fontWeight: 400 }}>(optional)</Box>
                  </Typography>
                  <TextField id="issue-description" placeholder="Steps to reproduce, expected behavior, or relevant config keys"
                    value={draft.body} onChange={(event) => update('body', event.target.value)}
                    inputRef={detailsRef} error={Boolean(errors.body)}
                    helperText={errors.body ?? 'Used to show relevant excerpts and highlight shared wording in the comparison.'}
                    fullWidth multiline minRows={4} maxRows={10}
                    sx={{ '& .MuiFormHelperText-root': { mx: 0 } }} />
                </Box>
                <Box sx={{ borderTop: 1, borderColor: 'divider', pt: 2 }}>
                  <Stack direction={{ xs: 'column', sm: 'row' }} gap={1.25} sx={{ mb: 1.5 }}>
                    <Button variant="contained" type="submit" startIcon={<UiIcon name="search" />}>Search issues</Button>
                    <Button variant="outlined" type="button" onClick={savedDraft ? restoreDraft : tryExample}
                      startIcon={savedDraft ? <UiIcon name="back" /> : <UiIcon name="example" />}>
                      {savedDraft ? 'Restore my draft' : 'Try a VS Code example'}
                    </Button>
                  </Stack>
                  <Stack direction="row" alignItems="flex-start" gap={0.75}>
                    <Box component="span" sx={{ color: 'primary.main', display: 'flex' }}><UiIcon name="info" /></Box>
                    <Typography variant="body2" color="text.secondary">
                      Live searches send keywords from your issue title to GitHub.
                    </Typography>
                  </Stack>
                </Box>
              </Stack>
            </Paper>
          </Stack>
        ) : (
          <SearchResults state={state} headingRef={resultsRef} repository={repoInput.trim()}
            draft={draft} onEdit={editDraft} onRestore={savedDraft ? restoreDraft : undefined}
            onRetry={() => void runSearch(draft, repoInput)} onCompare={setComparison} />
        )}
      </Box>
      {comparison && state.status === 'results' &&
        <IssueComparison selection={comparison} repository={state.repository} onClose={() => setComparison(null)} />}
    </>
  )
}
