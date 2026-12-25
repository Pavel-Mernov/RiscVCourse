import { mount } from 'juno-react'
import { Provider } from 'react-redux'
import { makeStore } from '../../client_app/src/store/store'
import OffersShell from '../../offers_app/src/OffersShell'
import OperatorPage from './OperatorPage'

const store = makeStore()

function OperatorApp() {
  return (
    <OffersShell>
      <Provider store={store}>
        <OperatorPage />
      </Provider>
    </OffersShell>
  )
}

mount(OperatorApp, '#app')
