// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import ContestPage from '../../screens/ContestPage'
import ContestsPage from '../../screens/ContestsPage'
import TaskPage from '../../screens/TaskPage'
import CreateTaskPage from '../../screens/CreateTaskPage'
import EditTaskPage from '../../screens/EditTaskPage'
import EditContestPage from '../../screens/EditContestPage'
import ReportPage from '../../screens/ReportPage'

const state = vi.hoisted(() => ({
  query: '', id: 'intro', signedIn: false, teacher: false, push: vi.fn(), catalog: vi.fn(), setAccessToken: vi.fn(),
  refreshAccessToken: vi.fn(),
}))
vi.mock('next/navigation', () => ({
  useParams: () => ({ id: state.id }),
  useSearchParams: () => new URLSearchParams(state.query),
  useRouter: () => ({ push: state.push }),
}))
vi.mock('../../navigation', () => ({ useNavigate: () => state.push, Navigate: ({ to }: { to: string }) => <a href={to}>Перенаправление</a> }))
vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({ ready: true, accessToken: 'token', setAccessToken: state.setAccessToken,
    refreshAccessToken: state.refreshAccessToken, getLogin: () => 'student@example.test',
    isTokenValid: () => state.signedIn, isUserValidTeacher: () => state.teacher }),
}))
vi.mock('../../context/ServerConnectionContext', () => ({
  useServerConnection: () => ({ contestApiUrl: 'https://contests.test', authApiUrl: 'https://auth.test', submissionApiUrl: 'https://submissions.test' }),
}))
vi.mock('../../store/contestApi', () => ({ useGetContestsQuery: state.catalog }))

const course = { id: 'intro', title: 'Введение', is_active: true }
const steps = [{ id: 'practice', name: 'Практика', number_in_contest: 2, answer_type: 'code' },
  { id: 'theory', name: 'Регистры', number_in_contest: 1, answer_type: 'theory' }]

beforeEach(() => {
  Object.assign(state, { query: '', id: 'intro', signedIn: false, teacher: false })
  state.catalog.mockReset()
  state.push.mockReset()
  state.setAccessToken.mockReset()
  state.refreshAccessToken.mockReset()
})
afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.unstubAllGlobals()
})

it('filters the public catalog, sorts it and submits a trimmed search', () => {
  state.catalog.mockReturnValue({ currentData: [
    { ...course, number: 2 },
    { ...course, id: 'base', title: 'Основы', number: 1 },
    { ...course, id: 'private', title: 'Закрытый', authorized_only: true },
    { ...course, id: 'paid', title: 'Платный', paid_access: true },
    { ...course, id: 'inactive', title: 'Черновик', is_active: false },
  ] })
  render(<ContestsPage />)
  const titles = screen.getAllByRole('article').map(card => within(card).getByRole('heading').textContent)
  expect(titles).toEqual(['Основы', 'Введение'])
  expect(screen.getByRole('complementary', { name: 'Какой курс выбрать?' })).toBeTruthy()
  fireEvent.change(screen.getByRole('searchbox', { name: 'Название курса' }), { target: { value: ' RISC V ' } })
  fireEvent.submit(screen.getByRole('search'))
  expect(state.push).toHaveBeenCalledWith('/contests?q=RISC+V')
})

it('redirects a guest to login instead of revealing a paid course', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ ...course, paid_access: true, authorized_only: true })))
  render(<ContestPage />)
  expect((await screen.findByText('Перенаправление')).getAttribute('href')).toBe('/login')
})

it.each([401, 403])('shows purchase options to a signed-in student when paid access is denied (%s)', async status => {
  state.signedIn = true
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url === '/api/agent/courses') {
      return Response.json([{ course_id: 'intro', amount: '490.00', currency: 'RUB' }])
    }
    if (url.endsWith('/tasks')) return new Response(null, { status })
    return Response.json({ ...course, paid_access: true })
  }))
  render(<ContestPage />)
  expect((await screen.findByRole('link', { name: 'Перейти к покупке' })).getAttribute('href'))
    .toBe('https://offers.riscvcourse.ru/?course=intro')
  expect(screen.queryByRole('link', { name: 'Перенаправление' })).toBeNull()
})

