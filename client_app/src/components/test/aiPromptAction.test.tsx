// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import AiPromptAction from '../AiPromptAction'

vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ accessToken: 'test-token' }) }))
const redirectToLogin = vi.hoisted(() => vi.fn())
vi.mock('../../loginUrl', () => ({ redirectToLogin }))
afterEach(() => {
    cleanup()
    sessionStorage.clear()
    vi.unstubAllGlobals()
    redirectToLogin.mockClear()
})

it.each([401, 403])('handles HTTP %s without applying the draft', async status => {
    const apply = vi.fn()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ detail: 'Доступ запрещён.' }, { status })))
    const page = render(<AiPromptAction mode="create" entity="task" context={{}} apply={apply} />)
    fireEvent.click(screen.getByRole('button', { name: 'Создать с помощью ИИ' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Опишите задачу' }), { target: { value: 'Промпт' } })
    const attachment = { name: 'условие.md', text: '## Сложение' }
    const file = new File([attachment.text], attachment.name)
    Object.defineProperty(file, 'arrayBuffer', {
        value: async () => new TextEncoder().encode(attachment.text).buffer,
    })
    fireEvent.change(screen.getByLabelText('Файл для запроса к ИИ'), { target: { files: [file] } })
    expect(screen.getByRole('status').textContent).toBe(`Читаем файл: ${attachment.name}`)
    await screen.findByText(`Прикреплён файл: ${attachment.name}`)
    fireEvent.click(screen.getByRole('button', { name: 'Отправить запрос к ИИ' }))
    await waitFor(() => expect(fetch).toHaveBeenCalled())
    const [, options] = vi.mocked(fetch).mock.calls[0]
    expect(JSON.parse(String(options?.body)).attachment).toEqual(attachment)
    if (status === 401) {
        await waitFor(() => expect(redirectToLogin).toHaveBeenCalledOnce())
        page.unmount()
        render(<AiPromptAction mode="create" entity="task" context={{}} apply={apply} />)
        const reopened = await screen.findByRole('dialog', { name: 'Создать с помощью ИИ' })
        expect(within(reopened).getByRole<HTMLTextAreaElement>('textbox', { name: 'Опишите задачу' }).value).toBe('Промпт')
        expect(within(reopened).getByRole('status').textContent).toContain(attachment.name)
    } else {
        expect((await screen.findByRole('alert')).textContent).toBe('Доступ запрещён.')
        expect(redirectToLogin).not.toHaveBeenCalled()
    }
    expect(apply).not.toHaveBeenCalled()
})

it.each([
    ['create', 'contest', 'Создать с помощью ИИ', 'Опишите курс'],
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
    const trigger = screen.getByRole('button', { name: label })
    expect(getComputedStyle(trigger).fontWeight).toBe('600')
    fireEvent.click(trigger)
    const dialog = within(screen.getByRole('dialog', { name: label }))
    const prompt = dialog.getByRole<HTMLTextAreaElement>('textbox', { name: fieldLabel })
    const includeTasks = mode === 'create' && entity === 'contest'
    if (includeTasks) fireEvent.click(dialog.getByRole('checkbox', { name: 'Сгенерировать задачи вместе с курсом' }))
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
