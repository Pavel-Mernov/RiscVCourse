// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import ChoiceTaskView from '../choiceTaskView'
import CodeTaskView from '../codeTaskView'
import MultichoiceTaskView from '../multichoiceTaskView'
import TextTaskView from '../textAnswersTaskView'

vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({
  isTokenValid: () => true, isUserValidTeacher: () => false, getLogin: () => 'student@example.test',
}) }))
vi.mock('../../context/ServerConnectionContext', () => ({ useServerConnection: () => ({
  submissionApiUrl: 'https://submissions.test', checkApiUrl: 'https://check.test',
}) }))
afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.unstubAllGlobals()
})

const task = { taskId: 'sum', taskName: 'Сумма' }
function mockCheck(verdict = 'OK', history: unknown[] = []) {
  const fetch = vi.fn(async (url: string) => url.startsWith('https://submissions.test')
    ? Response.json(history)
    : Response.json({ submission_id: 'sub-1', timestamp: '2026-12-04T00:00:00Z', verdict, text: '42', language: 'python3' }))
  vi.stubGlobal('fetch', fetch)
  return fetch
}

it('submits a single selected answer', async () => {
  const request = mockCheck()
  render(<ChoiceTaskView {...task} taskData={{ answers: ['41', '42'] }} />)
  fireEvent.click(screen.getByRole('radio', { name: /42/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Отправить ответ' }))
  await waitFor(() => expect(request).toHaveBeenLastCalledWith(expect.stringContaining('https://check.test/check'), expect.objectContaining({
    method: 'POST', body: JSON.stringify({ answerNumber: 1 }),
  })))
  expect(await screen.findByText('Правильно')).toBeTruthy()
})

it('submits all selected options', async () => {
  const request = mockCheck('WA')
  render(<MultichoiceTaskView {...task} taskData={{ answers: [{ answer: '41' }, { answer: '42' }] }} />)
  screen.getAllByRole('checkbox').forEach(option => fireEvent.click(option))
  fireEvent.click(screen.getByRole('button', { name: 'Отправить ответ' }))
  await waitFor(() => expect(request).toHaveBeenLastCalledWith(expect.stringContaining('https://check.test/check'), expect.objectContaining({
    method: 'POST', body: JSON.stringify({ answers: [0, 1] }),
  })))
  expect(await screen.findByText('Неправильно')).toBeTruthy()
})

it('trims and submits a text answer', async () => {
  const request = mockCheck()
  render(<TextTaskView {...task} taskData={{}} />)
  fireEvent.change(screen.getByRole('textbox', { name: 'Введите ответ' }), { target: { value: ' 42 ' } })
  fireEvent.click(screen.getByRole('button', { name: 'Отправить ответ' }))
  await waitFor(() => expect(request).toHaveBeenLastCalledWith(expect.stringContaining('https://check.test/check'), expect.objectContaining({
    method: 'POST', body: JSON.stringify({ answer: '42' }),
  })))
  expect(await screen.findByText('Правильно')).toBeTruthy()
})

it('submits source code with the allowed language and displays the saved submission', async () => {
  const request = mockCheck('OK', [{
    submission_id: 'old', timestamp: '2026-12-03T00:00:00Z', verdict: 'WA', text: 'print(41)',
  }])
  render(<CodeTaskView {...task} tests={[]} taskData={{
    languages: ['python3'], points: 1, input_data_format: 'Введите **два числа**', output_data_format: 'Аргумент: `Сумма`',
  }} />)
  expect(screen.getByText('Введите').closest('.task-statement')).toBeTruthy()
  expect(screen.getByText('Аргумент:').closest('.task-statement')).toBeTruthy()
  expect(screen.getByText('два числа').tagName).toBe('STRONG')
  expect(screen.getByText('Сумма', { selector: 'code' })).toBeTruthy()
  expect(screen.getByRole('combobox', { name: 'Язык решения' }).textContent).toBe('Python 3')
  await screen.findByRole('cell', { name: 'WA' })
  fireEvent.change(screen.getByRole('textbox', { name: 'Введите код' }), { target: { value: 'print(42)' } })
  fireEvent.click(screen.getByRole('button', { name: 'Отправить на проверку' }))
  await waitFor(() => expect(request).toHaveBeenLastCalledWith(expect.stringContaining('https://check.test/check'), expect.objectContaining({
    method: 'POST', body: JSON.stringify({ answer: 'print(42)', language: 'python3' }),
  })))
  expect(await screen.findByRole('cell', { name: 'Python 3' })).toBeTruthy()
})

it('validates empty code before sending a request', () => {
  const request = mockCheck()
  render(<CodeTaskView {...task} tests={[]} taskData={{ languages: ['python3'] }} />)
  fireEvent.click(screen.getByRole('button', { name: 'Отправить на проверку' }))
  expect(screen.getByText('Код не может быть пустым')).toBeTruthy()
  expect(request.mock.calls.map(([url]) => url)).toEqual([expect.stringContaining('https://submissions.test')])
})

it.each([
  [422, /недопустимый лимит времени/],
  [501, /автоматическая проверка пока не подключена/],
  [504, /Истекло время компиляции или проверки/],
])('shows a specific compiler error for HTTP %s', async (status, message) => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => url.startsWith('https://submissions.test')
    ? Response.json([])
    : new Response(null, { status })))
  render(<CodeTaskView {...task} tests={[]} taskData={{ languages: ['python3'] }} />)
  fireEvent.change(screen.getByRole('textbox', { name: 'Введите код' }), { target: { value: 'print(42)' } })
  fireEvent.click(screen.getByRole('button', { name: 'Отправить на проверку' }))
  expect(await screen.findByText(message)).toBeTruthy()
})
