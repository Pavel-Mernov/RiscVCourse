'use client'

import Link from 'next/link'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useAuth } from '../../../context/AuthContext'
import { useServerConnection } from '../../../context/ServerConnectionContext'
import { Navigate } from '../../../navigation'
import type { Contest } from '../../../types/types'

type Price = { amount: string; currency: string }
type Tariff = Price & { code: string; name: string; description: string; days: number; seat_capacity: number }
type Offer = Price & {
  id: string; goal_id: number; goal__status: string; tariff__code: string; base_amount: string
  discount_percent: string; days: number; seat_capacity: number; expires_at: string; goal__agenttask__paused: boolean
}
type Order = Price & { id: string; status: string; checkout_url?: string }
type License = { order_id: string; expires_at: string; order__offer__segment: string; order__offer__seat_capacity: number }
type Payment = { order_id: string; status: string; checked_at?: string }
type Reminder = { key: string; created_at: string; data: { order_id?: string } }
type Data = { tariffs: Tariff[]; offers: Offer[]; orders: Order[]; licenses: License[]; payments: Payment[]; reminders: Reminder[] }

const date = (value: string) => new Date(value).toLocaleString('ru-RU')
const price = (value: Price) => `${value.amount} ${value.currency}`
const message = (cause: unknown) => cause instanceof Error ? cause.message : 'Ошибка Agent Service.'
const statuses: Record<string, string> = {
  awaiting_consent: 'Ожидает подтверждения', pending: 'Ожидает оплаты', paid: 'Оплачен',
  canceled: 'Отменён', review: 'На ручной проверке', declined: 'Отклонено', accepted: 'Принято',
}

export default function OffersPage() {
  const auth = useAuth()
  if (!auth.ready) return <p className="frame content" role="status">Проверяем сессию…</p>
  if (!auth.accessToken || !auth.isTokenValid()) return <Navigate to="/login" />
  return <Offers token={auth.accessToken} teacher={auth.isUserValidTeacher()} />
}

