import type { Topic } from '../models/topic'
import { topics } from './db'

export function getTopics() {
  return topics.find<Topic>({}, { projection: { _id: 0 } }).sort({ name: 1 }).toArray()
}

export async function createTopic(topic: Topic) {
  await topics.insertOne(topic)
}
