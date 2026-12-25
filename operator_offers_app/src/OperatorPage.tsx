'use client'

import { useEffect, useEffectEvent, useState, type FormEvent } from 'react'
import { useAuth } from '../../client_app/src/context/AuthContext'
import { useServerConnection } from '../../client_app/src/context/ServerConnectionContext'
import { useGetContestsQuery } from '../../client_app/src/store/contestApi'
import { Navigate } from '../../client_app/src/navigation'
import { OperationEvidence, SalesEvidence, OrderEvidence, type AuditRow, type OrderProof, type Overview } from './evidence'

const views = [
  ['agents/goals', 'Очередь целей'],
  ['agents/tasks', 'Задачи'],
  ['agents/actions', 'Журнал операций'],
  ['agents/order-evidence', 'Разбор заказа'],
  ['agents/pricing/catalog', 'Курсы и цены'],
  ['agents/pricing/policy', 'Правила продажи курсов'],
  ['analytics/overview', 'Метрики'],
  ['analytics/cohorts', 'Когорты'],
  ['analytics/recovery', 'Напоминания'],
] as const

type Goal = { goal_id: number; mode: string; status: string; priority: number; paused: boolean }
type View = typeof views[number][0]
type AgentTask = {
  id: number; goal_id: number; phase: string; status: string
  failures: number; due_at: string; steps: number; llm_cost_usd: string
}

const taskStatuses: Record<string, string> = {
  PENDING: 'В очереди', PLANNING: 'Планируется', EXECUTING: 'В работе',
  WAITING_APPROVAL: 'Ждёт подтверждения', WAITING_EXTERNAL_EVENT: 'Ждёт события',
  RETRYING: 'Повторная попытка', COMPLETED: 'Завершена', FAILED: 'Ошибка',
  CANCELLED: 'Отменена', NEEDS_REVIEW: 'Требует проверки',
}
const taskPhases: Record<string, string> = {
  observe: 'Наблюдение', plan: 'Планирование', validate: 'Проверка плана',
  execute: 'Выполнение', verify: 'Проверка результата', reflect: 'Анализ',
  persist: 'Сохранение', checkout: 'Оформление', recovery: 'Восстановление',
}
const taskDate = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short' })

function TaskList({ tasks }: { tasks: AgentTask[] }) {
  return <div className="operator-task-list">
    <h2>Задачи агента</h2>
    {tasks.length === 0 ? <p className="muted">Задач пока нет.</p> :
      <ul className="operator-task-grid">
        {tasks.map(task => <li key={task.id} className="operator-task">
          <div className="operator-task-heading">
            <h3>Задача №{task.id}</h3>
            <span className="operator-task-status" data-status={task.status}>
              {taskStatuses[task.status] ?? task.status}
            </span>
          </div>
          <dl>
            <div><dt>Цель</dt><dd>№{task.goal_id}</dd></div>
            <div><dt>Этап</dt><dd>{taskPhases[task.phase] ?? task.phase}</dd></div>
            <div><dt>Шаги</dt><dd>{task.steps}</dd></div>
            <div><dt>Сбои</dt><dd>{task.failures}</dd></div>
            <div><dt>Запланировано на</dt><dd><time dateTime={task.due_at}>{taskDate.format(new Date(task.due_at))}</time></dd></div>
            <div><dt>Расходы на модель</dt><dd>{task.llm_cost_usd} USD</dd></div>
          </dl>
        </li>)}
      </ul>}
  </div>
}
type CoursePricing = {
  code: string; course_id: string; prerequisite_course_id?: string; name: string; description: string; amount: string; days: number
  duration_hours?: number | null; active: boolean; unit_cost: string | null; commission_rate: string
  max_discount_percent: string; minimum_margin: string
}
type PricingPreview =
  | { allowed: false; reason: string }
  | { allowed: true; active: boolean; entitlements_enabled: boolean; amount: string; currency: string;
      base_amount: string; commission: string; unit_cost: string | null; minimum_price: string | null;
      margin_amount: string | null; margin_percent: string | null; expected_profit_simulation: string | null }

