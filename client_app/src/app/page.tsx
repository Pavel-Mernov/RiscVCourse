'use client'

import ArrowForward from '@mui/icons-material/ArrowForward'
import Link from 'next/link'
import CourseAdvisor from '../components/CourseAdvisor'
import InstructionDemo from '../components/InstructionDemo'
import { useAuth } from '../context/AuthContext'

export default function HomePage() {
  const { accessToken, isTokenValid, isUserValidTeacher } = useAuth()
  const token = isTokenValid() ? accessToken : undefined

  return (
    <div className="frame home">
      <section className="hero">
        <div className="hero-intro">
          <h1>Ассемблер<br />RISC‑V на практике</h1>
          <p>Начните с одной инструкции. Измените числа в регистрах и посмотрите, как процессор запишет сумму в двоичном виде.</p>
          <div className="actions">
            <Link className="action" href="/contests">Выбрать курс<ArrowForward aria-hidden="true" /></Link>
            <Link className="quiet-button" href="https://playground.riscvcourse.ru">Открыть песочницу</Link>
          </div>
        </div>
        <InstructionDemo />
      </section>
      <div className="home-advisor">
        <CourseAdvisor key={token ?? 'guest'} token={token} />
      </div>
      {token && !isUserValidTeacher() && <Link className="resume-study" href="/report">
        Моё обучение и результаты <ArrowForward aria-hidden="true" />
      </Link>}
    </div>
  )
}