it('shows the paid period instead of a second purchase before the course starts', async () => {
  state.signedIn = true
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.endsWith('/tasks')) return Response.json({
      scheduled: { access_from: '2099-09-01', access_until: '2099-12-31' },
    }, { status: 403 })
    return Response.json({ ...course, paid_access: true })
  }))
  render(<ContestPage />)
  expect(await screen.findByText(/Курс оплачен.*01.09.2099.*31.12.2099/)).toBeTruthy()
  expect(screen.queryByRole('link', { name: 'Перейти к покупке' })).toBeNull()
})

it('shows a catalog error and retries loading', () => {
  const refetch = vi.fn()
  state.catalog.mockReturnValue({ isError: true, refetch })
  render(<ContestsPage />)
  expect(screen.getByRole('alert').textContent).toMatch(/Не удалось загрузить каталог/)
  fireEvent.click(screen.getByRole('button', { name: 'Повторить' }))
  expect(refetch).toHaveBeenCalledOnce()
})

it('resumes the previous step of an active contest', async () => {
  localStorage.setItem('riscvcourse:last-step:intro', 'practice')
  vi.stubGlobal('fetch', vi.fn(async (url: string) => Response.json(url.endsWith('/tasks') ? steps : course)))
  render(<ContestPage />)
  expect((await screen.findByRole('link', { name: 'Продолжить' })).getAttribute('href')).toBe('/tasks/practice')
  expect(screen.getAllByRole('listitem').map(item => item.querySelector('a')?.getAttribute('href')))
    .toEqual(['/tasks/theory', '/tasks/practice'])
})

it.each([
  [401, 'Перенаправление'],
  [403, 'У вас нет доступа к этому заданию.'],
  [404, 'Задача не найдена.'],
  [503, 'Не удалось загрузить задание.'],
])('handles task status %s', async (status, message) => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status })))
  render(<TaskPage />)
  const feedback = await screen.findByText(message)
  if (status === 401) expect(feedback.getAttribute('href')).toBe('/login')
  else expect(feedback.getAttribute('role')).toBe('alert')
})

it('offers to sign out when a signed-in user cannot access a task', async () => {
  state.signedIn = true
  const request = vi.fn(async (url: string) => new Response(null, { status: url.endsWith('/logout') ? 204 : 403 }))
  vi.stubGlobal('fetch', request)
  render(<TaskPage />)

  fireEvent.click(await screen.findByRole('button', { name: 'Выйти' }))
  expect(screen.queryByText('Перенаправление')).toBeNull()
  expect(screen.queryByRole('heading')).toBeNull()
  expect(request).toHaveBeenCalledWith('https://auth.test/logout', { method: 'POST', credentials: 'include' })
  await waitFor(() => expect(state.push).toHaveBeenCalledWith('/contests'))
  expect(state.setAccessToken).toHaveBeenCalledWith(undefined)
})

it('saves the opened task for resuming the contest and reveals a hint', async () => {
  state.id = 'theory'
  const task = { ...steps[1], contest_id: 'intro', text: 'Условие задачи' }
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.endsWith('/tasks/theory')) return Response.json(task)
    if (url.endsWith('/contests/intro/tasks')) return Response.json(steps)
    return Response.json(course)
  }))
  render(<TaskPage />)
  expect(await screen.findByRole('heading', { name: '1. Регистры' })).toBeTruthy()
  expect(localStorage.getItem('riscvcourse:last-step:intro')).toBe('theory')
  fireEvent.click(screen.getByRole('button', { name: 'Подсказки' }))
  expect(screen.getByRole('button', { name: 'Подсказки' }).getAttribute('aria-pressed')).toBe('true')
  fireEvent.click(screen.getByRole('button', { name: 'Показать подсказку' }))
  expect(screen.getByText(/Сформулируйте главное правило/)).toBeTruthy()
  expect(await screen.findByRole('link', { name: 'Шаг 1: Регистры' })).toBeTruthy()
})

