import { Router, type Request, type Response } from 'express'
import type { Contest } from '../../models/contest'
import { verifyToken } from '../verifyToken'
import { v4 as uuid } from 'uuid'
import type { Task, TaskCreate } from '../../models/task'
import { getContests } from '../../mongo/contests'
import { getTasks, createTask, updateTask, deleteTask } from '../../mongo/tasks'
import { authenticateTeacher } from '../authenticate'
import logger from '../../logger/logger'
import { authenticateInternal } from '../internal'
import { templateSolution } from '../../riscvReferences'
import { cachedTests, forEditor, isPairs, prepareCode, ReferenceError } from '../../reference'

const router = Router()
const validTopic = (value: unknown) => value === undefined || value === '' ||
  (typeof value === 'string' && /^[a-z][a-z0-9-]{0,31}$/.test(value))

type LegacyTaskInput = Partial<Omit<TaskCreate, 'answer_type'>> & {
  name?: string
  text?: string
  number_in_contest?: number
  learning_topic?: string
  answer_type?: string | null
  task_data?: unknown
  reference_template?: string
}

function normalizeTaskInput(input: LegacyTaskInput) {
  const normalized = { ...input } as Record<string, unknown>
  delete normalized.reference_template
  delete normalized._id
  if (input.answer_type === undefined || input.answer_type === null || input.answer_type === 'theory') {
    delete normalized.answer_type
    delete normalized.task_data
  } else if (input.answer_type === 'multichoice') {
    normalized.answer_type = 'choice'
  }
  return normalized
}

async function canViewContest(contest: Contest, req: Request, res: Response) {
  res.set('Cache-Control', 'private, no-store')
  if (contest.is_active && !contest.authorized_only && !contest.paid_access) return true
  const token = req.headers.authorization?.match(/^Bearer\s+(\S+)$/i)?.[1]
  const user = token ? await verifyToken(token) : null
  if (!user) {
    res.status(401).json({ error: 'Sign in to view this contest' })
    return false
  }
  const roles = (user.realm_access as { roles?: string[] } | undefined)?.roles
  const email = typeof user.email === 'string' ? user.email.trim().toLowerCase() : ''
  if (contest.is_active && email && contest.canRead?.some(reader => reader.trim().toLowerCase() === email)) {
    return true
  }
  if (!contest.paid_access) {
    if (contest.is_active || roles?.includes('teacher')) return true
    res.status(403).json({ error: 'This contest is inactive' })
    return false
  }
  if (roles?.includes('teacher') && email && contest.canWrite?.some(writer => writer.trim().toLowerCase() === email)) return true
  if (!contest.is_active) {
    res.status(403).json({ error: 'This contest is inactive' })
    return false
  }
  const upstream = process.env.AGENT_API_UPSTREAM
  if (upstream) {
    try {
      const url = new URL('api/courses/' + encodeURIComponent(contest.id) + '/access/', upstream.replace(/\/?$/, '/'))
      const response = await fetch(url, {
        headers: { Authorization: 'Bearer ' + token }, redirect: 'error', signal: AbortSignal.timeout(5000),
      })
      if (response.ok) {
        const result = await response.json()
        if (result.course_id === contest.id && typeof result.allowed === 'boolean') {
          if (result.allowed) return true
          if (result.scheduled?.access_from && result.scheduled?.access_until) {
            res.status(403).json({ error: 'Course has not started', scheduled: result.scheduled })
            return false
          }
          res.status(403).json({ error: 'Course purchase required' })
          return false
        }
      } else if (response.status === 401 || response.status === 403) {
        // The course token was already verified above. An upstream denial means
        // that paid access is absent, not that the browser session is signed out.
        res.status(403).json({ error: 'Course purchase required' })
        return false
      }
    } catch {
      // The gate stays closed when the access service cannot be reached.
    }
  }
  res.status(503).json({ error: 'Course access service unavailable' })
  return false
}

function toViewTask(task: Task) {
  const { id, contest_id, name, number_in_contest, text, answer_type } = task
  const task_data = 'task_data' in task ? task.task_data : undefined
  const view = { id, contest_id, name, number_in_contest, text, answer_type }
  if (!task_data || !answer_type) return view

  const scoring = { points: task_data.points, attempts: task_data.attempts }
  if (answer_type === 'choice' && 'answers' in task_data) {
    const answers = 'correct_answer' in task_data
      ? task_data.answers
      : task_data.answers.map(({ answer }) => ({ answer }))
    return { ...view, task_data: { ...scoring, answers } }
  }
  if (answer_type === 'text') return { ...view, task_data: scoring }
  if (answer_type === 'code' && !('answers' in task_data) && !('correct_answers' in task_data)) {
    const { time_limit_ms, memory_limit_kb, previewTests, languages, input_data_format, output_data_format } = task_data
    return { ...view, task_data: { ...scoring, time_limit_ms, memory_limit_kb, languages, input_data_format, output_data_format,
      previewTests: previewTests?.map(({ input, output }) => ({ input, output })) ?? [] } }
  }
  return view
}

