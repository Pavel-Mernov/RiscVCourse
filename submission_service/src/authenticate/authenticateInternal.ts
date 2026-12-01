import { timingSafeEqual } from 'node:crypto'
import type { NextFunction, Request, Response } from 'express'

export function authenticateInternal(req: Request, res: Response, next: NextFunction) {
  const expected = process.env.INTERNAL_SERVICE_TOKEN ?? ''
  const actual = req.header('X-Internal-Token') ?? ''
  const expectedBuffer = Buffer.from(expected)
  const actualBuffer = Buffer.from(actual)

  if (!expected || expectedBuffer.length !== actualBuffer.length || !timingSafeEqual(expectedBuffer, actualBuffer)) {
    return res.status(401).json({ error: 'Invalid internal service token' })
  }

  next()
}
