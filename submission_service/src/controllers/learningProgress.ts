import type { Request, Response } from 'express'
import { verifyToken } from '../authenticate/verifyToken'
import logger from '../logger/logger'
import { sqlPool } from '../sql/sqlPool'

export async function getLearningProgress(request: Request, response: Response) {
    response.set('Cache-Control', 'private, no-store')
    const token = /^Bearer ([^\s]{1,8192})$/i.exec(request.header('Authorization') ?? '')?.[1]
    const claims = token ? await verifyToken(token) : null
    const student = claims?.email || claims?.preferred_username || claims?.login
    if (!claims || claims.typ !== 'Bearer' || typeof student !== 'string' || !student || student.length > 255) {
        return response.status(401).json({ error: 'A student access token is required' })
    }

    const taskIds: unknown = request.body?.task_ids
    if (!Array.isArray(taskIds) || taskIds.length > 100 ||
        taskIds.some(id => typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,96}$/.test(id))) {
        return response.status(400).json({ error: 'Expected up to 100 task IDs' })
    }
    if (!taskIds.length) return response.json([])
    try {
        const { rows } = await sqlPool.query(
            `SELECT task_id, COUNT(*)::int AS attempts,
                    (COUNT(*) FILTER (WHERE verdict IN ('WA', 'RE', 'TL')))::int AS failed_attempts,
                    COALESCE(BOOL_OR(verdict = 'OK'), FALSE) AS solved
             FROM submissions
             WHERE student_id = $1 AND task_id = ANY($2::varchar[])
             GROUP BY task_id`,
            [student, [...new Set(taskIds)]],
        )
        return response.json(rows)
    } catch {
        logger.error('Failed to read learning progress')
        return response.status(503).json({ error: 'Learning progress unavailable' })
    }
}
