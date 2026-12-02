import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useState, type FormEvent } from 'react'
import { useAuth } from '../context/AuthContext'
import { useServerConnection } from '../context/ServerConnectionContext'
import { useGetContestsQuery } from '../store/contestApi'

type CoursePrice = { course_id: string; amount: string; currency: string }

const tones = ['mint', 'violet', 'amber'] as const

export default function ContestsPage() {
  const router = useRouter()
  const params = useSearchParams()
  const query = params.get('q') ?? ''
  const { isTokenValid, isUserValidTeacher } = useAuth()
  const { contestApiUrl } = useServerConnection()
  const { currentData, isFetching, isError, refetch } = useGetContestsQuery(contestApiUrl, {
    refetchOnMountOrArgChange: true,
  })

  const [prices, setPrices] = useState<CoursePrice[]>([])
  useEffect(() => {
    const controller = new AbortController()
    fetch('/api/agent/courses', { signal: controller.signal })
      .then(response => response.ok ? response.json() : [])
      .then((data: unknown) => { if (!controller.signal.aborted && Array.isArray(data)) setPrices(data) })
      .catch(() => {})
    return () => controller.abort()
  }, [])
  const teacher = isUserValidTeacher()
  const signedIn = isTokenValid()
  const courses = (currentData ?? [])
    .filter((course) => (teacher || (course.is_active && (signedIn || !course.authorized_only || course.paid_access))) &&
      course.title.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => (a.number ?? Infinity) - (b.number ?? Infinity))

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const value = String(new FormData(event.currentTarget).get('q') ?? '').trim()
    router.push(value ? '/contests?' + new URLSearchParams({ q: value }) : '/contests')
  }

  return (
    <section className="frame content">
      <div className="page-heading">
        <div><h1>Каталог курсов</h1><p>Теория и практика по архитектуре RISC-V.</p></div>
        {teacher && <Link className="action" href="/create-contest">Создать курс</Link>}
      </div>
      <form className="catalog-search surface" key={query} onSubmit={search} role="search">
        <label htmlFor="course-query">Название курса</label>
        <div className="actions">
          <input type="search" id="course-query" name="q" defaultValue={query} placeholder="Например, регистры" />
          <button className="action" type="submit">Найти</button>
          {query && <Link className="quiet-button" href="/contests">Сбросить</Link>}
        </div>
      </form>
      {isFetching && !currentData && <p role="status">Загружаем каталог…</p>}
      {isError && !isFetching && <div role="alert">
        <p>Не удалось загрузить каталог.</p>
        <button className="quiet-button" onClick={() => void refetch()}>Повторить</button>
      </div>}
      {currentData && <>
        <p className="muted" role="status">{courses.length ? `Найдено курсов: ${courses.length}` : 'Пусто.'}</p>
        <div className="card-grid">
          {courses.map((course, index) => {
            const offer = prices.find(item => item.course_id === course.id)
            const label = !course.paid_access ? 'Бесплатно' : offer ? new Intl.NumberFormat('ru-RU', {
              style: 'currency', currency: offer.currency, maximumFractionDigits: 2,
            }).format(Number(offer.amount)) : 'Платный курс'
            return (
            <article className="surface course-card" key={course.id}>
              <div className={`course-strip ${tones[index % tones.length]}`}>RISC-V{course.number != null && ` / ${course.number}`}</div>
              <h2>{course.title}</h2>
              {course.description && <p>{course.description}</p>}
              <p className="muted">{label}</p>
              <Link className="quiet-button" href={`/contests/${course.id}`}>Открыть курс<span className="sr-only"> {course.title}</span></Link>
            </article>
          )})}
        </div>
      </>}
    </section>
  )
}
