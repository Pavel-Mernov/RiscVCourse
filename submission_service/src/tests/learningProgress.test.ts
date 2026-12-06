import express from 'express'
import request from 'supertest'
import { verifyToken } from '../authenticate/verifyToken'
import { getLearningProgress } from '../controllers/learningProgress'
import { sqlPool } from '../sql/sqlPool'

jest.mock('../authenticate/verifyToken')
jest.mock('../sql/sqlPool', () => ({ sqlPool: { query: jest.fn() } }))

const app = express()
app.use(express.json())
app.post('/api/learning-progress', getLearningProgress)

beforeEach(() => jest.resetAllMocks())

test('uses the verified learner identity and only the requested task IDs', async () => {
    jest.mocked(verifyToken).mockResolvedValue({ typ: 'Bearer', email: 'me@example.test' })
    jest.mocked(sqlPool.query).mockImplementation(async () => ({
        rows: [{ task_id: 'stack', attempts: 3, failed_attempts: 2, solved: false }],
    }))
    const response = await request(app).post('/api/learning-progress').set('Authorization', 'Bearer fixture')
        .send({ task_ids: ['stack', 'stack'], student_id: 'another@example.test' })

    expect(response.status).toBe(200)
    expect(response.body).toEqual([{ task_id: 'stack', attempts: 3, failed_attempts: 2, solved: false }])
    expect(sqlPool.query).toHaveBeenCalledWith(expect.stringContaining('GROUP BY task_id'), ['me@example.test', ['stack']])
})

test('rejects a missing session and malformed task IDs before reading grades', async () => {
    expect((await request(app).post('/api/learning-progress').send({ task_ids: ['stack'] })).status).toBe(401)
    jest.mocked(verifyToken).mockResolvedValue({ typ: 'Bearer', preferred_username: 'student' })
    expect((await request(app).post('/api/learning-progress').set('Authorization', 'Bearer fixture')
        .send({ task_ids: ['stack', 42] })).status).toBe(400)
    expect(sqlPool.query).not.toHaveBeenCalled()
})
