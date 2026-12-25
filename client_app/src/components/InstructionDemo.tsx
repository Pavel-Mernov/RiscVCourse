'use client'

import Replay from '@mui/icons-material/Replay'
import { useState } from 'react'

function bits(value: number) {
  return value.toString(2).padStart(8, '0')
}

function validOperand(value: string) {
  return /^\d{1,3}$/.test(value) && Number(value) <= 127
}

export default function InstructionDemo() {
  const [values, setValues] = useState(['6', '4'])
  const [play, setPlay] = useState(0)
  const valid = values.every(validOperand)
  const sum = valid ? Number(values[0]) + Number(values[1]) : null
  const result = sum === null ? '────────' : bits(sum)

  return (
    <figure className="instruction-example">
      <figcaption>
        <span>Сложение регистров</span>
        <button type="button" onClick={() => {
          setValues(['6', '4'])
          setPlay(value => value + 1)
        }}><Replay aria-hidden="true" />Сначала</button>
      </figcaption>
      <div className="instruction-code">
        <code key={play}><strong>add</strong> a0, a0, a1</code>
      </div>
      <div className="instruction-inputs">
        {values.map((value, index) => (
          <label key={index}>
            <code>a{index}</code>
            <input inputMode="numeric" value={value} maxLength={3} aria-describedby="instruction-range"
              aria-invalid={!validOperand(value)}
              onChange={event => {
                const next = event.target.value
                setValues(values.map((current, position) => position === index ? next : current))
              }} />
          </label>
        ))}
      </div>
      <p id="instruction-range" className="instruction-range" data-invalid={!valid}>Введите целые числа от 0 до 127</p>
      <div className="instruction-output">
        <output aria-live="polite">
          <code>a0</code> = {sum ?? '—'}
          {valid && <span className="sr-only">, в двоичном виде {result}</span>}
        </output>
        <div className="bit-row" key={play} aria-hidden="true">
          {Array.from(result, (bit, index) =>
            <span key={index + bit} data-set={bit === '1'}>{bit}</span>)}
        </div>
      </div>
    </figure>
  )
}
