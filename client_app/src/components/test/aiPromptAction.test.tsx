// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import AiPromptAction from '../AiPromptAction'

vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ accessToken: 'test-token' }) }))
afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
})

it.each([
    ['create', 'contest', 'Создать с помощью ИИ', 'Опишите контест'],
    ['edit', 'contest', 'Изменить с помощью ИИ', 'Опишите нужные изменения'],
    ['create', 'task', 'Создать с помощью ИИ', 'Опишите задачу'],
    ['edit', 'task', 'Изменить с помощью ИИ', 'Опишите изменения задачи'],
] as const)('applies and restores a draft in %s mode for %s', async (mode, entity, label, fieldLabel) => {
    const result = entity === 'task' ? { name: 'Сумма' } : { title: 'Основы' }
    const undo = vi.fn()
    const apply = vi.fn(() => undo)
    const request = vi.fn().mockResolvedValue(Response.json(result))
    vi.stubGlobal('fetch', request)
    render(<AiPromptAction mode={mode} entity={entity} context={{ id: 'draft' }} apply={apply} />)
    fireEvent.click(screen.getByRole('button', { name: label }))
    const dialog = within(screen.getByRole('dialog', { name: label }))
    const prompt = dialog.getByRole<HTMLTextAreaElement>('textbox', { name: fieldLabel })
    const includeTasks = mode === 'create' && entity === 'contest'
    if (includeTasks) fireEvent.click(dialog.getByRole('checkbox', { name: 'Сгенерировать задачи вместе с контестом' }))
    fireEvent.change(prompt, { target: { value: 'Добавьте задачу на сложение' } })
    expect(prompt.value).toBe('Добавьте задачу на сложение')
    const send = dialog.getByRole<HTMLButtonElement>('button', { name: 'Отправить запрос к ИИ' })
    expect(send.disabled).toBe(false)
    fireEvent.click(send)
    const restore = await screen.findByRole('button', { name: 'Отменить' })
    expect(request).toHaveBeenCalledWith('/api/agent/authoring', expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
            kind: includeTasks ? 'contest_with_tasks' : entity,
            mode, prompt: 'Добавьте задачу на сложение', context: { id: 'draft' },
        }),
    }))
    expect(apply).toHaveBeenCalledWith(result)
    fireEvent.click(restore)
    expect(undo).toHaveBeenCalledOnce()
})