router.get('/internal/tasks/:taskId', authenticateInternal, async (req, res) => {
  try {
    const task = (await getTasks(req.params.taskId)).find(item => item.id === req.params.taskId)
    if (!task) return res.status(404).json({ error: 'Task not found' })
    if (task.answer_type !== 'code') return res.json(task)
    const tests = cachedTests(task.task_data)
    if (!tests.length) return res.status(409).json({ error: 'Нет ответов для проверки. Сохраните задачу с эталоном.' })
    const { points, time_limit_ms, languages } = task.task_data
    res.json({ ...task, task_data: { points, time_limit_ms, languages, tests } })
  } catch (error) {
    logger.error(`GET /internal/tasks/${req.params.taskId}. ${(error as Error).message}`)
    res.status(500).json({ error: 'Failed to read task' })
  }
})

router.get('/contests/:contestId/tasks', async (req, res) => {
  const { contestId } = req.params

  const requestString = `GET /contests/${contestId}/tasks`

  try {

  const contests = await getContests()
  const contest = contests.find(c => c.id === contestId)

  if (!contest) {
    const error = 'Contest not found'

    logger.error(requestString + '. ' + error)
    return res.status(404).json({ error })
  }

  if (!(await canViewContest(contest, req, res))) return
  const tasks = await getTasks()

  const list = tasks
    .filter(t => t.contest_id == contestId)
    .map(({ id, contest_id, name, number_in_contest, learning_topic, text, answer_type }) => ({
      id, contest_id, name, number_in_contest, learning_topic, text, answer_type,
    }))

  logger.info(requestString + '. OK')
  res.status(200).json(list)
  }
  catch (err : any) {
    const error = (err as Error).message

    logger.error(requestString + '. ' + error)
    res.status(500).json({ error })
  }
})

router.post('/contests/:contestId/tasks', authenticateTeacher, async (req, res) => {
  const { contestId } = req.params

  const requestString = `POST /contests/${contestId}/tasks`
  logger.info(requestString)

  const contests = await getContests()
  const contest = contests.find(c => c.id === contestId)

  if (!contest) {
    const error = 'Contest not found'

    logger.error(`${requestString}. ${error}`)
    return res.status(404).json({ error })
  }

  const body = req.body as LegacyTaskInput

  if (!body.name || body.name.trim() == '') {
    const error = 'Task name cannot be empty'

    logger.error(`${requestString}. ${error}`)
    return res.status(400).json({ error })
  }

  if (!body.text || body.text.trim() == '') {
    const error = 'Task text is required. Task text cannot be empty'

    logger.error(`${requestString}. ${error}`)
    return res.status(400).json({ error })
  }

  if (body.answer_type !== undefined && body.answer_type !== null &&
      (typeof body.answer_type !== 'string' || body.answer_type.trim() === '' ||
       !['code', 'theory', 'choice', 'multichoice', 'text'].includes(body.answer_type))) {
        const error = 'Task answer type should be omitted for theory or equal to either: \'code\', \'text\' or \'choice\''

        logger.error(requestString + '. Answer type: ' + body.answer_type + '. ' + error)
        return res.status(400).json({ error })
  }

  if (body.number_in_contest != undefined &&
    (typeof body.number_in_contest !== 'number' || (typeof body.number_in_contest == 'number' && body.number_in_contest < 0))) {

        const error = 'Task number in contest should be empty or a non-negative number'

        logger.error(requestString + '. Number in Contest: ' + body.number_in_contest + '. ' + error)
        return res.status(400).json({ error })
  }

  if (!validTopic(body.learning_topic)) return res.status(400).json({ error: 'Invalid learning topic' })
  const task = { ...normalizeTaskInput(body), id: uuid(), contest_id: contestId } as Task

  try {
    if (task.answer_type === 'code') {
      const source = body.reference_template && templateSolution(body.reference_template)
      const inputs = task.task_data?.tests
      if (source && Array.isArray(inputs) && inputs.every(value => typeof value === 'string') &&
          !Object.keys(task.task_data.solutions ?? {}).length)
        task.task_data = { ...task.task_data, tests: inputs, solutions: { riscv: source } }
      task.task_data = await prepareCode(task.task_data)
    }
    await createTask(task)
    logger.info(requestString + '. Addition successful')
    res.status(201).json(forEditor(task))
  } catch (err) {
    if (err instanceof ReferenceError) return res.status(err.status).json({ error: err.message })
    logger.error(requestString + '. Failed to create task')
    res.status(500).json({ error: 'Failed to create task' })
  }
})


