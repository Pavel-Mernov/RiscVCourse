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

it.each([
    [504, 'DeepSeek не успел подготовить черновик.'],
    [429, 'Превышен лимит запросов к DeepSeek.'],
    [502, 'DeepSeek не принял API-ключ.'],
    [503, 'Недостаточно средств на балансе DeepSeek.'],
] as const)('shows the specific generation error on HTTP %s', async (status, detail) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ detail }, { status })))
    const apply = vi.fn()
    render(<AiPromptAction mode="create" entity="contest" context={{}} apply={apply} />)
    fireEvent.click(screen.getByRole('button', { name: 'Создать с помощью ИИ' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Опишите курс' }), { target: { value: 'Курс' } })
    fireEvent.click(screen.getByRole('button', { name: 'Отправить запрос к ИИ' }))
    expect((await screen.findByRole('alert')).textContent).toBe(detail)
    expect(screen.queryByRole('button', { name: 'Просмотреть ответ' })).toBeNull()
    expect(redirectToLogin).not.toHaveBeenCalled()
    expect(apply).not.toHaveBeenCalled()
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
    const loadedTasks = mode === 'edit' && entity === 'contest' ? [{ id: 'existing-task' }] : undefined
    vi.stubGlobal('fetch', request)
    render(<AiPromptAction mode={mode} entity={entity} context={{ id: 'draft' }} apply={apply}
        loadTasks={loadedTasks ? async () => loadedTasks : undefined} />)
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
            kind: includeTasks || loadedTasks ? 'contest_with_tasks' : entity,
            mode, prompt: 'Добавьте задачу на сложение',
            context: loadedTasks ? { id: 'draft', tasks: loadedTasks } : { id: 'draft' },
        }),
    }))
    expect(apply).toHaveBeenCalledWith(result)
    fireEvent.click(restore)
    expect(undo).toHaveBeenCalledOnce()
})

