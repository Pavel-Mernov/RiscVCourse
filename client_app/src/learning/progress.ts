export type PracticeStep = { id: string; learning_topic?: string }
export type SubmissionSummary = { task_id: string; attempts: number; failed_attempts: number; solved: boolean }
export type PracticeStatus = 'solved' | 'needs_practice' | 'started' | 'untouched'
export type PracticeProgress = { id: string; status: PracticeStatus; topic: string }
export type CourseProgress = { practice: PracticeProgress[]; total: number; solved: number; percent: number; nextId?: string }

export function summarizeProgress(steps: PracticeStep[], submissions: SubmissionSummary[]): CourseProgress {
  const byId = new Map(submissions.map(row => [row.task_id, row]))
  const practice: PracticeProgress[] = steps.map(({ id, learning_topic }) => {
    const result = byId.get(id)
    const status = result?.solved ? 'solved' : (result?.failed_attempts ?? 0) >= 2 ? 'needs_practice'
      : result?.attempts ? 'started' : 'untouched'
    return { id, topic: learning_topic ?? '', status }
  })
  const total = practice.length
  const solved = practice.filter(step => step.status === 'solved').length
  const nextId = (practice.find(step => step.status === 'needs_practice') ??
    practice.find(step => step.status !== 'solved'))?.id
  return { practice, total, solved, percent: total ? Math.floor(100 * solved / total) : 0, nextId }
}
