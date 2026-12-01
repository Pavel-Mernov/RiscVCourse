import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useState, type FormEvent } from 'react'
import { useAuth } from '../context/AuthContext'
import { useServerConnection } from '../context/ServerConnectionContext'
import type { Contest } from '../types/types'

const tones = ['mint', 'violet', 'amber'] as const

export default function ContestsPage() {
  const router = useRouter()
  const params = useSearchParams()
  const query = params.get('q') ?? ''
  const { isTokenValid, isUserValidTeacher } = useAuth()
  const { contestApiUrl } = useServerConnection()
  const [result, setResult] = useState<Contest[] | 'error' | null>(null)
  const [request, retry] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    fetch(`${contestApiUrl}/contests`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error('Catalog unavailable')
        const data = response.status === 204 ? [] : await response.json()
        if (!Array.isArray(data)) throw new Error('Invalid catalog')
        if (!controller.signal.aborted) setResult(data)
      })
      .catch(() => {
        if (!controller.signal.aborted) setResult('error')
      })
    return () => controller.abort()
  }, [contestApiUrl, request])

  const teacher = isUserValidTeacher()
  const signedIn = isTokenValid()
  const courses = Array.isArray(result) ? result
    .filter((course) => (teacher || (course.is_active && (signedIn || !course.authorized_only))) &&
      course.title.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => (a.number ?? Infinity) - (b.number ?? Infinity)) : []

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const value = String(new FormData(event.currentTarget).get('q') ?? '').trim()
    router.push(value ? '/contests?' + new URLSearchParams({ q: value }) : '/contests')
  }

  return (
    <section className="frame content">
      <div className="page-heading">
        <div><h1>Каталог контестов</h1><p>Теория и практика по архитектуре RISC-V.</p></div>
        {teacher && <Link className="action" href="/create-contest">Создать контест</Link>}
      </div>
      <form className="catalog-search surface" key={query} onSubmit={search} role="search">
        <label htmlFor="course-query">Название контеста</label>
        <div className="actions">
          <input type="search" id="course-query" name="q" defaultValue={query} placeholder="Например, регистры" />
          <button className="action" type="submit">Найти</button>
          {query && <Link className="quiet-button" href="/contests">Сбросить</Link>}
        </div>
      </form>
      {result === null && <p role="status">Загружаем каталог…</p>}
      {result === 'error' && <div role="alert">
        <p>Не удалось загрузить каталог.</p>
        <button className="quiet-button" onClick={() => { setResult(null); retry(request + 1) }}>Повторить</button>
      </div>}
      {Array.isArray(result) && <>
        <p className="muted" role="status">{courses.length ? `Найдено контестов: ${courses.length}` : 'Пусто.'}</p>
        <div className="card-grid">
          {courses.map((course, index) => (
            <article className="surface course-card" key={course.id}>
              <div className={`course-strip ${tones[index % tones.length]}`}>RISC-V{course.number != null && ` / ${course.number}`}</div>
              <h2>{course.title}</h2>
              {course.description && <p>{course.description}</p>}
              <Link className="quiet-button" href={`/contests/${course.id}`}>Открыть контест<span className="sr-only"> {course.title}</span></Link>
            </article>
          ))}
        </div>
      </>}
    </section>
  )
}
