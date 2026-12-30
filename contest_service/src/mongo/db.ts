import 'dotenv/config'
import { MongoClient } from 'mongodb'
import type { Contest } from '../models/contest'
import type { Task } from '../models/task'
import { convertLegacyCode } from './legacyCode'
import type { Topic } from '../models/topic'

export const mongoClient = new MongoClient(
  process.env.MONGODB_URI ?? 'mongodb://localhost:27017',
  { serverSelectionTimeoutMS: 5000, ignoreUndefined: true },
)
const db = mongoClient.db('mongo_db')

export const contests = db.collection<Contest>('contest')
export const tasks = db.collection<Task>('task')
export const topics = db.collection<Topic>('topic')

const defaultTopics: Topic[] = [
  { key: 'registers', name: 'Регистры и ввод-вывод' },
  { key: 'branches', name: 'Ветвления и циклы' },
  { key: 'memory', name: 'Память и массивы' },
  { key: 'stack', name: 'Стек и подпрограммы' },
]

export async function initDB() {
  await contests.createIndex({ id: 1 }, { unique: true })
  await contests.updateMany(
    { $or: [{ forStudents: { $exists: true } }, { forTeachers: { $exists: true } }, { canWrite: { $exists: false } }] },
    [
      { $set: {
        canRead: { $ifNull: ['$canRead', '$forStudents', '$$REMOVE'] },
        canWrite: { $ifNull: ['$canWrite', '$forTeachers', []] },
      } },
      { $unset: ['forStudents', 'forTeachers'] },
    ],
  )
  await tasks.createIndex({ id: 1 }, { unique: true })
  // Task schema v2: theory is represented by a missing answer_type, while
  // multiple-choice data is distinguished by its answer shape under choice.
  await tasks.updateMany(
    { answer_type: 'theory' } as never,
    { $unset: { answer_type: '', task_data: '' } } as never,
  )
  await tasks.updateMany(
    { answer_type: 'multichoice' } as never,
    { $set: { answer_type: 'choice' } } as never,
  )
  await tasks.createIndex({ contest_id: 1 })
  // Preserve the original answers until a reference has passed every test.
  for await (const task of tasks.find({ answer_type: 'code', $or: [
    { 'task_data.tests.0.expected_output': { $exists: true } },
    { 'task_data.tests_shown': { $exists: true } },
    { 'task_data.expected_outputs': { $exists: true }, 'task_data.solutions': { $in: [null, {}] } },
  ] })) {
    if (task.answer_type !== 'code') continue
    const converted = convertLegacyCode(task.task_data)
    if (converted !== task.task_data) {
      await tasks.updateOne(
        { _id: task._id, answer_type: 'code', task_data: task.task_data },
        { $set: { task_data: converted } },
      )
    }
  }
  await topics.createIndex({ key: 1 }, { unique: true })
  await topics.createIndex({ name: 1 }, { unique: true })
  await topics.bulkWrite(defaultTopics.map(topic => ({
    updateOne: { filter: { key: topic.key }, update: { $setOnInsert: topic }, upsert: true },
  })), { ordered: false })
}
