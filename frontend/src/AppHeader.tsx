import Box from '@mui/material/Box'
import Stack from '@mui/material/Stack'
import SvgIcon from '@mui/material/SvgIcon'
import Typography from '@mui/material/Typography'
import { palette, theme } from './theme'

const paths = {
  search: 'm21 21-4.4-4.4M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z',
  folder: 'M3 7V5h6l2 2h10v3H5l-2 9h16l3-9M3 7v12',
  info: 'M12 11v6m0-10h.01M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z',
  back: 'm11 19-7-7 7-7m-7 7h16',
  unlock: 'M8 11V7a4 4 0 0 1 7.7-1.5M5 11h14v10H5z',
  example: 'M12 2v5m0 10v5M2 12h5m10 0h5m-8.4-1.6L12 7l-1.6 3.4L7 12l3.4 1.6L12 17l1.6-3.4L17 12z',
} as const

export function UiIcon({ name }: { name: keyof typeof paths }) {
  return <SvgIcon sx={{ fontSize: 18, flexShrink: 0 }} aria-hidden="true">
    <path d={paths[name]} fill="none" stroke="currentColor" strokeWidth="1.75"
      strokeLinecap="round" strokeLinejoin="round" />
  </SvgIcon>
}

export function AppHeader() {
  return <Box component="header" sx={{ bgcolor: 'background.paper', borderBottom: 1, borderColor: 'divider' }}>
    <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1}
      sx={{ maxWidth: 1024, mx: 'auto', px: { xs: 2, sm: 3 }, minHeight: { xs: 60, sm: 65 } }}>
      <Stack direction="row" alignItems="center" gap={1}>
        <Box sx={{ display: 'grid', placeItems: 'center', width: 32, height: 32, borderRadius: '8px',
          bgcolor: 'primary.main', color: 'primary.contrastText' }}>
          <UiIcon name="search" />
        </Box>
        <Typography component="span" sx={{ fontFamily: theme.typography.h2.fontFamily,
          fontWeight: 700, fontSize: '1.375rem' }}>IssueCheck</Typography>
      </Stack>
      <Stack component="span" direction="row" alignItems="center" gap={0.5}
        sx={{ border: 1, borderColor: 'divider', borderRadius: 99, px: { xs: 1, sm: 1.5 }, py: 0.375,
          bgcolor: palette.inset, color: 'text.secondary', fontSize: '0.8125rem', fontWeight: 700 }}>
        <Box component="span" sx={{ color: 'primary.main', display: 'flex' }}><UiIcon name="unlock" /></Box>
        No sign-in required
      </Stack>
    </Stack>
  </Box>
}
