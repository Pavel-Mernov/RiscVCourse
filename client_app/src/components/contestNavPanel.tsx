import Link from 'next/link'
import { useEffect, useState } from 'react'
import { useServerConnection } from '../context/ServerConnectionContext'
import type { Task } from '../types/types'

export function ContestNavPanel({ contestId, curTaskId }: { contestId: string; curTaskId: string }) {
  const { serverIp, contest } = useServerConnection()
  const [steps, setSteps] = useState<Task[]>([])

  useEffect(() => {
    const controller = new AbortController()
    fetch(`https://${serverIp}/${contest}/api/contests/${contestId}/tasks`, { signal: controller.signal })
      .then((response) => response.ok ? response.json() : [])
      .then((tasks) => {
        if (Array.isArray(tasks) && !controller.signal.aborted) {
          setSteps(tasks.sort((a, b) => (a.number_in_contest ?? Infinity) - (b.number_in_contest ?? Infinity)))
        }
      })
      .catch(() => {})
    return () => controller.abort()
  }, [contestId, serverIp, contest])

  return (
    <nav className="lesson-nav" aria-label="Шаги курса">
      <Link href={`/contests/${contestId}`}>← Программа курса</Link>
      {steps.length > 0 && <ol>
        {steps.map((step, index) => (
          <li key={step.id}>
            <Link href={`/tasks/${step.id}`} aria-current={step.id === curTaskId ? 'step' : undefined}
              aria-label={`Шаг ${index + 1}: ${step.name}`} title={step.name}>
              {index + 1}
            </Link>
          </li>
        ))}
      </ol>}
    </nav>
  )
}
