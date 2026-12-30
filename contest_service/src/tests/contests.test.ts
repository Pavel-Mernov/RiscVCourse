
import request from 'supertest'
import express, { Router } from 'express'
import contestsRouter from '../routes/contests/contests'
import tasksRouter from '../routes/contests/tasks'
import testsRouter from '../routes/contests/tests'
import { getContests } from '../mongo/contests'
import { createContest } from '../mongo/contests'
import { updateContest } from '../mongo/contests'
import { deleteContest } from '../mongo/contests'
import { authenticateTeacher } from '../routes/authenticate'
import { verifyToken } from '../routes/verifyToken'

import { getTasks } from '../mongo/tasks'

import { getTests } from '../mongo/tests'
import { deleteTask } from '../mongo/tasks'
import { deleteTest } from '../mongo/tests'
import { createTask } from '../mongo/tasks'

import logger from '../logger/logger'

import { updateTask } from '../mongo/tasks'
import { createTest } from '../mongo/tests'
import { updateTest } from '../mongo/tests'

jest.mock('../mongo/contests')

jest.mock('../mongo/tasks')

jest.mock('../mongo/tests')
jest.mock('../routes/verifyToken', () => ({ verifyToken: jest.fn() }))

jest.spyOn(logger, 'info').mockImplementation(undefined)
jest.spyOn(logger, 'error').mockImplementation(undefined)

jest.mock('../routes/authenticate', () => ({
  authenticateTeacher: (req : any, res : any, next : any) => (req.path.endsWith('/teacher') || req.path === '/authoring/access')
    ? jest.requireActual('../routes/authenticate').authenticateTeacher(req, res, next)
    : (res.locals.teacherEmail = 'teacher@example.com', next())
}))

const mockedGetContests = getContests as jest.MockedFunction<typeof getContests>
const mockedCreateContest = createContest as jest.MockedFunction<typeof createContest>
const mockedUpdateContest = updateContest as jest.MockedFunction<typeof updateContest>
const mockedDeleteContest = deleteContest as jest.MockedFunction<typeof deleteContest>

const mockedGetTasks = getTasks as jest.MockedFunction<typeof getTasks>
const mockedCreateTask = createTask as jest.MockedFunction<typeof createTask>
const mockedUpdateTask = updateTask as jest.MockedFunction<typeof updateTask>
const mockedDeleteTask = deleteTask as jest.MockedFunction<typeof deleteTask>

const mockedGetTests = getTests as jest.MockedFunction<typeof getTests>
const mockedCreateTest = createTest as jest.MockedFunction<typeof createTest>
const mockedUpdateTest = updateTest as jest.MockedFunction<typeof updateTest>
const mockedDeleteTest = deleteTest as jest.MockedFunction<typeof deleteTest>



const app = express()
app.use(express.json())
app.use(contestsRouter, tasksRouter, testsRouter)

