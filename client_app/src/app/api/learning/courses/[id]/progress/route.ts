import { NextResponse } from 'next/server'
import { summarizeProgress, type SubmissionSummary } from '../../../../../../learning/progress'

const error = (detail: string, status: number) => NextResponse.json({ detail }, { status })

type CourseStep = {
  id: string
  answer_type?: string
  number_in_contest?: number
  learning_topic?: string
}

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const authorization = request.headers.get('authorization')
  if (!authorization || !/^Bearer [^\s]+$/i.test(authorization)) return error('Войдите в аккаунт.', 401)
  const { id } = await context.params
  if (!/^[a-z0-9_-]{1,96}$/i.test(id)) return error('Курс не найден.', 404)

  const contestApi = process.env.AGENT_CONTEST_API ?? 'http://contest-service:3002/api'
  const submissionApi = process.env.AGENT_SUBMISSION_API ?? 'http://submission-service:3004/api'
  const headers = { Authorization: authorization }
  const options = { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(10000) } as const
  try {
    const response = await fetch(new URL(`contests/${id}/tasks`, contestApi.replace(/\/?$/, '/')), { ...options, headers })
    if ([401, 403, 404].includes(response.status)) return error('Программа курса недоступна.', response.status)
    if (!response.ok) return error('Программа курса временно недоступна.', 503)
    const steps: CourseStep[] = await response.json()
    if (!Array.isArray(steps)) return error('Программа курса временно недоступна.', 503)
    const ids = new Set<string>()
    const practice = steps.filter(step => {
      if (!step || !step.answer_type || step.answer_type === 'theory' ||
        typeof step.id !== 'string' || !/^[a-z0-9_-]{1,96}$/i.test(step.id) || ids.has(step.id)) return false
      ids.add(step.id)
      return true
    }).sort((a, b) => (a.number_in_contest ?? Infinity) - (b.number_in_contest ?? Infinity))

    const summaries: SubmissionSummary[] = []
    // Even a course with only theory needs the learner token checked.
    for (let start = 0; start < Math.max(practice.length, 1); start += 100) {
      const taskIds = practice.slice(start, start + 100).map(step => step.id)
      const result = await fetch(new URL('learning-progress', submissionApi.replace(/\/?$/, '/')), {
        ...options, method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ task_ids: taskIds }),
      })
      if (result.status === 401) return error('Сессия закончилась. Войдите снова.', 401)
      if (!result.ok) return error('Прогресс временно недоступен.', 503)
      const rows: SubmissionSummary[] = await result.json()
      if (!Array.isArray(rows)) return error('Прогресс временно недоступен.', 503)
      summaries.push(...rows)
    }
    return NextResponse.json(summarizeProgress(practice, summaries), { headers: { 'Cache-Control': 'private, no-store' } })
  } catch {
    return error('Прогресс временно недоступен.', 503)
  }
}
