import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { useServerConnection } from "./ServerConnectionContext";
import { decodeToken, getLogin, hasRealmRole } from "./decode";

interface AuthContextType {
  ready: boolean;
  accessToken?: string;
  isTokenValid: () => boolean,
  getLogin: () => string | undefined,
  isUserValidTeacher: () => boolean,
  refreshAccessToken: () => Promise<string | undefined>,
  setAccessToken: (token?: string) => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

interface AuthProviderProps {
  children: ReactNode;
}

export const AuthProvider = ({ children }: AuthProviderProps) => {
  const [accessToken, setAccessToken] = useState<string>();
  const [ready, setReady] = useState(false);
  const { authApiUrl } = useServerConnection()

  function isUserValidTeacher() {
    if (!accessToken || !isTokenValid()) {
      return false
    }

    return hasRealmRole(accessToken, 'teacher')
  }

  function isTokenValid(): boolean {
    return validToken(accessToken);
  }

  const refreshAccessToken = useCallback(async (): Promise<string | undefined> => {
    try {
      const response = await fetch(`${authApiUrl}/refresh`, {
        method: 'POST',
        credentials: 'include',
        signal: AbortSignal.timeout(8000),
      })
      if (!response.ok) {
        if (response.status === 401) setAccessToken(undefined)
        return undefined
      }

      const result = await response.json()
      const token = typeof result.accessToken === 'string' ? result.accessToken : undefined
      if (token) setAccessToken(token)
      return token
    } catch {
      return undefined
    }
  }, [authApiUrl])

  useEffect(() => {
    if (!ready) return;
    try {
      if (accessToken) localStorage.setItem('accessToken', accessToken);
      else localStorage.removeItem('accessToken');
    } catch {
      // The session can still work in memory when storage is disabled.
    }
  }, [accessToken, ready]);

  useEffect(() => {
    let active = true;
    const restoreSession = async () => {
      let token: string | undefined;
      try {
        token = localStorage.getItem('accessToken') || undefined;
        const url = `${authApiUrl}/refresh`
        const response = await fetch(url, {
          method: 'POST',
          credentials: 'include',
          signal: AbortSignal.timeout(8000),
        })

        if (!response.ok) {
          if (response.status === 401) {
            token = undefined
          }

          return
        }

        const result = await response.json()

        if ('accessToken' in result) {
          token = result.accessToken
        }
      }
      catch {
        // Leave the existing token in place if the refresh service is unavailable.
      }
      finally {
        if (active) {
          setAccessToken(token);
          setReady(true);
        }
      }
    }

    const timer = window.setTimeout(() => void restoreSession(), 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [authApiUrl])

  const context: AuthContextType = {
    ready,
    accessToken,
    setAccessToken,
    getLogin: () => getLogin(accessToken),
    isUserValidTeacher,
    isTokenValid,
    refreshAccessToken,
  }

  return (
    <AuthContext.Provider value={context}>
      {children}
    </AuthContext.Provider>
  );
};

function validToken(token?: string): boolean {
  if (!token) return false;
  const expiration = decodeToken(token)?.exp;
  return typeof expiration === 'number' && expiration >= Date.now() / 1000;
}

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return context;
};
