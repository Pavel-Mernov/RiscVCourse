import Link from 'next/link'
import { useEffect, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { useServerConnection } from '../context/ServerConnectionContext'
import type { Task } from '../types/types'

export function ContestNavPanel({ contestId, curTaskId }: { contestId: string; curTaskId: string }) {
  const { contestApiUrl } = useServerConnection()
  const { accessToken } = useAuth()
  const [steps, setSteps] = useState<Task[]>([])

  useEffect(() => {
    const controller = new AbortController()
    fetch(`${contestApiUrl}/contests/${contestId}/tasks`, {
      signal: controller.signal,
      headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined,
    })
      .then((response) => response.ok ? response.json() : [])
      .then((tasks) => {
        if (Array.isArray(tasks) && !controller.signal.aborted) {
          setSteps(tasks.sort((a, b) => (a.number_in_contest ?? Infinity) - (b.number_in_contest ?? Infinity)))
        }
      })
      .catch(() => {})
    return () => controller.abort()
  }, [contestId, contestApiUrl, accessToken])

  return (
    <nav className="lesson-nav" aria-label="Шаги контеста">
      <Link href={`/contests/${contestId}`}>← Программа контеста</Link>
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
