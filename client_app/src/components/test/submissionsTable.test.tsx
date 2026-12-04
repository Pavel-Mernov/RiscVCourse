// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import SubmissionsTable from '../submissionsTable'
import type { Submission } from '../codeTaskView'

const first: Submission = {
    submission_id: 'one',
    task_id: 'task',
    student_id: 'student',
    timestamp: '2026-12-02T20:10:00Z',
    text: 'a = 2\nprint(a)',
    verdict: 'OK',
}
const second = { ...first, submission_id: 'two', text: ['Первый ответ', 'Второй ответ'] }

afterEach(cleanup)

it('keeps wide submission headers and the view action on one line', () => {
    render(<SubmissionsTable taskName="Сумма" submissions={[first]} showLanguage showContent />)
    const table = screen.getByRole('table')
    expect(getComputedStyle(table).minWidth).toBe('40rem')
    expect(getComputedStyle(table.parentElement!).overflowX).toBe('auto')
    for (const header of screen.getAllByRole('columnheader')) {
        expect(getComputedStyle(header).whiteSpace).toBe('nowrap')
    }
    expect(getComputedStyle(screen.getByRole('button', { name: 'Смотреть' })).whiteSpace).toBe('nowrap')
})

it('opens the content of the chosen submission', () => {
    render(<SubmissionsTable taskName="Сумма" submissions={[first, second]} showContent />)
    expect(screen.getByRole('columnheader', { name: 'Код' })).toBeTruthy()
    const buttons = screen.getAllByRole('button', { name: 'Смотреть' })
    fireEvent.click(buttons[0])
    expect(within(screen.getByRole('dialog')).getByText('a = 2 print(a)').textContent).toBe(first.text)
    fireEvent.click(screen.getByRole('button', { name: 'Закрыть' }))
    fireEvent.click(buttons[1])
    expect(within(screen.getByRole('dialog')).getByText('Первый ответ Второй ответ').textContent)
        .toBe('Первый ответ\nВторой ответ')
})

it('omits the content column when viewing is disabled', () => {
    render(<SubmissionsTable taskName="Сумма" submissions={[first]} showContent={false} />)
    expect(screen.queryByRole('columnheader', { name: 'Код' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Смотреть' })).toBeNull()
    expect(screen.getByText('OK')).toBeTruthy()
})

it('shows language only when enabled and paginates eleven submissions', () => {
    const submissions = Array.from({ length: 11 }, (_, index) => ({
        ...first, submission_id: String(index), ...(index === 10 ? { language: 'rust' as const } : {}),
    }))
    render(<SubmissionsTable taskName="Сумма" submissions={submissions} showLanguage showContent={false} />)

    expect(screen.getByRole('columnheader', { name: 'Язык' })).toBeTruthy()
    expect(screen.getAllByRole('row')).toHaveLength(11)
    expect(screen.getAllByText('—')).toHaveLength(10)
    expect(screen.queryByText('Rust')).toBeNull()

    fireEvent.click(within(screen.getByRole('navigation', { name: 'Страницы посылок' })).getByText('2'))
    expect(screen.getAllByRole('row')).toHaveLength(2)
    const language = screen.getByRole('cell', { name: 'Rust' })
    const task = screen.getByRole('cell', { name: 'Сумма' })
    expect(getComputedStyle(language).fontSize).toBe(getComputedStyle(task).fontSize)
})
