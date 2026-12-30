import { Button } from '@mui/material'
import Link from 'next/link'
import { useParams, useSearchParams } from 'next/navigation'
import { useEffect, useState } from 'react'
import { ContestNavPanel } from '../components/contestNavPanel'
import ChoiceTaskView from '../components/choiceTaskView'
import MultichoiceTaskView from '../components/multichoiceTaskView'
import TextAnswersTaskView from '../components/textAnswersTaskView'
import CodeTaskView from '../components/codeTaskView'
import StudyHints from '../components/StudyHints'
import TaskTutor, { type TutorDraft } from '../components/TaskTutor'
import UrlText from '../components/urlText'
import { Navigate, useNavigate } from '../navigation'
import { useSignOut } from '../context/useSignOut'
import { useAuth } from '../context/AuthContext'
import { useServerConnection } from '../context/ServerConnectionContext'
import type { ChoiceAnswers, CodeData, Contest, MultichoiceAnswer, MultichoiceAnswers, Task, TextAnswer } from '../types/types'

type ViewTask = Omit<Task, 'answer_type' | 'task_data'> & (
  | { answer_type?: null; task_data?: undefined }
  | { answer_type: 'choice'; task_data?: Pick<ChoiceAnswers, 'answers' | 'points'> |
      (Pick<MultichoiceAnswers, 'points'> & { answers: Pick<MultichoiceAnswer, 'answer'>[] }) }
  | { answer_type: 'multichoice'; task_data?: Pick<MultichoiceAnswers, 'points'> & { answers: Pick<MultichoiceAnswer, 'answer'>[] } }
  | { answer_type: 'text'; task_data?: Pick<TextAnswer, 'attempts' | 'points'> }
  | { answer_type: 'code'; task_data?: Omit<CodeData, 'tests' | 'solutions'> }
)
type TaskState = { task: ViewTask; course: Contest } | 'missing' | 'unauthorized' | 'forbidden' | 'error'

export default function TaskPage() {
  const { id } = useParams<{ id: string }>()
  const needsCoach = useSearchParams().get('coach') === 'retry'
  const { contestApiUrl } = useServerConnection()
  const { ready, isTokenValid, isUserValidTeacher, accessToken } = useAuth()
  const signOut = useSignOut()
  const navigate = useNavigate()
  const teacher = isUserValidTeacher()
  const signedIn = isTokenValid()
  const [state, setState] = useState<TaskState | null>(null)
  const [showHints, setShowHints] = useState(needsCoach)
  const [tutorDraft, setTutorDraft] = useState<TutorDraft>()

  useEffect(() => {
    if (!ready) return
    const controller = new AbortController()
    const options = { signal: controller.signal, headers: signedIn && accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined }
    const api = contestApiUrl
    async function load(): Promise<TaskState> {
      const response = await fetch(`${api}/tasks/${id}`, options)
      if (response.status === 404) return 'missing'
      if (response.status === 401) return 'unauthorized'
      if (response.status === 403) return 'forbidden'
      if (!response.ok) return 'error'
      const task: ViewTask | { error: unknown } = await response.json()
      if ('error' in task) return 'missing'

      const courseResponse = await fetch(`${api}/contests/${task.contest_id}`, options)
      if (courseResponse.status === 401) return 'unauthorized'
      if (courseResponse.status === 403) return 'forbidden'
      if (!courseResponse.ok) return 'error'
      const course: Contest = await courseResponse.json()
      if (course.authorized_only && !signedIn) return 'unauthorized'
      if (!course.is_active && !teacher) return 'forbidden'

      return { task, course }
    }

    load().then((value) => {
      if (controller.signal.aborted) return
      if (typeof value !== 'string') {
        try {
          localStorage.setItem('riscvcourse:last-step:' + value.task.contest_id, value.task.id)
        } catch {
          // Storage may be unavailable in a restricted browser.
        }
      }
      setState(value)
    }).catch(() => {
      if (!controller.signal.aborted) setState('error')
    })
    return () => controller.abort()
  }, [ready, id, contestApiUrl, signedIn, teacher, accessToken])

  const messages = {
    missing: 'Задача не найдена.',
    forbidden: 'У вас нет доступа к этому заданию.',
    error: 'Не удалось загрузить задание.',
  }

  if (state === 'unauthorized') return <Navigate to="/login" />

  if (state === 'forbidden' || (state && typeof state !== 'string' && !state.course.is_active && !teacher)) {
    return <section className="frame content">
      <p role="alert">{messages.forbidden}</p>
      <Button variant="outlined" onClick={async () => {
        await signOut()
        navigate('/contests')
      }}>Выйти</Button>
    </section>
  }

  if (!state || typeof state === 'string') {
    return <p className="frame content" role={state ? 'alert' : 'status'}>
      {state ? messages[state] : 'Загружаем задание…'}
    </p>
  }

  const { task, course } = state
  if (course.authorized_only && !signedIn) return <Navigate to="/login" />

  const { deadline } = course
  const { name, number_in_contest: number, task_data: data, answer_type: type } = task
  const multipleChoice = type === 'choice' && data && 'answers' in data &&
    Array.isArray(data.answers) && typeof data.answers[0] === 'object'

  return (
    <section className="frame content lesson-page">
      <div className="lesson-switch" role="group" aria-label="Раздел задания">
        <button type="button" className="quiet-button" aria-controls="lesson-task" aria-pressed={!showHints}
          onClick={() => setShowHints(false)}>Задание</button>
        <button type="button" className="quiet-button" aria-controls="lesson-hints" aria-pressed={showHints}
          onClick={() => setShowHints(true)}>Подсказки</button>
      </div>
      <div className="workspace lesson-workspace" data-show-hints={showHints}>
        <article id="lesson-task" className="surface lesson-content">
          <ContestNavPanel curTaskId={id} contestId={task.contest_id} />
          <h1>{number != null && `${number}. `}{name}</h1>
          {teacher && (
            <Button component={Link} href={`/tasks/${id}/edit`} variant="contained" className="editor-save-button" sx={{ justifySelf: 'start' }}>
              Редактировать задачу
            </Button>
          )}
          <UrlText>{task.text}</UrlText>
          {type === 'choice' && data && !multipleChoice &&
            <ChoiceTaskView deadline={deadline} taskId={id} taskName={name}
              taskData={data as Pick<ChoiceAnswers, 'answers' | 'points'>} />}
          {((type === 'choice' && multipleChoice) || type === 'multichoice') && data &&
            <MultichoiceTaskView deadline={deadline} taskId={id} taskName={name}
              taskData={data as Pick<MultichoiceAnswers, 'points'> & { answers: Pick<MultichoiceAnswer, 'answer'>[] }} />}
          {type === 'text' && data &&
            <TextAnswersTaskView taskId={id} taskName={name} taskData={data} />}
          {type === 'code' && data &&
            <CodeTaskView key={id} deadline={deadline} taskId={id} taskName={name} taskData={data} tests={data.previewTests ?? []} onTutorDraft={setTutorDraft} />}
        </article>
        <aside id="lesson-hints">
          <TaskTutor key={`${task.id}:${signedIn ? 'signed-in' : 'guest'}`} taskId={task.id}
            token={signedIn ? accessToken : undefined} draft={tutorDraft?.taskId === task.id ? tutorDraft : undefined}
            initialQuestion={needsCoach ? 'У меня несколько неудачных попыток. Что проверить первым в этой задаче?' : undefined} />
          <StudyHints key={task.id} type={type ?? undefined} />
        </aside>
      </div>
    </section>
  )
}