router.get('/tasks/:taskId', async (req, res) => {
  try {
    const task = (await getTasks(req.params.taskId)).find(item => item.id === req.params.taskId)
    if (!task) {
      logger.error('Task not found')
      return res.status(404).json({ error: 'Task not found' })
    }
    const contest = (await getContests()).find(item => item.id === task.contest_id)
    if (!contest) return res.status(404).json({ error: 'Contest not found' })
    if (!(await canViewContest(contest, req, res))) return

    logger.info('GET task for viewing')
    res.json(toViewTask(task))
  } catch (error) {
    logger.error(`GET task: ${(error as Error).message}`)
    res.status(500).json({ error: 'Failed to read task' })
  }
})

router.get('/tasks/:taskId/teacher', authenticateTeacher, async (req, res) => {
  res.set('Cache-Control', 'private, no-store')
  try {
    const task = (await getTasks(req.params.taskId)).find(item => item.id === req.params.taskId)
    if (!task) return res.status(404).json({ error: 'Task not found' })
    const contest = (await getContests()).find(item => item.id === task.contest_id)
    if (contest?.paid_access && !(await canViewContest(contest, req, res))) return
    if (contest?.paid_access && !contest.canWrite?.some(writer => writer.trim().toLowerCase() ===
      String(res.locals.teacherEmail ?? '').trim().toLowerCase())) {
      return res.status(403).json({ error: 'Course editor permission required' })
    }
    res.json(forEditor(task))
  } catch (error) {
    logger.error(`GET task for editing: ${(error as Error).message}`)
    res.status(500).json({ error: 'Failed to read task' })
  }
})

// Обновить задачу
router.put('/tasks/:taskId', authenticateTeacher, async (req, res) => {
  const { taskId } = req.params

  const requestString = `PUT /tasks/${taskId}`
  logger.info(requestString)

  const previous = (await getTasks(taskId)).find(t => t.id === taskId)
  if (!previous) {
    const error = 'Task not found'

    logger.error(requestString + '. ' + error)
    return res.status(404).json({ error })
  }

  if (req.body.number_in_contest != undefined &&
    (typeof req.body.number_in_contest !== 'number' ||
      (typeof req.body.number_in_contest == 'number' && req.body.number_in_contest < 0))) {

    const error = 'Task number in contest should be empty or a non-negative number'

    logger.error(requestString + '. Number in Contest: ' + req.body.number_in_contest + '. ' + error)
    return res.status(400).json({ error })
  }

  if (!validTopic(req.body.learning_topic)) return res.status(400).json({ error: 'Invalid learning topic' })
  const input = req.body as LegacyTaskInput
  if (input.answer_type != null && !['code', 'choice', 'multichoice', 'text', 'theory'].includes(input.answer_type))
    return res.status(400).json({ error: 'Invalid answer type' })
  const normalized = normalizeTaskInput(input.answer_type === undefined
    ? { ...input, answer_type: previous.answer_type ?? null } : input)
  const changingToTheory = Object.prototype.hasOwnProperty.call(input, 'answer_type') &&
    (input.answer_type === undefined || input.answer_type === null || input.answer_type === 'theory')
  if (!changingToTheory && normalized.answer_type !== previous.answer_type && !input.task_data)
    return res.status(400).json({ error: 'Укажите данные для нового типа задачи.' })
  if (normalized.answer_type === 'code' && input.task_data !== undefined &&
      (!input.task_data || typeof input.task_data !== 'object' || Array.isArray(input.task_data)))
    return res.status(400).json({ error: 'Некорректные данные задачи.' })
  const task = { ...previous, ...normalized, id: taskId, contest_id: previous.contest_id } as Task
  if (changingToTheory) {
    delete (task as Partial<Task>).answer_type
    delete (task as Partial<Task> & { task_data?: unknown }).task_data
  }

  try {
    if (task.answer_type === 'code') {
      const old = previous.answer_type === 'code' ? previous.task_data : undefined
      const patch = task.task_data
      const data = old && input.task_data !== undefined ? { ...old, ...patch } : patch
      if (isPairs(patch?.tests) && patch.solutions === undefined) delete data.solutions
      task.task_data = await prepareCode(data, old)
    }
    await updateTask(task)
    res.status(200).json(forEditor(task))
  } catch (err) {
    if (err instanceof ReferenceError) return res.status(err.status).json({ error: err.message })
    logger.error(requestString + '. Failed to update task')
    res.status(500).json({ error: 'Update failed' })
  }
})

// Удалить задачу
router.delete('/tasks/:taskId', authenticateTeacher, async (req, res) => {
  const { taskId } = req.params

  const requestString = `DELETE /tasks/${taskId}`
  logger.info(requestString)
  const tasks = await getTasks()

  const index = tasks.findIndex(t => t.id === taskId)
  if (index === -1) {
    const error = 'Task not found'

    logger.error(`${requestString}. ${error}`)
    return res.status(404).json({ error })
  }

  try {

    await deleteTask(taskId)

    logger.info(`${requestString}. Deletion successful`)
    res.status(204).send()
  }
  catch (err : any) {
    const error = (err as Error).message

    logger.error(`${requestString}. ${error}`)
    res.status(500).json({ error })
  }
})

export default router
