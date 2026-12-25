import ArrowForward from '@mui/icons-material/ArrowForward'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useState, type FormEvent } from 'react'
import CourseAdvisor from '../components/CourseAdvisor'
import { formatCoursePrice, useCoursePrices } from './courseCatalogPrices'
import { useAuth } from '../context/AuthContext'
import { useServerConnection } from '../context/ServerConnectionContext'
import { useGetContestsQuery } from '../store/contestApi'

const filters = [['all', 'Все курсы'], ['free', 'Бесплатные'], ['paid', 'Платные']] as const

export default function ContestsPage() {
  const router = useRouter()
  const params = useSearchParams()
  const query = params.get('q') ?? ''
  const { accessToken, isTokenValid, isUserValidTeacher } = useAuth()
  const { contestApiUrl } = useServerConnection()
  const { currentData, isFetching, isError, refetch } = useGetContestsQuery(contestApiUrl, {
    refetchOnMountOrArgChange: true,
  })

  const { prices, unavailable } = useCoursePrices()
  const [filter, setFilter] = useState<(typeof filters)[number][0]>('all')
  const teacher = isUserValidTeacher()
  const signedIn = isTokenValid()
  const courses = (currentData ?? [])
    .filter((course) => (teacher || (course.is_active && (signedIn || (!course.authorized_only && !course.paid_access)))) &&
      (filter === 'all' || Boolean(course.paid_access) === (filter === 'paid')) &&
      `${course.title} ${course.description ?? ''}`.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => (a.number ?? Infinity) - (b.number ?? Infinity))

  const noPaidCourses = filter !== 'free' && !query && prices?.length === 0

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
      <div className="course-storefront">
        <div className="surface course-list">
          <form className="catalog-search" key={query} onSubmit={search} role="search">
            <label htmlFor="course-query" className="sr-only">Название курса</label>
            <div className="actions">
              <input type="search" id="course-query" name="q" defaultValue={query} placeholder="Название или тема курса" />
              <button className="action" type="submit">Найти</button>
              {query && <Link className="quiet-button" href="/contests">Сбросить</Link>}
            </div>
          </form>
          <div className="actions course-filters" aria-label="Фильтр курсов" role="group">
            {filters.map(([id, label]) => <button key={id} type="button"
              className={filter === id ? 'action' : 'quiet-button'} aria-pressed={filter === id}
              onClick={() => setFilter(id)}>{label}</button>)}
          </div>
          {isFetching && !currentData && <p role="status">Загружаем каталог…</p>}
          {isError && !isFetching && <div role="alert">
            <p>Не удалось загрузить каталог.</p>
            <button className="quiet-button" onClick={() => void refetch()}>Повторить</button>
          </div>}
          {currentData && <>
            {noPaidCourses &&
              <p className="muted" role="status">Сейчас нет курсов, открытых для покупки.</p>}
            {!courses.length && !(filter === 'paid' && noPaidCourses) &&
              <p className="muted" role="status">Курсы не найдены.</p>}
            <div className="card-grid">
              {courses.map(course => {
                const offer = prices?.find(item => item.course_id === course.id)
                const label = !course.is_active ? 'Черновик' : !course.paid_access ? 'Бесплатно'
                  : offer ? formatCoursePrice(offer) : unavailable ? 'Цена недоступна'
                    : prices ? 'Продажи ещё не открыты' : 'Загружаем цену…'
                const description = course.description || offer?.description
                return <article className="storefront-card" key={course.id}>
                  <div className="course-card-title">
                    <h2><Link href={`/contests/${course.id}`}>{course.title}</Link></h2>
                    {description && <p>{description}</p>}
                  </div>
                  <span className={course.paid_access ? 'course-price paid' : 'course-price'}>{label}</span>
                  <Link className="quiet-button" href={`/contests/${course.id}`}>
                    Подробнее<span className="sr-only"> о курсе {course.title}</span><ArrowForward aria-hidden="true" />
                  </Link>
                </article>
              })}
            </div>
          </>}
        </div>
        <CourseAdvisor key={signedIn ? accessToken : 'guest'} token={signedIn ? accessToken : undefined} />
      </div>
    </section>
  )
}
