import { useState } from 'react'
import type { AnswerType } from '../types/types'

const prompts: Record<AnswerType, readonly string[]> = {
  code: [
    'Выпишите, откуда программа получает данные и где должен оказаться результат.',
    'Возьмите один открытый пример и вручную проследите, как меняются регистры после каждой инструкции.',
    'Если результат расходится с ожидаемым, найдите первую инструкцию, после которой состояние регистров отличается от вашего расчёта.',
  ],
  choice: ['Сформулируйте нужное правило своими словами и проверьте по нему каждый вариант.'],
  multichoice: ['Проверьте каждый вариант отдельно. Для спорного утверждения попробуйте найти контрпример.'],
  text: ['Проверьте формат ответа: единицы, систему счисления и запись знака.'],
  theory: ['Сформулируйте главное правило из шага и придумайте короткий пример его применения.'],
}

export default function StudyHints({ type }: { type?: AnswerType }) {
  const hints = prompts[type ?? 'theory']
  const [count, setCount] = useState(0)

  return (
    <details className="surface sidebar study-hints" open>
      <summary>Подсказки к шагу</summary>
      <p className="muted">Готовые подсказки по типу задания.</p>
      <div aria-live="polite">
        {count > 0 && <ol>{hints.slice(0, count).map((hint) => <li key={hint}>{hint}</li>)}</ol>}
      </div>
      {count < hints.length && (
        <button type="button" className="quiet-button" onClick={() => setCount(count + 1)}>
          {count ? 'Следующая подсказка' : 'Показать подсказку'}
        </button>
      )}
    </details>
  )
}
