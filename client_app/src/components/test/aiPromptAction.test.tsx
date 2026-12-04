// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import AiPromptAction from '../AiPromptAction'

afterEach(cleanup)

it.each([
    ['create', 'contest', 'Создать с помощью ИИ', 'Опишите контест'],
    ['edit', 'contest', 'Изменить с помощью ИИ', 'Опишите нужные изменения'],
    ['create', 'task', 'Создать с помощью ИИ', 'Опишите задачу'],
    ['edit', 'task', 'Изменить с помощью ИИ', 'Опишите изменения задачи'],
] as const)('opens the prompt dialog in %s mode for %s', (mode, entity, label, fieldLabel) => {
    render(<AiPromptAction mode={mode} entity={entity} />)
    fireEvent.click(screen.getByRole('button', { name: label }))
    const dialog = within(screen.getByRole('dialog', { name: label }))
    const prompt = dialog.getByRole<HTMLTextAreaElement>('textbox', { name: fieldLabel })
    fireEvent.change(prompt, { target: { value: 'Добавьте задачу на сложение' } })
    expect(prompt.value).toBe('Добавьте задачу на сложение')
})
