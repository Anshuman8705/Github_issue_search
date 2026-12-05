import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Paper from '@mui/material/Paper'
import Skeleton from '@mui/material/Skeleton'
import Stack from '@mui/material/Stack'
import SvgIcon from '@mui/material/SvgIcon'
import Typography from '@mui/material/Typography'
import { useRef, useState } from 'react'
import type { Ref } from 'react'
import { UiIcon } from './AppHeader'
import { saveFeedback } from './search'
import type { Comparison, Draft, Issue, SearchState } from './search'
import { mono, palette } from './theme'

export function ExternalArrow() {
  return (
    <SvgIcon fontSize="inherit" aria-hidden="true" sx={{ ml: 0.5 }}>
      <path d="M14 4h6v6m0-6-9 9M10 5H5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-5"
        fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </SvgIcon>
  )
}

const verdicts = [
  { label: 'Duplicate', duplicate: true },
  { label: 'Not a duplicate', duplicate: false },
] as const

function IssueFeedback({ requestId, issueNumber }: { requestId: string; issueNumber: number }) {
  const [selection, setSelection] = useState<boolean | null>(null)
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error' | 'expired'>('idle')
  const saving = useRef(false)
  const disabled = status === 'saving' || status === 'expired'

  async function mark(duplicate: boolean) {
    if (saving.current || status === 'expired' || (selection === duplicate && status === 'saved')) return
    saving.current = true
    setStatus('saving')
    try {
      const result = await saveFeedback(requestId, issueNumber, duplicate)
      if (result === 'saved') setSelection(duplicate)
      setStatus(result)
    } catch {
      setStatus('error')
    } finally {
      saving.current = false
    }
  }

  const message = {
    idle: '', saving: 'Saving feedback…', saved: 'Feedback saved',
    error: 'Couldn’t save feedback. Select a choice to retry.',
    expired: 'Run a new search to rate this result.',
  }[status]

  return (
    <Box sx={{ mt: 0.5, pt: 1.25, borderTop: 1, borderColor: 'divider' }}>
      <Typography variant="body2" sx={{ fontWeight: 700, mb: 0.75 }}>Same issue as your draft?</Typography>
      <Stack role="group" aria-label={'Duplicate feedback for issue #' + issueNumber}
        direction="row" alignItems="center" flexWrap="wrap" gap={1}>
        {verdicts.map(({ label, duplicate }) => (
          <Button key={label} type="button" size="small" onClick={() => void mark(duplicate)}
            aria-pressed={selection === duplicate} aria-disabled={disabled}
            variant={selection === duplicate ? 'contained' : 'outlined'}
            sx={{ px: 1.25, '&[aria-disabled="true"]': { opacity: 0.75, cursor: 'default' } }}>
            {label}
          </Button>
        ))}
        <Typography variant="body2" role="status" aria-atomic="true"
          color={status === 'error' || status === 'expired' ? 'error' : 'text.secondary'}>
          {message}
        </Typography>
      </Stack>
    </Box>
  )
}

export function IssueStatus({ state }: { state: Issue['state'] }) {
  const open = state === 'open'
  return <Box component="span" sx={{ borderRadius: 99, px: 1, py: 0.25, fontWeight: 700,
    fontSize: '0.8125rem', bgcolor: open ? '#DDF4FF' : palette.neutral,
    color: open ? 'primary.main' : 'text.primary' }}>{open ? 'Open' : 'Closed'}</Box>
}

function IssueRow({ issue, repository, requestId, onCompare }: {
  issue: Issue; repository: string; requestId?: string; onCompare: () => void
}) {
  return (
    <Paper component="li" variant="outlined" sx={{ listStyle: 'none', p: 2, minWidth: 0 }}>
      <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1} mb={1}>
        <Stack direction="row" alignItems="center" gap={1}>
          <Typography color="text.secondary" sx={{ fontFamily: mono, fontSize: '0.875rem' }}>
            #{issue.issue_number}
          </Typography>
          <IssueStatus state={issue.state} />
        </Stack>
        <Typography variant="body2" color="text.secondary" sx={{ fontFamily: mono, overflowWrap: 'anywhere' }}>
          {repository}
        </Typography>
      </Stack>
      <Typography component="h2" variant="h3" sx={{ overflowWrap: 'anywhere' }}>{issue.title}</Typography>
      {issue.excerpt !== issue.title && (
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.75, overflowWrap: 'anywhere' }}>
          {issue.excerpt}
        </Typography>
      )}
      <Stack direction={{ xs: 'column', sm: 'row' }} flexWrap="wrap" gap={1} sx={{ mt: 1.5, mb: 0.5 }}>
        <Button onClick={onCompare} aria-label={'Compare with my draft: issue #' + issue.issue_number}
          variant="contained">
          Compare with my draft
        </Button>
        <Button variant="outlined" href={issue.url} target="_blank" rel="noreferrer" endIcon={<ExternalArrow />}
          aria-label={'View issue #' + issue.issue_number + ' on GitHub in a new tab'}>
          View on GitHub
        </Button>
      </Stack>
      {requestId && <IssueFeedback requestId={requestId} issueNumber={issue.issue_number} />}
    </Paper>
  )
}