function PricingResult({ result }: { result: PricingPreview }) {
  if (!result.allowed) return <p role="status">Предложение заблокировано. {result.reason}</p>
  const money = (value: string | null) => value === null ? 'Нет данных' :
    new Intl.NumberFormat('ru-RU', { style: 'currency', currency: result.currency }).format(Number(value))
  return <div role="status" className="agent-item">
    <p>{result.active ? 'Курс в продаже.' : 'Черновик цены курса.'}
      {!result.entitlements_enabled && ' Для активации требуется поддержка платформы.'}</p>
    <dl>
      <dt>Базовая цена</dt><dd>{money(result.base_amount)}</dd>
      <dt>Цена покупателя</dt><dd>{money(result.amount)}</dd>
      <dt>Себестоимость</dt><dd>{money(result.unit_cost)}</dd>
      <dt>Комиссия</dt><dd>{money(result.commission)}</dd>
      <dt>Расчётный минимум цены</dt><dd>{money(result.minimum_price)}</dd>
      <dt>Маржинальная прибыль</dt><dd>{money(result.margin_amount)}</dd>
      <dt>Маржа</dt><dd>{result.margin_percent === null ? 'Нет данных' : result.margin_percent + '%'}</dd>
      {result.expected_profit_simulation !== null && <>
        <dt>Ожидаемая прибыль по заданной вероятности</dt><dd>{money(result.expected_profit_simulation)}</dd>
      </>}
    </dl>
  </div>
}

export default function AgentOperatorPage() {
  const auth = useAuth()
  if (!auth.ready) return <p className="frame content" role="status">Проверяем сессию…</p>
  if (!auth.accessToken || !auth.isTokenValid()) return <Navigate to="/login" />
  return <Operator token={auth.accessToken} />
}

