import { configureStore } from '@reduxjs/toolkit'
import { contestApi } from './contestApi'

export function makeStore() {
  return configureStore({
    reducer: { [contestApi.reducerPath]: contestApi.reducer },
    middleware: (getDefaultMiddleware) => getDefaultMiddleware().concat(contestApi.middleware),
  })
}
