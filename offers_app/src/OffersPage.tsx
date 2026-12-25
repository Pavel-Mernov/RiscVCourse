'use client'

import Link from './link'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from '../../client_app/src/context/AuthContext'
import { Navigate } from '../../client_app/src/navigation'
import { useServerConnection } from '../../client_app/src/context/ServerConnectionContext'

type Price = { amount: string; currency: string }
type Product = {
  course_id?: string
  prerequisite_course_id?: string
  product_type?: 'access' | 'group' | 'free' | 'consumable'
  duration_hours?: number | null
  teacher_capacity?: number
  features?: string[]
  usage_limits?: Record<string, number>
  description?: string
  name?: string
}
type CourseProduct = Price & Product & {
  code: string; name: string; description: string; course_id: string
}
type Segment = 'free' | 'student' | 'teacher' | 'university'
type Selection = Price & { id: string; tariff: string; course_id?: string; days: number; expires_at: string; product?: Product }
type Offer = Price & {
  id: string; goal_id: number; goal__status: string; tariff__code: string; base_amount: string
  discount_percent: string; days: number; seat_capacity: number; expires_at: string; goal__agenttask__paused: boolean
  goal__event__kind?: string; catalog_snapshot?: Product
}
type Order = Price & { id: string; status: string; checkout_url?: string; offer__catalog_snapshot?: Product }
type License = {
  order_id: string; expires_at: string | null; order__offer__segment: Segment
  order__offer__seat_capacity: number; order__offer__catalog_snapshot?: Product
}
type Payment = { order_id: string; status: string; checked_at?: string }
type Reminder = { key: string; created_at: string; data: { order_id?: string } }
type LearningSource = { id: string; title: string; is_active: boolean; paid_access?: boolean }

type Data = { courses: CourseProduct[]; offers: Offer[]; orders: Order[]; licenses: License[]; payments: Payment[]; reminders: Reminder[] }
const emptyData: Data = { courses: [], offers: [], orders: [], licenses: [], payments: [], reminders: [] }

const date = (value: string) => new Date(value).toLocaleString('ru-RU')
const price = (value: Price) => new Intl.NumberFormat('ru-RU', {
  style: 'currency', currency: value.currency, maximumFractionDigits: 2, minimumFractionDigits: 0,
}).format(Number(value.amount))
const benefitLabels: Record<string, string> = {
  open_tasks: 'Открытые задачи', basic_compiler: 'Базовый компилятор', solution_history: 'История решений',
  extended_tasks: 'Расширенная библиотека задач', exam_materials: 'Материалы к экзаменам',
  recommendations: 'Рекомендации по учёбе', personal_analytics: 'Личная аналитика',
  extended_playground: 'Расширенный Playground', private_contests: 'Закрытые курсы',
  groups: 'Управление группами', student_analytics: 'Аналитика студентов', report_export: 'Экспорт отчётов',
  corporate_licenses: 'Корпоративное управление лицензиями', advanced_analytics: 'Расширенная аналитика',
}
function accessLabel(product: Product | undefined, days: number) {
  const hours = product?.duration_hours
  if (product?.product_type === 'consumable') return 'Расходуемый пакет'
  if (product?.product_type === 'free' || !hours && !days) return 'Бессрочный доступ'
  if (hours === 24 || hours && hours % 24 !== 0) return `Доступ на ${hours} ч.`
  return `Доступ на ${hours ? hours / 24 : days} дн.`
}
function Benefits({ product }: { product: Product }) {
  const benefits = (product.features ?? []).flatMap(key => benefitLabels[key] ? [benefitLabels[key]] : [])
  if (product.usage_limits?.ai_hints) {
    benefits.push(`${product.usage_limits.ai_hints} ИИ‑подсказок${product.product_type === 'free' ? ' в месяц' : ''}`)
  }
  return benefits.length ? <ul className="subscription-benefits">{benefits.map(item => <li key={item}>{item}</li>)}</ul> : null
}
const message = (cause: unknown) => cause instanceof Error ? cause.message : 'Ошибка Agent Service.'
const statuses: Record<string, string> = {
  open: 'Готовим предложение', no_offer: 'Подходящий платный курс не найден', failed: 'Предложение не сформировано',
  awaiting_consent: 'Ожидает подтверждения', pending: 'Ожидает оплаты', paid: 'Оплачен',
  canceled: 'Отменён', review: 'На ручной проверке', declined: 'Отклонено', accepted: 'Принято',
  consented: 'Заказ принят', confirming: 'Создаём платёж', checkout: 'Оформляется', expired: 'Истекло',
}

