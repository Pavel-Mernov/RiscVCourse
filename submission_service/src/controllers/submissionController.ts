import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { runBuiltModule } from '@junoscript/juno'
import type { Request, Response } from 'express'
import { v4 as uuidv4 } from 'uuid'
import { submissionLanguages, type Submission, type Verdict } from '../Submission'
import logger from '../logger/logger'
import { createSubmission } from '../sql/createSubmission'
import { deleteSubmission } from '../sql/deleteSubmission'
import { getSubmissions } from '../sql/getSubmissions'
import { sqlPool } from '../sql/sqlPool'
import { updateVerdict } from '../sql/updateVerdict'

type Result = { status: number; body: unknown }
type JunoHandler = (...args: unknown[]) => Promise<Result>
type HandlerRequest = Partial<Pick<Request, 'body' | 'query' | 'params' | 'method' | 'path'>>

const sourcePath = resolve('submission.jn')
const handlers = runBuiltModule(readFileSync(sourcePath, 'utf8'), sourcePath) as Record<
    'list' | 'points' | 'getOne' | 'create' | 'setVerdict' | 'remove', JunoHandler
>

const verdicts = new Set<unknown>(['OK', 'WA', 'RE', 'TL', 'IG'])
const languages = new Set<unknown>(submissionLanguages)

function validSubmission(body: Record<string, unknown>) {
    const { task_id, student_id, text, language } = body
    if (typeof task_id !== 'string' || typeof student_id !== 'string') return false
    if (typeof text === 'string') return text.trim().length > 0
    return language == null && Array.isArray(text) && text.length > 0 && text.every(item => typeof item === 'string')
}

function validPoints(value: unknown) {
    if (value == null) return true
    return (typeof value === 'number' || typeof value === 'string') && Number.isFinite(Number(value)) && Number(value) >= 0
}

function bestPoints(submissions: Submission[]) {
    let best: number | undefined
    for (const { points } of submissions) {
        if (points != null && (best === undefined || Number(points) > best)) best = Number(points)
    }
    return best
}

const bridge = {
    isString: (value: unknown) => typeof value === 'string',
    forTask: async (taskId: string, userId: string) => (await getSubmissions()).filter(
        item => item.task_id === taskId && item.student_id === userId,
    ),
    find: async (id: string) => (await getSubmissions(sqlPool)).find(item => item.submission_id === id),
    newId: () => uuidv4(),
    now: () => new Date().toISOString(),
    insert: (submission: Submission) => createSubmission(submission, sqlPool),
    update: (id: string, verdict: Verdict, points?: number) => updateVerdict(id, verdict, points, sqlPool),
    remove: (id: string) => deleteSubmission(id, sqlPool),
    validSubmission,
    hasVerdict: (value: unknown) => Boolean(value),
    validVerdict: (value: unknown) => verdicts.has(value),
    validUpdatedVerdict: (value: unknown) => verdicts.has(value) || value === 'PS',
    validLanguage: (value: unknown) => value == null || languages.has(value),
    validPoints,
    numericPoints: (value: unknown) => typeof value === 'string' ? Number(value) : value,
    submissionText: (text: string | string[], language: unknown) => Array.isArray(text)
        ? text.map(item => item.trim()) : language == null ? text.trim() : text,
    asText: String,
    bestPoints,
}

function adapt(name: keyof typeof handlers, args: (request: HandlerRequest) => unknown[], errorPrefix = '') {
    return async (request: HandlerRequest, response: Response) => {
        try {
            const result = await handlers[name](...args(request), bridge)
            return response.status(result.status).json(JSON.parse(JSON.stringify(result.body, (key, value) =>
                name === 'create' && value === null && ['language', 'verdict', 'points'].includes(key) ? undefined : value,
            )))
        } catch (cause) {
            const message = cause instanceof Error ? cause.message : String(cause)
            logger.error(`${request.method} ${request.path}: ${message}`)
            return response.status(500).json({ error: errorPrefix + message })
        }
    }
}

export const getSubmissionHandler = adapt('list', request => [request.query ?? {}])
export const getPointsHandler = adapt('points', request => [request.query ?? {}])
export const getSubmissionById = adapt('getOne', request => [request.params?.id])
export const PostSubmissionHandler = adapt('create', request => [request.body ?? {}])
export const putSubmission = adapt('setVerdict', request => [request.params?.id, request.body ?? {}], 'Внутренняя ошибка сервера: ')
export const deleteSubmissionHandler = adapt('remove', request => [request.params?.id])
