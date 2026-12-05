import { useAuth } from './AuthContext'
import { useServerConnection } from './ServerConnectionContext'

export function useSignOut() {
  const { setAccessToken } = useAuth()
  const { authApiUrl } = useServerConnection()

  return async () => {
    try {
      await fetch(`${authApiUrl}/logout`, { method: 'POST', credentials: 'include' })
    } catch {
      // Clear the local session even when the auth service is unreachable.
    } finally {
      setAccessToken(undefined)
    }
  }
}
