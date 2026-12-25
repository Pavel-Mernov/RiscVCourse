import { mount } from 'juno-react'
import { ErrorBoundary } from 'juno-error-boundary'
import { Box, Button, ThemeProvider, createTheme } from 'juno-mui'
import Navbar from '../../client_app/src/components/navbar'
import { AuthProvider } from '../../client_app/src/context/AuthContext'
import OffersPage from '../../client_app/src/screens/OffersPage'
import '../../client_app/src/app/styles.css'
import './styles.css'

const theme = createTheme({
  palette: {
    primary: { main: '#136b5a' },
    text: { primary: '#18283b', secondary: '#4d6072' },
    background: { default: '#f4f6f2' },
  },
  typography: { fontFamily: '"Segoe UI", system-ui, sans-serif' },
})

function OffersApp() {
  return (
    <ThemeProvider theme={theme}>
      <AuthProvider>
        <a className="skip-link" href="#main">Перейти к содержимому</a>
        <Navbar />
        <Box component="main" id="main" sx={{ bgcolor: 'background.default', color: 'text.primary' }}>
          <ErrorBoundary fallback={
            <section className="frame content">
              <p role="alert">Не удалось открыть покупки курсов.</p>
              <Button onClick={() => window.location.reload()}>Обновить страницу</Button>
            </section>
          }>
            <OffersPage />
          </ErrorBoundary>
        </Box>
      </AuthProvider>
    </ThemeProvider>
  )
}

mount(OffersApp, '#app')
