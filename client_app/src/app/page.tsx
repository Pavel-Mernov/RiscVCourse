'use client'

import Link from 'next/link'
import CourseAdvisor from '../components/CourseAdvisor'
import { useAuth } from '../context/AuthContext'

export default function HomePage() {
  const { accessToken, isTokenValid } = useAuth()
  const token = isTokenValid() ? accessToken : undefined

  return (
    <div className="frame home">
      <section className="hero">
        <div>
          <span className="eyebrow">Практикум по ассемблеру</span>
          <h1>От инструкции<br />к рабочей программе</h1>
          <p>Изучайте архитектуру RISC-V короткими шагами, пишите код и проверяйте решения в RARS.</p>
          <div className="actions">
            <Link className="action" href="/contests">Выбрать курс</Link>
            <Link className="action secondary" href="https://playground.riscvcourse.ru">В песочницу</Link>
          </div>
        </div>
        <CourseAdvisor key={token ?? 'guest'} token={token} />
      </section>
      <div className="card-grid home-links">
        <Link className="surface" href="/contests"><h2>Курсы</h2><p>Выберите учебную программу и приступайте к занятиям.</p></Link>
        <Link className="surface" href="https://playground.riscvcourse.ru"><h2>Песочница</h2><p>Напишите программу или загрузите исходный файл.</p></Link>
        <Link className="surface" href="/report"><h2>Моё обучение</h2><p>Посмотрите результаты и вернитесь к заданиям.</p></Link>
      </div>
    </div>
  )
}
