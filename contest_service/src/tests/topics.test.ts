import express from 'express'
import request from 'supertest'
import topicsRouter from '../routes/topics'
import { createTopic, getTopics } from '../mongo/topics'

jest.mock('../mongo/topics')
jest.mock('../routes/authenticate', () => ({
  authenticateTeacher: (_req: unknown, _res: unknown, next: () => void) => next(),
}))

const app = express()
app.use(express.json(), topicsRouter)

const mockedGetTopics = jest.mocked(getTopics)
const mockedCreateTopic = jest.mocked(createTopic)

afterEach(() => jest.clearAllMocks())

test('GET /topics returns stored topics', async () => {
  mockedGetTopics.mockResolvedValue([{ key: 'memory', name: 'Память и массивы' }])

  const response = await request(app).get('/topics')

  expect(response.status).toBe(200)
  expect(response.body).toEqual([{ key: 'memory', name: 'Память и массивы' }])
})

test('POST /topics trims and stores a new topic', async () => {
  mockedCreateTopic.mockResolvedValue()

  const response = await request(app).post('/topics').send({ name: '  Конвейер команд  ' })

  expect(response.status).toBe(201)
  expect(response.body.name).toBe('Конвейер команд')
  expect(response.body.key).toMatch(/^topic-[a-f0-9-]{8}$/)
  expect(mockedCreateTopic).toHaveBeenCalledWith(response.body)
})

test('POST /topics rejects an empty name', async () => {
  const response = await request(app).post('/topics').send({ name: '   ' })

  expect(response.status).toBe(400)
  expect(mockedCreateTopic).not.toHaveBeenCalled()
})
