import Link from 'next/link'
import { useEffect, useState } from 'react'
import type { CourseProgress } from '../learning/progress'
import { topicTitle } from '../learning/topics'
import type { Task } from '../types/types'

const statusText = {
  solved: 'Решено',
  needs_practice: 'Стоит повторить',
  started: 'В процессе',
  untouched: 'Предстоит',
} as const

export default function CourseJourney({ courseId, token, steps, recent }: {
  courseId: string; token: string; steps: Task[]; recent?: string | null
}) {
  const [progress, setProgress] = useState<CourseProgress>()
  const [unavailable, setUnavailable] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    fetch(`/api/learning/courses/${encodeURIComponent(courseId)}/progress`, {
      headers: { Authorization: `Bearer ${token}` }, cache: 'no-store', signal: controller.signal,
    }).then(async response => {
      if (!response.ok) throw new Error('Progress unavailable')
      const snapshot: CourseProgress = await response.json()
      if (!controller.signal.aborted) setProgress(snapshot)
    }).catch(() => { if (!controller.signal.aborted) setUnavailable(true) })
    return () => controller.abort()
  }, [courseId, token])

  const statusById = new Map(progress?.practice.map(row => [row.id, row]))
  const topics = new Map<string, { solved: number; total: number; review: boolean }>()
  for (const row of progress?.practice ?? []) {
    if (!row.topic) continue
    const title = topicTitle(row.topic)
    const summary = topics.get(title) ?? { solved: 0, total: 0, review: false }
    topics.set(title, {
      solved: summary.solved + Number(row.status === 'solved'),
      total: summary.total + 1, review: summary.review || row.status === 'needs_practice',
    })
  }
  const next = steps.find(step => step.id === progress?.nextId)
  const needsHint = next && statusById.get(next.id)?.status === 'needs_practice'

  return <section className="surface course-journey" aria-labelledby="journey-title">
    <div className="journey-heading">
      <h2 id="journey-title">Ваш маршрут</h2>
      {progress && progress.total > 0 && <div className="journey-total">
        <strong>{progress.percent}%</strong><span>{progress.solved} из {progress.total} задач решено</span>
      </div>}
    </div>
    {progress && progress.total > 0 && <>
      <div className="journey-mountain" aria-hidden="true">
        <span className="journey-trail" />
        <span className="journey-position" style={{
          left: `${12 + .76 * progress.percent}%`, bottom: `${16 + .68 * progress.percent}%`,
        }} />
        <span className="journey-base">Старт</span>
        <span className="journey-summit">Вершина</span>
      </div>
      <progress className="sr-only" aria-label="Прогресс по практическим задачам" value={progress.solved} max={progress.total} />
    </>}
    {!progress && <p className="muted" role="status">
      {unavailable ? 'Прогресс временно недоступен. Можно открыть задания из программы.' : 'Загружаем результаты…'}
    </p>}
    {progress && progress.total === 0 && <p className="muted">Практических заданий с проверкой пока нет.</p>}
    {next && <div className="journey-next">
      <p><strong>{needsHint ? 'Стоит вернуться к задаче' : 'Следующая задача'}</strong><br />{next.name}</p>
      <Link className="quiet-button" href={`/tasks/${next.id}${needsHint ? '?coach=retry#lesson-hints' : ''}`}>
        {needsHint ? 'Разобрать с ИИ' : 'Перейти к задаче'}
      </Link>
    </div>}
    {topics.size > 0 && <dl className="journey-topics">
      {Array.from(topics, ([title, summary]) => <div key={title} data-review={summary.review}>
        <dt>{title}</dt>
        <dd>{summary.solved} из {summary.total}{summary.review && ' · стоит повторить'}</dd>
      </div>)}
    </dl>}
    {steps.length > 0 ? <ol className="journey-steps">
      {steps.map((step, index) => {
        const status = statusById.get(step.id)?.status
        const theory = !step.answer_type || step.answer_type === 'theory'
        return <li key={step.id} data-state={status ?? 'untracked'}>
          <Link href={`/tasks/${step.id}`} aria-current={step.id === recent ? 'step' : undefined}>
            <span className="journey-marker" aria-hidden="true">{step.number_in_contest ?? index + 1}</span>
            <span className="journey-step-name">
              <strong>{step.name}</strong>
              <span>{theory ? 'Теория' : status ? statusText[status] : 'Практика'}</span>
            </span>
          </Link>
        </li>
      })}
    </ol> : <p>В курсе пока нет шагов.</p>}
  </section>
}
