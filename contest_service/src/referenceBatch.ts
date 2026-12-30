import type { Collection } from 'mongodb'
import type { CodeData, Task } from './models/task'
import { deepseekReference } from './deepseekReference'
import { selectReference } from './selectReference'
import { ReferenceError } from './reference'

type Options = {
  apply: boolean
  deepseek: boolean
  contest?: string | undefined
  task?: string | undefined
  limit: number
  supplied: Record<string, CodeData['solutions']>
}

export async function migrateBatch(tasks: Collection<Task>, options: Options) {
  const counts = { existing: 0, verified: 0, migrated: 0, skipped: 0 }
  const cursor = tasks.find({
    answer_type: 'code',
    ...(options.contest && { contest_id: options.contest }),
    ...(options.task && { id: options.task }),
  }, { sort: { _id: 1 }, batchSize: 1 })

  let processed = 0
  for await (const task of cursor) {
    if (task.answer_type !== 'code') continue
    if (Object.keys(task.task_data?.solutions ?? {}).length) {
      counts.existing++
      continue
    }
    const label = JSON.stringify([task.contest_id, task.id, task.name, task.task_data?.languages ?? []])
    console.log('Проверка', ++processed, label)
    try {
      // Finish generation, verification and the conditional write before fetching the next task.
      const data = options.deepseek
        ? await deepseekReference(task)
        : await selectReference(task, options.supplied[task.id])
      counts.verified++
      if (options.apply) {
        const update = await tasks.updateOne(
          { _id: task._id, id: task.id, contest_id: task.contest_id, answer_type: 'code',
            name: task.name, text: task.text, task_data: task.task_data },
          { $set: { task_data: data } },
        )
        if (!update.matchedCount) throw new ReferenceError('Задача изменена во время проверки')
        counts.migrated++
      }
      console.log(options.apply ? 'Сохранено' : 'Проверено', label, Object.keys(data.solutions)[0])
    } catch (error) {
      if (!(error instanceof ReferenceError)) throw error
      counts.skipped++
      console.warn('Пропуск', label, error.message)
    }
    if (processed >= options.limit) break
  }
  return counts
}
