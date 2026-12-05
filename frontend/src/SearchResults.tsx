import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Chip from '@mui/material/Chip'
import Link from '@mui/material/Link'
import Paper from '@mui/material/Paper'
import Skeleton from '@mui/material/Skeleton'
import Stack from '@mui/material/Stack'
import SvgIcon from '@mui/material/SvgIcon'
import Typography from '@mui/material/Typography'
import { useRef, useState } from 'react'
import type { Ref } from 'react'
import { saveFeedback } from './search'
import type { Comparison, Issue, SearchState } from './search'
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

function IssueRow({ issue, requestId, onCompare }: { issue: Issue; requestId?: string; onCompare: () => void }) {
  const open = issue.state === 'open'
  return (
    <Box component="li" sx={{ listStyle: 'none', p: { xs: 2, sm: 2.5 }, minWidth: 0,
      '& + &': { borderTop: 1, borderColor: 'divider' } }}>
      <Stack direction="row" justifyContent="space-between" alignItems="center" gap={2} mb={0.75}>
        <Typography color="text.secondary" sx={{ fontFamily: mono, fontSize: '0.8125rem' }}>
          #{issue.issue_number}
        </Typography>
        <Chip label={open ? 'Open' : 'Closed'} size="small" sx={{
          bgcolor: open ? '#E6F3EC' : '#EEE8FB', color: open ? '#215A42' : '#573779', fontWeight: 700,
        }} />
      </Stack>
      <Typography component="h3" variant="h3" sx={{ overflowWrap: 'anywhere' }}>{issue.title}</Typography>
      {issue.excerpt !== issue.title && (
        <Box component="blockquote" sx={{ m: 0, mt: 1.25, bgcolor: palette.inset,
          px: 1.5, py: 1.1, borderRadius: '6px', overflowWrap: 'anywhere' }}>
          <Typography component="p" sx={{ fontFamily: mono, fontSize: '0.8125rem', lineHeight: 1.55 }}>
            {issue.excerpt}
          </Typography>
        </Box>
      )}
      <Stack direction="row" alignItems="center" flexWrap="wrap" columnGap={2}>
        <Button onClick={onCompare} aria-label={'Compare with my draft: issue #' + issue.issue_number}
          sx={{ px: 0 }}>
          Compare with my draft
        </Button>
        <Link href={issue.url} target="_blank" rel="noreferrer"
          sx={{ display: 'inline-flex', alignItems: 'center', minHeight: 44,
            fontSize: '0.875rem', fontWeight: 700, textUnderlineOffset: '3px' }}
          aria-label={'View issue #' + issue.issue_number + ' on GitHub in a new tab'}>
          View on GitHub <ExternalArrow />
        </Link>
      </Stack>
      {requestId && <IssueFeedback requestId={requestId} issueNumber={issue.issue_number} />}
    </Box>
  )
}

const resultCount = (count: number) => `${count} related ${count === 1 ? 'issue' : 'issues'}`

export function SearchResults({ state, headingRef, onRetry, onCompare }: {
  state: SearchState
  headingRef: Ref<HTMLHeadingElement>
  onRetry: () => void
  onCompare: (selection: Comparison) => void
}) {
  const hasResults = state.status === 'results' && state.issues.length > 0
  let label = 'Related issues'
  if (state.status === 'results') {
    label = hasResults ? resultCount(state.issues.length)
      : state.incomplete ? 'Search returned incomplete results' : 'No related issues found'
  } else if (state.status === 'error') {
    label = state.reason === 'rate_limited' ? 'Too many searches'
      : state.reason === 'repository' ? 'Check the repository'
        : state.reason === 'draft' ? 'Check the draft' : 'Search is temporarily unavailable'
  }

  return (
    <Box component="section" aria-labelledby="result-heading" sx={{ minWidth: 0 }}>
      <Typography variant="h2" component="h2" id="result-heading" ref={headingRef}
        tabIndex={-1} sx={{ mb: 1, scrollMarginTop: 16 }}>
        {label}
      </Typography>
      {state.status === 'results' && state.fallback && (
        <Alert severity="warning" sx={{ mt: 2, mb: 2 }}>
          Keyword-only search is available while search by meaning is offline.
        </Alert>
      )}
      {state.status === 'results' && state.incomplete && (
        <Alert severity="warning" sx={{ mt: 2, mb: 2 }}>
          GitHub could not complete this search. Try again for more complete results.
        </Alert>
      )}
      {state.status === 'loading' && (
        <Box>
          <Typography role="status" color="text.secondary" sx={{ mb: 2 }}>Searching issues…</Typography>
          <Paper variant="outlined" aria-hidden="true">
            {[1, 2, 3].map((row) => (
              <Box key={row} p={2.5} sx={{ '& + &': { borderTop: 1, borderColor: 'divider' } }}>
                <Skeleton animation={false} width="20%" />
                <Skeleton animation={false} width="76%" height={30} />
                <Skeleton animation={false} width="58%" />
              </Box>
            ))}
          </Paper>
        </Box>
      )}
      {state.status === 'idle' && (
        <Paper variant="outlined" sx={{ p: { xs: 2.5, sm: 3 }, mt: 2 }}>
          <Typography color="text.secondary">
            Enter a repository and a draft title to find related open and closed issues.
          </Typography>
        </Paper>
      )}
      {state.status === 'error' && (
        <Paper variant="outlined" sx={{ p: { xs: 2.5, sm: 3 }, mt: 2, bgcolor: '#FFF5F1', borderColor: '#E6BBB3' }}>
          <Typography color="text.secondary" sx={{ mb: 1.5 }}>
            {state.message}
          </Typography>
          {(state.reason === 'rate_limited' || state.reason === 'unavailable') &&
            <Button onClick={onRetry} variant="outlined">Retry</Button>}
        </Paper>
      )}
      {state.status === 'results' && (hasResults ? (
        <>
          <Typography color="text.secondary" variant="body2" sx={{ mb: 2 }}>
            {state.source === 'github' ? 'Live GitHub results' : 'Indexed issues'} from {state.repository}.
          </Typography>
          <Paper variant="outlined" component="ol" sx={{ m: 0, p: 0 }}>
            {state.issues.map((issue) => <IssueRow key={`${state.requestId}/${issue.issue_number}`}
              issue={issue} requestId={state.source === 'index' ? state.requestId : undefined}
              onCompare={() => onCompare({ issue, draft: state.draft, indexVersion: state.indexVersion })} />)}
          </Paper>
          <Typography color="text.secondary" variant="body2" sx={{ mt: 2.5 }}>
            Compare the reports to check whether they describe the same bug.
          </Typography>
        </>
      ) : (
        <Paper variant="outlined" sx={{ p: { xs: 2.5, sm: 3 }, mt: 2 }}>
          <Typography color="text.secondary">
            Add an error message or the name of the affected feature to the title, then search again.
          </Typography>
        </Paper>
      ))}
    </Box>
  )
}