it('creates a task through the contest authoring form', async () => {
  state.signedIn = state.teacher = true
  const request = vi.fn(async (_url: string, options?: RequestInit) =>
    options?.method === 'POST' ? Response.json({ id: 'new-task' }) : Response.json(course))
  vi.stubGlobal('fetch', request)
  render(<CreateTaskPage />)
  fireEvent.change(await screen.findByRole('textbox', { name: 'Введите название задачи' }), { target: { value: 'Новая задача' } })
  fireEvent.change(screen.getByRole('textbox', { name: 'Введите текст задачи' }), { target: { value: 'Условие' } })
  fireEvent.click(screen.getByRole('button', { name: 'Добавить задачу' }))
  await waitFor(() => expect(state.push).toHaveBeenCalledWith(-1))
  const post = request.mock.calls.find(([, options]) => options?.method === 'POST')
  expect(post?.[0]).toBe('https://contests.test/contests/intro/tasks')
  const body = JSON.parse(String(post?.[1]?.body))
  expect(body).toMatchObject({ name: 'Новая задача', text: 'Условие' })
  expect(body).not.toHaveProperty('answer_type')
})

it('keeps single and multiple choice as separate create options', async () => {
  state.signedIn = state.teacher = true
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(course)))
  render(<CreateTaskPage />)
  const selector = await screen.findByRole('combobox', { name: 'Выберите тип задачи' })
  fireEvent.mouseDown(selector)
  expect(await screen.findByRole('option', { name: 'Выбор одного ответа' })).toBeTruthy()
  expect(screen.getByRole('option', { name: 'Выбор нескольких ответов' })).toBeTruthy()
})

it('creates a topic from the task form and selects it', async () => {
  state.signedIn = state.teacher = true
  const request = vi.fn(async (url: string, options?: RequestInit) => {
    if (url.endsWith('/topics') && options?.method === 'POST') {
      return Response.json({ key: 'topic-pipeline', name: 'Конвейер команд' }, { status: 201 })
    }
    if (url.endsWith('/topics')) return Response.json([{ key: 'registers', name: 'Регистры' }])
    if (options?.method === 'POST') return Response.json({ id: 'new-task' })
    return Response.json(course)
  })
  vi.stubGlobal('fetch', request)
  render(<CreateTaskPage />)
  const topic = await screen.findByRole('combobox', { name: 'Учебная тема' })
  fireEvent.mouseDown(topic)
  fireEvent.click(await screen.findByRole('option', { name: '+ Добавить тему' }))
  fireEvent.change(screen.getByRole('textbox', { name: 'Название темы' }), { target: { value: 'Конвейер команд' } })
  fireEvent.click(screen.getByRole('button', { name: 'Добавить' }))

  await waitFor(() => expect(topic.textContent).toContain('Конвейер команд'))
  const createTopic = request.mock.calls.find(([url, options]) => url.endsWith('/topics') && options?.method === 'POST')
  expect(createTopic?.[1]?.headers).toMatchObject({ Authorization: 'Bearer token' })
  expect(JSON.parse(String(createTopic?.[1]?.body))).toEqual({ name: 'Конвейер команд' })
})

