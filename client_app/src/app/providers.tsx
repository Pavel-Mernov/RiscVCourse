'use client'

import { CssBaseline, ThemeProvider, createTheme } from '@mui/material'
import { useState, type ReactNode } from 'react'
import { Provider as ReduxProvider } from 'react-redux'
import { AuthProvider } from '../context/AuthContext'
import { ServerConnectionProvider } from '../context/ServerConnectionContext'
import { palette } from './designTokens'
import { makeStore } from '../store/store'

const headingTypography = { fontFamily: 'var(--font-display)', fontWeight: 600 }

const theme = createTheme({
  palette: {
    primary: { main: palette.primary },
    background: { default: palette.canvas, paper: palette.paper },
    text: { primary: palette.ink, secondary: palette.muted },
    divider: palette.border,
  },
  shape: { borderRadius: 8 },
  typography: {
    fontFamily: 'var(--font-interface)',
    h1: headingTypography,
    h2: { ...headingTypography, fontSize: 'clamp(1.55rem, 4vw, 2.5rem)' },
    h3: headingTypography,
    h4: { ...headingTypography, fontSize: 'clamp(1.1rem, 3vw, 1.5rem)' },
    h5: headingTypography,
    h6: headingTypography,
    button: { ...headingTypography, textTransform: 'none', fontWeight: 600 },
  },
  components: {
    MuiOutlinedInput: {
      styleOverrides: {
        root: { backgroundColor: palette.paper },
        notchedOutline: { borderColor: palette.fieldBorder },
      },
    },
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: { root: { minHeight: 40, paddingInline: 16 } },
    },
  },
})

export default function Providers({ children }: { children: ReactNode }) {
  const [store] = useState(makeStore)

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <ServerConnectionProvider>
        <ReduxProvider store={store}>
          <AuthProvider>{children}</AuthProvider>
        </ReduxProvider>
      </ServerConnectionProvider>
    </ThemeProvider>
  )
}
