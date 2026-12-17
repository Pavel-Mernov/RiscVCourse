'use client'

import dynamic from 'next/dynamic'
import { useAuth } from '../../context/AuthContext'

const DeltaCatalog = dynamic(() => import('../../screens/DeltaCatalogPage'), { ssr: false })

export default function DeltaPage() {
  const { ready } = useAuth()
  if (!ready) return <p className="frame" role="status">Загрузка…</p>

  return <DeltaCatalog />
}
