import { Router } from 'express'
import { v4 as uuid } from 'uuid'
import { getTasks } from '../../mongo/tasks'
import { getTests, createTest, updateTest, deleteTest, type TaskTest } from '../../mongo/tests'
import { authenticateTeacher } from '../authenticate'
import logger from '../../logger/logger'

const router = Router()

router.get('/tasks/:taskId/tests', authenticateTeacher, async (req, res) => {
  const requestString = `GET /tasks/${req.params.taskId}/tests`
  const tasks = await getTasks()
  const task = tasks.find(item => item.id === req.params.taskId)
  if (!task) {
    logger.error(`${requestString}. Task not found`)
    return res.status(404).json({ error: 'Task not found' })
  }

  const tests = (await getTests()).filter(test => test.task_id === task.id)
  logger.info(`${requestString}. OK`)
  res.status(200).json(tests)
})

router.post('/tasks/:taskId/tests', authenticateTeacher, async (req, res) => {

  const { taskId } = req.params;

    const requestString = `/tasks/${taskId}/tests`

  try {


    const body: Omit<TaskTest, 'id' | 'task_id'> = req.body;

    logger.info(requestString + '. ' + JSON.stringify(body))

    const tasks = await getTasks()
    const task = tasks.find(t => t.id === req.params.taskId)

    if (!task) {
      const error = 'Task not found'

      logger.error(requestString + '. ' + error)
      return res.status(404).json({ error })
    }

    // Пример логики добавления теста
    const newTest: TaskTest = {
      ...body,
      id: uuid(),
      task_id : taskId,
    };



    await createTest(newTest)

    logger.info(requestString + '. Created Test: ' + JSON.stringify(newTest))
    res.status(201).json(newTest);
  }
  catch (err) {
    const error = (err as Error).message

    logger.error(requestString + '. ' + error)
    res.status(500).json({ error })
  }
});

// Получить тест по id
router.get('/tests/:idTest', authenticateTeacher, async (req, res) => {
  const { idTest } = req.params;

  const requestString = `GET /tests/${idTest}`
  logger.info(requestString)

  const tests = await getTests()
  const test = tests.find(t => t.id === idTest)

  if (!test) {
    const error = 'Test not found'

    logger.error(requestString + '. ' + error)
    return res.status(404).json({ error })
  }

  logger.info(requestString + '. Get test successful. New test: ' + JSON.stringify(test))
  res.status(200).json(test);
});

// Обновить тест по id
router.put('/tests/:idTest', authenticateTeacher, async (req, res) => {
  const { idTest } = req.params;

  const requestString = `PUT /tests/${idTest}`
  logger.info(requestString)

  const tests = await getTests()
  const test = tests.find(t => t.id === idTest)

  if (!test) {
    const error = 'Test not found'

    logger.error(requestString + '. ' + error)
    return res.status(404).json({ error })
  }

  Object.assign(test, req.body, { id: idTest, task_id: test.task_id })

  try {

    await updateTest(test)

    logger.info(requestString + '. Update successful' + JSON.stringify(test))
    res.status(200).json(test);
  }
  catch (err : any) {
    const error = (err as Error).message + 'Updated test: ' + JSON.stringify(test)

    logger.error(requestString + '. ' + error)
    res.status(500).json({ error });
  }
});

// Удалить тест по id
router.delete('/tests/:idTest', authenticateTeacher, async (req, res) => {
  const { idTest } = req.params;

  const requestString = `DELETE /tests/${idTest}`
  logger.info(requestString)


  const tests = await getTests()

  const deletedObject = tests.find(t => t.id === idTest)

  if (!deletedObject) {
    const error = 'Test not found'

    logger.error(requestString + '. ' + error)
    return res.status(404).json({ error })
  }

  try {
    await deleteTest(idTest)


    res.status(204).send('Deletion successful');
  }
  catch (err : any) {
    const error = (err as Error).message

    logger.error(requestString + '. ' + error)
    res.status(500).json({ error })
  }
});

export default router
