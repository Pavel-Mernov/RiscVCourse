import Link from 'next/link'

export default function HomePage() {
  return (
    <div className="frame home">
      <section className="hero">
        <div>
          <span className="eyebrow">Практикум по ассемблеру</span>
          <h1>От инструкции<br />к рабочей программе</h1>
          <p>Изучайте архитектуру RISC-V короткими шагами, пишите код и проверяйте решения в RARS.</p>
          <div className="actions">
            <Link className="action" href="/contests">Открыть каталог</Link>
            <Link className="action secondary" href="https://playground.riscvcourse.ru">В песочницу</Link>
          </div>
        </div>
        <div className="hero-example">
          <span>Регистры и арифметика</span>
          <pre><code>{'# Сложение аргументов\nadd a0, a0, a1\nret'}</code></pre>
          <p>Сумма двух аргументов остаётся в регистре a0.</p>
        </div>
      </section>
      <div className="card-grid home-links">
        <Link className="surface" href="/contests"><h2>Каталог</h2><p>Найдите контест и откройте его программу.</p></Link>
        <Link className="surface" href="https://playground.riscvcourse.ru"><h2>Песочница</h2><p>Напишите программу или загрузите исходный файл.</p></Link>
        <Link className="surface" href="/report"><h2>Моё обучение</h2><p>Посмотрите результаты и вернитесь к заданиям.</p></Link>
      </div>
    </div>
  )
}
