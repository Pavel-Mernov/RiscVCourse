import { Router } from 'express'
import { v4 as uuid } from 'uuid'
import { createTopic, getTopics } from '../mongo/topics'
import { authenticateTeacher } from './authenticate'
import logger from '../logger/logger'

const router = Router()

router.get('/topics', async (_req, res) => {
  try {
    res.json(await getTopics())
  } catch (error) {
    logger.error(`GET /topics. ${(error as Error).message}`)
    res.status(500).json({ error: 'Failed to read topics' })
  }
})

router.post('/topics', authenticateTeacher, async (req, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : ''
  if (!name || name.length > 80) {
    return res.status(400).json({ error: 'Topic name must contain from 1 to 80 characters' })
  }
  const topic = { key: `topic-${uuid().slice(0, 8)}`, name }
  try {
    await createTopic(topic)
    res.status(201).json(topic)
  } catch (error) {
    if ((error as { code?: number }).code === 11000) {
      return res.status(409).json({ error: 'Topic already exists' })
    }
    logger.error(`POST /topics. ${(error as Error).message}`)
    res.status(500).json({ error: 'Failed to create topic' })
  }
})

export default router