it('keeps invalid JSON editable and applies only a validated manual correction without AI revision', async () => {
    const invalid = (raw_result: string, offset: number) => Response.json({
        detail: 'DeepSeek вернул некорректный JSON.',
        raw_result, diagnostic: { message: 'Ошибка JSON', line: 1, column: offset + 1, offset },
    }, { status: 422 })
    const fixed = { title: 'Курс', is_active: false }
    const request = vi.fn()
        .mockResolvedValueOnce(invalid('{"title":?}', 9))
        .mockResolvedValueOnce(invalid('{"title":"Курс"', 15))
        .mockResolvedValueOnce(Response.json(fixed))
    vi.stubGlobal('fetch', request)
    const undo = vi.fn()
    const apply = vi.fn(() => undo)
    render(<AiPromptAction mode="create" entity="contest" context={{}} apply={apply} />)
    fireEvent.click(screen.getByRole('button', { name: 'Создать с помощью ИИ' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Опишите курс' }), { target: { value: 'Создай курс' } })
    fireEvent.click(screen.getByRole('button', { name: 'Отправить запрос к ИИ' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Просмотреть ответ' }))
    const dialog = within(screen.getByRole('dialog', { name: 'Результат DeepSeek' }))
    const json = dialog.getByRole<HTMLTextAreaElement>('textbox', { name: 'Результат DeepSeek (JSON)' })
    const check = dialog.getByRole<HTMLButtonElement>('button', { name: 'Проверить и применить' })
    expect(json.readOnly).toBe(false)
    expect(json.disabled).toBe(false)
    fireEvent.click(dialog.getByRole('button', { name: 'Перейти к ошибке' }))
    expect(json.selectionStart).toBe(9)
    expect(json.value.slice(json.selectionStart, json.selectionEnd)).toBe('?')
    fireEvent.change(json, { target: { value: '' } })
    expect(check.disabled).toBe(true)
    expect(dialog.queryByText(/Строка 1/)).toBeNull()
    fireEvent.change(json, { target: { value: '{"title":"Курс"' } })
    fireEvent.click(check)
    expect(await dialog.findByText(/столбец 16/)).toBeTruthy()
    expect(apply).not.toHaveBeenCalled()
    expect(json.value).toBe('{"title":"Курс"')
    fireEvent.change(json, { target: { value: JSON.stringify(fixed) } })
    fireEvent.click(check)
    await waitFor(() => expect(apply).toHaveBeenCalledWith(fixed))
    expect(JSON.parse(request.mock.calls[2][1].body)).toEqual({
        kind: 'contest', mode: 'create', prompt: 'Создай курс', context: {}, raw_result: JSON.stringify(fixed),
    })
    fireEvent.click(await screen.findByRole('button', { name: 'Отменить' }))
    expect(undo).toHaveBeenCalledOnce()
})

it('sends the current DeepSeek result and revision prompt together', async () => {
    const rawResult = '{"name":"Сумма","text":"Условие","answer_type":'
    const corrected = '{"name":"Сумма","text":"Условие"}'
    const apply = vi.fn(() => vi.fn())
    const request = vi.fn()
        .mockResolvedValueOnce(Response.json({
            detail: 'DeepSeek вернул неполный JSON или результат не по схеме.',
            raw_result: rawResult,
            diagnostic: { message: 'EOF while parsing a value', line: 1, column: 49, offset: 48 },
        }, { status: 422 }))
        .mockResolvedValueOnce(Response.json({ name: 'Сумма', text: 'Условие' }))
    vi.stubGlobal('fetch', request)
    render(<AiPromptAction mode="create" entity="task" context={{}} apply={apply} />)

    fireEvent.click(screen.getByRole('button', { name: 'Создать с помощью ИИ' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Опишите задачу' }), { target: { value: 'Создай задачу' } })
    fireEvent.click(screen.getByRole('button', { name: 'Отправить запрос к ИИ' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Просмотреть ответ' }))

    const dialog = within(screen.getByRole('dialog', { name: 'Результат DeepSeek' }))
    const json = dialog.getByRole<HTMLTextAreaElement>('textbox', { name: 'Результат DeepSeek (JSON)' })
    expect(json.value).toBe(rawResult)
    expect(dialog.getByRole('button', { name: 'Перейти к ошибке' })).toBeTruthy()
    expect(dialog.getByRole('button', { name: 'Х Отменить' })).toBeTruthy()
    fireEvent.change(json, { target: { value: corrected } })
    fireEvent.click(dialog.getByRole('button', { name: 'Доработать' }))
    const send = dialog.getByRole<HTMLButtonElement>('button', { name: 'Отправить' })
    expect(send.disabled).toBe(true)
    fireEvent.change(dialog.getByRole('textbox', { name: 'Что доработать' }), { target: { value: 'Уточни условие' } })
    fireEvent.click(send)

    await waitFor(() => expect(apply).toHaveBeenCalledWith({
        name: 'Сумма', text: 'Условие',
    }))
    expect(JSON.parse(String(request.mock.calls[1][1].body))).toMatchObject({
        raw_result: corrected, revision_prompt: 'Уточни условие',
    })
})

it('restores the generate-tasks checkbox after a page reload', async () => {
    const props = { mode: 'create' as const, entity: 'contest' as const, context: {}, apply: vi.fn(() => vi.fn()) }
    const page = render(<AiPromptAction {...props} />)
    fireEvent.click(screen.getByRole('button', { name: 'Создать с помощью ИИ' }))
    const checkbox = screen.getByRole<HTMLInputElement>('checkbox', { name: 'Сгенерировать задачи вместе с курсом' })
    fireEvent.click(checkbox)
    expect(checkbox.checked).toBe(true)
    await waitFor(() => expect(JSON.parse(sessionStorage.getItem(
        'aiPrompt:create:contest:/',
    ) ?? '{}').withTasks).toBe(true))

    page.unmount()
    render(<AiPromptAction {...props} />)
    fireEvent.click(screen.getByRole('button', { name: 'Создать с помощью ИИ' }))
    expect(screen.getByRole<HTMLInputElement>('checkbox', {
        name: 'Сгенерировать задачи вместе с курсом',
    }).checked).toBe(true)
})

it('offers response diagnostics for a legacy validation error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({
        detail: 'DeepSeek вернул неполный JSON или результат не по схеме.',
    }, { status: 502 })))
    render(<AiPromptAction mode="create" entity="contest" context={{}} apply={vi.fn(() => vi.fn())} />)
    fireEvent.click(screen.getByRole('button', { name: 'Создать с помощью ИИ' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Опишите курс' }), { target: { value: 'Создай курс' } })
    fireEvent.click(screen.getByRole('button', { name: 'Отправить запрос к ИИ' }))

    fireEvent.click(await screen.findByRole('button', { name: 'Просмотреть ответ' }))
    const dialog = within(screen.getByRole('dialog', { name: 'Результат DeepSeek' }))
    expect(dialog.getByText(/Сервер не передал текст ответа/)).toBeTruthy()
    expect(dialog.getByRole<HTMLButtonElement>('button', { name: 'Доработать' }).disabled).toBe(true)
})
