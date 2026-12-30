import Link from 'next/link'
import CourseJourney from '../components/CourseJourney'
import CourseSalesControl from '../components/CourseSalesControl'
import { useParams } from 'next/navigation'
import { useEffect, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { Navigate } from '../navigation'
import { useServerConnection } from '../context/ServerConnectionContext'
import type { Contest, Task } from '../types/types'
import { formatCoursePrice, useCoursePrices } from './courseCatalogPrices'
import { courseAccessLabel, saleDeadline, type CourseAccess } from '../courseAccess'

type CourseState = { course: Contest; steps: Task[]; recent: string | null; locked?: boolean; scheduled?: CourseAccess } | 'missing' | 'unauthorized' | 'forbidden' | 'error'

export default function ContestPage() {
  const { id } = useParams<{ id: string }>()
  const { contestApiUrl } = useServerConnection()
  const { ready, isTokenValid, isUserValidTeacher, accessToken } = useAuth()
  const teacher = isUserValidTeacher()
  const signedIn = isTokenValid()
  const [state, setState] = useState<CourseState | null>(null)

  const { prices, unavailable } = useCoursePrices(typeof state === 'object' && state?.locked === true && !state.scheduled)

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
      if ((course.paid_access || course.authorized_only) && !signedIn) return 'unauthorized'
      if (!course.is_active && !teacher) return 'forbidden'

      const stepsResponse = await fetch(url + '/tasks', options)
      if (stepsResponse.status === 401) {
        // A signed-in student must not be sent back to login when the paid-access
        // service rejects or cannot recognize the entitlement token.
        if (signedIn && course.paid_access && course.is_active) {
          return { course, steps: [], recent: null, locked: true }
        }
        return 'unauthorized'
      }
      if (stepsResponse.status === 403 && course.paid_access && course.is_active) {
        const denial = await stepsResponse.json().catch(() => null)
        return { course, steps: [], recent: null, locked: true, scheduled: denial?.scheduled }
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
    missing: 'Курс не найден.',
    forbidden: 'У вас нет доступа к этому курсу.',
    error: 'Не удалось загрузить курс.',
  }

  if (state === 'unauthorized') return <Navigate to="/login" />

  if (!state || typeof state === 'string') {
    return <section className="frame content">
      <Link href="/contests">← Каталог</Link>
      <p role={state ? 'alert' : 'status'}>{state ? messages[state] : 'Загружаем курс…'}</p>
    </section>
  }

  const { course, steps, recent, locked } = state
  if (locked) {
    const product = prices?.find(item => item.course_id === id)
    return <section className="frame content">
      <Link href="/contests">← Каталог курсов</Link>
      <div className="page-heading"><h1>{course.title}</h1></div>
      <div className="surface course-card">
        {(course.description || product?.description) &&
          <p className="course-description">{course.description || product?.description}</p>}
        {state.scheduled ? <p role="status">Курс оплачен. {courseAccessLabel(state.scheduled)}</p> : product ? <>
          <strong className="course-price paid">{formatCoursePrice(product)}</strong>
          <p>{courseAccessLabel(product)}</p>
          {product.sale_until && <p>{saleDeadline(product)}</p>}
          <a className="action" href={`https://offers.riscvcourse.ru/?course=${encodeURIComponent(id)}`}>Перейти к покупке</a>
        </> : <p role="status">{unavailable ? 'Цена временно недоступна.'
          : prices ? 'Продажи курса закрыты.' : 'Загружаем цену…'}</p>}
      </div>
    </section>
  }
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
          {accessToken && <CourseSalesControl courseId={id} token={accessToken} />}
        </div>}
      </div>
      <div className={teacher ? undefined : 'workspace'}>
        {!teacher && signedIn && accessToken ?
          <CourseJourney key={`${id}:${accessToken}`} courseId={id} token={accessToken} steps={steps} recent={recent} />
        : <section className="surface">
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
          </ol> : <p>В курсе пока нет шагов.</p>}
        </section>}
        {!teacher && <aside className="surface sidebar">
          <h2>Ваше обучение</h2>
          {lastStep && <p>Последний открытый шаг на этом устройстве — {lastStep.name}.</p>}
          {!signedIn && !lastStep && <p>Начните с первого шага программы.</p>}
          {nextStep && (lastStep || !signedIn) &&
            <Link className="action" href={`/tasks/${nextStep.id}`}>{lastStep ? 'Продолжить' : 'Начать курс'}</Link>}
          {signedIn && <Link className="quiet-button" href="/report">Посмотреть оценки</Link>}
          {course.deadline && <p className="muted">Дедлайн <time dateTime={course.deadline}>{new Date(course.deadline).toLocaleString('ru-RU')}</time></p>}
        </aside>}
      </div>
    </section>
  )
}
