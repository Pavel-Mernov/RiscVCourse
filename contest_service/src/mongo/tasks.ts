import type { CodeData, Task } from '../models/task'
import { tasks } from './db'

export function getTasks() {
  return tasks.find<Task>({}, { projection: { _id: 0, 'task_data.tests': 0 } }).toArray()
}

export async function createTask(task: Task) {
  await tasks.insertOne({ ...task })
}

export async function updateTask(task: Task) {
  const { task_data, answer_type, ...fields } = task as Task & { task_data?: unknown }
  if (task_data === undefined) {
    await tasks.updateOne(
      { id: task.id },
      { $set: fields, $unset: { answer_type: '', task_data: '' } },
    )
    return
  }

  const data = (task_data as CodeData | null)?.tests === undefined
    ? {
        $cond: [
          { $isArray: '$task_data.tests' },
          { $mergeObjects: [{ $literal: task_data }, { tests: '$task_data.tests' }] },
          { $literal: task_data },
        ],
      }
    : { $literal: task_data }

  await tasks.updateOne({ id: task.id }, [
    { $set: {
      ...Object.fromEntries(Object.entries({ ...fields, answer_type }).map(([key, value]) => [key, { $literal: value }])),
      task_data: data,
    } },
  ])
}

export async function deleteTask(id: string) {
  await tasks.deleteOne({ id })
}
