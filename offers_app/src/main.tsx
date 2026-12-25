import { mount } from 'juno-react'
import OffersShell from './OffersShell'
import OffersPage from './OffersPage'

function OffersApp() {
  return <OffersShell><OffersPage /></OffersShell>
}

mount(OffersApp, '#app')