function Offers({ token, teacher }: { token: string; teacher: boolean }) {
  const { contestApiUrl } = useServerConnection()
  const [data, setData] = useState<Data>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [order, setOrder] = useState<Order>()
  const [orderId, setOrderId] = useState('')
  const [orderRevision, reloadOrder] = useState(0)
  const [notice, setNotice] = useState('')
  const [explanations, setExplanations] = useState<Record<number, string>>({})
  const [contests, setContests] = useState<Contest[]>([])
  const [goal, setGoal] = useState<{ id: number; status?: string }>()
  const [goalRevision, reloadGoal] = useState(0)
  const [revision, reload] = useState(0)

  const api = useCallback(async <T,>(path: string, body?: object, signal?: AbortSignal): Promise<T> => {
    const response = await fetch(`/api/agent/${path}`, {
      method: body ? 'POST' : 'GET', signal,
      headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body && JSON.stringify(body),
    })
    const payload = await response.json()
    if (!response.ok) throw new Error(typeof payload.detail === 'string' ? payload.detail : `Ошибка агента (${response.status}).`)
    return payload
  }, [token])

  useEffect(() => {
    const controller = new AbortController()
    const request = <T,>(path: string) => api<T>(path, undefined, controller.signal)
    Promise.all([
      request<Tariff[]>('tariffs'), request<Offer[]>('offers'), request<Order[]>('orders'),
      request<License[]>('licenses'), request<Payment[]>('payments'), request<Reminder[]>('v1/reminders'),
    ]).then(([tariffs, offers, orders, licenses, payments, reminders]) => {
      if (!controller.signal.aborted) setData({ tariffs, offers, orders, licenses, payments, reminders })
    }).catch(cause => { if (!controller.signal.aborted) setError(message(cause)) })
    return () => controller.abort()
  }, [api, revision])

  useEffect(() => {
    if (teacher) return
    const controller = new AbortController()
    fetch(`${contestApiUrl}/contests`, { signal: controller.signal })
      .then(response => response.ok ? response.json() : [])
      .then((items: Contest[]) => {
        if (!controller.signal.aborted && Array.isArray(items)) setContests(items.filter(contest => contest.is_active))
      }).catch(() => {})
    return () => controller.abort()
  }, [contestApiUrl, teacher])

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

  function recommend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const contestId = new FormData(event.currentTarget).get('contestId')
    void run(async () => {
      const response = await api<{ goal_id: number }>('progress', { contestId })
      setGoal({ id: response.goal_id })
      reloadGoal(value => value + 1)
      setNotice('Учебный прогресс отправлен. Обновляем состояние рекомендации.')
    })
  }

  async function accept(offer: Offer) {
    const result = await api<{ order_id: string }>(`offers/${offer.id}/accept`, {
      accepted: true, amount: offer.amount, currency: offer.currency,
    })
    setOrder(undefined)
    setOrderId(result.order_id)
    reload(value => value + 1)
  }

  const paymentLink = checkoutLink(order?.checkout_url)
  return <section className="frame content">
    <Link href="/account">← Личный кабинет</Link>
    <div className="page-heading"><h1>Тарифы и предложения</h1></div>
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    <div className="actions">
      <button className="quiet-button" onClick={() => {
        setError(''); reload(value => value + 1); reloadOrder(value => value + 1); reloadGoal(value => value + 1)
      }}>Обновить</button>
      <Link className="quiet-button" href="/account/agent-operator">Кабинет оператора</Link>
    </div>
    {!data && !error && <p role="status">Загружаем данные…</p>}
    {data && <div className="agent-sections">
      {!teacher && contests.length > 0 && <form className="surface actions" onSubmit={recommend}>
        <label htmlFor="agent-contest">Контест для рекомендации</label>
        <select id="agent-contest" name="contestId" required defaultValue="">
          <option value="" disabled>Выберите контест</option>
          {contests.map(contest => <option key={contest.id} value={contest.id}>{contest.title}</option>)}
        </select>
        <button className="action" disabled={busy}>Подобрать предложение</button>
        {goal?.status && <p role="status">Состояние рекомендации: {statuses[goal.status] ?? goal.status}</p>}
      </form>}
      <div className="card-grid">
        <section className="surface">
          <h2>Тарифы</h2>
          {!data.tariffs.length && <p>Активных тарифов пока нет.</p>}
          {data.tariffs.map(tariff => <article className="agent-item" key={tariff.code}>
            <strong>{tariff.name}</strong>
            <p>{price(tariff)} · {tariff.days} дн. · {tariff.seat_capacity} мест</p>
            {tariff.description && <p>{tariff.description}</p>}
          </article>)}
        </section>
        <section className="surface">
          <h2>Предложения</h2>
          {!data.offers.length && <p>Предложений пока нет.</p>}
          {data.offers.map(offer => {
            const available = offer.goal__status === 'awaiting_consent' && !offer.goal__agenttask__paused && Date.parse(offer.expires_at) > Date.now()
            return <article className="agent-item" key={offer.id}>
              <strong>{data.tariffs.find(tariff => tariff.code === offer.tariff__code)?.name ?? offer.tariff__code}</strong>
              <p>{price(offer)} · {offer.days} дн. · {offer.seat_capacity} мест</p>
              {Number(offer.discount_percent) > 0 && <p>Обычная цена {offer.base_amount} {offer.currency}. Скидка {offer.discount_percent}%.</p>}
              <p>Действует до {date(offer.expires_at)}. {statuses[offer.goal__status] ?? offer.goal__status}</p>
              {explanations[offer.goal_id] && <p>{explanations[offer.goal_id]}</p>}
              <div className="actions">
                <button className="quiet-button" disabled={busy} onClick={() => void run(async () => {
                  const result = await api<{ reason?: string; explanation?: string }>(`goals/${offer.goal_id}/explanation`)
                  setExplanations(previous => ({ ...previous, [offer.goal_id]: result.explanation ?? result.reason ?? 'Объяснение пока недоступно.' }))
                })}>Почему этот тариф</button>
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
          <h2>Заказы и платежи</h2>
          {!data.orders.length && <p>Заказов пока нет.</p>}
          {data.orders.map(item => <div className="agent-item" key={item.id}>
            <p>{price(item)} · {statuses[item.status] ?? item.status}</p>
            {data.payments.filter(payment => payment.order_id === item.id).map(payment =>
              <p key={payment.status}>{statuses[payment.status] ?? payment.status}{payment.checked_at && ` · ${date(payment.checked_at)}`}</p>)}
            <button className="quiet-button" onClick={() => { setOrder(undefined); setOrderId(item.id); reloadOrder(value => value + 1) }}>Проверить заказ</button>
          </div>)}
          {orderId && <p role="status">{order ? statuses[order.status] ?? order.status : 'Проверяем заказ…'}</p>}
          {paymentLink && <a className="action" href={paymentLink} target="_blank" rel="noopener noreferrer">Перейти к оплате</a>}
        </section>
        <section className="surface">
          <h2>Активные лицензии</h2>
          {!data.licenses.length && <p>Активных лицензий пока нет.</p>}
          {data.licenses.map(license => <p className="agent-item" key={license.order_id}>
            {license.order__offer__segment} · {license.order__offer__seat_capacity} мест · до {date(license.expires_at)}
          </p>)}
          {data.reminders.length > 0 && <><h2 className="agent-item">Напоминания</h2>
            {data.reminders.map(reminder => <div key={reminder.key}>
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
