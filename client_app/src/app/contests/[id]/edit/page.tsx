'use client'

import dynamic from 'next/dynamic'
import { usePathname } from 'next/navigation'
import { useAuth } from '../../../../context/AuthContext'

const Screen = dynamic(() => import('../../../../screens/EditContestPage'), { ssr: false })

export default function Page() {
  const { ready } = useAuth()
  const pathname = usePathname()
  return ready ? <Screen key={pathname} /> : <p className="frame" role="status">Загрузка…</p>
}
