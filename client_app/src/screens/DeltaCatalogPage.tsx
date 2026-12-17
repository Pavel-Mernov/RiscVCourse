import { Button, Stack, Typography } from '@mui/material'
import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { Navigate } from '../navigation'
import type { Contest } from '../types/types'

type LocalCourse = Contest & { imported_at: string }
type Catalogs = { source: Contest[]; local: LocalCourse[] }

export default function DeltaCatalogPage() {
  const { accessToken, isTokenValid, isUserValidTeacher } = useAuth()
  const [catalogs, setCatalogs] = useState<Catalogs>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')

  const load = useCallback(async () => {
    if (!accessToken) return
    setError('')
    try {
      const response = await fetch('/api/delta/courses', { headers: { Authorization: `Bearer ${accessToken}` } })
      const body = await response.json()
      if (!response.ok) throw new Error(body.detail || 'Не удалось загрузить базы курсов.')
      setCatalogs(body)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось загрузить базы курсов.')
    }
  }, [accessToken])

  useEffect(() => { void load() }, [load])

  if (!isTokenValid() || !accessToken) return <Navigate to="/login" />
  if (!isUserValidTeacher()) return <p className="frame content" role="alert">403 Доступ запрещён</p>

  async function change(courseId: string, method: 'POST' | 'DELETE') {
    setBusy(courseId)
    setError('')
    try {
      const query = method === 'DELETE' ? `?${new URLSearchParams({ courseId })}` : ''
      const response = await fetch(`/api/delta/courses${query}`, {
        method, headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        ...(method === 'POST' ? { body: JSON.stringify({ courseId }) } : {}),
      })
      const body = await response.json()
      if (!response.ok) throw new Error(body.detail || 'Операция не выполнена.')
      await load()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Операция не выполнена.')
    } finally {
      setBusy('')
    }
  }

  const localIds = new Set(catalogs?.local.map(course => course.id))
  return <Stack className="frame content" spacing={3}>
    <div className="page-heading">
      <div>
        <Typography component="h1" variant="h4">Локальная база курсов Delta</Typography>
        <p>Добавляйте снимки курсов из общей базы в локальную SQLite Delta или удаляйте их.</p>
      </div>
      <Button variant="outlined" onClick={() => void load()}>Обновить</Button>
    </div>
    {error && <p role="alert">{error}</p>}
    {!catalogs && !error && <p role="status">Загружаем базы курсов…</p>}
    {catalogs && <div className="delta-catalogs">
      <section className="surface" aria-labelledby="source-courses">
        <h2 id="source-courses">Общая база курсов</h2>
        {!catalogs.source.length && <p className="muted">Курсов нет.</p>}
        <ul className="delta-course-list">
          {catalogs.source.map(course => <li key={course.id}>
            <div><strong>{course.title}</strong><br /><span className="muted">{course.id}</span></div>
            <Button disabled={busy === course.id || localIds.has(course.id)}
              onClick={() => void change(course.id, 'POST')}>
              {localIds.has(course.id) ? 'Добавлен' : 'Добавить в локальную БД'}
            </Button>
          </li>)}
        </ul>
      </section>
      <section className="surface" aria-labelledby="local-courses">
        <h2 id="local-courses">Локальная SQLite Delta</h2>
        {!catalogs.local.length && <p className="muted">Локальная база пуста.</p>}
        <ul className="delta-course-list">
          {catalogs.local.map(course => <li key={course.id}>
            <div><strong>{course.title}</strong><br /><span className="muted">{course.id}</span></div>
            <Button color="error" disabled={busy === course.id}
              onClick={() => void change(course.id, 'DELETE')}>Удалить</Button>
          </li>)}
        </ul>
      </section>
    </div>}
  </Stack>
}
