
import jwt, { type JwtPayload } from 'jsonwebtoken'
import logger from '../logger/logger'
import { verifyToken } from './verifyToken'



export async function authenticate(req : any, res : any, next : any) {
  const header = req.headers.authorization
  if (!header) { 
    const error = 'No token'

    logger.error('Authenticate. ' + error)
    return res.status(401).json({ error }) 
  }

  const [, token] = header.split(' ')
  try {
    const payload = await verifyToken(token)
    if (!payload) throw new Error('Invalid token')

    console.log(JSON.stringify(payload))

    const login = (payload.email ?? payload.preferred_username) as string

    if (!(login.endsWith('@edu.hse.ru') || login.endsWith('@hse.ru'))) {
      throw new Error('Invalid login')
    }

    req.user = payload
    next()
  } catch (e : any) {
    const error = (e as Error).message || JSON.stringify(e)

    logger.error('Authenticate. ' + error)
    return res.status(403).json({ error })
  }
}

export async function authenticateTeacher(req : any, res : any, next : any) {
  const header = req.headers.authorization
  if (!header) return res.status(401).json({ error: 'No token' })

  const [, token] = header.split(' ')
  try {
    const payload = await verifyToken(token)
    
    logger.info('Authenticate teacher. payload retrieved. Payload = ' + JSON.stringify(payload))

    if (!payload || typeof payload !== 'object') {
      const error = 'Invalid token payload'

      logger.error('Authenticate teacher. ' + error)
      return res.status(403).json({ error })
    }

    const roles = (payload.realm_access as { roles?: string[] } | undefined)?.roles ?? []
    if (!roles.includes('teacher')) {
      const error = 'Access Denied. Teacher role is required'

      logger.error('Authenticate teacher. ' + error)
      return res.status(403).json({ error })
    }

    res.locals.teacherEmail = payload.email
    next()
  } catch (e : any) {
    const error = JSON.stringify(e)

    logger.error('Authenticate teacher. ' + error)

    return res.status(403).json({ error })
  }
}
