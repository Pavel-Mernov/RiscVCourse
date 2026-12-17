// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { readAiAttachment } from '../readAiAttachment'

const textFile = (size: number) => ({
  name: 'data.txt',
  size,
  arrayBuffer: async () => new TextEncoder().encode('a'.repeat(size)).buffer,
}) as File

it('accepts a one-megabyte text attachment', async () => {
  await expect(readAiAttachment(textFile(1024 * 1024))).resolves.toHaveLength(1024 * 1024)
})

it('rejects a text attachment larger than one megabyte', async () => {
  await expect(readAiAttachment(textFile(1024 * 1024 + 1)))
    .rejects.toThrow('Размер файла должен быть не больше 1 МБ.')
})
