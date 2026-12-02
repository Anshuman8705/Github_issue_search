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
import type { Ref } from 'react'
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

function IssueRow({ issue, onCompare }: { issue: Issue; onCompare: () => void }) {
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
    label = hasResults ? resultCount(state.issues.length) : 'No related issues found'
  } else if (state.status === 'error') {
    label = state.indexing ? 'The issue index is not ready yet' : 'Search is temporarily unavailable'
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
            Enter a draft title to see similar reports from VS Code.
          </Typography>
        </Paper>
      )}
      {state.status === 'error' && (
        <Paper variant="outlined" sx={{ p: { xs: 2.5, sm: 3 }, mt: 2, bgcolor: '#FFF5F1', borderColor: '#E6BBB3' }}>
          <Typography color="text.secondary" sx={{ mb: 1.5 }}>
            {state.indexing
              ? 'Your draft is still here. Try again once the repository has been indexed.'
              : 'Your draft is still here. Try the search again in a moment.'}
          </Typography>
          <Button onClick={onRetry} variant="outlined">Retry</Button>
        </Paper>
      )}
      {state.status === 'results' && (hasResults ? (
        <>
          <Typography color="text.secondary" variant="body2" sx={{ mb: 2 }}>Ordered by relevance.</Typography>
          <Paper variant="outlined" component="ol" sx={{ m: 0, p: 0 }}>
            {state.issues.map((issue) => <IssueRow key={issue.issue_number} issue={issue}
              onCompare={() => onCompare({ issue, draft: state.draft, indexVersion: state.indexVersion })} />)}
          </Paper>
          <Typography color="text.secondary" variant="body2" sx={{ mt: 2.5 }}>
            Compare the reports to check whether they describe the same bug.
          </Typography>
        </>
      ) : (
        <Paper variant="outlined" sx={{ p: { xs: 2.5, sm: 3 }, mt: 2 }}>
          <Typography color="text.secondary">
            Add an error message or the name of the affected feature, then search again.
          </Typography>
        </Paper>
      ))}
    </Box>
  )
}