const resultCount = (count: number) => `${count} related ${count === 1 ? 'issue' : 'issues'}`

export function SearchResults({ state, headingRef, repository, draft, onEdit, onRestore, onRetry, onCompare }: {
  state: SearchState
  headingRef: Ref<HTMLHeadingElement>
  repository: string
  draft: Draft
  onEdit: () => void
  onRestore?: () => void
  onRetry: () => void
  onCompare: (selection: Comparison) => void
}) {
  const hasResults = state.status === 'results' && state.issues.length > 0
  let label = 'Searching GitHub issues'
  if (state.status === 'results') {
    label = hasResults ? resultCount(state.issues.length)
      : state.incomplete ? 'Search returned incomplete results' : 'No related issues found'
  } else if (state.status === 'error') {
    label = state.reason === 'rate_limited' ? 'Too many searches'
      : state.reason === 'repository' ? 'Check the repository'
        : state.reason === 'draft' ? 'Check the draft' : 'Search is temporarily unavailable'
  }

  const repo = state.status === 'results' ? state.repository : repository
  return (
    <Stack spacing={2.5} component="section" aria-labelledby="result-heading" sx={{ minWidth: 0 }}>
      <Box>
        <Button type="button" onClick={onEdit} disabled={state.status === 'loading'}
          startIcon={<UiIcon name="back" />} sx={{ px: 0, mb: 0.5 }}>
          Edit search &amp; draft
        </Button>
        <Typography component="h1" variant="h2" id="result-heading" ref={headingRef}
          tabIndex={-1} sx={{ textWrap: 'balance', overflowWrap: 'anywhere', scrollMarginTop: 16 }}>
          {hasResults ? <>Possible matches in <Box component="span"
            sx={{ color: 'primary.main', fontFamily: mono, fontSize: '0.78em' }}>{repo}</Box></> : label}
        </Typography>
      </Box>
      <Paper component="section" aria-label="Your current draft" variant="outlined"
        sx={{ p: 2, bgcolor: palette.inset }}>
        <Stack direction="row" flexWrap="wrap" alignItems="center" justifyContent="space-between" gap={1}>
          <Box sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
            <Typography variant="body2" color="text.secondary">Your draft title</Typography>
            <Typography sx={{ fontWeight: 700 }}>{draft.title.trim()}</Typography>
          </Box>
          <Button variant="outlined" onClick={onRestore ?? onEdit} disabled={state.status === 'loading'}>
            {onRestore ? 'Restore my draft' : 'Edit draft'}
          </Button>
        </Stack>
      </Paper>
      {state.status === 'results' && state.fallback && (
        <Alert severity="warning">
          Keyword-only search is available while search by meaning is offline.
        </Alert>
      )}
      {state.status === 'results' && state.incomplete && (
        <Alert severity="warning" sx={{ bgcolor: palette.highlight, color: palette.highlightInk }}>
          GitHub could not complete this search. Try again for more complete results.
        </Alert>
      )}
      {state.status === 'loading' && (
        <Box>
          <Typography role="status" color="text.secondary" sx={{ mb: 2 }}>Searching issues…</Typography>
          <Stack gap={1.5} aria-hidden="true">
            {[1, 2, 3].map((row) => (
              <Paper variant="outlined" key={row} sx={{ p: 2 }}>
                <Skeleton animation={false} width="20%" />
                <Skeleton animation={false} width="76%" height={30} />
                <Skeleton animation={false} width="58%" />
              </Paper>
            ))}
          </Stack>
        </Box>
      )}
      {state.status === 'error' && (
        <Alert severity="error" sx={{ bgcolor: palette.errorInset, color: palette.errorInk }}>
          <Typography variant="body2">{state.message} Your draft is still here.</Typography>
          <Button onClick={state.reason === 'rate_limited' || state.reason === 'unavailable' ? onRetry : onEdit}
            variant="outlined" sx={{ mt: 1 }}>
            {state.reason === 'rate_limited' || state.reason === 'unavailable' ? 'Retry search' : 'Edit search'}
          </Button>
        </Alert>
      )}
      {state.status === 'results' && (hasResults ? (
        <>
          <Typography color="text.secondary" variant="body2">
            {resultCount(state.issues.length)} · {state.source === 'github' ? 'Live GitHub results' : 'Indexed issues'}
          </Typography>
          <Stack component="ol" spacing={1.5} sx={{ m: 0, p: 0 }}>
            {state.issues.map((issue) => <IssueRow key={`${state.requestId}/${issue.issue_number}`}
              issue={issue} repository={repo} requestId={state.source === 'index' ? state.requestId : undefined}
              onCompare={() => onCompare({ issue, draft: state.draft, indexVersion: state.indexVersion })} />)}
          </Stack>
          <Typography color="text.secondary" variant="body2">
            Compare the reports to check whether they describe the same bug.
          </Typography>
        </>
      ) : (
        <Paper variant="outlined" sx={{ p: 2 }}>
          <Typography color="text.secondary">
            Add an error message or the name of the affected feature to the title, then search again.
          </Typography>
          <Button onClick={onEdit} variant="outlined" sx={{ mt: 1 }}>Edit search</Button>
        </Paper>
      ))}
    </Stack>
  )
}
