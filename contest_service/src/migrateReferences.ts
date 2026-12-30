import { json } from 'node:stream/consumers'
import { readFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { mongoClient, tasks } from './mongo/db'
import { MigrationUnavailable } from './deepseekReference'
import { migrateBatch } from './referenceBatch'

try {
  const { values } = parseArgs({ options: {
    apply: { type: 'boolean', default: false },
    deepseek: { type: 'boolean', default: false },
    file: { type: 'string' },
    limit: { type: 'string' },
    contest: { type: 'string' },
    task: { type: 'string' },
  } })
  const { apply, deepseek, file, contest, task } = values
  const limit = values.limit === undefined ? Number.MAX_SAFE_INTEGER : Number(values.limit)
  if (!Number.isSafeInteger(limit) || limit < 1 || contest?.trim() === '' || task?.trim() === '')
    throw new MigrationUnavailable('Укажите непустой идентификатор и положительное целое значение --limit')
  if (deepseek && file !== undefined) throw new MigrationUnavailable('Выберите --deepseek или --file')
  const supplied = file === '-' ? await json(process.stdin) : file ? JSON.parse(await readFile(file, 'utf8')) : {}
  console.log(apply ? 'Запись проверенных эталонов' : 'Проверка без записи в базу',
    deepseek ? 'с запросами к DeepSeek' : 'без запросов к DeepSeek')
  await mongoClient.connect()
  const counts = await migrateBatch(tasks, { apply, deepseek, contest, task, limit, supplied })
  console.log(counts)
  if (counts.skipped) process.exitCode = 2
} catch (error) {
  console.error('Миграция прервана', error instanceof MigrationUnavailable ? error.message : (error as Error).name)
  process.exitCode = 1
} finally {
  await mongoClient.close()
}
