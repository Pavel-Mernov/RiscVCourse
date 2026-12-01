import 'dotenv/config'
import { MongoClient } from 'mongodb'
import type { Contest } from '../models/contest'
import type { Task } from '../models/task'

export const mongoClient = new MongoClient(
  process.env.MONGODB_URI ?? 'mongodb://localhost:27017',
  { serverSelectionTimeoutMS: 5000, ignoreUndefined: true },
)
const db = mongoClient.db('mongo_db')

export const contests = db.collection<Contest>('contest')
export const tasks = db.collection<Task>('task')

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
  await tasks.createIndex({ contest_id: 1 })
  await tasks.createIndex({ 'task_data.tests.id': 1 })
}
