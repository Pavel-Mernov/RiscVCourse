
// import { jwtDecode, type JwtPayload } from 'jwt-decode';

import * as jwtDecodeModule from 'jwt-decode';
const jwtDecode = (jwtDecodeModule as any).default || jwtDecodeModule.jwtDecode;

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
    
    const result = jwtDecode(token);

    

    return result as JwtPayload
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


