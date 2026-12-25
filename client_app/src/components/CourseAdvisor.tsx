import ArrowUpward from '@mui/icons-material/ArrowUpward'
import Link from 'next/link'
import { useState, type FormEvent } from 'react'
import { formatCoursePrice, type CoursePrice } from '../screens/courseCatalogPrices'
import { useAuth } from '../context/AuthContext'

type Reply = { message: string; course: (CoursePrice & { title: string }) | null }
type Turn = { question: string; reply?: Reply }

export default function CourseAdvisor({ token }: { token?: string }) {
  const { refreshAccessToken } = useAuth()
  const [turns, setTurns] = useState<Turn[]>([])
  const [question, setQuestion] = useState('')
  const [budget, setBudget] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const text = question.trim()
    if (!token || busy || !text) return
    setBusy(true)
    setError('')
    setTurns(items => [...items, { question: text }])
    try {
      const previous = turns.at(-1)?.question
      const context = previous ? [previous.slice(-80), text].join('\n').slice(-320) : text
      const body = JSON.stringify({ question: context, ...(budget !== '' ? { budget_rub: budget } : {}) })
      const ask = (accessToken: string) => fetch('/api/agent/course-advisor', {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body,
      })
      let response = await ask(token)
      if (response.status === 401) {
        const refreshedToken = await refreshAccessToken()
        if (refreshedToken) response = await ask(refreshedToken)
      }
      const reply = await response.json()
      if (!response.ok) throw new Error(
        response.status === 429 ? 'Лимит запросов исчерпан. Попробуйте позже.'
          : response.status === 401 ? 'Сессия закончилась. Войдите снова.'
            : reply.detail || 'Не удалось подобрать курс.',
      )
      setTurns(items => [...items.slice(0, -1), { question: text, reply }])
      setQuestion('')
    } catch (cause) {
      setTurns(items => items.slice(0, -1))
      setError(cause instanceof Error ? cause.message : 'Не удалось подобрать курс.')
    } finally {
      setBusy(false)
    }
  }

  return <aside className="surface ai-panel course-advisor" aria-labelledby="advisor-title">
    <header className="ai-panel-heading">
      <h2 id="advisor-title">Какой курс выбрать?</h2>
      <p>Расскажите ИИ-помощнику, что уже умеете и чему хотите научиться.</p>
    </header>
    {!token ? <Link className="action ai-panel-cta" href="/login">Войти и спросить</Link> : <>
      {turns.length > 0 && <div className="advisor-conversation" role="log" aria-label="Разговор с помощником">
        {turns.map(({ question, reply }, index) => <div className="advisor-turn" key={index}>
          <p className="advisor-question">{question}</p>
          {reply && <div className="advisor-reply">
            <p>{reply.message}</p>
            {reply.course && <>
              <Link href={`/contests/${encodeURIComponent(reply.course.course_id)}`}>{reply.course.title}</Link>
              <strong>{Number(reply.course.amount) === 0 ? 'Бесплатно' : formatCoursePrice(reply.course)}</strong>
              {reply.course.description && <p>{reply.course.description}</p>}
            </>}
          </div>}
        </div>)}
      </div>}
      <form className="ai-composer" onSubmit={submit} aria-busy={busy}>
        <label htmlFor="advisor-question">Учебная цель</label>
        <textarea id="advisor-question" placeholder="Знаю регистры. Хочу разобраться со стеком." value={question}
          onChange={event => setQuestion(event.target.value)} required maxLength={320} rows={2} />
        <div className="ai-composer-actions">
          <div className="ai-budget">
            <label htmlFor="advisor-budget">Бюджет, ₽ <span className="muted">(необязательно)</span></label>
            <input id="advisor-budget" type="number" value={budget} onChange={event => setBudget(event.target.value)}
              min="0" max="9999999.99" step="0.01" />
          </div>
          <button className="action ai-submit" type="submit" disabled={busy || !question.trim()}>
            {busy ? 'Подбираем…' : 'Спросить ИИ'}<ArrowUpward aria-hidden="true" />
          </button>
        </div>
      </form>
      {error && <p className="error-text" role="alert">{error}</p>}
      <a className="ai-panel-link" href="https://offers.riscvcourse.ru/#recommendation-heading">Подобрать продолжение по прогрессу</a>
    </>}
  </aside>
}
