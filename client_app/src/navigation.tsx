'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { redirectToLogin } from './loginUrl'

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
    if (to === '/login') redirectToLogin()
    else router.replace(to)
  }, [router, to])

  return null
}
