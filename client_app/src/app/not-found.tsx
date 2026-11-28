import Link from 'next/link'

export default function NotFound() {
  return (
    <section className="frame content">
      <h1>Страница не найдена</h1>
      <Link className="action" href="/contests">Вернуться в каталог</Link>
    </section>
  )
}
