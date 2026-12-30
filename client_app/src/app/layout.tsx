import type { Metadata } from 'next'
import localFont from 'next/font/local'
import type { ReactNode } from 'react'
import { AppRouterCacheProvider } from '@mui/material-nextjs/v16-appRouter'
import Providers from './providers'
import { layoutTokens } from './designTokens'
import Navbar from '../components/navbar'
import './styles.css'

const unbounded = localFont({
  src: './fonts/Unbounded.woff2',
  weight: '200 900',
  display: 'swap',
  variable: '--font-unbounded',
})

export const metadata: Metadata = {
  icons: { icon: '/riscvcourse-logo.png?v=74c32d29' },
  title: { default: 'RiscVCourse', template: '%s | RiscVCourse' },
  description: 'Практический курс по архитектуре и ассемблеру RISC-V.',
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ru" className={unbounded.variable} style={layoutTokens}>
      <body>
        <AppRouterCacheProvider options={{ enableCssLayer: true }}>
          <a className="skip-link" href="#main">Перейти к содержимому</a>
          <Providers>
            <div className="app-shell">
              <Navbar />
              <main id="main" className="app-workspace">{children}</main>
            </div>
          </Providers>
        </AppRouterCacheProvider>
      </body>
    </html>
  )
}