describe('Contest API', () => {
  
  // ------------------------------
  // GET /contests
  // ------------------------------
  test('GET /contests returns list of contests', async () => {

    

    mockedGetContests.mockResolvedValue([{ id: '1', title: 'Test', canWrite: [], is_active : true }])

    const res = await request(app).get('/contests')

    expect(res.status).toBe(200)
    expect(res.body).toEqual([{ id: '1', title: 'Test', canWrite: [], is_active : true }])
  })

  test('GET /contests returns contest number', async () => {
    const contests = [{ id: '1', title: 'Test', number: 2, canWrite: [], is_active : true }]
    mockedGetContests.mockResolvedValue(contests)

    const res = await request(app).get('/contests')

    expect(res.status).toBe(200)
    expect(res.body).toEqual(contests)
  })

  test('GET /contests handles server error', async () => {
    mockedGetContests.mockRejectedValue(new Error('DB error'))

    const res = await request(app).get('/contests')

    expect(res.status).toBe(500)
    expect(res.body.error).toBe('DB error')
  })

  // ------------------------------
  // POST /contests
  // ------------------------------
  test('POST /contests creates contest', async () => {
    mockedCreateContest.mockResolvedValue()

    const res = await request(app)
      .post('/contests')
      .send({ title: 'New Contest', is_active : true, canWrite: [' Editor@Example.com ', 'teacher@example.com'] })

    expect(res.status).toBe(201)
    expect(res.body.title).toBe('New Contest')
    expect(res.body.canWrite).toEqual(['teacher@example.com', 'editor@example.com'])
    expect(res.body.id).toBeDefined()
  })

  test('POST /contests creates contest with number', async () => {
    mockedCreateContest.mockResolvedValue()

    const res = await request(app)
      .post('/contests')
      .send({ title: 'New Contest', number: 7, is_active : true })

    expect(res.status).toBe(201)
    expect(res.body.title).toBe('New Contest')
    expect(res.body.number).toBe(7)
    expect(res.body.id).toBeDefined()
    expect(mockedCreateContest).toHaveBeenCalledWith(expect.objectContaining({
      title: 'New Contest',
      number: 7,
      is_active : true
    }))
  })

  test.each([
    ['negative', -1],
    ['string', '1']
  ])('POST /contests rejects invalid number: %s', async (_, number) => {
    mockedCreateContest.mockClear()

    const res = await request(app)
      .post('/contests')
      .send({ title: 'Contest', number, is_active : true })

    expect(res.status).toBe(400)
    expect(res.body.error).toBe('Contest number should be empty or a non-negative number')
    expect(mockedCreateContest).not.toHaveBeenCalled()
  })

  test('POST /contests creates a non-active contest', async () => {
    mockedCreateContest.mockResolvedValue()

    const res = await request(app)
      .post('/contests')
      .send({ title: 'New Contest', is_active : false })

    expect(res.status).toBe(201)
    expect(res.body.title).toBe('New Contest')
    expect(res.body.id).toBeDefined()
  })

  test('POST /contests requires authorization-only access for paid courses', async () => {
    mockedCreateContest.mockClear()
    const rejected = await request(app).post('/contests')
      .send({ title: 'Paid', is_active: true, paid_access: true, authorized_only: false })
    expect(rejected.status).toBe(400)
    expect(mockedCreateContest).not.toHaveBeenCalled()

    mockedCreateContest.mockResolvedValue()
    const accepted = await request(app).post('/contests')
      .send({ title: 'Paid', is_active: true, paid_access: true, authorized_only: true })
    expect(accepted.status).toBe(201)
  })

  test('POST /contests rejects blank title', async () => {
    const res = await request(app)
      .post('/contests')
      .send({ title: '', is_active : true })

    expect(res.status).toBe(400)
    expect(res.body.error).toBe('Contest title is required and cannot be blank')
  })

  test('POST /contests rejects empty is_active status', async () => {
    const res = await request(app)
      .post('/contests')
      .send({ title: 'Contest' })

    expect(res.status).toBe(400)
    expect(res.body.error).toBe('is_active can only be true or false')
  })

  test('POST /contests rejects non-boolean is_active status', async () => {
    const res = await request(app)
      .post('/contests')
      .send({ title: 'Contest', is_active : 1 })

    expect(res.status).toBe(400)
    expect(res.body.error).toBe('is_active can only be true or false')
  })

  test('POST /contests handles DB error', async () => {
    mockedCreateContest.mockRejectedValue(new Error('DB error'))

    const res = await request(app)
      .post('/contests')
      .send({ title: 'Valid Title', is_active : true })

    expect(res.status).toBe(500)
    expect(res.body.error).toBe('DB error')
  })

  // ------------------------------
  // GET /contests/:id
  // ------------------------------
  test('GET /contests/:id returns a contest', async () => {
    mockedGetContests.mockResolvedValue([{ id: '123', title: 'Contest', canWrite: [], is_active : true }])

    const res = await request(app).get('/contests/123')

    expect(res.status).toBe(200)
    expect(res.body.title).toBe('Contest')
    expect(res.body.is_active).toBe(true)
  })

  test('GET /contests/:id returns contest number', async () => {
    mockedGetContests.mockResolvedValue([{ id: '123', title: 'Contest', number: 4, canWrite: [], is_active : true }])

    const res = await request(app).get('/contests/123')

    expect(res.status).toBe(200)
    expect(res.body.number).toBe(4)
  })

  test('GET /contests/:id returns 404 if not found', async () => {
    mockedGetContests.mockResolvedValue([])

    const res = await request(app).get('/contests/999')

    expect(res.status).toBe(404)
    expect(res.body.error).toBe('Contest not found')
  })

  test('GET /contests/:id handles DB error', async () => {
    mockedGetContests.mockRejectedValue(new Error('DB error'))

    const res = await request(app).get('/contests/123')

    expect(res.status).toBe(500)
    expect(res.body.error).toBe('DB error')
  })

  // ------------------------------
  // PUT /contests/:id
  // ------------------------------
  test('PUT /contests/:id updates contest', async () => {
    mockedGetContests.mockResolvedValue([{ id: '1', title: 'Old', canWrite: [], is_active : true }])
    mockedUpdateContest.mockResolvedValue(undefined)

    const res = await request(app)
      .put('/contests/1')
      .send({ title: 'New Title' })

    expect(res.status).toBe(200)
    expect(res.body.title).toBe('New Title')
  })

  test('PUT /contests/:id updates contest number', async () => {
    mockedGetContests.mockResolvedValue([{ id: '1', title: 'Old', number: 1, canWrite: [], is_active : true }])
    mockedUpdateContest.mockResolvedValue(undefined)

    const res = await request(app)
      .put('/contests/1')
      .send({ number: 5 })

    expect(res.status).toBe(200)
    expect(res.body.number).toBe(5)
    expect(mockedUpdateContest).toHaveBeenCalledWith({
      id: '1',
      title: 'Old',
      number: 5,
      canWrite: [], is_active : true
    })
  })

  test('PUT /contests/:id keeps paid courses authorization-only and allows making them free', async () => {
    mockedUpdateContest.mockClear()
    mockedGetContests.mockResolvedValue([{
      id: '1', title: 'Paid', canWrite: [], is_active: true, paid_access: true, authorized_only: true,
    }])
    mockedUpdateContest.mockResolvedValue(undefined)

    const rejected = await request(app).put('/contests/1').send({ authorized_only: false })
    expect(rejected.status).toBe(400)
    expect(mockedUpdateContest).not.toHaveBeenCalled()

    const accepted = await request(app).put('/contests/1')
      .send({ authorized_only: false, paid_access: false })
    expect(accepted.status).toBe(200)
    expect(accepted.body).toMatchObject({ authorized_only: false, paid_access: false })
  })

  test('PUT /contests/:id returns 404 for nonexistent contest', async () => {
    mockedGetContests.mockResolvedValue([])

    const res = await request(app)
      .put('/contests/1')
      .send({ title: 'Anything' })

    expect(res.status).toBe(404)
    expect(res.body.error).toBe('Contest not found')
  })

  test('PUT /contests/:id handles DB error', async () => {
    mockedGetContests.mockResolvedValue([{ id: '1', title: 'Old', canWrite: [], is_active : true }])
    mockedUpdateContest.mockRejectedValue(new Error('DB error'))

    const res = await request(app)
      .put('/contests/1')
      .send({ title: 'New' })

    expect(res.status).toBe(500)
    expect(res.body.error).toBe('DB error')
  })

  test('DELETE contests/:id Возвращает 404 если курс не найден', async () => {
    mockedGetContests.mockResolvedValue([])
    
    const res = await request(app).delete('/contests/100')

    expect(res.status).toBe(404)
    expect(res.body).toEqual({ error: 'Contest not found' })
  })

describe('DELETE /contests/:contestId', () => {

  test('Возвращает 404 если курс не найден', async () => {
    mockedGetContests.mockResolvedValue([])

    const res = await request(app).delete('/contests/abc')

    expect(res.status).toBe(404)
    expect(res.body).toEqual({ error: 'Contest not found' })
  })

  test('Успешное удаление курса вместе с задачами и тестами', async () => {
    mockedGetContests.mockResolvedValue([
      { id: '10', title: 'Contest', canWrite: [], is_active : true }
    ])

    mockedGetTasks.mockResolvedValue([
      {
        id: 't1', 
        contest_id: '10',
        name: '',
        text: ''
      },
      {
        id: 't2',
        contest_id: '10',
        name: '',
        text: ''
      },
      {
        id: 't3',
        contest_id: '999',
        name: '',
        text: ''
      } // не из этого курса
    ])

    mockedGetTests.mockResolvedValue([
      {
        id: 'x1', 
        task_id: 't1',
        input: '',
        expected_output: ''
      },
      {
        id: 'x2', 
        task_id: 't2',
        input: '',
        expected_output: ''
      },
      {
        id: 'x3', 
        task_id: 'zzz',
        input: '',
        expected_output: ''
      }
    ])

    mockedDeleteTask.mockResolvedValue(undefined)
    mockedDeleteTest.mockResolvedValue(undefined)
    mockedDeleteContest.mockResolvedValue(undefined)

    const res = await request(app).delete('/contests/10')

    expect(res.status).toBe(204)

    expect(mockedDeleteTest).not.toHaveBeenCalled()

    expect(mockedDeleteTask).toHaveBeenCalledTimes(2)
    expect(mockedDeleteTask).toHaveBeenCalledWith('t1')
    expect(mockedDeleteTask).toHaveBeenCalledWith('t2')

    expect(mockedDeleteContest).toHaveBeenCalledWith('10')
  })

  test('Возвращает 500 при ошибке удаления курса', async () => {
    mockedGetContests.mockResolvedValue([{
      id: '10',
      title: '',
      canWrite: [], is_active : true
    }])

    mockedGetTasks.mockResolvedValue([])
    mockedGetTests.mockResolvedValue([])

    mockedDeleteContest.mockRejectedValue(new Error('DB failure'))

    const res = await request(app).delete('/contests/10')

    expect(res.status).toBe(500)
    expect(res.body).toEqual({ error: 'DB failure' })
  })
  })

  describe('GET contests/:id/tasks', () => {


  test('GET /contests/:contestId/tasks возвращает список задач курса', async () => {
    mockedGetContests.mockResolvedValue([
      { id: '10', title: 'Contest 10', canWrite: [], is_active : true }
    ])

    const tasks = [
      {
        id: 't1', 
        contest_id: '10',
        name: '',
        text: ''
      },
      {
        id: 't2', contest_id: '10',
        name: '',
        text: ''
      },
      /*
      {
        id: 't3', contest_id: '20',
        name: '',
        text: ''
      }
        */
    ]

    mockedGetTasks.mockResolvedValue(tasks)

    const res = await request(app).get('/contests/10/tasks')

    expect(res.status).toBe(200)
    expect(res.body).toEqual(tasks)
  })

  test('GET /contests/:contestId/tasks возвращает 404 если курс не найден', async () => {
    mockedGetContests.mockResolvedValue([
      { id: '1', title: 'Other contest', canWrite: [], is_active : true }
    ])

    const res = await request(app).get('/contests/10/tasks')

    expect(res.status).toBe(404)
    expect(res.body.error).toBe('Contest not found')
  })

  test('GET /contests/:contestId/tasks возвращает 500 если getContests выбросил ошибку', async () => {
    mockedGetContests.mockRejectedValue(new Error('DB error in getContests'))

    const res = await request(app).get('/contests/10/tasks')

    expect(res.status).toBe(500)
    expect(res.body.error).toBe('DB error in getContests')
  })

  test('GET /contests/:contestId/tasks возвращает 500 если getTasks выбросил ошибку', async () => {
    mockedGetContests.mockResolvedValue([
      { id: '10', title: 'Contest 10', canWrite: [], is_active : true }
    ])

    mockedGetTasks.mockRejectedValue(new Error('DB error in getTasks'))

    const res = await request(app).get('/contests/10/tasks')

    expect(res.status).toBe(500)
    expect(res.body.error).toBe('DB error in getTasks')
  })


  })

describe('POST contests/:id/tasks', () => {

  beforeEach(() => {
    jest.clearAllMocks()
  })

  test('Should create task successfully', async () => {
    mockedGetContests.mockResolvedValue([{
      id: '1',
      title: '',
      canWrite: [], is_active : true
    }])
    mockedCreateTask.mockResolvedValue()

    jest.mock('uuid', () => ({ v4: () => 'test123' }))

    const res = await request(app)
      .post('/contests/1/tasks')
      .send({
        name: 'Task A',
        text: 'Read this',
        answer_type: 'theory'
      })

    expect(res.status).toBe(201)

    expect(res.body.id).toBeDefined()

    const { id, ...rest } = res.body

    expect(rest).toEqual({
      contest_id: '1',
      name: 'Task A',
      text: 'Read this'
    })
  })

  test('Should create task successfully with number_in_contest', async () => {
    mockedGetContests.mockResolvedValue([{
      id: '1',
      title: '',
      canWrite: [], is_active : true
    }])
    mockedCreateTask.mockResolvedValue()

    const res = await request(app)
      .post('/contests/1/tasks')
      .send({
        name: 'Task A',
        number_in_contest: 3,
        text: 'Read this',
        answer_type: 'theory'
      })

    expect(res.status).toBe(201)
    expect(res.body.number_in_contest).toBe(3)
    expect(mockedCreateTask).toHaveBeenCalledWith(expect.objectContaining({
      contest_id: '1',
      name: 'Task A',
      number_in_contest: 3,
      text: 'Read this'
    }))
    expect(res.body).not.toHaveProperty('answer_type')
  })


  test('should return 404 if contest does not exist', async () => {
    mockedGetContests.mockResolvedValue([])

    const res = await request(app)
      .post('/contests/1/tasks')
      .send({})

    expect(res.status).toBe(404)
    expect(res.body.error).toBe('Contest not found')
  })


  test('should return 400 when name is missing', async () => {
    mockedGetContests.mockResolvedValue([{
      id: '1',
      title: '',
      canWrite: [], is_active : true
    }])

    const res = await request(app)
      .post('/contests/1/tasks')
      .send({
        text: 'Some text',
        answer_type: 'code'
      })

    expect(res.status).toBe(400)
    expect(res.body.error).toBe('Task name cannot be empty')
  })


  test('should return 400 when name is empty string', async () => {
    mockedGetContests.mockResolvedValue([{
      id: '1',
      title: '',
      canWrite: [], is_active : true
    }])

    const res = await request(app)
      .post('/contests/1/tasks')
      .send({
        name: '   ',
        text: 'Some text',
        answer_type: 'code'
      })

    expect(res.status).toBe(400)
    expect(res.body.error).toBe('Task name cannot be empty')
  })


  test('should return 400 when text is missing', async () => {
    mockedGetContests.mockResolvedValue([{
      id: '1',
      title: '',
      canWrite: [], is_active : true
    }])

    const res = await request(app)
      .post('/contests/1/tasks')
      .send({
        name: 'Task',
        answer_type: 'code'
      })

    expect(res.status).toBe(400)
    expect(res.body.error)
      .toBe('Task text is required. Task text cannot be empty')
  })


  test('should create theory when answer_type is missing', async () => {
    mockedGetContests.mockResolvedValue([{
      id: '1',
      title: '',
      canWrite: [], is_active : true
    }])

    const res = await request(app)
      .post('/contests/1/tasks')
    .send({
      name: 'Task',
      text: 'Text'
    })

    expect(res.status).toBe(201)
    expect(res.body).not.toHaveProperty('answer_type')
    expect(res.body).not.toHaveProperty('task_data')
  })


  test('should return 400 when answer_type is empty', async () => {
    mockedGetContests.mockResolvedValue([{
      id: '1',
      title: '',
      canWrite: [], is_active : true
    }])

    const res = await request(app)
      .post('/contests/1/tasks')
      .send({
        name: 'Task',
        text: 'Text',
        answer_type: '  '
      })

    expect(res.status).toBe(400)
  })


  test('should return 400 for invalid answer_type', async () => {
    mockedGetContests.mockResolvedValue([{
      id: '1',
      title: '',
      canWrite: [], is_active : true
    }])

    const res = await request(app)
      .post('/contests/1/tasks')
      .send({
        name: 'Task',
        text: 'Text',
        answer_type: 'wrong'
      })

    expect(res.status).toBe(400)
  })

  test.each([
    ['negative', -1],
    ['string', '1']
  ])('should return 400 when number_in_contest is %s', async (_, number_in_contest) => {
    mockedGetContests.mockResolvedValue([{
      id: '1',
      title: '',
      canWrite: [], is_active : true
    }])

    const res = await request(app)
      .post('/contests/1/tasks')
      .send({
        name: 'Task',
        number_in_contest,
        text: 'Text',
        answer_type: 'theory'
      })

    expect(res.status).toBe(400)
    expect(res.body.error).toBe('Task number in contest should be empty or a non-negative number')
    expect(mockedCreateTask).not.toHaveBeenCalled()
  })


  })

  describe('GET /tasks/:taskId', () => {

    
  beforeEach(() => {
    jest.clearAllMocks()
    // console.log('Before test calls:', mockedGetTasks.mock.calls.length)
  })


    afterEach(() => {
      jest.clearAllMocks()
    })

    test('должен вернуть задачу по id', async () => {

    mockedGetContests.mockResolvedValue([{
      id: '1',
      title: '',
      canWrite: [], is_active : true
    }]) 

      const mockTasks = [
        { id: '1', contest_id : '1', name: 'A', text: 'T' },
        { id: '2', contest_id : '1', name: 'B', text: 'U', answer_type: 'choice' as const,
          task_data: { answers: ['A'], correct_answer: 0 } }
      ]
      
      mockedGetTasks.mockResolvedValue(mockTasks)

      const res = await request(app).get('/tasks/1')

      expect(res.status).toBe(200)
      expect(res.body).toEqual(mockTasks[0])

      
      // console.log('After test calls:', mockedGetTasks.mock.calls.length)


      expect(mockedGetTasks).toHaveBeenCalledTimes(1)
      expect(logger.info).toHaveBeenCalled()
    })

    test('должен вернуть 404 если задачи нет', async () => {
      mockedGetTasks.mockResolvedValue([])

      const res = await request(app).get('/tasks/10')

      expect(res.status).toBe(404)
      expect(res.body).toEqual({ error: 'Task not found' })

      expect(logger.error).toHaveBeenCalled()
    })

    test('должен вернуть 500 при ошибке getTasks', async () => {
      mockedGetTasks.mockRejectedValue(new Error('DB error'))

      const res = await request(app).get('/tasks/5')

      expect(res.status).toBe(500)
      expect(res.body).toEqual({ error: 'Failed to read task' })

      expect(logger.error).toHaveBeenCalled()
    })

    test('checks contest access and hides answers from the viewer and task list', async () => {
      const contest = { id: '1', title: 'Contest', canWrite: [], is_active: true, authorized_only: true }
      mockedGetContests.mockResolvedValue([contest])
      mockedGetTasks.mockResolvedValue([{
        id: 'task', contest_id: '1', name: 'Choice', text: 'Question', answer_type: 'choice',
        task_data: { answers: ['A', 'B'], correct_answer: 1 },
      }])
      jest.mocked(verifyToken).mockResolvedValue({ realm_access: { roles: ['student'] } })
      expect((await request(app).get('/tasks/task')).status).toBe(401)
      expect((await request(app).get('/contests/1/tasks')).status).toBe(401)
      const viewed = await request(app).get('/tasks/task').set('Authorization', 'Bearer student')
      expect(viewed.status).toBe(200)
      expect(viewed.body.task_data).toEqual({ answers: ['A', 'B'] })
      const listed = await request(app).get('/contests/1/tasks').set('Authorization', 'Bearer student')
      expect(listed.status).toBe(200)
      expect(listed.body[0]).not.toHaveProperty('task_data')
      expect((await request(app).get('/tasks/task/teacher').set('Authorization', 'Bearer student')).status).toBe(403)

      mockedGetContests.mockResolvedValue([{ ...contest, is_active: false }])
      expect((await request(app).get('/tasks/task').set('Authorization', 'Bearer student')).status).toBe(403)
      jest.mocked(verifyToken).mockResolvedValue({ realm_access: { roles: ['teacher'] } })
      expect((await request(app).get('/tasks/task').set('Authorization', 'Bearer teacher')).status).toBe(200)
      const editable = await request(app).get('/tasks/task/teacher').set('Authorization', 'Bearer teacher')
      expect(editable.body.task_data.correct_answer).toBe(1)
    })

    test('checks paid course access on the lesson and course program', async () => {
      mockedGetContests.mockResolvedValue([{
        id: 'assembly', title: 'Assembly', canWrite: ['author@example.com'], is_active: true, paid_access: true,
      }])
      mockedGetTasks.mockResolvedValue([{
        id: 'lesson', contest_id: 'assembly', name: 'Lesson', text: 'Course content',
      }])
      jest.mocked(verifyToken).mockResolvedValue({ realm_access: { roles: ['student'] } })
      const env = jest.replaceProperty(process, 'env', { ...process.env, AGENT_API_UPSTREAM: 'http://bravo-api:8000' })
      const agent = jest.spyOn(global, 'fetch')
      try {
        expect((await request(app).get('/tasks/lesson')).status).toBe(401)
        expect(agent).not.toHaveBeenCalled()
        agent.mockResolvedValueOnce(Response.json({ course_id: 'assembly', allowed: false }))
        expect((await request(app).get('/tasks/lesson').set('Authorization', 'Bearer student')).status).toBe(403)
        const scheduled = { access_from: '2099-09-01', access_until: '2099-12-31' }
        agent.mockResolvedValueOnce(Response.json({ course_id: 'assembly', allowed: false, scheduled }))
        const upcoming = await request(app).get('/contests/assembly/tasks').set('Authorization', 'Bearer student')
        expect(upcoming.status).toBe(403)
        expect(upcoming.body.scheduled).toEqual(scheduled)
        agent.mockResolvedValueOnce(new Response(null, { status: 401 }))
        expect((await request(app).get('/contests/assembly/tasks').set('Authorization', 'Bearer student')).status).toBe(403)
        agent.mockResolvedValueOnce(Response.json({ course_id: 'other', allowed: true }))
        expect((await request(app).get('/tasks/lesson').set('Authorization', 'Bearer student')).status).toBe(503)
        agent.mockResolvedValueOnce(Response.json({ course_id: 'assembly', allowed: true }))
        const program = await request(app).get('/contests/assembly/tasks').set('Authorization', 'Bearer student')
        expect(program.status).toBe(200)
        expect(program.body[0].id).toBe('lesson')
        expect(agent).toHaveBeenCalledWith(new URL('http://bravo-api:8000/api/courses/assembly/access/'),
          expect.objectContaining({ headers: { Authorization: 'Bearer student' } }))
      } finally {
        agent.mockRestore()
        env.restore()
      }
    })

    test('grants an active paid course to a student added to canRead', async () => {
      mockedGetContests.mockResolvedValue([{
        id: 'assembly', title: 'Assembly', canRead: ['student@example.com'], canWrite: ['author@example.com'],
        is_active: true, paid_access: true,
      }])
      mockedGetTasks.mockResolvedValue([{
        id: 'lesson', contest_id: 'assembly', name: 'Lesson', text: 'Course content',
      }])
      jest.mocked(verifyToken).mockResolvedValue({
        email: 'Student@Example.com', realm_access: { roles: ['student'] },
      })
      const agent = jest.spyOn(global, 'fetch')
      try {
        const program = await request(app).get('/contests/assembly/tasks').set('Authorization', 'Bearer student')
        expect(program.status).toBe(200)
        expect(program.body[0].id).toBe('lesson')
        expect(agent).not.toHaveBeenCalled()
      } finally {
        agent.mockRestore()
      }
    })

    test('returns only configured examples to viewers and all tests to teachers', async () => {
      mockedGetContests.mockResolvedValue([{ id: '1', title: 'Contest', canWrite: [], is_active: true }])
      mockedGetTasks.mockResolvedValue([{
        id: 'code', contest_id: '1', name: 'Code', text: 'Question', answer_type: 'code', task_data: { tests_shown: 1 },
      }])
      mockedGetTests.mockResolvedValue([
        { id: 'one', task_id: 'code', input: 'example', expected_output: '1' },
        { id: 'two', task_id: 'code', input: 'hidden', expected_output: '2' },
      ])
      const viewed = await request(app).get('/tasks/code')
      expect(viewed.body.task_data.tests).toEqual([{ input: 'example', expected_output: '1' }])
      expect((await request(app).get('/tasks/code/teacher')).status).toBe(401)
      jest.mocked(verifyToken).mockResolvedValue({ realm_access: { roles: ['teacher'] } })
      const editable = await request(app).get('/tasks/code/teacher').set('Authorization', 'Bearer teacher')
      expect(editable.body.task_data.tests.map(({ id }: { id: string }) => id)).toEqual(['one', 'two'])
    })
  })

describe('PUT /tasks/:taskId', () => {

  beforeEach(() => {
    jest.clearAllMocks()
    // console.log('Before test calls:', mockedGetTasks.mock.calls.length)
  })


  afterEach(() => {
    jest.clearAllMocks()
  })

  test('должен обновить задачу и вернуть 200', async () => {
    const existingTask = { id: '1', name: 'Old', contest_id: '1', text: '' }

    mockedGetTasks.mockResolvedValue([existingTask])
    mockedUpdateTask.mockResolvedValue()

    const newData = { name: 'New' }

    const res = await request(app)
      .put('/tasks/1')
      .send(newData)

    expect(res.status).toBe(200)
    expect(res.body).toEqual({ ...existingTask, ...newData })

    expect(mockedGetTasks).toHaveBeenCalledTimes(1)
    expect(mockedUpdateTask).toHaveBeenCalledTimes(1)
    expect(logger.info).toHaveBeenCalled()
  })

  test('should update number_in_contest to a non-negative number', async () => {
    const existingTask = { id: '1', name: 'Old', contest_id: '1', text: '' }

    mockedGetTasks.mockResolvedValue([existingTask])
    mockedUpdateTask.mockResolvedValue()

    const res = await request(app)
      .put('/tasks/1')
      .send({ number_in_contest: 2 })

    expect(res.status).toBe(200)
    expect(res.body).toEqual({ ...existingTask, number_in_contest: 2 })

    expect(mockedUpdateTask).toHaveBeenCalledTimes(1)
    expect(mockedUpdateTask).toHaveBeenCalledWith({
      ...existingTask,
      number_in_contest: 2
    })
  })

  test('должен вернуть 404 если задача не найдена', async () => {
    mockedGetTasks.mockResolvedValue([])

    const res = await request(app)
      .put('/tasks/1')
      .send({ name: 'X' })

    expect(res.status).toBe(404)
    expect(res.body).toEqual({ error: 'Task not found' })

    expect(mockedUpdateTask).not.toHaveBeenCalled()
    expect(logger.error).toHaveBeenCalled()
  })

  test.each([
    ['negative', -1],
    ['string', '1']
  ])('should return 400 when PUT number_in_contest is %s', async (_, number_in_contest) => {
    const existingTask = { id: '1', name: 'Old', contest_id: '1', text: '' }

    mockedGetTasks.mockResolvedValue([existingTask])

    const res = await request(app)
      .put('/tasks/1')
      .send({ number_in_contest })

    expect(res.status).toBe(400)
    expect(res.body.error).toBe('Task number in contest should be empty or a non-negative number')
    expect(mockedUpdateTask).not.toHaveBeenCalled()
  })

  test('должен вернуть 500 если updateTask бросает ошибку', async () => {
    const existingTask = { id: '1', name: 'Old', contest_id: '1', text: '' }
    
    mockedGetTasks.mockResolvedValue([existingTask])
    mockedUpdateTask.mockRejectedValue(new Error('Update failed'))

    const res = await request(app)
      .put('/tasks/1')
      .send({ name: 'B' })

    expect(res.status).toBe(500)
    expect(res.body).toEqual({ error: 'Update failed' })

    expect(mockedGetTasks).toHaveBeenCalledTimes(1)
    expect(mockedUpdateTask).toHaveBeenCalledTimes(1)
    expect(logger.error).toHaveBeenCalled()
  })
})

describe('DELETE /tasks/:taskId', () => {

  beforeEach(() => {
    jest.clearAllMocks()
  })

  test('Удаляет задачу и возвращает 204', async () => {
    const tasks = [{ id: '1', name: 'A', text: '', contest_id : '1', answer_type : 'choice' as const,
      task_data: { answers: ['A'], correct_answer: 0 } }]

    const tests = [
        { 
          id : '1',
          task_id : '1',
          input : '',
          expected_output : 'hello world!'
         },
        { 
          id : '2',
          task_id : '1',
          input : 'some input',
          expected_output : 'nothing'
        },
    ]

    mockedGetTasks.mockResolvedValue(tasks)
    mockedDeleteTask.mockResolvedValue()

    mockedGetTests.mockResolvedValue(tests)
    mockedDeleteTest.mockResolvedValue()

    const res = await request(app)
      .delete('/tasks/1')

    expect(res.status).toBe(204)
    expect(res.text).toBe('')

    expect(mockedGetTasks).toHaveBeenCalledTimes(1)
    expect(mockedGetTasks).toHaveBeenCalledWith()

    expect(mockedDeleteTask).toHaveBeenCalledTimes(1)
    expect(mockedDeleteTask).toHaveBeenCalledWith('1')
    
    expect(mockedDeleteTest).not.toHaveBeenCalled()
    expect(logger.info).toHaveBeenCalled()
  })

  test('Возвращает 404 если задача не найдена', async () => {
    mockedGetTasks.mockResolvedValue([])

    const res = await request(app)
      .delete('/tasks/1')

    expect(res.status).toBe(404)
    expect(res.body).toEqual({ error: 'Task not found' })

    expect(mockedDeleteTask).not.toHaveBeenCalled()
    expect(logger.error).toHaveBeenCalled()
  })

  test('Возвращает 500 если deleteTask выбрасывает ошибку', async () => {
    const tasks = [{ id: '1', name: 'A', text: '', contest_id : '1', answer_type : 'choice' as const,
      task_data: { answers: ['A'], correct_answer: 0 } }]
    mockedGetTasks.mockResolvedValue(tasks)
    mockedDeleteTask.mockRejectedValue(new Error('Deletion failed'))

    const res = await request(app)
      .delete('/tasks/1')

    expect(res.status).toBe(500)
    expect(res.body).toEqual({ error: 'Deletion failed' })

    expect(mockedGetTasks).toHaveBeenCalledTimes(1)
    expect(mockedDeleteTask).toHaveBeenCalledTimes(1)
    expect(logger.error).toHaveBeenCalled()
  })
})

describe('GET /tasks/:taskId/tests', () => {

  beforeEach(() => {
    jest.clearAllMocks()
  })

  test('Возвращает 200 и список тестов для задачи', async () => {
    const task = { id: '1', name: 'A', text : '', answer_type : 'text' as const, contest_id : '1',
      task_data: { correct_answers: ['A'] } }
    const tasks = [task]
    const tests = [
      { id: 't1', task_id: '1', input: '1', expected_output: '2' },
      { id: 't2', task_id: '2', input: '3', expected_output: '4' }
    ]

    mockedGetTasks.mockResolvedValue(tasks)
    mockedGetTests.mockResolvedValue(tests)

    const res = await request(app)
      .get('/tasks/1/tests')

    expect(res.status).toBe(200)
    expect(res.body).toEqual([
      { id: 't1', task_id: '1', input: '1', expected_output: '2' }
    ])

    expect(mockedGetTasks).toHaveBeenCalledTimes(1)
    expect(mockedGetTests).toHaveBeenCalledTimes(1)
    expect(logger.info).toHaveBeenCalled()
  })

  test('Возвращает 404 если задача не найдена', async () => {
    mockedGetTasks.mockResolvedValue([])

    const res = await request(app)
      .get('/tasks/123/tests')

    expect(res.status).toBe(404)
    expect(res.body).toEqual({ error: 'Task not found' })

    expect(mockedGetTests).not.toHaveBeenCalled()
    expect(logger.error).toHaveBeenCalled()
  })

  test('Возвращает 200 если тестов нет (пустой список)', async () => {
    const task = { id: '1', name: 'A', text : '', contest_id : '1' }
    mockedGetTasks.mockResolvedValue([task])
    mockedGetTests.mockResolvedValue([])

    const res = await request(app)
      .get('/tasks/1/tests')

    expect(res.status).toBe(200)
    expect(res.body).toEqual([])

    expect(mockedGetTasks).toHaveBeenCalled()
    expect(mockedGetTests).toHaveBeenCalled()
    expect(logger.info).toHaveBeenCalled()
  })
})

describe('POST /tasks/:taskId/tests', () => {
  const url = (id : string) => `/tasks/${id}/tests`

  beforeEach(() => {
    jest.clearAllMocks()
  })

  test('успешное создание теста', async () => {
    const taskId = 'task1'
    const body = { input: '1 2', output: '3' }

    mockedGetTasks.mockResolvedValue([{
      id: taskId, 
      contest_id: '1',
      name: 'Task1',
      text: 'Task1 text1'
    }])
    mockedCreateTest.mockResolvedValue()

    const res = await request(app)
      .post(url(taskId))
      .send(body)

    expect(res.status).toBe(201)
    expect(res.body.task_id).toBe(taskId)
    expect(createTest).toHaveBeenCalledTimes(1)
  })

  test('задача не найдена', async () => {
    mockedGetTasks.mockResolvedValue([])

    const res = await request(app)
      .post(url('unknown'))
      .send({ input: '1', output: '1' })

    expect(res.status).toBe(404)
    expect(res.body.error).toBe('Task not found')
    expect(createTest).not.toHaveBeenCalled()
  })

  test('ошибка внутри try/catch', async () => {
    mockedGetTasks.mockRejectedValue(new Error('DB error'))

    const res = await request(app)
      .post(url('taskX'))
      .send({ input: 'a', output: 'b' })

    expect(res.status).toBe(500)
    expect(res.body.error).toBe('DB error')
  })
})

describe('GET /tests/:idTest', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('Успешное получение теста по id', async () => {
    const mockTest = { id: '123', task_id : '', input : '', expected_output : '' };
    mockedGetTests.mockResolvedValue([mockTest]);

    const res = await request(app).get('/tests/123');

    expect(res.status).toBe(200);
    expect(res.body).toEqual(mockTest);

    expect(logger.info).toHaveBeenCalledWith('GET /tests/123');
    expect(logger.info).toHaveBeenCalledWith(
      'GET /tests/123. Get test successful. New test: ' + JSON.stringify(mockTest)
    );
  });

  test('Тест не найден', async () => {
    mockedGetTests.mockResolvedValue([{
      id: '1',
      task_id: '',
      input: '',
      expected_output: ''
    }, {
      id: '2',
      task_id: '',
      input: '',
      expected_output: ''
    }]);

    const res = await request(app).get('/tests/999');

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Test not found' });

    expect(logger.error).toHaveBeenCalledWith(
      'GET /tests/999. Test not found'
    );
  });

  test('Пустой массив тестов приводит к "не найден"', async () => {
    mockedGetTests.mockResolvedValue([]);

    const res = await request(app).get('/tests/555');

    expect(res.status).toBe(404);
    expect(res.body.error).toBe('Test not found');
  });

  /*
  test('authenticateTeacher блокирует доступ при отсутствии авторизации', async () => {
    jest.doMock('../routes/authenticate', () => {
      return (_ : any, res : any) => res.status(401).json({ error: 'Unauthorized' });
    });
    const appReloaded = express()
    app.use(express.json())
    appReloaded.use(contestsRouter, tasksRouter, testsRouter)

    const res = await request(appReloaded).get('/tests/123');

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: 'Unauthorized' });
  });
  */

  test('Корректность обработки некорректного формата getTests', async () => {
    mockedGetTests.mockResolvedValue([]);

    const res = await request(app).get('/tests/222');

    expect(res.status).toBe(404);
    expect(res.body.error).toBe('Test not found');
  });
});

describe('PUT /tests/:idTest', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  test('Успешное обновление теста', async () => {
    const existingTest = { id: '123', task_id : '1', input : '', expected_output: 'Old' };
    const updatedPayload = { expected_output: 'New title' };

    mockedGetTests.mockResolvedValue([existingTest]);
    mockedUpdateTest.mockResolvedValue();

    const res = await request(app)
      .put('/tests/123')
      .send(updatedPayload);

    expect(res.status).toBe(200);
    expect(res.body.expected_output).toBe('New title');

    expect(mockedUpdateTest).toHaveBeenCalledTimes(1)
    expect(mockedUpdateTest).toHaveBeenCalledWith({
      ...existingTest,
      expected_output: 'New title'
    });
  });

  test('Тест не найден (404)', async () => {
    mockedGetTests.mockResolvedValue([]);

    const res = await request(app)
      .put('/tests/999')
      .send({ expected_output: 'x' });

    expect(res.status).toBe(404);
    expect(res.body.error).toBe('Test not found');
  });

  test('Ошибка обновления (500)', async () => {
    const existingTest = { id: '123', input : '', task_id : '', expected_output: 'Old' };

    mockedGetTests.mockResolvedValue([existingTest]);
    mockedUpdateTest.mockRejectedValue(new Error('DB error'));

    const res = await request(app)
      .put('/tests/123')
      .send({ expected_output: 'New' });

    expect(res.status).toBe(500);
    expect(res.body.error).toContain('DB error');
  });


});

