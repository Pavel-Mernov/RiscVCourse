// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import CreateContestPage from '../../screens/CreateContestPage'
import { DraftTaskPage } from '../../screens/CreateTaskPage'

const navigation = vi.hoisted(() => ({ query: '', replace: vi.fn() }))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: navigation.replace }),
  useSearchParams: () => new URLSearchParams(navigation.query),
}))

vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({
    isTokenValid: () => true, isUserValidTeacher: () => true,
    accessToken: 'token', getLogin: () => 'owner@example.com',
  }),
}))

vi.mock('../../context/ServerConnectionContext', () => ({
  useServerConnection: () => ({ authApiUrl: 'https://auth.example', contestApiUrl: 'https://contest.example' }),
}))

afterEach(() => {
  cleanup()
  localStorage.clear()
  sessionStorage.clear()
  navigation.query = ''
  navigation.replace.mockReset()
  vi.unstubAllGlobals()
})

it('keeps existing tasks when DeepSeek returns additions and restores them on undo', async () => {
  const original = { name: 'Старая задача', text: 'Исходное условие', answer_type: 'theory' }
  localStorage.setItem('newContest:tasks', JSON.stringify([{ task: original, tests: [] }]))
  const added = ['Банковский счёт', 'Фигуры', 'Реестр сотрудников'].map(name => ({
    name, text: 'Реализуйте класс', answer_type: 'code', task_data: { languages: ['c++', 'java'] },
  }))
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({
    title: 'ООП', description: 'Практикум по классам.', is_active: true, tasks: added,
  })))
  render(<CreateContestPage />)
  fireEvent.click(screen.getByRole('button', { name: 'Создать с помощью ИИ' }))
  const dialog = within(screen.getByRole('dialog'))
  fireEvent.change(dialog.getByRole('textbox', { name: 'Опишите контест' }), {
    target: { value: 'Добавь 3 задачи по ООП' },
  })
  fireEvent.click(dialog.getByRole('checkbox', { name: 'Сгенерировать задачи вместе с контестом' }))
  fireEvent.click(dialog.getByRole('button', { name: 'Отправить запрос к ИИ' }))
  const undo = await screen.findByRole('button', { name: 'Отменить' })
  expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Введите название контеста' }).value).toBe('ООП')
  const description = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Введите описание' })
  expect(description.value).toBe('Практикум по классам.')
  expect(description.labels?.[0]?.getAttribute('data-shrink')).toBe('true')
  const tasks = within(screen.getByRole('region', { name: 'Задачи контеста' }))
  expect(tasks.getAllByRole('listitem')).toHaveLength(4)
  expect(tasks.getByText(original.name)).toBeTruthy()
  expect(tasks.getByText(added[2].name)).toBeTruthy()
  fireEvent.click(undo)
  expect(tasks.getAllByRole('listitem')).toHaveLength(1)
  expect(tasks.getByText(original.name)).toBeTruthy()
})

it('saves selected roles with the contest and opens task management using the returned ID', async () => {
  const createdTasks: { id: string; name: string }[] = []
  const fetchMock = vi.fn(async (url: string, options?: RequestInit) => {
    if (url === 'https://auth.example/accounts') return Response.json([{ email: 'student@example.com' }])
    if (url === 'https://auth.example/accounts?role=teacher') return Response.json([{ email: 'editor@example.com' }])
    if (url === 'https://contest.example/contests' && options?.method === 'POST') {
      expect(JSON.parse(String(options.body))).toMatchObject({
        title: 'Контест', canRead: ['student@example.com'], canWrite: ['editor@example.com'],
      })
      return Response.json({ id: 'new-contest' }, { status: 201 })
    }
    if (url === 'https://contest.example/contests/new-contest') return Response.json({ id: 'new-contest' })
    if (url === 'https://contest.example/contests/new-contest/tasks') {
      if (options?.method === 'POST') {
        const body = JSON.parse(String(options.body))
        expect(body.contest_id).toBe('new-contest')
        const created = { id: body.name === 'Сумма' ? 'new-task' : 'draft-task', name: body.name }
        createdTasks.push(created)
        return Response.json(created, { status: 201 })
      }
      return Response.json(createdTasks)
    }
    throw new Error(`Unexpected request: ${url}`)
  })
  vi.stubGlobal('fetch', fetchMock)
  const initialPage = render(<CreateContestPage />)

  fireEvent.change(screen.getByRole('textbox', { name: 'Введите название контеста' }), { target: { value: 'Контест' } })
  for (const [label, email] of [['Добавить участников', 'student@example.com'], ['Добавить редакторов', 'editor@example.com']]) {
    fireEvent.click(screen.getByRole('button', { name: `${label} (0)` }))
    const dialog = within(screen.getByRole('dialog', { name: label }))
    fireEvent.click(await dialog.findByRole('checkbox', { name: email }))
    fireEvent.click(dialog.getByRole('button', { name: 'Сохранить' }))
  }
  expect(fetchMock.mock.calls).toHaveLength(2)
  expect(screen.getByRole('link', { name: 'Добавить задачу' }).getAttribute('href')).toBe('/create-contest/create-task')
  initialPage.unmount()
  const draftPage = render(<DraftTaskPage />)
  fireEvent.change(screen.getByRole('textbox', { name: 'Введите название задачи' }), { target: { value: 'Разность' } })
  fireEvent.change(screen.getByRole('textbox', { name: 'Введите текст задачи' }), { target: { value: 'Вычтите числа' } })
  fireEvent.click(screen.getByRole('button', { name: 'Добавить задачу' }))
  expect(navigation.replace).toHaveBeenCalledWith('/create-contest')
  draftPage.unmount()
  const page = render(<CreateContestPage />)
  expect(screen.getByText('Разность')).toBeTruthy()
  expect(fetchMock.mock.calls).toHaveLength(2)
  fireEvent.click(screen.getByRole('button', { name: 'Добавить контест' }))
  await waitFor(() => expect(navigation.replace).toHaveBeenCalledWith('/create-contest?contestId=new-contest'))

  navigation.query = 'contestId=new-contest'
  page.rerender(<CreateContestPage />)
  expect((await screen.findByRole('link', { name: 'Разность' })).getAttribute('href')).toBe('/tasks/draft-task/edit')
  expect(screen.getByRole('link', { name: 'Добавить задачу' }).getAttribute('href'))
    .toBe('/contests/new-contest/create-task')
  expect(navigation.replace).toHaveBeenCalledTimes(2)
  expect(screen.getByRole('button', { name: 'Добавить участников' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Добавить редакторов' })).toBeTruthy()
})
