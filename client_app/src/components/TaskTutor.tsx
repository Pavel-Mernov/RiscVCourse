import ArrowUpward from '@mui/icons-material/ArrowUpward'
import Link from 'next/link'
import { useState, type FormEvent } from 'react'

export type TutorDraft = { taskId: string; code: string; language?: string; verdict?: string }
type Source = { key: string; title: string; text: string; url: string }
type Reply = { hint: string; sources: Source[] }
type Turn = Reply & { question: string }

export default function TaskTutor({ taskId, token, draft, initialQuestion = '' }: {
  taskId: string; token?: string; draft?: TutorDraft; initialQuestion?: string
}) {
  const [question, setQuestion] = useState(initialQuestion)
  const [turns, setTurns] = useState<Turn[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function ask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const text = question.trim()
    if (!token || !text || busy) return
    setBusy(true)
    setError('')
    try {
      const previous = turns.at(-1)
      const response = await fetch(`/api/agent/tasks/${encodeURIComponent(taskId)}/tutor`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          question: text, code: draft?.code, language: draft?.language, verdict: draft?.verdict,
          ...(previous ? { previous_question: previous.question, previous_hint: previous.hint } : {}),
        }),
      })
      const result = await response.json()
      if (!response.ok) {
        const message = response.status === 429 ? 'Лимит подсказок исчерпан. Попробуйте позже.'
          : typeof result.detail === 'string' ? result.detail : 'Не удалось получить подсказку.'
        throw new Error(message)
      }
      setTurns(current => [...current, { question: text, hint: result.hint, sources: result.sources }])
      setQuestion('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось получить подсказку.')
    } finally {
      setBusy(false)
    }
  }

  return <section className="surface ai-panel task-tutor" aria-labelledby="task-tutor-title">
    <header className="ai-panel-heading"><h2 id="task-tutor-title">ИИ-наставник</h2></header>
    {token ? <>
      {turns.length > 0 && <div role="log" className="task-tutor-conversation" aria-label="Диалог по задаче">
        {turns.map((turn, index) => <div key={index} className="advisor-turn">
          <p className="advisor-question">{turn.question}</p>
          <div className="advisor-reply">
            <p className="task-tutor-answer">{turn.hint}</p>
            {turn.sources.length > 0 && <details>
              <summary>Справка к подсказке</summary>
              {turn.sources.map(source => <div key={source.key}>
                {source.url ? <a href={source.url} target="_blank" rel="noreferrer">{source.title}</a> : <strong>{source.title}</strong>}
                <p>{source.text}</p>
              </div>)}
            </details>}
          </div>
        </div>)}
      </div>}
      <form className="ai-composer" onSubmit={ask} aria-busy={busy}>
        <label htmlFor="task-tutor-question">Вопрос по заданию</label>
        <textarea id="task-tutor-question" rows={3} maxLength={600} required value={question}
          placeholder="На каком шаге проверить логику?"
          onChange={event => setQuestion(event.target.value)} />
        <p className="muted">К вопросу прикладываются условие и доступный контекст редактора.</p>
        <button className="action ai-submit" type="submit" disabled={busy || !question.trim()}>
          {busy ? 'Подбираем подсказку…' : 'Спросить наставника'}<ArrowUpward aria-hidden="true" />
        </button>
      </form>
      {error && <p role="alert">{error}</p>}
    </> : <Link className="action ai-panel-cta" href="/login">Войти и задать вопрос</Link>}
  </section>
}
