import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Dialog from '@mui/material/Dialog'
import Paper from '@mui/material/Paper'
import Skeleton from '@mui/material/Skeleton'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { AppHeader, UiIcon } from './AppHeader'
import { evidencePattern, sharedEvidence } from './evidence'
import { ExternalArrow, IssueStatus } from './SearchResults'
import { getIssueDetails, IssueDetailsError } from './search'
import type { Comparison, Issue, IssueDetails } from './search'
import { mono, palette } from './theme'

type DetailState =
  | { status: 'loading' }
  | { status: 'ready'; issue: IssueDetails }
  | { status: 'error'; statusCode: number }

const markStyle = {
  '& mark': { color: palette.highlightInk, bgcolor: palette.highlight, borderRadius: '3px' },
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

function Report({ id, label, title, body, pattern, issueState }: {
  id: string; label: string; title: string; body: string; pattern: RegExp | null; issueState?: Issue['state']
}) {
  return (
    <Paper component="article" variant="outlined" aria-labelledby={id}
      sx={{ minWidth: 0, p: { xs: 2, sm: 3 }, overflowWrap: 'anywhere', ...markStyle }}>
      <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1}
        sx={{ pb: 1.25, mb: 1.5, borderBottom: 1, borderColor: 'divider' }}>
        <Typography component="h2" id={id} variant="body2"
          sx={{ fontWeight: 700, color: 'text.secondary' }}>
          {label}
        </Typography>
        {issueState && <IssueStatus state={issueState} />}
      </Stack>
      <Box>
        <Typography component="h3" variant="h3" sx={{ mb: 1.25, whiteSpace: 'pre-wrap' }}>
          {highlight(title, pattern)}
        </Typography>
        <Typography color={body ? 'text.primary' : 'text.secondary'} sx={{ whiteSpace: 'pre-wrap' }}>
          {body ? highlight(body, pattern) : 'No description provided.'}
        </Typography>
      </Box>
    </Paper>
  )
}

export function IssueComparison({ selection, repository, onClose }: {
  selection: Comparison; repository: string; onClose: () => void
}) {
  const { draft, issue, indexVersion } = selection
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

  const evidence = useMemo(() => detail.status === 'ready'
    ? sharedEvidence(draft.title + '\n' + draft.body, detail.issue.title + '\n' + detail.issue.body)
    : [], [detail, draft])
  const pattern = useMemo(() => evidencePattern(evidence), [evidence])

  return (
    <Dialog open onClose={onClose} fullScreen scroll="body"
      aria-labelledby="comparison-heading" aria-describedby="comparison-guidance"
      slotProps={{ paper: { sx: { bgcolor: 'background.default' } } }}>
      <AppHeader />
      <Stack component="main" spacing={2.5} sx={{ width: '100%', maxWidth: 1160, mx: 'auto',
        px: { xs: 2, sm: 3 }, pt: { xs: 3, sm: 4 }, pb: 7 }}>
        <Stack direction={{ xs: 'column', md: 'row' }} alignItems={{ xs: 'flex-start', md: 'flex-end' }}
          justifyContent="space-between" gap={1.5} sx={{ pb: 2, borderBottom: 1, borderColor: 'divider' }}>
          <Box sx={{ minWidth: 0 }}>
            <Button autoFocus onClick={onClose} startIcon={<UiIcon name="back" />} sx={{ px: 0, mb: 0.5 }}>
              Back to results
            </Button>
            <Typography id="comparison-heading" component="h1" variant="h2" sx={{ overflowWrap: 'anywhere' }}>
              Compare your draft with <Box component="span" sx={{ fontFamily: mono,
                color: 'primary.main', fontSize: '0.78em' }}>{repository}#{issue.issue_number}</Box>
            </Typography>
          </Box>
          <Button href={issue.url} target="_blank" rel="noreferrer" variant="contained"
            endIcon={<ExternalArrow />} sx={{ flexShrink: 0 }}
            aria-label={`View issue #${issue.issue_number} on GitHub in a new tab`}>
            Open #{issue.issue_number} on GitHub
          </Button>
        </Stack>
        <Paper component="section" variant="outlined" sx={{ p: 2, bgcolor: palette.inset, ...markStyle }}>
          <Stack direction="row" alignItems="center" flexWrap="wrap" gap={0.75}>
            <Typography id="comparison-guidance" variant="body2" color="text.secondary"
              sx={{ fontWeight: evidence.length ? 700 : 400 }}>
              {evidence.length ? 'Shared wording and identifiers'
                : detail.status === 'ready' ? 'No shared phrases found. Compare the symptoms and steps in both reports.'
                  : 'Check whether the reports describe the same symptoms and steps.'}
            </Typography>
            {evidence.map((term) => <Box key={term} component="mark"
              sx={{ px: 0.75, py: 0.375, fontSize: '0.8125rem', fontFamily: mono, overflowWrap: 'anywhere' }}>
              {term}
            </Box>)}
          </Stack>
        </Paper>
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))' },
          alignItems: 'start', gap: { xs: 2, md: 3 } }}>
          <Report id="comparison-draft" label="Your draft" title={draft.title} body={draft.body}
            pattern={pattern} />
          {detail.status === 'ready' && (
            <Report id="comparison-original" label={`GitHub issue #${issue.issue_number}`}
              title={detail.issue.title} body={detail.issue.body} pattern={pattern} issueState={issue.state} />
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
      </Stack>
    </Dialog>
  )
}