it('sends multiple choice through the shared choice API type', async () => {
  state.signedIn = state.teacher = true
  const request = vi.fn(async (_url: string, options?: RequestInit) =>
    options?.method === 'POST' ? Response.json({ id: 'multi-task' }) : Response.json(course))
  vi.stubGlobal('fetch', request)
  render(<CreateTaskPage />)
  fireEvent.change(await screen.findByRole('textbox', { name: 'Введите название задачи' }), { target: { value: 'Несколько' } })
  fireEvent.change(screen.getByRole('textbox', { name: 'Введите текст задачи' }), { target: { value: 'Выберите ответы' } })
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Выберите тип задачи' }))
  fireEvent.click(await screen.findByRole('option', { name: 'Выбор нескольких ответов' }))
  fireEvent.change(screen.getByRole('textbox', { name: 'Введите ответ' }), { target: { value: 'Вариант A' } })
  fireEvent.click(screen.getByRole('checkbox'))
  fireEvent.click(screen.getByRole('button', { name: 'Добавить задачу' }))
  await waitFor(() => expect(state.push).toHaveBeenCalledWith(-1))

  const post = request.mock.calls.find(([, options]) => options?.method === 'POST')
  const body = JSON.parse(String(post?.[1]?.body))
  expect(body.answer_type).toBe('choice')
  expect(body.task_data.answers).toEqual([{ answer: 'Вариант A', is_correct: true }])
})

it('loads and saves changes to a task', async () => {
  state.signedIn = state.teacher = true
  state.id = 'theory'
  const request = vi.fn(async (url: string, options?: RequestInit) => {
    if (options?.method === 'PUT') return Response.json({})
    return Response.json(url.endsWith('/teacher') ? { ...steps[1], contest_id: 'intro', text: 'Условие' } : course)
  })
  vi.stubGlobal('fetch', request)
  render(<EditTaskPage />)
  const title = await screen.findByRole('textbox', { name: 'Введите название задачи' })
  expect((title as HTMLInputElement).value).toBe('Регистры')
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Выберите тип задачи' }))
  expect(await screen.findByRole('option', { name: 'Выбор одного ответа' })).toBeTruthy()
  expect(screen.getByRole('option', { name: 'Выбор нескольких ответов' })).toBeTruthy()
  fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' })
  fireEvent.change(title, { target: { value: 'Регистры процессора' } })
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить Изменения' }))
  await waitFor(() => expect(state.push).toHaveBeenCalledWith(-1))
  const put = request.mock.calls.find(([, options]) => options?.method === 'PUT')
  expect(put?.[0]).toBe('https://contests.test/tasks/theory')
  expect(put?.[1]?.headers).toMatchObject({ Authorization: 'Bearer token' })
  expect(JSON.parse(String(put?.[1]?.body))).toMatchObject({ name: 'Регистры процессора' })
})

it('keeps the task editor open when saving fails', async () => {
  state.signedIn = state.teacher = true
  state.id = 'theory'
  const request = vi.fn(async (url: string, options?: RequestInit) => {
    if (options?.method === 'PUT') return Response.json({ error: 'Save failed' }, { status: 500 })
    return Response.json(url.endsWith('/teacher') ? { ...steps[1], contest_id: 'intro', text: 'Условие' } : course)
  })
  vi.stubGlobal('fetch', request)
  render(<EditTaskPage />)
  await screen.findByRole('textbox', { name: 'Введите название задачи' })
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить Изменения' }))

  expect((await screen.findByRole('alert')).textContent).toBe('Save failed')
  expect(state.push).not.toHaveBeenCalled()
})

it('updates the contest and exposes the shared task editor', async () => {
  state.signedIn = state.teacher = true
  const request = vi.fn(async (url: string, options?: RequestInit) =>
    options?.method === 'PUT' ? Response.json({}) : Response.json(url.endsWith('/tasks') ? steps : course))
  vi.stubGlobal('fetch', request)
  render(<EditContestPage />)
  const title = await screen.findByRole('textbox', { name: 'Введите название курса' })
  fireEvent.change(title, { target: { value: 'Обновлённый курс' } })
  const [authorizedOnly, , active] = screen.getAllByRole('checkbox')
  fireEvent.click(authorizedOnly)
  fireEvent.click(active)
  expect((await screen.findByRole('link', { name: 'Регистры' })).getAttribute('href')).toBe('/tasks/theory/edit')
  fireEvent.click(screen.getByRole('button', { name: 'Изменить курс' }))
  await waitFor(() => expect(state.push).toHaveBeenCalledWith(-1))
  const put = request.mock.calls.find(([, options]) => options?.method === 'PUT')
  expect(put?.[1]?.headers).toMatchObject({ Authorization: 'Bearer token' })
  expect(JSON.parse(String(put?.[1]?.body))).toMatchObject({
    title: 'Обновлённый курс', authorized_only: true, is_active: false,
  })
})

