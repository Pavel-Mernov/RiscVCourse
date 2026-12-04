import { IconButton } from '@mui/material'
import CloseIcon from '@mui/icons-material/Close'
import Link from 'next/link'
import { useEffect, useId, useState } from 'react'
import { useServerConnection } from '../context/ServerConnectionContext'
import type { Task } from '../types/types'
import DeletionDialog from './deletionDialog'

export default function ContestTasks({ id, token, onAdd, hideAdd = false }: {
  id: string
  token: string
  onAdd?: () => void
  hideAdd?: boolean
}) {
  const { contestApiUrl } = useServerConnection()
  const titleId = useId()
  const [tasks, setTasks] = useState<Task[] | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [taskToDelete, setTaskToDelete] = useState<Task | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    setTasks(null)
    setLoadError(false)
    fetch(`${contestApiUrl}/contests/${encodeURIComponent(id)}/tasks`, {
      signal: controller.signal,
      headers: { Authorization: `Bearer ${token}` },
    }).then(async response => {
      if (!response.ok) throw new Error('Failed to load tasks')
      const list: Task[] = await response.json()
      if (!Array.isArray(list)) throw new Error('Invalid task list')
      if (!controller.signal.aborted) {
        setTasks(list.sort((a, b) => (a.number_in_contest ?? Infinity) - (b.number_in_contest ?? Infinity)))
      }
    }).catch(() => {
      if (!controller.signal.aborted) setLoadError(true)
    })
    return () => controller.abort()
  }, [id, contestApiUrl, token])

  async function deleteSelectedTask() {
    if (!taskToDelete || deleting) return
    setDeleting(true)
    setDeleteError('')
    try {
      const response = await fetch(`${contestApiUrl}/tasks/${encodeURIComponent(taskToDelete.id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      })
      if (!response.ok) throw new Error('Failed to delete task')
      setTasks(list => list?.filter(task => task.id !== taskToDelete.id) ?? null)
      setTaskToDelete(null)
    } catch {
      setDeleteError('Не удалось удалить задачу. Попробуйте ещё раз.')
    } finally {
      setDeleting(false)
    }
  }

  return <section aria-labelledby={titleId}>
    <h2 id={titleId}>Изменить задачи</h2>
    {loadError && <p role="alert">Не удалось загрузить задачи.</p>}
    {!tasks && !loadError && <p role="status">Загружаем задачи…</p>}
    {tasks?.length === 0 && <p>В контесте пока нет задач.</p>}
    {!!tasks?.length && <ul className="contest-edit-task-list">
      {tasks.map(task => <li key={task.id}>
        <Link href={`/tasks/${encodeURIComponent(task.id)}/edit`}>{task.name}</Link>
        <IconButton className="editor-delete-button" aria-label={`Удалить задачу «${task.name}»`} onClick={() => {
          setDeleteError('')
          setTaskToDelete(task)
        }}>
          <CloseIcon />
        </IconButton>
      </li>)}
    </ul>}
    {!hideAdd && (onAdd
      ? <button className="contest-add-task-link" type="button" onClick={onAdd}>Добавить задачу</button>
      : <Link className="contest-add-task-link" href={`/contests/${encodeURIComponent(id)}/create-task`}>Добавить задачу</Link>)}
    {taskToDelete && <DeletionDialog
      onClose={() => setTaskToDelete(null)}
      onDelete={deleteSelectedTask}
      title="Удаление задачи"
      content={`Вы действительно хотите удалить задачу «${taskToDelete.name}»?`}
      pending={deleting}
      error={deleteError}
    />}
  </section>
}
