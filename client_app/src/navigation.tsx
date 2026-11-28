'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'

export function useNavigate() {
  const router = useRouter()

  return (destination: string | number) => {
    if (typeof destination === 'number') {
      window.history.go(destination)
    } else {
      router.push(destination)
    }
  }
}

export function Navigate({ to }: { to: string }) {
  const router = useRouter()

  useEffect(() => {
    const destination = to === '/login'
      ? to + '?' + new URLSearchParams({ returnTo: window.location.pathname + window.location.search })
      : to
    router.replace(destination)
  }, [router, to])

  return null
}
