import type { Task } from '../models/task'
import { tasks } from './db'

export function getTasks(id?: string) {
  const projection = id === undefined
    ? { _id: 0, 'task_data.tests': 0, 'task_data.solutions': 0, 'task_data.expected_outputs': 0 }
    : { _id: 0 }
  return tasks.find<Task>(id === undefined ? {} : { id }, { projection }).toArray()
}

export async function createTask(task: Task) {
  await tasks.insertOne({ ...task })
}

export async function updateTask(task: Task) {
  await tasks.replaceOne({ id: task.id }, task)
}

export async function deleteTask(id: string) {
  await tasks.deleteOne({ id })
}
