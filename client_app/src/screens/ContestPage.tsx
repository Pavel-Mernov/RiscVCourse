import Link from 'next/link'
import { useParams } from 'next/navigation'
import { useEffect, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { Navigate } from '../navigation'
import { useServerConnection } from '../context/ServerConnectionContext'
import type { Contest, Task } from '../types/types'

type CourseState = { course: Contest; steps: Task[]; recent: string | null; locked?: boolean } | 'missing' | 'unauthorized' | 'forbidden' | 'error'

export default function ContestPage() {
  const { id } = useParams<{ id: string }>()
  const { contestApiUrl } = useServerConnection()
  const { ready, isTokenValid, isUserValidTeacher, accessToken } = useAuth()
  const teacher = isUserValidTeacher()
  const signedIn = isTokenValid()
  const [state, setState] = useState<CourseState | null>(null)

  useEffect(() => {
    if (!ready) return
    const controller = new AbortController()
    const url = `${contestApiUrl}/contests/${id}`
    async function load(): Promise<CourseState> {
      const options = {
        signal: controller.signal,
        headers: signedIn && accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined,
      }
      const response = await fetch(url, options)
      if (response.status === 404) return 'missing'
      if (response.status === 401) return 'unauthorized'
      if (response.status === 403) return 'forbidden'
      if (!response.ok) return 'error'
      const course: Contest | { error: unknown } = await response.json()
      if ('error' in course) return 'missing'
      if (course.paid_access && course.is_active && !signedIn) return { course, steps: [], recent: null, locked: true }
      if (course.authorized_only && !signedIn) return 'unauthorized'
      if (!course.is_active && !teacher) return 'forbidden'

      const stepsResponse = await fetch(url + '/tasks', options)
      if (stepsResponse.status === 401) return 'unauthorized'
      if (stepsResponse.status === 403 && course.paid_access && course.is_active) {
        return { course, steps: [], recent: null, locked: true }
      }
      if (stepsResponse.status === 403) return 'forbidden'
      if (!stepsResponse.ok) return 'error'
      const steps: Task[] = await stepsResponse.json()
      if (!Array.isArray(steps)) return 'error'
      steps.sort((a, b) => (a.number_in_contest ?? Infinity) - (b.number_in_contest ?? Infinity))
      let recent = null
      try {
        recent = localStorage.getItem(`riscvcourse:last-step:${id}`)
      } catch {
        // A course can be opened even when the browser blocks local storage.
      }
      return { course, steps, recent }
    }

    load().then((value) => {
      if (!controller.signal.aborted) setState(value)
    }).catch(() => {
      if (!controller.signal.aborted) setState('error')
    })
    return () => controller.abort()
  }, [ready, id, contestApiUrl, signedIn, teacher, accessToken])

  const messages = {
    missing: 'Контест не найден.',
    forbidden: 'У вас нет доступа к этому контесту.',
    error: 'Не удалось загрузить контест.',
  }

  if (state === 'unauthorized') return <Navigate to="/login" />

  if (!state || typeof state === 'string') {
    return <section className="frame content">
      <Link href="/contests">← Каталог</Link>
      <p role={state ? 'alert' : 'status'}>{state ? messages[state] : 'Загружаем контест…'}</p>
    </section>
  }

  const { course, steps, recent, locked } = state
  if (locked) return <section className="frame content">
    <Link href="/contests">← Каталог курсов</Link>
    <div className="page-heading"><h1>{course.title}</h1></div>
    {course.description && <p>{course.description}</p>}
    <p>Доступ к занятиям открывается после разовой покупки курса.</p>
    <Link className="action" href={`/account/offers?course=${encodeURIComponent(id)}`}>Посмотреть цену и купить</Link>
  </section>
  if (course.authorized_only && !signedIn) return <Navigate to="/login" />
  if (!course.is_active && !teacher) {
    return <section className="frame content">
      <Link href="/contests">← Каталог</Link>
      <p role="alert">{messages.forbidden}</p>
    </section>
  }

  const lastStep = steps.find((step) => step.id === recent)
  const nextStep = lastStep ?? steps[0]

  return (
    <section className="frame content">
      <Link href="/contests">← Каталог</Link>
      <div className="page-heading">
        <div>
          <h1>{course.number != null && `${course.number}. `}{course.title}</h1>
          {course.description && <p className="course-description">{course.description}</p>}
        </div>
        {teacher && <div className="actions">
          <Link className="action editor-save-button" href={`/contests/${id}/edit`}>Редактировать</Link>
          <Link className="action" href={`/contests/${id}/create-task`}>Добавить шаг</Link>
        </div>}
      </div>
      <div className={teacher ? undefined : 'workspace'}>
        <section className="surface">
          <h2>Программа</h2>
          {steps.length ? <ol className="step-list">
            {steps.map((step, index) => (
              <li key={step.id}>
                <Link href={`/tasks/${step.id}`} className={step.id === lastStep?.id ? 'recent' : undefined}>
                  <span className="step-number">{step.number_in_contest ?? index + 1}</span>
                  <strong>{step.name}</strong>
                  <span className="muted">{!step.answer_type || step.answer_type === 'theory' ? 'Теория' : 'Практика'}</span>
                </Link>
              </li>
            ))}
          </ol> : <p>В контесте пока нет шагов.</p>}
        </section>
        {!teacher && <aside className="surface sidebar">
          <h2>Ваше обучение</h2>
          <p>{lastStep ? `Последний открытый шаг: ${lastStep.name}` : 'Начните с первого шага программы.'}</p>
          {nextStep && <Link className="action" href={`/tasks/${nextStep.id}`}>{lastStep ? 'Продолжить' : 'Начать курс'}</Link>}
          {signedIn && <Link className="quiet-button" href="/report">Посмотреть оценки</Link>}
          {course.deadline && <p className="muted">Дедлайн <time dateTime={course.deadline}>{new Date(course.deadline).toLocaleString('ru-RU')}</time></p>}
        </aside>}
      </div>
    </section>
  )
}
