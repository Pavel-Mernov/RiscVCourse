import { Router } from 'express'
import { v4 as uuid } from 'uuid'
import type { Contest, ContestCreate } from '../../models/contest'
import { getContests, createContest, deleteContest, updateContest } from '../../mongo/contests'
import { getTasks, deleteTask } from '../../mongo/tasks'
import { authenticateTeacher } from '../authenticate'
import logger from '../../logger/logger'

const router = Router()

router.get('/contests', async (_, res) => {

  logger.info('GET /contests')


  try {
    const contests = await getContests()

    logger.info('GET /contests Successful')
    res.status(200).json(contests)
  }
  catch (err : any) {
    const error = (err as Error).message

    logger.error('GET /contests' + error)
    res.status(500).json({ error })
  }
})

router.post('/contests', authenticateTeacher, async (req, res) => {
  const body: ContestCreate = req.body

  const requestString = 'POST /contests'

  logger.info(requestString + '. Body: ' + JSON.stringify(body))

  // Проверка обязательных полей
  if (!body.title || body.title.trim() === '') {
    const error = 'Contest title is required and cannot be blank'

    logger.error(requestString + '. ' + error)
    return res.status(400).json({ error })
  }

  if ((typeof body.is_active) !== 'boolean') {
    const error = 'is_active can only be true or false'

    logger.error(requestString + '. ' + error)

    return res.status(400).json({ error })
  }

  if (body.number != undefined && (typeof body.number !== 'number' || (typeof body.number == 'number' && body.number < 0))) {
    const error = 'Contest number should be empty or a non-negative number'

    logger.error(requestString + '. Number: ' + body.number + '. ' + error)
    return res.status(400).json({ error })
  }

  const contest: Contest = { ...body, id: uuid(), forTeachers: body.forTeachers ?? [] }


  //contests.push(contest)

  try {
    await createContest(contest)

    logger.info(requestString + '. Contest created: ' + JSON.stringify(contest))
    res.status(201).json(contest)
  }
  catch (err : any) {
    const error = (err as Error).message

    logger.error(requestString + '. ' + error)
    res.status(500).json({ error })
  }
})

router.get('/contests/:contestId', async (req, res) => {
  const { contestId } = req.params

  const requestString = '/contests/' + contestId
  logger.info(requestString)

  try {
    const contests = await getContests()

    const contest = contests.find(c => c.id == contestId)

    if (!contest) {
      const error = 'Contest not found'

      logger.error(requestString + '. ' + error)
      return res.status(404).json({ error })
    }

    logger.info(requestString + '. Get Contest Sucessful: ' + JSON.stringify(contest))
    res.status(200).json(contest)
  }
  catch (err : any) {
    const error = (err as Error).message

    logger.error(requestString + '. ' + error)
    res.status(500).json({ error })
  }
})

// Обновить контест по ID
router.put('/contests/:contestId', authenticateTeacher, async (req, res) => {
  const { contestId } = req.params
  const updatedData = req.body

  const requestString = 'PUT /contests/' + contestId
  logger.info(requestString + '. Body: ' + JSON.stringify(updatedData))

  const contests = await getContests()

  const index = contests.findIndex(c => c.id === contestId)
  if (index === -1) {
    const error = 'Contest not found'

    logger.error(requestString + '. ' + error)
    return res.status(404).json({ error })
  }

  try {
    const updatedContest = { ...contests[index], ...updatedData, id: contestId }

    await updateContest(updatedContest as Contest)

    logger.info(requestString + '. Update Successful. ' + JSON.stringify(updateContest))
    res.status(200).json(updatedContest)
  }
  catch (err : any) {
    const error = (err as Error).message

    logger.error(requestString + '. ' + error)
    res.status(500).json({ error })
  }
})

// Удалить контест по ID
router.delete('/contests/:contestId', authenticateTeacher, async (req, res) => {
  const { contestId } = req.params

  const requestString = 'DELETE /contests/' + contestId
  logger.info(requestString)

  const contests = await getContests()
  const found = contests.find(c => c.id === contestId)

  if (!found) {
    const error = 'Contest not found'

    logger.error(requestString + '. ' + error)
    return res.status(404).json({ error : 'Contest not found' })
  }

  try {
    // Удаляем все задачи контеста
    const tasks = await getTasks()
    .then(tasks => tasks.filter(t => t.contest_id == contestId))

    await Promise.all(tasks.map(task => deleteTask(task.id)))

    await deleteContest(contestId)

    logger.info('Deletion successful')
    res.status(204).send()
  } catch (err : any) {
    const error = (err as Error).message

    logger.error(requestString + '. ' + error)
    res.status(500).json({ error })
  }
})

export default router
