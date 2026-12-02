'use client'

import Link from 'next/link'
import { useEffect, useState, type FormEvent } from 'react'
import { useAuth } from '../../../context/AuthContext'
import { Navigate } from '../../../navigation'

const views = [
  ['agents/goals', 'Очередь целей'],
  ['agents/tasks', 'Задачи'],
  ['agents/actions', 'Журнал'],
  ['agents/pricing/catalog', 'Каталог и черновики'],
  ['agents/pricing/policy', 'Правила цены'],
  ['analytics/overview', 'Метрики'],
  ['analytics/cohorts', 'Когорты'],
  ['analytics/recovery', 'Напоминания'],
] as const

type Goal = { goal_id: number; mode: string; status: string; priority: number; paused: boolean }
type View = typeof views[number][0]

export default function AgentOperatorPage() {
  const auth = useAuth()
  if (!auth.ready) return <p className="frame content" role="status">Проверяем сессию…</p>
  if (!auth.accessToken || !auth.isTokenValid()) return <Navigate to="/login" />
  return <Operator token={auth.accessToken} />
}

async function api(token: string, path: string, method = 'GET', body?: object, signal?: AbortSignal) {
  const response = await fetch(`/api/agent/${path}`, {
    method, signal,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body && JSON.stringify(body),
  })
  const result = await response.json()
  if (response.status === 403) throw new Error('Кабинет доступен только оператору Agent Service.')
  if (!response.ok) throw new Error(typeof result.detail === 'string' ? result.detail : JSON.stringify(result))
  return result
}

function Operator({ token }: { token: string }) {
  const [view, setView] = useState<View>('agents/goals')
  const [data, setData] = useState<unknown>()
  const [preview, setPreview] = useState<unknown>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [revision, reload] = useState(0)
  const [reportQuery, setReportQuery] = useState('')
  const needsPeriod = view === 'analytics/cohorts' || view === 'analytics/recovery'

  useEffect(() => {
    if (needsPeriod && !reportQuery) return
    const controller = new AbortController()
    api(token, needsPeriod ? `${view}?${reportQuery}` : view, 'GET', undefined, controller.signal)
      .then(result => { if (!controller.signal.aborted) setData(result) })
      .catch(cause => { if (!controller.signal.aborted) setError(cause.message) })
    return () => controller.abort()
  }, [token, view, revision, needsPeriod, reportQuery])

  async function change(path: string, method: string, body: object) {
    setBusy(true)
    setError('')
    try {
      const result = await api(token, path, method, body)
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
      const body = JSON.parse(String(values.get('json')))
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error()
      const code = String(values.get('code') ?? '').trim()
      if (view === 'agents/pricing/policy') void change(view, 'PATCH', body)
      else if (/^[a-z0-9_-]{1,40}$/i.test(code)) void change(`${view}/${code}`, 'PUT', body)
      else setError('Укажите код тарифа.')
    } catch {
      setError('Введите JSON-объект с настройками.')
    }
  }

  const goals = view === 'agents/goals' && data ? (data as { items: Goal[] }).items : []
  return <section className="frame content">
    <Link href="/account/offers">← Тарифы и предложения</Link>
    <div className="page-heading"><h1>Кабинет оператора</h1></div>
    <label>Раздел <select value={view} onChange={event => {
      setData(undefined); setError(''); setPreview(undefined); setReportQuery(''); setView(event.target.value as View)
    }}>{views.map(([path, label]) => <option key={path} value={path}>{label}</option>)}</select></label>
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
    {error && <p role="alert">{error}</p>}
    {data === undefined && !error && (!needsPeriod || reportQuery) && <p role="status">Загружаем данные…</p>}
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
      </> : <pre className="agent-json">{JSON.stringify(data, null, 2)}</pre>}
      {(view === 'agents/pricing/catalog' || view === 'agents/pricing/policy') && <>
        <form className="agent-sections" onSubmit={savePricing}>
          {view === 'agents/pricing/catalog' && <label>Код тарифа <input name="code" required /></label>}
          <label>Настройки (JSON)<textarea key={view} name="json" rows={6} required
            defaultValue={view === 'agents/pricing/policy' ? JSON.stringify(data, null, 2) : ''} /></label>
          <button className="action" disabled={busy}>Сохранить</button>
        </form>
        <form className="actions agent-item" onSubmit={event => {
          event.preventDefault()
          const values = new FormData(event.currentTarget)
          void change('agents/pricing/preview', 'POST', { tariff: values.get('tariff'), discount_percent: values.get('discount') })
        }}>
          <label>Тариф <input name="tariff" required /></label>
          <label>Скидка, % <input name="discount" type="number" min="0" max="99.99" step=".01" required /></label>
          <button className="quiet-button" disabled={busy}>Рассчитать цену</button>
        </form>
        {preview !== undefined && <pre className="agent-json">{JSON.stringify(preview, null, 2)}</pre>}
      </>}
    </section>}
  </section>
}