async function api(token: string, path: string, method = 'GET', body?: object, signal?: AbortSignal,
  refreshAccessToken?: () => Promise<string | undefined>) {
  const requestSignal = signal
    ? AbortSignal.any([signal, AbortSignal.timeout(8000)])
    : AbortSignal.timeout(8000)
  const request = (accessToken: string) => fetch(`/api/agent/${path}`, {
    method, signal: requestSignal,
    headers: { Authorization: `Bearer ${accessToken}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body && JSON.stringify(body),
  })
  let response = await request(token)
  if (response.status === 401 && refreshAccessToken && !requestSignal.aborted) {
    const refreshedToken = await refreshAccessToken()
    if (refreshedToken && !requestSignal.aborted) response = await request(refreshedToken)
  }
  const result = await response.json()
  if (response.status === 403) throw new Error('Кабинет доступен только оператору Agent Service.')
  if (path === 'agents/pricing/preview' && response.status === 422 && result.allowed === false) return result
  if (!response.ok) throw new Error(typeof result.detail === 'string' ? result.detail : JSON.stringify(result))
  return result
}

function Operator({ token }: { token: string }) {
  const { refreshAccessToken, getLogin } = useAuth()
  const login = getLogin()
  const loadSection = useEffectEvent((path: string, signal: AbortSignal) =>
    api(token, path, 'GET', undefined, signal, refreshAccessToken))
  const [view, setView] = useState<View>('agents/goals')
  const [data, setData] = useState<unknown>()
  const [preview, setPreview] = useState<PricingPreview>()
  const [selectedCourse, setSelectedCourse] = useState<string>("")
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [revision, reload] = useState(0)
  const [reportQuery, setReportQuery] = useState('')
  const [operationQuery, setOperationQuery] = useState('')
  const [orderId, setOrderId] = useState('')
  const viewingOrder = view === 'agents/order-evidence'
  const viewingOperations = view === 'agents/actions'
  const editingCatalog = view === 'agents/pricing/catalog'
  const { contestApiUrl } = useServerConnection()
  const { currentData: platformCourses, isError: platformCoursesUnavailable } =
    useGetContestsQuery(contestApiUrl, { skip: !editingCatalog })
  const needsPeriod = view === 'analytics/cohorts' || view === 'analytics/recovery'

  useEffect(() => {
    if ((needsPeriod && !reportQuery) || (viewingOrder && !orderId)) return
    const controller = new AbortController()
    loadSection(needsPeriod ? `${view}?${reportQuery}` : editingCatalog ? `${view}?courses=1` :
      viewingOperations && operationQuery ? `${view}?${operationQuery}` :
      viewingOrder ? `agents/orders/${orderId}/evidence` : view, controller.signal)
      .then(result => { if (!controller.signal.aborted) setData(result) })
      .catch(cause => { if (!controller.signal.aborted) setError(
        cause instanceof DOMException && cause.name === 'TimeoutError'
          ? 'Agent Service отвечает слишком долго. Попробуйте ещё раз.'
          : cause instanceof Error ? cause.message : 'Не удалось загрузить данные.',
      ) })
    return () => controller.abort()
  }, [login, view, revision, needsPeriod, reportQuery, editingCatalog, viewingOperations, operationQuery, viewingOrder, orderId])

  async function change(path: string, method: string, body: object) {
    setBusy(true)
    setError('')
    if (method === 'POST') setPreview(undefined)
    try {
      const result = await api(token, path, method, body, undefined, refreshAccessToken)
      if (method === 'POST') setPreview(result)
      else reload(value => value + 1)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось выполнить действие.')
    } finally {
      setBusy(false)
    }
  }

  function savePricing(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    try {
      if (!editingCatalog) {
        const body = JSON.parse(String(values.get('json')))
        if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error()
        void change(view, 'PATCH', body)
        return
      }
      const code = String(values.get('code') ?? '').trim()
      if (!/^[a-z0-9_-]{1,40}$/i.test(code)) {
        setError('Укажите код позиции каталога.')
        return
      }
      const read = (key: string) => String(values.get(key) ?? '').trim()
      const hours = read('duration_hours')
      void change(`${view}/${encodeURIComponent(code)}`, 'PUT', {
        course_id: read('course_id'), prerequisite_course_id: read('prerequisite_course_id'),
        name: read('name'), description: read('description'),
        amount: read('amount'), unit_cost: read('unit_cost') || null,
        duration_hours: hours ? Number(hours) : null, days: 0,
        commission_rate: read('commission_rate'), max_discount_percent: read('max_discount_percent'),
        minimum_margin: read('minimum_margin'), active: values.has('active'),
        currency: 'RUB', segment: 'student', product_type: 'access', seat_capacity: 1,
      })
    } catch {
      setError('Введите JSON-объект с настройками.')
    }
  }

  const courses = editingCatalog && Array.isArray(data) ? data as CoursePricing[] : []
  const coursesWithoutPrice = platformCourses?.filter(item => item.is_active && item.paid_access &&
    !courses.some(entry => entry.course_id === item.id))
  const course = courses.find(item => item.code === selectedCourse)
  const goals = view === 'agents/goals' && data ? (data as { items: Goal[] }).items : []
  return <section className="frame content">
    <a href="https://offers.riscvcourse.ru/">← Покупки курсов</a>
    <div className="page-heading"><h1>Кабинет оператора</h1></div>
    <div className="actions operator-section-picker" role="group" aria-label="Раздел кабинета">
      {views.map(([path, label]) => <button key={path} type="button"
        className={view === path ? 'action' : 'quiet-button'} aria-pressed={view === path} onClick={() => {
          if (view === path) return
          setData(undefined)
          setError('')
          setPreview(undefined)
          setSelectedCourse('')
          setReportQuery('')
          setOperationQuery('')
          setOrderId('')
          setView(path)
        }}>{label}</button>)}
    </div>
    {viewingOrder && <form className="actions agent-item" onSubmit={event => {
      event.preventDefault()
      const id = String(new FormData(event.currentTarget).get('orderId') ?? '').trim()
      if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) {
        setError('Скопируйте UUID из раздела «Заказы и платежи».')
        return
      }
      setError(''); setData(undefined); setOrderId(id); reload(count => count + 1)
    }}>
      <label>UUID заказа <input name="orderId" maxLength={36} required /></label>
      <button className="quiet-button">Показать заказ</button>
    </form>}
    {viewingOperations && <form className="actions agent-item" onSubmit={event => {
      event.preventDefault()
      const value = String(new FormData(event.currentTarget).get('trace') ?? '').trim()
      const param = /^[0-9]{1,19}$/.test(value) ? 'goal_id' :
        /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value) ? 'order_id' : ''
      if (value && !param) {
        setError('Введите номер цели или UUID заказа.')
        return
      }
      setError(''); setData(undefined); setOperationQuery(value ? new URLSearchParams({ [param]: value }).toString() : '')
      reload(count => count + 1)
    }}>
      <label>Номер цели или ID заказа <input name="trace" maxLength={36} /></label>
      <button className="quiet-button">Показать операции</button>
    </form>}
    {needsPeriod && <form className="actions agent-item" key={view} onSubmit={event => {
      event.preventDefault()
      const values = new FormData(event.currentTarget)
      const start = new Date(String(values.get('start')))
      const end = new Date(String(values.get('end')))
      if (!Number.isFinite(+start) || !Number.isFinite(+end) || end <= start || +end > Date.now()) {
        setError('Укажите прошедший период с датой окончания после начала.')
        return
      }
      const params = new URLSearchParams({ start: start.toISOString(), end: end.toISOString() })
      if (view === 'analytics/recovery') params.set('experiment', String(values.get('experiment')).trim())
      setData(undefined); setError(''); setReportQuery(params.toString()); reload(value => value + 1)
    }}>
      <label>Начало <input name="start" type="datetime-local" required /></label>
      <label>Конец <input name="end" type="datetime-local" required /></label>
      {view === 'analytics/recovery' && <label>Эксперимент <input name="experiment" required maxLength={48} pattern="[A-Za-z0-9_\\-]+" /></label>}
      <button className="quiet-button">Построить отчёт</button>
    </form>}
    {error && <div role="alert">
      <p>{error}</p>
      <button className="quiet-button" onClick={() => {
        setError(''); setData(undefined); reload(value => value + 1)
      }}>Повторить</button>
    </div>}
    {data === undefined && !error && (!needsPeriod || reportQuery) && (!viewingOrder || orderId) && <p role="status">Загружаем данные…</p>}
    {data !== undefined && <section className="surface agent-item">
      {view === 'agents/goals' ? <>
        {!goals.length && <p>Целей пока нет.</p>}
        {goals.map(goal => <article className="agent-item" key={goal.goal_id}>
          <p>Цель №{goal.goal_id} · {goal.mode} · {goal.status}</p>
          <form className="actions" onSubmit={event => {
            event.preventDefault()
            const priority = Number(new FormData(event.currentTarget).get('priority'))
            void change(`agents/goals/${goal.goal_id}`, 'PATCH', { priority })
          }}>
            <label>Приоритет <input name="priority" type="number" min={0} max={100} defaultValue={goal.priority} required /></label>
            <button className="quiet-button" disabled={busy}>Сохранить приоритет</button>
            <button type="button" className="quiet-button" disabled={busy} onClick={() => void change(
              `agents/goals/${goal.goal_id}`, 'PATCH', { action: goal.paused ? 'resume' : 'pause' },
            )}>{goal.paused ? 'Возобновить' : 'Приостановить'}</button>
            <button type="button" className="quiet-button" disabled={busy} onClick={() => {
              if (window.confirm('Отменить эту цель?')) void change(`agents/goals/${goal.goal_id}`, 'PATCH', { action: 'cancel' })
            }}>Отменить цель</button>
          </form>
        </article>)}
      </> : view === 'agents/tasks' ? <TaskList tasks={data as AgentTask[]} />
        : view === 'analytics/overview' ? <SalesEvidence data={data as Overview} />
        : viewingOrder ? <OrderEvidence data={data as OrderProof} />
        : viewingOperations ? <OperationEvidence rows={data as AuditRow[]} />
        : !editingCatalog && view !== 'agents/pricing/policy' && <pre className="agent-json">{JSON.stringify(data, null, 2)}</pre>}
      {(view === 'agents/pricing/catalog' || view === 'agents/pricing/policy') && <>
        {editingCatalog && <label>Позиция каталога <select value={selectedCourse} onChange={event => setSelectedCourse(event.target.value)}>
          <option value="">Новый курс</option>
          {courses.map(item => <option key={item.code} value={item.code}>{item.name}{!item.active && ' · черновик'}</option>)}
        </select></label>}
        <form className="agent-sections" key={course?.code ?? view} onSubmit={savePricing}>
          {editingCatalog ? <>
            <label>Код позиции <input name="code" required pattern="[A-Za-z0-9_\\-]{1,40}" defaultValue={course?.code} readOnly={!!course} /></label>
            {course ? <label>Курс на платформе <input name="course_id" value={course.course_id} readOnly /></label>
              : <label>Курс на платформе <select name="course_id" required defaultValue="">
                <option value="">Выберите опубликованный платный курс</option>
                {coursesWithoutPrice?.map(item =>
                  <option key={item.id} value={item.id}>{item.title}</option>)}
              </select></label>}
            {!course && platformCoursesUnavailable && <p role="alert">Не удалось загрузить учебные курсы.</p>}
            {!course && coursesWithoutPrice?.length === 0 &&
              <p>Опубликуйте учебный курс с платным доступом, затем задайте цену здесь.</p>}
            <label>ID курса-предпосылки <input name="prerequisite_course_id" maxLength={96} list="course-prerequisites"
              defaultValue={course?.prerequisite_course_id} /></label>
            <datalist id="course-prerequisites">
              {platformCourses?.filter(item => item.is_active && item.id !== course?.course_id).map(item =>
                <option key={item.id} value={item.id}>{item.title}</option>)}
            </datalist>
            <label>Название курса <input name="name" required maxLength={100} defaultValue={course?.name} /></label>
            <label>Описание <textarea name="description" maxLength={240} defaultValue={course?.description} /></label>
            <label>Цена, ₽ <input name="amount" type="number" required min="0.01" step="0.01" defaultValue={course?.amount} /></label>
            <label>Себестоимость, ₽ <input name="unit_cost" type="number" min="0" step="0.01" defaultValue={course?.unit_cost ?? ''} /></label>
            <label>Срок доступа, часы <input name="duration_hours" type="number" min="1" max="87600" placeholder="Без срока"
              defaultValue={course?.duration_hours ?? (course?.days ? course.days * 24 : '')} /></label>
            <label>Комиссия, % <input name="commission_rate" type="number" min="0" max="99.99" step="0.01" defaultValue={course?.commission_rate ?? '0'} required /></label>
            <label>Максимальная скидка, % <input name="max_discount_percent" type="number" min="0" max="99.99" step="0.01" defaultValue={course?.max_discount_percent ?? '0'} required /></label>
            <label>Минимальная маржа, % <input name="minimum_margin" type="number" min="0" max="100" step="0.01" defaultValue={course?.minimum_margin ?? '0'} required /></label>
            <label><input name="active" type="checkbox" defaultChecked={course?.active} /> Открыть продажи</label>
          </> : <label>Правила (JSON)<textarea name="json" rows={6} required defaultValue={JSON.stringify(data, null, 2)} /></label>}
          <button className="action" disabled={busy}>Сохранить</button>
        </form>
        <form className="actions agent-item" onSubmit={event => {
          event.preventDefault()
          const values = new FormData(event.currentTarget)
          const probability = String(values.get('probability') ?? '')
          const cost = String(values.get('operation_cost') ?? '')
          void change('agents/pricing/preview', 'POST', {
            tariff: values.get('tariff'), discount_percent: values.get('discount'),
            ...(probability ? { purchase_probability: (Number(probability) / 100).toFixed(6) } : {}),
            ...(cost ? { operation_cost: cost } : {}),
          })
        }}>
          <label>Код позиции курса <input key={selectedCourse} name="tariff" defaultValue={selectedCourse} required /></label>
          <label>Скидка, % <input name="discount" type="number" min="0" max="99.99" step=".01" required /></label>
          <label>Вероятность покупки, % <input name="probability" type="number" min="0" max="100" step=".01" /></label>
          <label>Стоимость операции, ₽ <input name="operation_cost" type="number" min="0" step=".01" /></label>
          <button className="quiet-button" disabled={busy}>Рассчитать цену</button>
        </form>
        {preview && <PricingResult result={preview} />}
      </>}
    </section>}
  </section>
}
