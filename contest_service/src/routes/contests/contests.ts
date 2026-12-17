import { Router } from 'express'
import { v4 as uuid } from 'uuid'
import type { Contest, ContestCreate } from '../../models/contest'
import { getContests, createContest, deleteContest, updateContest } from '../../mongo/contests'
import { getTasks, deleteTask } from '../../mongo/tasks'
import { authenticateTeacher } from '../authenticate'
import logger from '../../logger/logger'

const router = Router()

router.get('/authoring/access', authenticateTeacher, (_req, res) => {
  res.status(204).end()
})

const isEmailList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every(email => typeof email === 'string' && /^\S+@\S+$/.test(email.trim()))

const normalizeEmails = (emails: string[]) => [...new Set(emails.map(email => email.trim().toLowerCase()))]

const canManageMembers = (contest: Contest, email: unknown) =>
  typeof email === 'string' && isEmailList([email]) &&
  (!contest.canWrite.length || normalizeEmails(contest.canWrite).includes(email.trim().toLowerCase()))

function publicContest({ canRead: _canRead, canWrite: _canWrite, ...contest }: Contest) {
  return { ...contest, canWrite: [] }
}

router.get('/contests', async (_, res) => {

  logger.info('GET /contests')


  try {
    const contests = await getContests()

    logger.info('GET /contests Successful')
    res.status(200).json(contests.map(publicContest))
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

  const author: unknown = res.locals.teacherEmail
  if (typeof author !== 'string' || !isEmailList([author])) {
    return res.status(403).json({ error: 'Teacher email is required' })
  }
  if ((body.canRead !== undefined && !isEmailList(body.canRead)) ||
      (body.canWrite !== undefined && !isEmailList(body.canWrite))) {
    return res.status(400).json({ error: 'canRead and canWrite must be arrays of emails' })
  }

  if (body.paid_access !== undefined && typeof body.paid_access !== 'boolean') {
    return res.status(400).json({ error: 'paid_access must be a boolean' })
  }
  if (body.paid_access === true && body.authorized_only !== true) {
    return res.status(400).json({ error: 'Paid courses must be restricted to authorized users' })
  }
  const { title, description, deadline, authorized_only, paid_access, number, is_active } = body
  const contest: Contest = {
    id: uuid(), title, is_active,
    ...Object.fromEntries(Object.entries({ description, deadline, authorized_only, paid_access, number })
      .filter(([, value]) => value !== undefined)),
    ...(body.canRead === undefined ? {} : { canRead: normalizeEmails(body.canRead) }),
    canWrite: normalizeEmails([author, ...(body.canWrite ?? [])]),
  }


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
    res.status(200).json(publicContest(contest))
  }
  catch (err : any) {
    const error = (err as Error).message

    logger.error(requestString + '. ' + error)
    res.status(500).json({ error })
  }
})

router.get('/contests/:contestId/members', authenticateTeacher, async (req, res) => {
  try {
    const contest = (await getContests()).find(item => item.id === req.params.contestId)
    if (!contest) return res.status(404).json({ error: 'Contest not found' })
    if (!canManageMembers(contest, res.locals.teacherEmail)) {
      return res.status(403).json({ error: 'Недостаточно прав для управления списками курса.' })
    }
    res.json({ canRead: contest.canRead ?? [], canWrite: contest.canWrite })
  } catch {
    res.status(500).json({ error: 'Не удалось загрузить списки курса.' })
  }
})

// Обновить курс по ID
router.put('/contests/:contestId', authenticateTeacher, async (req, res) => {
  const { contestId } = req.params
  const updatedData = req.body

  const requestString = 'PUT /contests/' + contestId
  logger.info(requestString)

  const contests = await getContests()

  const existing = contests.find(c => c.id === contestId)
  if (!existing) {
    const error = 'Contest not found'

    logger.error(requestString + '. ' + error)
    return res.status(404).json({ error })
  }

  try {
    const { title, description, deadline, authorized_only, paid_access, number, is_active, canRead, canWrite } = updatedData
    if (paid_access !== undefined && typeof paid_access !== 'boolean') {
      return res.status(400).json({ error: 'paid_access must be a boolean' })
    }
    const nextPaidAccess = paid_access ?? existing.paid_access ?? false
    const nextAuthorizedOnly = authorized_only ?? existing.authorized_only ?? false
    if (nextPaidAccess && !nextAuthorizedOnly) {
      return res.status(400).json({ error: 'Paid courses must be restricted to authorized users' })
    }
    if ((canRead !== undefined || canWrite !== undefined || paid_access !== undefined) && !canManageMembers(existing, res.locals.teacherEmail)) {
      return res.status(403).json({ error: 'Недостаточно прав для управления списками курса.' })
    }
    if ((canRead !== undefined && !isEmailList(canRead)) ||
        (canWrite !== undefined && !isEmailList(canWrite))) {
      return res.status(400).json({ error: 'canRead and canWrite must be arrays of emails' })
    }
    const fields = { title, description, deadline, authorized_only, paid_access, number, is_active }
    const updatedContest: Contest = {
      ...existing,
      ...Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)),
      ...(canRead === undefined ? {} : { canRead: normalizeEmails(canRead) }),
      ...(canWrite === undefined ? {} : { canWrite: normalizeEmails([...existing.canWrite.slice(0, 1), ...canWrite]) }),
    }

    await updateContest(updatedContest)

    logger.info(requestString + '. Update Successful. ' + JSON.stringify(updateContest))
    res.status(200).json(canRead === undefined && canWrite === undefined ? publicContest(updatedContest) : updatedContest)
  }
  catch (err : any) {
    const error = (err as Error).message

    logger.error(requestString + '. ' + error)
    res.status(500).json({ error })
  }
})

// Удалить курс по ID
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
    // Удаляем все задачи курса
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