export default function OffersPage() {
  const auth = useAuth()
  if (!auth.ready) return <p className="frame content" role="status">Проверяем сессию…</p>
  if (!auth.accessToken || !auth.isTokenValid()) return <Navigate to="/login" />
  return <Offers token={auth.accessToken} />
}

function Offers({ token }: { token: string }) {
  const { contestApiUrl } = useServerConnection()
  const { refreshAccessToken } = useAuth()
  const refreshPromise = useRef<Promise<string | undefined> | null>(null)
  const [learningCatalog, setLearningCatalog] = useState<LearningSource[]>([])
  const [data, setData] = useState<Data>()
  const [selection, setSelection] = useState<Selection>()
  const reviewHeading = useRef<HTMLHeadingElement>(null)
  const orderHeading = useRef<HTMLHeadingElement>(null)
  const impressionRoot = useRef<HTMLDivElement>(null)
  const recordedImpressions = useRef(new Set<string>())
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [order, setOrder] = useState<Order>()
  const [orderId, setOrderId] = useState('')
  const [orderRevision, reloadOrder] = useState(0)
  const [notice, setNotice] = useState('')
  const [explanations, setExplanations] = useState<Record<number, string>>({})
  const [goal, setGoal] = useState<{ id: number; status?: string }>()
  const [goalRevision, reloadGoal] = useState(0)
  const [revision, reload] = useState(0)

  const api = useCallback(async <T,>(path: string, body?: object, signal?: AbortSignal): Promise<T> => {
    const requestSignal = signal
      ? AbortSignal.any([signal, AbortSignal.timeout(15000)])
      : AbortSignal.timeout(15000)
    const request = (accessToken: string) => fetch(`/api/agent/${path}`, {
      method: body ? 'POST' : 'GET', signal: requestSignal,
      headers: { Authorization: `Bearer ${accessToken}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body && JSON.stringify(body),
    })
    let response = await request(token)
    if (response.status === 401 && !signal?.aborted) {
      if (!refreshPromise.current) {
        refreshPromise.current = refreshAccessToken().finally(() => { refreshPromise.current = null })
      }
      const refreshedToken = await refreshPromise.current
      if (refreshedToken && !signal?.aborted) response = await request(refreshedToken)
    }
    if (response.status === 204) return undefined as T
    const payload = await response.json()
    if (!response.ok) throw new Error(typeof payload.detail === 'string' ? payload.detail : `Ошибка агента (${response.status}).`)
    return payload
  }, [refreshAccessToken, token])

  useEffect(() => {
    const controller = new AbortController()
    const request = <T,>(path: string) => api<T>(path, undefined, controller.signal)
    const load = <K extends keyof Data>(key: K, path: string) => {
      void request<Data[K]>(path).then(value => {
        if (!controller.signal.aborted) setData(current => ({ ...emptyData, ...current, [key]: value }))
      }).catch(() => {
        if (!controller.signal.aborted) setError(current => current || 'Часть данных загружается слишком долго. Обновите страницу.')
      })
    }
    load('courses', 'courses')
    load('offers', 'offers')
    load('orders', 'orders')
    load('licenses', 'licenses')
    load('payments', 'payments')
    load('reminders', 'v1/reminders')
    return () => controller.abort()
  }, [api, revision])

  useEffect(() => {
    const controller = new AbortController()
    fetch(`${contestApiUrl}/contests`, { signal: controller.signal })
      .then(response => response.ok ? response.json() : [])
      .then((value: unknown) => {
        if (!controller.signal.aborted && Array.isArray(value)) setLearningCatalog(value)
      }).catch(() => {})
    return () => controller.abort()
  }, [contestApiUrl])

  useEffect(() => {
    if (!orderId) return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    async function poll() {
      try {
        const result = await api<Order>(`orders/${orderId}`, undefined, controller.signal)
        if (controller.signal.aborted) return
        setOrder(result)
        if (['paid', 'canceled', 'review'].includes(result.status)) reload(value => value + 1)
        else timer = setTimeout(poll, 5000)
      } catch (cause) {
        if (!controller.signal.aborted) setError(message(cause))
      }
    }
    void poll()
    return () => { controller.abort(); clearTimeout(timer) }
  }, [api, orderId, orderRevision])

  useEffect(() => {
    if (!data || !impressionRoot.current || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting || entry.intersectionRatio < 0.4) continue
        const { impressionKind, impressionTarget } = (entry.target as HTMLElement).dataset
        if (!impressionKind || !impressionTarget) continue
        const key = `${impressionKind}:${impressionTarget}`
        if (recordedImpressions.current.has(key)) continue
        recordedImpressions.current.add(key)
        void api('commerce/impressions', { kind: impressionKind, target: impressionTarget })
          .catch(() => recordedImpressions.current.delete(key))
      }
    }, { threshold: 0.4 })
    for (const element of impressionRoot.current.querySelectorAll('[data-impression-kind]')) observer.observe(element)
    return () => observer.disconnect()
  }, [api, data, selection])

  const goalId = goal?.id
  useEffect(() => {
    if (!goalId) return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    async function poll() {
      try {
        const result = await api<{ status: string; offer: unknown; paused: boolean }>(`goals/${goalId}`, undefined, controller.signal)
        if (controller.signal.aborted) return
        setGoal({ id: goalId!, status: result.status })
        if (result.offer) reload(value => value + 1)
        else if (result.status === 'open' && !result.paused) timer = setTimeout(poll, 10000)
      } catch (cause) {
        if (!controller.signal.aborted) setError(message(cause))
      }
    }
    void poll()
    return () => { controller.abort(); clearTimeout(timer) }
  }, [api, goalId, goalRevision])

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError('')
    try { await action() } catch (cause) { setError(message(cause)) } finally { setBusy(false) }
  }

  function recommend(contestId: string, budgetRub: string, preferredTopic: string) {
    void run(async () => {
      const response = await api<{ goal_id: number }>('progress', {
        contestId, budgetRub, ...(preferredTopic ? { preferredTopic } : {}),
      })
      setGoal({ id: response.goal_id })
      reloadGoal(value => value + 1)
      setNotice('Проверяем ваш прогресс и доступные курсы.')
    })
  }

  async function accept(offer: Price & { id: string }) {
    const result = await api<{ order_id: string }>(`offers/${offer.id}/accept`, {
      accepted: true, amount: offer.amount, currency: offer.currency,
    })
    setOrder(undefined)
    setOrderId(result.order_id)
    setSelection(undefined)
    reload(value => value + 1)
  }

  useEffect(() => {
    if (selection) reviewHeading.current?.focus()
  }, [selection])

  useEffect(() => {
    if (orderId) orderHeading.current?.focus()
  }, [orderId])

  const personalOffers = data?.offers.filter(offer => offer.goal__event__kind !== 'catalog_selection' && offer.catalog_snapshot?.course_id) ?? []
  const prerequisites = new Set(data?.courses.map(course => course.prerequisite_course_id))
  const sources = learningCatalog.filter(source => source.is_active && prerequisites.has(source.id) &&
    (!source.paid_access || data?.licenses.some(license => license.order__offer__catalog_snapshot?.course_id === source.id)))
  const courseTitle = (courseId?: string) => data?.courses.find(course => course.course_id === courseId)?.name
  useEffect(() => {
    if (!data?.courses.length) return
    const id = new URLSearchParams(window.location.search).get('course')
    if (id) document.getElementById(`paid-course-${id}`)?.focus()
  }, [data?.courses])
  const paymentLink = checkoutLink(order?.checkout_url)
  return <section className="frame content">
    <Link href="/account">← Личный кабинет</Link>
    <div className="page-heading"><h1>Покупки курсов</h1></div>
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    <div className="actions">
      <button className="quiet-button" onClick={() => {
        setError(''); reload(value => value + 1); reloadOrder(value => value + 1); reloadGoal(value => value + 1)
      }}>Обновить</button>
      <Link className="quiet-button" href="https://operator.offers.riscvcourse.ru/">Кабинет оператора</Link>
    </div>
    {!data && !error && <p role="status">Загружаем данные…</p>}
    {data && <div className="agent-sections" ref={impressionRoot}>
      <section className="surface" aria-labelledby="recommendation-heading">
        <h2 id="recommendation-heading">Подобрать следующий курс</h2>
        {sources.length > 0 && <form className="actions" onSubmit={event => {
          event.preventDefault()
          const form = new FormData(event.currentTarget)
          recommend(String(form.get('source') ?? ''), String(form.get('budget') ?? '').replace(',', '.'),
            String(form.get('topic') ?? ''))
        }}>
          <label>Курс для проверки прогресса <select name="source" required defaultValue="">
            <option value="">Выберите курс</option>
            {sources.map(source => <option key={source.id} value={source.id}>{source.title}</option>)}
          </select></label>
          <label>Бюджет, ₽ <input name="budget" required type="number" min="0" max="99999999.99" step="0.01" /></label>
          <label>Что хотите изучить <select name="topic" defaultValue="">
            <option value="">Любая тема</option>
            <option value="memory">Память и массивы</option>
            <option value="stack">Стек и подпрограммы</option>
          </select></label>
          <button className="action" disabled={busy}>Подобрать курс</button>
        </form>}
        {!sources.length && <p>Для подбора нужен курс с настроенным продолжением. <Link href="/contests">Открыть учебный каталог</Link></p>}
        {goal?.status && <p role="status">Состояние предложения: {statuses[goal.status] ?? goal.status}</p>}
        {goal?.status === 'no_offer' && <Link href="/contests">Продолжить обучение в каталоге</Link>}
      </section>
      <section aria-labelledby="catalog-heading">
        <div className="subscription-heading">
          <h2 id="catalog-heading">Платные курсы</h2>
          <p className="muted">Каждый курс оплачивается один раз.</p>
        </div>
        {!data.courses.length && <p>Платных курсов в продаже пока нет. <Link href="/contests">Открыть каталог курсов</Link></p>}
        <div className="card-grid">
          {data.courses.map(course => {
            const owned = data.licenses.some(license => license.order__offer__catalog_snapshot?.course_id === course.course_id)
            return <article className="surface subscription-plan" key={course.course_id}
              id={`paid-course-${course.course_id}`} tabIndex={-1}
              data-impression-kind="course.viewed" data-impression-target={course.course_id}>
              <h3>{course.name}</h3>
              <p className="subscription-price">{price(course)}</p>
              <p className="muted">{accessLabel(course, 0)}</p>
              {course.description && <p>{course.description}</p>}
              <Benefits product={course} />
              {owned
                ? <Link className="action" href={`/contests/${encodeURIComponent(course.course_id)}`}>Продолжить курс</Link>
                : <div className="actions">
                  <button className="action" disabled={busy} onClick={() => void run(async () => {
                    setSelection(await api<Selection>(`courses/${encodeURIComponent(course.course_id)}/select`, {}))
                  })}>Купить «{course.name}»</button>
                </div>}
            </article>
          })}
        </div>
      </section>
      {selection && <section className="surface subscription-review" aria-labelledby="subscription-review-title"
        data-impression-kind="offer.displayed" data-impression-target={selection.id}>
        <h2 id="subscription-review-title" ref={reviewHeading} tabIndex={-1}>Подтвердите выбор</h2>
        <p><strong>{courseTitle(selection.course_id) ?? selection.product?.name ?? selection.tariff}</strong>
          {' · '}{accessLabel(selection.product, selection.days)} · {price(selection)}</p>
        {selection.product?.description && <p>{selection.product.description}</p>}
        {selection.product && <Benefits product={selection.product} />}
        <p className="muted">Предложение действительно до {date(selection.expires_at)}.</p>
        <div className="actions">
          <button className="action" disabled={busy || Date.parse(selection.expires_at) <= Date.now()}
            onClick={() => void run(() => accept(selection))}>Подтвердить {price(selection)}</button>
          <button className="quiet-button" disabled={busy} onClick={() => setSelection(undefined)}>Выбрать другой курс</button>
        </div>
      </section>}
      <div className="card-grid">
        <section className="surface">
          <h2>Персональные предложения</h2>
          {!personalOffers.length && <p>Предложений пока нет.</p>}
          {personalOffers.map(offer => {
            const available = offer.goal__status === 'awaiting_consent' && !offer.goal__agenttask__paused && Date.parse(offer.expires_at) > Date.now()
            return <article className="agent-item" key={offer.id}
              data-impression-kind="offer.displayed" data-impression-target={offer.id}>
              <strong>{courseTitle(offer.catalog_snapshot?.course_id) ?? offer.catalog_snapshot?.name ?? offer.tariff__code}</strong>
              <p><strong>{price(offer)}</strong>{Number(offer.discount_percent) > 0 &&
                <> <s>{price({ amount: offer.base_amount, currency: offer.currency })}</s> · скидка {offer.discount_percent}%</>}</p>
              <p>{accessLabel(offer.catalog_snapshot, offer.days)}
                {offer.seat_capacity > 1 && ` · ${offer.seat_capacity} мест`}</p>
              {offer.catalog_snapshot?.description && <p>{offer.catalog_snapshot.description}</p>}
              {offer.catalog_snapshot && <Benefits product={offer.catalog_snapshot} />}
              <p>Действует до {date(offer.expires_at)}. {statuses[offer.goal__status] ?? offer.goal__status}</p>
              {explanations[offer.goal_id] && <p>{explanations[offer.goal_id]}</p>}
              <div className="actions">
                <button className="quiet-button" disabled={busy} onClick={() => void run(async () => {
                  const result = await api<{ reason?: string; explanation?: string }>(`goals/${offer.goal_id}/explanation`)
                  setExplanations(previous => ({ ...previous, [offer.goal_id]: result.explanation ?? result.reason ?? 'Объяснение пока недоступно.' }))
                })}>Почему такая цена</button>
                {available && <>
                  <button className="action" disabled={busy} onClick={() => void run(() => accept(offer))}>Подтвердить {price(offer)}</button>
                  <button className="quiet-button" disabled={busy} onClick={() => void run(async () => {
                    await api(`offers/${offer.id}/decline`, {})
                    reload(value => value + 1)
                  })}>Отказаться</button>
                </>}
              </div>
            </article>
          })}
        </section>
        <section className="surface">
          <h2 ref={orderHeading} tabIndex={-1}>Заказы и платежи</h2>
          {!data.orders.length && <p>Заказов пока нет.</p>}
          {data.orders.map(item => <div className="agent-item" key={item.id}>
            {item.offer__catalog_snapshot?.name && <strong>{item.offer__catalog_snapshot.name}</strong>}
            <p>{price(item)} · {statuses[item.status] ?? item.status}</p>
            {data.payments.filter(payment => payment.order_id === item.id).map(payment =>
              <p key={payment.status}>{statuses[payment.status] ?? payment.status}{payment.checked_at && ` · ${date(payment.checked_at)}`}</p>)}
            <button className="quiet-button" onClick={() => { setOrder(undefined); setOrderId(item.id); reloadOrder(value => value + 1) }}>Проверить заказ</button>
          </div>)}
          {orderId && <p role="status">{order ? statuses[order.status] ?? order.status : 'Проверяем заказ…'} · <code>{orderId}</code></p>}
          {paymentLink && <a className="action" href={paymentLink} target="_blank" rel="noopener noreferrer"
            onClick={() => { void api('commerce/impressions', { kind: 'checkout.opened', target: orderId }).catch(() => {}) }}>
            Перейти к оплате
          </a>}
        </section>
        <section className="surface">
          <h2>Доступ к курсам</h2>
          {!data.licenses.length && <p>Купленных курсов пока нет.</p>}
          {data.licenses.map(license => {
            const product = license.order__offer__catalog_snapshot
            return <p className="agent-item" key={license.order_id}>
              {product?.course_id
                ? <Link href={`/contests/${encodeURIComponent(product.course_id)}`}>{courseTitle(product.course_id) ?? product.name ?? 'Открыть курс'}</Link>
                : 'Ранее оформленный доступ'}
              {license.expires_at ? ` · до ${date(license.expires_at)}` : ' · без срока'}
            </p>
          })}
          {data.reminders.length > 0 && <><h2 className="agent-item">Напоминания</h2>
            {data.reminders.map(reminder => <div key={reminder.key}
              data-impression-kind="recovery.reminder_displayed" data-impression-target={reminder.key}>
              <p>Неоплаченный заказ · {date(reminder.created_at)}</p>
              {reminder.data.order_id && <button className="quiet-button" onClick={() => {
                setOrder(undefined); setOrderId(reminder.data.order_id!); reloadOrder(value => value + 1)
              }}>Открыть заказ</button>}
            </div>)}</>}
        </section>
      </div>
    </div>}
  </section>
}

function checkoutLink(value?: string) {
  if (!value) return undefined
  try {
    const url = new URL(value)
    const allowed = ['yookassa.ru', 'yoomoney.ru'].some(domain => url.hostname === domain || url.hostname.endsWith(`.${domain}`))
    return url.protocol === 'https:' && allowed && !url.username && !url.password ? url.href : undefined
  } catch {
    return undefined
  }
}
