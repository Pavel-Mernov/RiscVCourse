import axios from "axios";
import { CLIENT_ID, CLIENT_SECRET, KEYCLOAK_URL, REALM } from "../env";

type SameSitePolicy = 'lax' | 'strict' | 'none';
type HeaderValue = string | string[] | undefined;

interface Request<BodyType = any, CookieType = any> {
    body : BodyType
    cookies : CookieType
    headers ?: Record<string, HeaderValue>
}

interface CookieOptions {
    httpOnly ?: boolean
    secure ?: boolean
    sameSite ?: SameSitePolicy
}

interface LoginBody {
    login : string
    password : string
}

interface Response {
    json : (arg ?: any) => Response
    status : (code : number) => Response
    cookie : (key : string, value : any, options ?: CookieOptions) => Response
    sendStatus : (code : number) => Response
    clearCookie : (cookie : string) => Response
}

const getFirstHeaderValue = (header : HeaderValue) => {
  if (Array.isArray(header)) {
    return header[0]
  }

  return header
}

const getRefreshCookieOptions = (req : Request) : CookieOptions => {
  // Traefik forwards the external protocol, which lets us enable cross-site cookies only for HTTPS.
  const forwardedProto = getFirstHeaderValue(req.headers?.['x-forwarded-proto'])?.split(',')[0]?.trim()
  const isHttpsRequest = forwardedProto === 'https'

  return {
    httpOnly: true,
    secure: isHttpsRequest,
    sameSite: isHttpsRequest ? 'none' : 'lax',
  }
}

const login = async (req : Request<LoginBody>, res : Response) => {
  const { login, password } = req.body ?? {};

  if (typeof login !== 'string' || !login.trim()) {
    const error = 'Login cannot be empty'
    
    return res.status(400).json({ error })
  }

  if (typeof password !== 'string' || !password.trim()) {
    const error = 'Password cannot be empty'

    return res.status(400).json({ error })
  }

  try {
    const response = await axios.post(
      `${KEYCLOAK_URL}/realms/${REALM}/protocol/openid-connect/token`,
      new URLSearchParams({
        client_id: CLIENT_ID,
        client_secret: CLIENT_SECRET,
        grant_type: 'password',
        scope: 'openid',
        username: login.trim(),
        password: password,
      }),
      {
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        timeout: 8000,
      }
    );

    const { access_token, refresh_token } = response.data;

    res.cookie('refreshToken', refresh_token, getRefreshCookieOptions(req));

    res.json({ accessToken: access_token });

  } catch (err) {
    const upstream = axios.isAxiosError<{ error?: string; error_description?: string }>(err)
      ? err.response
      : undefined;
    if (upstream?.status === 400 || upstream?.status === 401) {
      if (upstream.data?.error === 'invalid_grant') {
        if (upstream.data.error_description === 'Account is not fully set up') {
          return res.status(403).json({ code: 'ACCOUNT_SETUP_REQUIRED', error: 'Account setup required' });
        }
        return res.status(401).json({ error: 'Invalid credentials' });
      }
    }
    console.error('Keycloak login request failed', {
      status: upstream?.status,
      reason: upstream?.data?.error === 'invalid_client' ? 'invalid_client'
        : upstream?.data?.error === 'unauthorized_client' ? 'unauthorized_client'
        : 'upstream_failure',
    });
    return res.status(502).json({ error: 'Authentication service unavailable' });
  }
}

interface RefreshCookies {
    refreshToken : string
}

const refresh = async (req : Request<any, RefreshCookies>, res : Response) => {
  const refreshToken = req.cookies.refreshToken;

  if (!refreshToken) {
    return res.status(401).json({ error: 'No refresh token' });
  }

  try {
    const response = await axios.post(
      `${KEYCLOAK_URL}/realms/${REALM}/protocol/openid-connect/token`,
      new URLSearchParams({
        client_id: CLIENT_ID,
        client_secret: CLIENT_SECRET,
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
      }),
      {
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      }
    );

    const { access_token, refresh_token } = response.data;

    res.cookie('refreshToken', refresh_token, getRefreshCookieOptions(req));

    res.json({ accessToken: access_token });

  } catch (e) {
    res.status(401).json({ error: 'Invalid refresh token' });
  }
}

const logout = async (req : Request<any, RefreshCookies>, res : Response) => {
  const refreshToken = req.cookies.refreshToken;

  if (!refreshToken) {
    return res.sendStatus(204);
  }

  try {
    await axios.post(
      `${KEYCLOAK_URL}/realms/${REALM}/protocol/openid-connect/logout`,
      new URLSearchParams({
        client_id: CLIENT_ID,
        client_secret: CLIENT_SECRET,
        refresh_token: refreshToken,
      }),
      {
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      }
    );
  } catch (e) {}

  res.clearCookie('refreshToken');
  res.sendStatus(204);
}

export default {
    login, logout, refresh
}
