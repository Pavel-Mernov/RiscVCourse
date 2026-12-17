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

it('keeps paid access restricted to authorized users while creating a course', () => {
  render(<CreateContestPage />)
  const [authorizedOnly, paidAccess] = screen.getAllByRole<HTMLInputElement>('checkbox')
  fireEvent.click(paidAccess)
  expect(paidAccess.checked).toBe(true)
  expect(authorizedOnly.checked).toBe(true)

  fireEvent.click(authorizedOnly)
  expect(authorizedOnly.checked).toBe(false)
  expect(paidAccess.checked).toBe(false)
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
  fireEvent.change(dialog.getByRole('textbox', { name: 'Опишите курс' }), {
    target: { value: 'Добавь 3 задачи по ООП' },
  })
  fireEvent.click(dialog.getByRole('checkbox', { name: 'Сгенерировать задачи вместе с курсом' }))
  fireEvent.click(dialog.getByRole('button', { name: 'Отправить запрос к ИИ' }))
  const undo = await screen.findByRole('button', { name: 'Отменить' })
  expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Введите название курса' }).value).toBe('ООП')
  const description = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Введите описание' })
  expect(description.value).toBe('Практикум по классам.')
  expect(description.labels?.[0]?.getAttribute('data-shrink')).toBe('true')
  const tasks = within(screen.getByRole('region', { name: 'Задачи курса' }))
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
    if (url === 'https://contest.example/topics') return Response.json([])
    if (url === 'https://auth.example/accounts') return Response.json([{ email: 'student@example.com' }])
    if (url === 'https://auth.example/accounts?role=teacher') return Response.json([{ email: 'editor@example.com' }])
    if (url === 'https://contest.example/contests' && options?.method === 'POST') {
      expect(JSON.parse(String(options.body))).toMatchObject({
        title: 'Курс', canRead: ['student@example.com'], canWrite: ['editor@example.com'],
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

  fireEvent.change(screen.getByRole('textbox', { name: 'Введите название курса' }), { target: { value: 'Курс' } })
  for (const [label, email] of [['Добавить участников', 'student@example.com'], ['Добавить редакторов', 'editor@example.com']]) {
    fireEvent.click(screen.getByRole('button', { name: `${label} (0)` }))
    const dialog = within(screen.getByRole('dialog', { name: label }))
    fireEvent.click(await dialog.findByRole('checkbox', { name: email }))
    fireEvent.click(dialog.getByRole('button', { name: 'Сохранить' }))
  }
  expect(fetchMock.mock.calls.filter(([url]) => url.startsWith('https://auth.example/accounts'))).toHaveLength(2)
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
  expect(fetchMock.mock.calls.filter(([url]) => url.startsWith('https://auth.example/accounts'))).toHaveLength(2)
  fireEvent.click(screen.getByRole('button', { name: 'Добавить курс' }))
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

it('loads an unpublished paid RISC-V course and saves its lessons and exercise cases', async () => {
  const posts: { url: string; body: Record<string, unknown> }[] = []
  const request = vi.fn(async (url: string, options?: RequestInit) => {
    const body = JSON.parse(String(options?.body))
    posts.push({ url, body })
    if (url.endsWith('/contests')) return Response.json({ id: 'memory-course' }, { status: 201 })
    if (url.endsWith('/tasks')) return Response.json({ id: `step-${body.number_in_contest}` }, { status: 201 })
    if (url.endsWith('/tests')) return Response.json({}, { status: 201 })
    throw new Error(`Unexpected request: ${url}`)
  })
  vi.stubGlobal('fetch', request)
  const form = render(<CreateContestPage />)
  fireEvent.change(screen.getByLabelText('Готовая программа RISC‑V'), { target: { value: 'memory' } })
  expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Введите название курса' }).value)
    .toBe('Память и массивы в RISC‑V')
  fireEvent.click(screen.getByRole('button', { name: 'Загрузить программу' }))
  expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Доступен только после оплаты' }).checked).toBe(true)
  form.unmount()
  render(<CreateContestPage />)
  expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Доступен только после оплаты' }).checked).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: 'Добавить курс' }))
  await waitFor(() => expect(navigation.replace).toHaveBeenCalledWith('/create-contest?contestId=memory-course'))
  expect(posts[0].body).toMatchObject({
    title: 'Память и массивы в RISC‑V', paid_access: true, authorized_only: true, is_active: false,
  })
  expect(posts.filter(({ url }) => url.endsWith('/tasks')).map(({ body }) => body.answer_type))
    .toEqual([undefined, 'code', undefined, 'code'])
  expect(posts.filter(({ url }) => url.endsWith('/tests'))).toHaveLength(6)
  expect(posts).toContainEqual({ url: 'https://contest.example/tasks/step-2/tests', body: { input: '0\n', expected_output: '0' } })
})
