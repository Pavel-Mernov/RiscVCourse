import type { CodeData, Test } from '../models/task'
import { tasks } from './db'

export type TaskTest = Test & { task_id: string }

export async function getTests(taskId?: string): Promise<TaskTest[]> {
  const documents = await tasks.find(
    { 'task_data.tests.0': { $exists: true }, ...(taskId === undefined ? {} : { id: taskId }) },
    { projection: { _id: 0, id: 1, 'task_data.tests': 1 } },
  ).toArray()
  return documents.flatMap(task =>
    ((('task_data' in task ? task.task_data : undefined) as CodeData | undefined)?.tests ?? [])
      .map(test => ({ ...test, task_id: task.id })),
  )
}

export async function createTest({ task_id, ...test }: TaskTest) {
  await tasks.updateOne({ id: task_id }, [
    {
      $set: {
        task_data: {
          $mergeObjects: [
            '$task_data',
            { tests: { $concatArrays: [{ $ifNull: ['$task_data.tests', []] }, { $literal: [test] }] } },
          ],
        },
      },
    },
  ])
}

export async function updateTest({ task_id, ...test }: TaskTest) {
  await tasks.updateOne(
    { id: task_id, 'task_data.tests.id': test.id },
    { $set: { 'task_data.tests.$': test } },
  )
}

export async function deleteTest(id: string) {
  await tasks.updateOne({ 'task_data.tests.id': id }, { $pull: { 'task_data.tests': { id } } })
}