it('applies AI changes to existing contest tasks', async () => {
  state.signedIn = state.teacher = true
  const task = { id: 'practice', contest_id: 'intro', name: 'Практика', text: 'Условие', answer_type: 'code', task_data: {} }
  const request = vi.fn(async (url: string, options?: RequestInit) => {
    if (url === '/api/agent/authoring') return Response.json({
      ...course, tasks: [{ ...task, number_in_contest: 1 }],
    })
    if (url.endsWith('/contests/intro/tasks')) return Response.json([{ id: task.id, name: task.name }])
    if (url.endsWith('/tasks/practice/teacher')) return Response.json(task)
    if (url.endsWith('/tasks/practice') && options?.method === 'PUT') return Response.json({ ...task, number_in_contest: 1 })
    return Response.json(course)
  })
  vi.stubGlobal('fetch', request)
  render(<EditContestPage />)
  fireEvent.click(await screen.findByRole('button', { name: 'Изменить с помощью ИИ' }))
  fireEvent.change(screen.getByRole('textbox', { name: 'Опишите нужные изменения' }), {
    target: { value: 'Добавь всем задачам номер' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Отправить запрос к ИИ' }))

  await waitFor(() => expect(request.mock.calls.some(([url, options]) =>
    url.endsWith('/tasks/practice') && options?.method === 'PUT')).toBe(true))
  const update = request.mock.calls.find(([url, options]) =>
    url.endsWith('/tasks/practice') && options?.method === 'PUT')
  const updateBody = JSON.parse(String(update?.[1]?.body))
  expect(updateBody.number_in_contest).toBe(1)
  expect('id' in updateBody).toBe(false)
  const agentRequest = request.mock.calls.find(([url]) => url === '/api/agent/authoring')
  expect(JSON.parse(String(agentRequest?.[1]?.body)).kind).toBe('contest_with_tasks')
})

it('shows personal scores grouped by contest', async () => {
  state.signedIn = true
  const request = vi.fn(async (url: string) => {
    if (url.includes('/users/')) return Response.json({ email: 'student@example.test' })
    if (url.endsWith('/contests')) return Response.json([course])
    if (url.endsWith('/tasks')) return Response.json([steps[1]])
    return Response.json({ points: 3 })
  })
  vi.stubGlobal('fetch', request)
  render(<ReportPage />)
  fireEvent.click(await screen.findByRole('button', { name: 'Введение' }))
  expect(screen.getByText('Регистры')).toBeTruthy()
  expect(screen.getByText('3')).toBeTruthy()
})

it('shows an explicit empty paid catalog and links the assistant recommendation to its individual course', async () => {
  state.signedIn = true
  state.catalog.mockReturnValue({ currentData: [course] })
  const request = vi.fn(async (url: string) => url.endsWith('course-advisor')
    ? Response.json({ message: 'Подходит для начала.', course: { course_id: 'intro', title: 'Введение', amount: '0', currency: 'RUB' } })
    : Response.json([]))
  vi.stubGlobal('fetch', request)
  render(<ContestsPage />)
  fireEvent.click(screen.getByRole('button', { name: 'Платные' }))
  expect(await screen.findByText('Сейчас нет курсов, открытых для покупки.')).toBeTruthy()
  expect(screen.queryByRole('heading', { name: 'Введение' })).toBeNull()
  fireEvent.change(screen.getByLabelText('Учебная цель'), { target: { value: 'Начинаю с нуля' } })
  fireEvent.click(screen.getByRole('button', { name: 'Спросить ИИ' }))
  expect((await screen.findByRole('link', { name: 'Введение' })).getAttribute('href')).toBe('/contests/intro')
  expect(request).toHaveBeenCalledWith('/api/agent/course-advisor', expect.objectContaining({
    method: 'POST', body: JSON.stringify({ question: 'Начинаю с нуля' }),
  }))
})

it('refreshes the session and retries the course advisor after an unauthorized response', async () => {
  state.signedIn = true
  state.catalog.mockReturnValue({ currentData: [course] })
  state.refreshAccessToken.mockResolvedValue('fresh-token')
  const request = vi.fn()
    .mockResolvedValueOnce(Response.json([]))
    .mockResolvedValueOnce(Response.json({ detail: 'Token is invalid.' }, { status: 401 }))
    .mockResolvedValueOnce(Response.json({ message: 'Сессия обновлена.', course: null }))
  vi.stubGlobal('fetch', request)

  render(<ContestsPage />)
  fireEvent.change(screen.getByLabelText('Учебная цель'), { target: { value: 'Хочу изучить стек' } })
  fireEvent.click(screen.getByRole('button', { name: 'Спросить ИИ' }))

  expect(await screen.findByText('Сессия обновлена.')).toBeTruthy()
  expect(state.refreshAccessToken).toHaveBeenCalledOnce()
  expect(request).toHaveBeenLastCalledWith('/api/agent/course-advisor', expect.objectContaining({
    headers: expect.objectContaining({ Authorization: 'Bearer fresh-token' }),
  }))
})

it('sends the open task draft and visible verdict to the tutor and displays retrieved sources', async () => {
  state.id = 'practice'
  state.signedIn = true
  localStorage.setItem('tasks:practice:textAnswer', JSON.stringify('jal ra, inner'))
  const task = { ...steps[0], contest_id: 'intro', text: 'Реализуйте вложенный вызов.', task_data: { languages: ['riscv'] } }
  const fetcher = vi.fn(async (url: string) => {
    if (url === '/api/agent/tasks/practice/tutor') return Response.json({
      hint: 'Проверьте, как сохраняется ra.',
      sources: [{ key: 'riscv-calls', title: 'Адрес возврата', text: 'jal перезаписывает ra.', url: '' }],
    })
    if (url.includes('/submissions?')) return Response.json([{ submission_id: 'one', timestamp: '2026-12-01', verdict: 'RE' }])
    if (url.endsWith('/tasks/practice')) return Response.json(task)
    if (url.endsWith('/contests/intro/tasks')) return Response.json(steps)
    return Response.json(course)
  })
  vi.stubGlobal('fetch', fetcher)
  render(<TaskPage />)
  fireEvent.click(await screen.findByRole('button', { name: 'Подсказки' }))
  fireEvent.change(screen.getByLabelText('Вопрос по заданию'), { target: { value: 'Почему ломается возврат?' } })
  fireEvent.click(screen.getByRole('button', { name: 'Спросить наставника' }))
  expect(await screen.findByText('Проверьте, как сохраняется ra.')).toBeTruthy()
  expect(screen.getByText('Справка к подсказке')).toBeTruthy()
  expect(fetcher).toHaveBeenCalledWith('/api/agent/tasks/practice/tutor', expect.objectContaining({
    method: 'POST',
    body: JSON.stringify({ question: 'Почему ломается возврат?', code: 'jal ra, inner', language: 'riscv', verdict: 'RE' }),
  }))
})

it('shows verified progress, a review topic and a link to ask the tutor on the next step', async () => {
  state.signedIn = true
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url === '/api/learning/courses/intro/progress') return Response.json({
      total: 2, solved: 1, percent: 50, nextId: 'practice',
      practice: [{ id: 'practice', status: 'needs_practice', topic: 'branches' }],
    })
    return Response.json(url.endsWith('/tasks') ? steps : course)
  }))
  render(<ContestPage />)
  expect(await screen.findByText('50%')).toBeTruthy()
  expect(screen.getByText('1 из 2 задач решено')).toBeTruthy()
  expect(screen.getByText(/Ветвления и циклы/)).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Разобрать с ИИ' }).getAttribute('href'))
    .toBe('/tasks/practice?coach=retry#lesson-hints')
})
