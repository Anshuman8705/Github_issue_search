import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Dialog from '@mui/material/Dialog'
import DialogActions from '@mui/material/DialogActions'
import DialogContent from '@mui/material/DialogContent'
import DialogTitle from '@mui/material/DialogTitle'
import Paper from '@mui/material/Paper'
import Skeleton from '@mui/material/Skeleton'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import useMediaQuery from '@mui/material/useMediaQuery'
import { useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { evidencePattern, sharedEvidence } from './evidence'
import { getIssueDetails, IssueDetailsError } from './search'
import type { Comparison, IssueDetails } from './search'
import { palette, theme } from './theme'

type DetailState =
  | { status: 'loading' }
  | { status: 'ready'; issue: IssueDetails }
  | { status: 'error'; statusCode: number }

const markStyle = {
  '& mark': { color: 'inherit', bgcolor: '#FFDACC', borderRadius: '3px' },
}

function highlight(text: string, pattern: RegExp | null): ReactNode {
  if (!pattern) return text
  const pieces: ReactNode[] = []
  let cursor = 0
  for (const match of text.matchAll(pattern)) {
    const start = match.index ?? 0
    pieces.push(text.slice(cursor, start), <mark key={start}>{match[0]}</mark>)
    cursor = start + match[0].length
  }
  return [...pieces, text.slice(cursor)]
}

function Report({ id, label, title, body, pattern }: {
  id: string; label: string; title: string; body: string; pattern: RegExp | null
}) {
  return (
    <Paper variant="outlined" sx={{ minWidth: 0, overflow: 'hidden' }}>
      <Typography component="h3" id={id} variant="body2"
        sx={{ px: 2, py: 1.4, fontWeight: 750, bgcolor: palette.inset }}>
        {label}
      </Typography>
      <Box role="region" aria-labelledby={id} tabIndex={0}
        sx={{ px: 2, py: 1.75, maxHeight: { xs: '36dvh', md: '46dvh' },
          overflow: 'auto', overflowWrap: 'anywhere', outlineOffset: '-3px', ...markStyle }}>
        <Typography component="p" variant="h3" sx={{ mb: 1.25, whiteSpace: 'pre-wrap' }}>
          {highlight(title, pattern)}
        </Typography>
        <Typography color={body ? 'text.primary' : 'text.secondary'} sx={{ whiteSpace: 'pre-wrap' }}>
          {body ? highlight(body, pattern) : 'No description provided.'}
        </Typography>
      </Box>
    </Paper>
  )
}

export function IssueComparison({ selection, onClose }: { selection: Comparison; onClose: () => void }) {
  const { draft, issue, indexVersion } = selection
  const mobile = useMediaQuery(theme.breakpoints.down('sm'))
  const [attempt, setAttempt] = useState(0)
  const [detail, setDetail] = useState<DetailState>(() => indexVersion === null
    ? { status: 'ready', issue: { ...issue, body: (issue.body ?? '').replace(/<!--[\s\S]*?-->/g, '').trim() } }
    : { status: 'loading' })

  useEffect(() => {
    if (indexVersion === null) return
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(12000)])
    void getIssueDetails(issue.issue_number, indexVersion, signal).then(
      (original) => {
        if (!controller.signal.aborted) {
          const body = original.body.replace(/<!--[\s\S]*?-->/g, '').trim()
          setDetail({ status: 'ready', issue: { ...original, body } })
        }
      },
      (error: unknown) => {
        if (!controller.signal.aborted) {
          setDetail({ status: 'error', statusCode: error instanceof IssueDetailsError ? error.status : 0 })
        }
      },
    )
    return () => controller.abort()
  }, [issue.issue_number, indexVersion, attempt])

  const pattern = useMemo(() => detail.status === 'ready'
    ? evidencePattern(sharedEvidence(draft.title + '\n' + draft.body, detail.issue.title + '\n' + detail.issue.body))
    : null, [detail, draft])

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="lg" fullScreen={mobile}
      aria-labelledby="comparison-heading" aria-describedby="comparison-guidance">
      <DialogTitle id="comparison-heading" component="h2" variant="h2" sx={{ pt: 3, pb: 0.75 }}>
        Compare with my draft
      </DialogTitle>
      <DialogContent dividers>
        <Typography id="comparison-guidance" color="text.secondary" sx={{ mb: 2, ...markStyle }}>
          {pattern ? <>Look for <mark>shared wording</mark> in both reports to help you verify the match.</>
            : detail.status === 'ready' ? 'No shared phrases found. Compare the symptoms and steps for yourself.'
            : 'Check whether the reports describe the same symptoms and steps.'}
        </Typography>
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))' },
          alignItems: 'start', gap: 2 }}>
          <Report id="comparison-draft" label="Your submitted draft" title={draft.title} body={draft.body}
            pattern={pattern} />
          {detail.status === 'ready' && (
            <Report id="comparison-original" label={'GitHub issue #' + issue.issue_number}
              title={detail.issue.title} body={detail.issue.body} pattern={pattern} />
          )}
          {detail.status === 'loading' && (
            <Paper variant="outlined" sx={{ p: 2 }}>
              <Typography role="status" color="text.secondary">Loading the original report…</Typography>
              <Skeleton animation={false} width="78%" aria-hidden="true" />
              <Skeleton animation={false} width="60%" aria-hidden="true" />
            </Paper>
          )}
          {detail.status === 'error' && (
            <Alert severity="warning">
              {detail.statusCode === 409 ? 'This search used an older index. Close this view and search again to compare.'
                : detail.statusCode === 404 ? 'This issue is unavailable in the selected index. You can open it on GitHub.'
                : (
                  <Stack alignItems="flex-start">
                    The original report could not be loaded.
                    <Button type="button" onClick={() => {
                      setDetail({ status: 'loading' })
                      setAttempt((current) => current + 1)
                    }}>Retry</Button>
                  </Stack>
                )}
            </Alert>
          )}
        </Box>
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 1.5, flexWrap: 'wrap', gap: 1 }}>
        <Button href={issue.url} target="_blank" rel="noreferrer"
          aria-label={'View issue #' + issue.issue_number + ' on GitHub in a new tab'}>
          View on GitHub
        </Button>
        <Button onClick={onClose} variant="contained" autoFocus>Close comparison</Button>
      </DialogActions>
    </Dialog>
  )
}
