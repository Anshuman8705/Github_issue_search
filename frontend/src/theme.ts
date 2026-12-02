import { createTheme } from '@mui/material/styles'

export const palette = {
  canvas: '#F6F4FD',
  surface: '#FFFFFF',
  ink: '#211849',
  primary: '#C24412',
  primaryHover: '#9E340D',
  muted: '#574F70',
  border: '#DED9EE',
  inset: '#F0ECFA',
}

export const mono = 'Consolas, "Liberation Mono", monospace'
const heading = '"Plus Jakarta Sans Variable", "Segoe UI", sans-serif'

export const theme = createTheme({
  palette: {
    background: { default: palette.canvas, paper: palette.surface },
    primary: { main: palette.primary, dark: palette.primaryHover, contrastText: '#FFFFFF' },
    text: { primary: palette.ink, secondary: palette.muted },
    divider: palette.border,
    error: { main: '#9B3023' },
  },
  shape: { borderRadius: 12 },
  typography: {
    fontFamily: '"DM Sans Variable", "Segoe UI", sans-serif',
    h1: { fontFamily: heading, fontSize: '2.5rem', fontWeight: 750, lineHeight: 1.16, letterSpacing: '-0.035em' },
    h2: { fontFamily: heading, fontSize: '1.375rem', fontWeight: 750, lineHeight: 1.3, letterSpacing: '-0.025em' },
    h3: { fontFamily: heading, fontSize: '1.0625rem', fontWeight: 700, lineHeight: 1.45, letterSpacing: '-0.018em' },
    button: { fontWeight: 700, textTransform: 'none' },
  },
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        '::selection': { backgroundColor: '#FFDACC', color: palette.ink },
        ':focus-visible': { outline: `2px solid ${palette.primary}`, outlineOffset: 3 },
      },
    },
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: { root: { minHeight: 44, borderRadius: 8 } },
    },
    MuiOutlinedInput: {
      styleOverrides: {
        root: { borderRadius: 8, backgroundColor: palette.surface },
        notchedOutline: { borderColor: '#9288AB' },
        input: { fontSize: '0.9375rem' },
      },
    },
  },
})
