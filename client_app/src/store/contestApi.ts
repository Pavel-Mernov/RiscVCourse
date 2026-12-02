import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react'
import type { Contest } from '../types/types'

export const contestApi = createApi({
  reducerPath: 'contestApi',
  baseQuery: fetchBaseQuery(),
  endpoints: (build) => ({
    getContests: build.query<Contest[], string>({
      async queryFn(apiUrl, _api, _options, fetchWithBaseQuery) {
        const result = await fetchWithBaseQuery(`${apiUrl}/contests`)
        if (result.error) return { error: result.error }
        if (result.meta?.response?.status === 204) return { data: [] }
        if (!Array.isArray(result.data)) {
          return { error: { status: 'CUSTOM_ERROR', error: 'Invalid catalog response' } }
        }
        return { data: result.data }
      },
    }),
  }),
})

export const { useGetContestsQuery } = contestApi