describe('DELETE /tests/:idTest', () => {

  beforeEach(() => {

    jest.clearAllMocks();
  });

  test('успешное удаление теста', async () => {
    mockedGetTests.mockResolvedValue([
      { id: '123', task_id : '1', input : '', expected_output: 'Demo' }
    ]);

    mockedDeleteTest.mockResolvedValue();

    const res = await request(app).delete('/tests/123');

    expect(res.status).toBe(204);
    expect(res.text).toBe('');

    expect(getTests).toHaveBeenCalledTimes(1);
    expect(deleteTest).toHaveBeenCalledWith('123');
    expect(logger.info).toHaveBeenCalled();
  });

  test('удаление несуществующего теста', async () => {
    mockedGetTests.mockResolvedValue([
      { id: '999', task_id : '1', input : '', expected_output: 'Other' }
    ]);

    const res = await request(app).delete('/tests/123');

    expect(res.status).toBe(404);
    expect(res.body.error).toBe('Test not found');

    expect(deleteTest).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalled();
  });

  test('ошибка при deleteTest', async () => {
    mockedGetTests.mockResolvedValue([
      { id: '123', task_id : '1', input : '', expected_output: 'Demo' }
    ]);

    mockedDeleteTest.mockRejectedValue(new Error('DB failure'));

    const res = await request(app).delete('/tests/123');

    expect(res.status).toBe(500);
    expect(res.body.error).toBe('DB failure');

    expect(logger.error).toHaveBeenCalled();
  });
});

})

test.each([
  [null, 401],
  [{ realm_access: { roles: ['student'] } }, 403],
  [{ realm_access: { roles: ['teacher'] } }, 204],
] as const)('authoring access checks teacher credentials (%s)', async (claims, status) => {
  jest.mocked(verifyToken).mockResolvedValue(claims)
  const response = await request(app).get('/authoring/access').set('Authorization', 'Bearer test-token')
  expect(response.status).toBe(status)
})
