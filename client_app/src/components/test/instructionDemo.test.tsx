// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import InstructionDemo from '../InstructionDemo'

afterEach(cleanup)

it('shows the low byte of add, handles incomplete input and resets the example', () => {
  render(<InstructionDemo />)
  const first = screen.getByLabelText('a0')
  const second = screen.getByLabelText('a1')
  const result = screen.getByRole('status')
  expect(result.textContent).toContain('00001010')
  fireEvent.change(first, { target: { value: '127' } })
  fireEvent.change(second, { target: { value: '127' } })
  expect(result.textContent).toContain('254')
  expect(result.textContent).toContain('11111110')
  for (const value of ['', '128', '-1', 'abc']) {
    fireEvent.change(first, { target: { value } })
    expect(first.getAttribute('aria-invalid')).toBe('true')
    expect(result.textContent).toContain('—')
  }
  fireEvent.click(screen.getByRole('button', { name: 'Сначала' }))
  expect(result.textContent).toContain('00001010')
})
