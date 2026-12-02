'use client'

import { CssBaseline, ThemeProvider, createTheme } from '@mui/material'
import { useState, type ReactNode } from 'react'
import { Provider as ReduxProvider } from 'react-redux'
import { AuthProvider } from '../context/AuthContext'
import { ServerConnectionProvider } from '../context/ServerConnectionContext'
import { makeStore } from '../store/store'

const headingTypography = { fontFamily: 'var(--font-display)', fontWeight: 800 }

const theme = createTheme({
  palette: {
    primary: { main: '#136b5a' },
    background: { default: '#f4f6f2', paper: '#fff' },
    text: { primary: '#18283b', secondary: '#4d6072' },
    divider: '#dce4e0',
  },
  shape: { borderRadius: 10 },
  typography: {
    fontFamily: '"Segoe UI", system-ui, sans-serif',
    h1: headingTypography,
    h2: { ...headingTypography, fontSize: 'clamp(1.55rem, 4vw, 2.5rem)' },
    h3: headingTypography,
    h4: { ...headingTypography, fontSize: 'clamp(1.1rem, 3vw, 1.5rem)' },
    h5: headingTypography,
    h6: headingTypography,
    button: { ...headingTypography, textTransform: 'uppercase', fontWeight: 750 },
  },
  components: {
    MuiButton: { defaultProps: { disableElevation: true } },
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
