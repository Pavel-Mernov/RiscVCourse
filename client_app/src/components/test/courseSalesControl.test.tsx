// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import CourseSalesControl from '../CourseSalesControl'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('opens paid course sales with explicit terms and then closes them', async () => {
  let active = false
  const request = vi.fn(async (_url: string, options?: RequestInit) => {
    if (!options?.method) return Response.json({ configured: false, active, amount: null, currency: 'RUB', days: 30, paid_access: true })
    const body = JSON.parse(String(options.body))
    active = body.active
    if (active) expect(body).toEqual({ active: true, amount: '990.50', days: 45 })
    return Response.json({ configured: true, active, amount: '990.50', currency: 'RUB', days: 45, paid_access: true })
  })
  vi.stubGlobal('fetch', request)
  render(<CourseSalesControl courseId="memory" token="teacher" />)

  fireEvent.click(await screen.findByRole('button', { name: 'Открыть продажи' }))
  fireEvent.change(screen.getByRole('textbox', { name: 'Цена, ₽' }), { target: { value: '990,50' } })
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Срок доступа' }))
  fireEvent.click(screen.getByRole('option', { name: 'Количество дней' }))
  fireEvent.change(screen.getByRole('textbox', { name: 'Срок доступа, дней' }), { target: { value: '45' } })
  fireEvent.click(screen.getByRole('button', { name: 'Открыть продажи' }))
  expect(await screen.findByRole('button', { name: 'Закрыть продажи' })).toBeTruthy()

  fireEvent.click(screen.getByRole('button', { name: 'Закрыть продажи' }))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Открыть продажи' })).toBeTruthy())
})

it('opens monthly sales, edits the period and validates the separate purchase deadline', async () => {
  const initial = { configured: false, active: false, amount: null, currency: 'RUB', days: 30, paid_access: true }
  const changes: unknown[] = []
  vi.stubGlobal('fetch', vi.fn(async (_url: string, options?: RequestInit) => {
    if (!options?.method) return Response.json(initial)
    const body = JSON.parse(String(options.body))
    changes.push(body)
    return Response.json({ ...initial, configured: true, days: 0, ...body })
  }))
  render(<CourseSalesControl courseId="memory" token="teacher" />)
  fireEvent.click(await screen.findByRole('button', { name: 'Открыть продажи' }))
  fireEvent.change(screen.getByLabelText('Цена, ₽'), { target: { value: '500' } })
  fireEvent.change(screen.getByLabelText('Срок доступа, месяцев'), { target: { value: '3' } })
  fireEvent.click(screen.getByRole('button', { name: 'Открыть продажи' }))
  expect(await screen.findByText(/Доступ на 3 мес/)).toBeTruthy()
  expect(changes[0]).toEqual({ active: true, amount: '500', access_months: 3 })
  fireEvent.click(await screen.findByRole('button', { name: 'Изменить условия' }))
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Срок доступа' }))
  fireEvent.click(screen.getByRole('option', { name: /Период с датой/ }))
  fireEvent.change(screen.getByLabelText('Начало доступа'), { target: { value: '2099-09-01' } })
  fireEvent.change(screen.getByLabelText('Последний день доступа'), { target: { value: '2099-08-31' } })
  const save = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Сохранить' })
  expect(save().disabled).toBe(true)
  fireEvent.change(screen.getByLabelText('Последний день доступа'), { target: { value: '2099-12-31' } })
  fireEvent.change(screen.getByLabelText('Принимать покупки по'), { target: { value: '2100-01-01' } })
  expect(save().disabled).toBe(true)
  fireEvent.change(screen.getByLabelText('Принимать покупки по'), { target: { value: '2099-08-31' } })
  fireEvent.click(save())
  expect(await screen.findByText(/с 01.09.2099 по 31.12.2099/)).toBeTruthy()
  expect(changes[1]).toEqual({ active: true, amount: '500', access_from: '2099-09-01', access_until: '2099-12-31', sale_until: '2099-08-31' })
})
