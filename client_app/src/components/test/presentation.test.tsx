// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { Description } from '../description'
import DeletionDialog from '../deletionDialog'
import ReportTable from '../ReportTable'
import PreviewTaskLink from '../previewTaskLink'
import StudyHints from '../StudyHints'
import TitleLink from '../titleLink'
import UrlText from '../urlText'

const navigate = vi.hoisted(() => vi.fn())
vi.mock('../../navigation', () => ({ useNavigate: () => navigate }))
afterEach(() => {
  cleanup()
  navigate.mockClear()
})

it('shows the course introduction', () => {
  render(<Description />)
  expect(screen.getByRole('heading', { name: 'RISC-V Course' })).toBeTruthy()
})

it('renders task text as links, code and a list', () => {
  render(<UrlText>{'Описание https://example.com\n\n<code>print(42)</code>\n\n* Первый пункт'}</UrlText>)
  expect(screen.getByRole('link', { name: 'https://example.com' }).getAttribute('rel')).toBe('noopener noreferrer')
  expect(screen.getByText('print(42)').tagName).toBe('CODE')
  expect(screen.getByRole('listitem').textContent).toBe('Первый пункт')
})

it('renders a Markdown lesson heading, bold label and indented fenced example', () => {
  const source = [
    '## Классы и объекты',
    '**Python:** Пример с `bark()`',
    '```python',
    'class Dog:',
    '    def bark(self):',
    '        print("woof")',
    '```',
  ].join('\n')
  const { container } = render(<UrlText>{source}</UrlText>)
  const heading = screen.getByRole('heading', { level: 2, name: 'Классы и объекты' })
  expect(getComputedStyle(heading).fontSize).toBe('1.75rem')
  expect(getComputedStyle(heading).fontWeight).toBe('800')
  const paragraph = screen.getByText('Python:').closest('p')!
  expect(heading.nextElementSibling).toBe(paragraph)
  expect(getComputedStyle(paragraph).fontFamily).toContain('Georgia')
  expect(screen.getByText('Python:').tagName).toBe('STRONG')
  expect(screen.getByText('bark()').tagName).toBe('CODE')
  expect(container.querySelector('pre code[data-language="python"]')?.textContent).toBe(
    'class Dog:\n    def bark(self):\n        print("woof")',
  )
})

it('reveals each hint in order and removes the button when there are no hints left', () => {
  render(<StudyHints type="code" />)
  expect(screen.queryByRole('listitem')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Показать подсказку' }))
  expect(screen.getAllByRole('listitem')).toHaveLength(1)
  for (let count = 2; count <= 3; count++) {
    fireEvent.click(screen.getByRole('button', { name: 'Следующая подсказка' }))
    expect(screen.getAllByRole('listitem')).toHaveLength(count)
  }
  expect(screen.queryByRole('button', { name: 'Следующая подсказка' })).toBeNull()
})

it('confirms or cancels deletion and disables actions while deleting', () => {
  const onClose = vi.fn()
  const onDelete = vi.fn()
  const props = { title: 'Удаление', content: 'Удалить задачу?', onClose, onDelete }
  const view = render(<DeletionDialog {...props} />)
  const dialog = within(screen.getByRole('dialog', { name: 'Удаление' }))
  fireEvent.click(dialog.getByRole('button', { name: 'Отменить' }))
  fireEvent.click(dialog.getByRole('button', { name: 'Удалить' }))
  expect(onClose).toHaveBeenCalledOnce()
  expect(onDelete).toHaveBeenCalledOnce()
  view.rerender(<DeletionDialog {...props} pending error="Нет соединения" />)
  expect((dialog.getByRole('button', { name: 'Удаляем…' }) as HTMLButtonElement).disabled).toBe(true)
  expect(dialog.getByRole('alert').textContent).toBe('Нет соединения')
})

it('opens a contest report and navigates to a task with its displayed score', () => {
  render(<ReportTable pointsForAllTasks={{ contest: {
    title: 'Введение',
    tasks: { first: { name: 'Сумма', points: 0 } },
  } }} />)
  fireEvent.click(screen.getByRole('button', { name: 'Введение' }))
  expect(screen.getByText('0')).toBeTruthy()
  fireEvent.click(screen.getByText('Сумма'))
  expect(navigate).toHaveBeenCalledWith('/tasks/first')
})

it('truncates long task previews and navigates from task and contest cards', () => {
  render(<>
    <PreviewTaskLink task={{ id: 'sum', name: 'Сумма', text: 'Длинное условие' }} maxTextLength={8} />
    <TitleLink title="Контест" link="/contests/intro" />
    <TitleLink title="Без ссылки" />
  </>)
  expect(screen.getByText('Длинное...')).toBeTruthy()
  fireEvent.click(screen.getByRole('heading', { name: 'Сумма' }))
  fireEvent.click(screen.getByRole('heading', { name: 'Контест' }))
  fireEvent.click(screen.getByRole('heading', { name: 'Без ссылки' }))
  expect(navigate.mock.calls).toEqual([['/tasks/sum'], ['/contests/intro']])
})
