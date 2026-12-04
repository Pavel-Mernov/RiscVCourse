'use client'

import dynamic from 'next/dynamic'
import { useAuth } from '../../../context/AuthContext'

const Screen = dynamic(() => import('../../../screens/CreateTaskPage').then(module => module.DraftTaskPage), {
    ssr: false,
})

export default function Page() {
    const { ready } = useAuth()
    return ready ? <Screen /> : <p className="frame" role="status">Загрузка…</p>
}
