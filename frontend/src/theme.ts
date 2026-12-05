import { createTheme } from '@mui/material/styles'

export const palette = {
  canvas: '#F6F8FA',
  surface: '#FFFFFF',
  ink: '#1F2328',
  primary: '#0550AE',
  primaryHover: '#0969DA',
  muted: '#59636E',
  border: '#D0D7DE',
  outline: '#6E7781',
  inset: '#EFF2F5',
  neutral: '#EAECEF',
  highlight: '#FFF8C5',
  highlightInk: '#6E4B00',
  error: '#CF222E',
  errorInset: '#FFEBE9',
  errorInk: '#6E0B14',
}

export const mono = '"Source Code Pro Variable", Consolas, monospace'
const heading = '"PT Serif", Georgia, serif'

export const theme = createTheme({
  palette: {
    background: { default: palette.canvas, paper: palette.surface },
    primary: { main: palette.primary, dark: palette.primaryHover, contrastText: palette.surface },
    text: { primary: palette.ink, secondary: palette.muted },
    divider: palette.border,
    error: { main: palette.error },
  },
  shape: { borderRadius: 12 },
  typography: {
    fontFamily: '"PT Sans", "Segoe UI", sans-serif',
    h1: { fontFamily: heading, fontSize: '2.25rem', fontWeight: 700, lineHeight: 1.22, letterSpacing: '-0.5px' },
    h2: { fontFamily: heading, fontSize: '1.75rem', fontWeight: 700, lineHeight: 1.22, letterSpacing: '-0.25px' },
    h3: { fontSize: '1.125rem', fontWeight: 700, lineHeight: 1.34 },
    body2: { fontSize: '0.875rem', lineHeight: 1.43 },
    button: { fontSize: '0.875rem', fontWeight: 700, textTransform: 'none' },
  },
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        '::selection': { backgroundColor: palette.highlight, color: palette.highlightInk },
        ':focus-visible': { outline: `2px solid ${palette.primary}`, outlineOffset: 2 },
        '@media (prefers-reduced-motion: reduce)': {
          '*, *::before, *::after': { transitionDuration: '0ms !important', animationDuration: '0ms !important' },
        },
      },
    },
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: {
        root: { minHeight: 44, borderRadius: 8, paddingInline: 16 },
        outlined: {
          backgroundColor: palette.surface, borderColor: palette.outline, color: palette.ink,
          '&:hover': { backgroundColor: palette.inset, borderColor: palette.outline },
        },
      },
    },
    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          minHeight: 44, borderRadius: 8, backgroundColor: palette.surface,
          '& input::placeholder, & textarea::placeholder': { color: palette.muted, opacity: 1 },
        },
        notchedOutline: { borderColor: palette.outline },
        input: { fontSize: '1rem' },
      },
    },
  },
})
