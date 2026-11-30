import { Router } from 'express'
import { v4 as uuid } from 'uuid'
import type { Task, TaskCreate } from '../../models/task'
import { getContests } from '../../mongo/contests'
import { getTasks, createTask, updateTask, deleteTask } from '../../mongo/tasks'
import { authenticateTeacher } from '../authenticate'
import logger from '../../logger/logger'
import { authenticateInternal } from '../internal'
import { getTests } from '../../mongo/tests'

const router = Router()

router.get('/internal/tasks/:taskId', authenticateInternal, async (req, res) => {
  try {
    const task = (await getTasks()).find(item => item.id === req.params.taskId)
    if (!task) return res.status(404).json({ error: 'Task not found' })
    const tests = task.answer_type === 'code'
      ? (await getTests()).filter(test => test.task_id === task.id)
      : undefined
    res.status(200).json(tests ? { ...task, task_data: { ...task.task_data, tests } } : task)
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

  const tasks = await getTasks()

  const list = tasks
    .filter(t => t.contest_id == contestId)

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

  const body: TaskCreate = req.body

  const requestWithBody = requestString + '. Body: ' + JSON.stringify(body)

  logger.info(requestWithBody)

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

  if (!body.answer_type || body.answer_type.trim() == '' ||
      !['code', 'theory', 'choice', 'multichoice', 'text'].includes(body.answer_type)) {
        const error = 'Task answer type is required. Answer type should be equal to either: \'code\', \'theory\', \'text\', \'choice\' or \'multichoice\''

        logger.error(requestString + '. Answer type: ' + body.answer_type + '. ' + error)
        return res.status(400).json({ error })
  }

  if (body.number_in_contest != undefined &&
    (typeof body.number_in_contest !== 'number' || (typeof body.number_in_contest == 'number' && body.number_in_contest < 0))) {

        const error = 'Task number in contest should be empty or a non-negative number'

        logger.error(requestString + '. Number in Contest: ' + body.number_in_contest + '. ' + error)
        return res.status(400).json({ error })
  }

  const task: Task = { ...body, id: uuid(), contest_id: contestId }

  await createTask(task)

  logger.info(requestWithBody + '. Addition successful')
  res.status(201).json(task)
})


// Получить задачу по ID
router.get('/tasks/:taskId', authenticateTeacher, async (req, res) => {
  const { taskId } = req.params

  const queryString = `GET /tasks/${taskId}`
  logger.info(queryString)

  try {
    const tasks = await getTasks()

    const task = tasks.find(t => t.id === taskId)
    if (!task) {
      const error = 'Task not found'

      logger.error(`${queryString}. ${error}`)
      return res.status(404).json({ error })
    }


    res.status(200).json(task)
  }
  catch (err : any) {
    const error = (err as Error).message

    logger.error(`${queryString}. ${error}`)
    return res.status(404).json({ error })
  }
})

// Получить задачу по ID
router.get('/tasks/:taskId/teacher', async (req, res) => {
    const { taskId } = req.params
  
    const queryString = `GET /tasks/${taskId}`
    logger.info(queryString)
  
    try {
      const tasks = await getTasks()
  
      const task = tasks.find(t => t.id === taskId)
      if (!task) {
        const error = 'Task not found'
  
        logger.error(`${queryString}. ${error}`)
        return res.status(404).json({ error })
      }
  
      if (task.task_data && 'tests' in task.task_data && task.task_data.tests_shown) {
        
        const taskData = task.task_data

        const limitedTests = taskData.tests?.slice(0, taskData.tests_shown) ?? []

        const finalTask : Task = { ...task, task_data : { ...taskData, tests : limitedTests } }
        
        return res.status(200).json(finalTask)  
      }
  
      res.status(200).json(task)
    }
    catch (err : any) {
      const error = (err as Error).message
  
      logger.error(`${queryString}. ${error}`)
      return res.status(404).json({ error })
    }
})

// Обновить задачу
router.put('/tasks/:taskId', authenticateTeacher, async (req, res) => {
  const { taskId } = req.params

  const requestString = `PUT /tasks/${taskId}`
  logger.info(requestString)

  const tasks = await getTasks()

  const task = tasks.find(t => t.id === taskId)
  if (!task) {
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

  Object.assign(task, req.body, { id: taskId, contest_id: task.contest_id })

  try {
    await updateTask(task)

    res.status(200).json(task)
    }
  catch (err : any) {
    const error = (err as Error).message
    const errorString = `${error}. updated task:${JSON.stringify(task)}`

    logger.error(`${requestString}. ${errorString}`)
    res.status(500).json({ error });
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

// Получить тесты задачи

export default router
