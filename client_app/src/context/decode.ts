
import { jwtDecode } from 'jwt-decode';

interface JwtPayload {
    login ?: string
    email ?: string
    preferred_username ?: string
    realm_access ?: { roles?: string[] }
    iat : number
    exp : number
}

export function decodeToken(token: string) {
  try {
    
    return jwtDecode<JwtPayload>(token);
  } catch (e) {
    console.error('Invalid token', e);
    return undefined;
  }
}

export function getLogin(token ?: string) {
  if (!token) return undefined
  
  const decoded = decodeToken(token);
  return decoded?.email || decoded?.preferred_username || decoded?.login || undefined;
}

export function hasRealmRole(token: string | undefined, role: string) {
  if (!token) return false
  return decodeToken(token)?.realm_access?.roles?.includes(role) ?? false
}


