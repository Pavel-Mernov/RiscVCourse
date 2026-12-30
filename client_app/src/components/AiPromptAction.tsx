import { Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, TextField, Typography } from '@mui/material'
import AttachFileIcon from '@mui/icons-material/AttachFile'
import { useEffect, useId, useRef, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { redirectToLogin } from '../loginUrl'
import { readAiAttachment } from './readAiAttachment'
import type { Contest, Task, CodeTests } from '../types/types'

// Includes the access check and the gateway's 165 s generation deadline.
const authoringTimeoutMs = 180_000

async function requestDraft(token: string, body: unknown) {
    const payload = JSON.stringify(body)
    try {
        const response = await fetch('/api/agent/authoring', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: payload,
            signal: AbortSignal.timeout(authoringTimeoutMs),
        })
        if (response.status === 401) throw Object.assign(new Error('Сессия истекла. Войдите снова.'), { status: 401 })
        return { response, result: await response.json() }
    } catch (cause) {
        if (cause instanceof Error && cause.name === 'TimeoutError') {
            throw new Error('Браузер не дождался ответа за 3 минуты. Попробуйте разбить запрос на части.')
        }
        if (cause instanceof TypeError) throw new Error('Не удалось связаться с сайтом. Проверьте подключение к интернету.')
        if (cause instanceof SyntaxError) throw new Error('Сайт вернул ответ в неожиданном формате. Повторите запрос позже.')
        throw cause
    }
}

export type GeneratedTask = Omit<Task, 'task_data'> & {
    task_data?: NonNullable<Task['task_data']> & { tests?: CodeTests }
}
export type GeneratedContest = Contest & { tasks?: GeneratedTask[] }
export type AiDraft = GeneratedTask | GeneratedContest
type Undo = () => void | Promise<void>
type Attachment = { name: string; text: string }
type Diagnostic = { message: string; line: number; column: number; offset: number }
type FailedDraft = {
    rawResult: string
    diagnostic?: Diagnostic
    request: Record<string, unknown>
}

export function contestDeadlineInput(value?: string) {
    if (!value) return ''
    const date = new Date(value)
    if (!Number.isFinite(date.getTime())) return ''
    return date.toLocaleDateString('ru-RU') + ' ' +
        date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
}

export default function AiPromptAction({ mode, entity, context, apply, loadTasks }: {
    mode: 'create' | 'edit'
    entity: 'contest' | 'task'
    context: Record<string, unknown>
    apply: (draft: AiDraft) => Undo | Promise<Undo>
    loadTasks?: () => Promise<unknown[]>
}) {
    const { accessToken } = useAuth()
    const [open, setOpen] = useState(false)
    const [prompt, setPrompt] = useState('')
    const [attachment, setAttachment] = useState<Attachment>()
    const [readingFileName, setReadingFileName] = useState('')
    const readingFile = Boolean(readingFileName)
    const fileInput = useRef<HTMLInputElement>(null)
    const [withTasks, setWithTasks] = useState(false)
    const [pending, setPending] = useState(false)
    const [error, setError] = useState('')
    const [failedDraft, setFailedDraft] = useState<FailedDraft>()
    const jsonInput = useRef<HTMLTextAreaElement>(null)
    const [checkingJson, setCheckingJson] = useState(false)
    const [revisionPrompt, setRevisionPrompt] = useState<string>()
    const [revisionError, setRevisionError] = useState('')
    const [resultOpen, setResultOpen] = useState(false)
    const [undo, setUndo] = useState<(() => void) | null>(null)
    const draftKey = `aiPrompt:${mode}:${entity}`
    const titleId = useId()
    const creating = mode === 'create'
    const label = creating ? 'Создать с помощью ИИ' : 'Изменить с помощью ИИ'
    const promptLabel = creating
        ? (entity === 'task' ? 'Опишите задачу' : 'Опишите курс')
        : (entity === 'task' ? 'Опишите изменения задачи' : 'Опишите нужные изменения')

    function storageKey() {
        return `${draftKey}:${window.location.pathname}${window.location.search}`
    }

    function savePrompt(value: string, file: Attachment | undefined, reopen = false) {
        try {
            sessionStorage.setItem(storageKey(), JSON.stringify({
                prompt: value, attachment: file, withTasks, reopen,
            }))
        } catch {
            // The dialog remains usable if browser storage is blocked.
        }
    }

    useEffect(() => {
        try {
            const key = `${draftKey}:${window.location.pathname}${window.location.search}`
            const saved = JSON.parse(sessionStorage.getItem(key) ?? 'null')
            if (typeof saved?.prompt !== 'string') return
            setPrompt(saved.prompt)
            if (typeof saved.attachment?.name === 'string' && typeof saved.attachment?.text === 'string') {
                setAttachment(saved.attachment)
            }
            if (typeof saved.withTasks === 'boolean') setWithTasks(saved.withTasks)
            if (saved.reopen) {
                setOpen(true)
                sessionStorage.setItem(key, JSON.stringify({ ...saved, reopen: false }))
            }
        } catch {
            // Ignore an unreadable draft.
        }
    }, [draftKey])

    function signIn() {
        savePrompt(prompt, attachment, true)
        redirectToLogin()
    }

    async function attachFile(event: React.ChangeEvent<HTMLInputElement>) {
        const file = event.currentTarget.files?.[0]
        event.currentTarget.value = ''
        if (!file) return
        setReadingFileName(file.name)
        setError('')
        try {
            const text = await readAiAttachment(file)
            setAttachment({ name: file.name, text })
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : 'Не удалось прочитать файл.')
        } finally {
            setReadingFileName('')
        }
    }

    useEffect(() => {
        if (!open) return
        try {
            const key = `${draftKey}:${window.location.pathname}${window.location.search}`
            sessionStorage.setItem(key, JSON.stringify({ prompt, attachment, withTasks, reopen: false }))
        } catch {
            // The dialog remains usable if browser storage is blocked.
        }
    }, [open, draftKey, prompt, attachment, withTasks])

    async function submit(event: React.FormEvent) {
        event.preventDefault()
        if (pending || readingFile || !prompt.trim()) return
        if (!accessToken) {
            signIn()
            return
        }
        setPending(true)
        setError('')
        setFailedDraft(undefined)
        try {
            const snapshot = loadTasks ? { ...context, tasks: await loadTasks() } : context
            const kind = entity === 'task' ? 'task' : (withTasks || loadTasks) ? 'contest_with_tasks' : 'contest'
            const request = { kind, mode, prompt: prompt.trim(), context: snapshot, attachment }
            const { response, result } = await requestDraft(accessToken, request)
            if (!response.ok) {
                if (typeof result.raw_result === 'string' && result.raw_result.trim()) {
                    setFailedDraft({ rawResult: result.raw_result, diagnostic: result.diagnostic, request })
                } else if (result.detail === 'DeepSeek вернул неполный JSON или результат не по схеме.') {
                    setFailedDraft({
                        rawResult: '', request,
                        diagnostic: {
                            message: 'Сервер не передал текст ответа. Перезапустите agent-service с актуальной версией.',
                            line: 1, column: 1, offset: 0,
                        },
                    })
                }
                throw new Error(result.detail || 'Не удалось подготовить черновик.')
            }
            const restore = await apply(result)
            setUndo(() => restore)
            setOpen(false)
        } catch (cause) {
            if (cause instanceof Error && 'status' in cause && cause.status === 401) {
                signIn()
                return
            }
            setError(cause instanceof Error ? cause.message : 'Не удалось подготовить черновик.')
        } finally {
            setPending(false)
        }
    }

    async function submitResult(action: 'validate' | 'revise') {
        if (!failedDraft?.rawResult.trim() || pending || !accessToken) return
        const validate = action === 'validate'
        if (!validate && !revisionPrompt?.trim()) return
        setCheckingJson(validate)
        setPending(true)
        setRevisionError('')
        try {
            // Without revision_prompt the agent validates the supplied JSON without calling DeepSeek.
            const { response, result } = await requestDraft(accessToken, {
                ...failedDraft.request, raw_result: failedDraft.rawResult,
                ...(validate ? { attachment: undefined } : { revision_prompt: revisionPrompt?.trim() }),
            })
            if (!response.ok) {
                if (typeof result.raw_result === 'string' && result.raw_result.trim()) {
                    setFailedDraft(current => current && ({
                        ...current, rawResult: result.raw_result, diagnostic: result.diagnostic,
                    }))
                }
                throw new Error(result.detail || (validate ? 'Не удалось проверить JSON.' : 'Не удалось доработать черновик.'))
            }
            const restore = await apply(result)
            setUndo(() => restore)
            setResultOpen(false)
            setOpen(false)
            setFailedDraft(undefined)
            setError('')
        } catch (cause) {
            setRevisionError(cause instanceof Error ? cause.message : 'Не удалось доработать черновик.')
        } finally {
            setCheckingJson(false)
            setPending(false)
        }
    }

    function focusError() {
        const input = jsonInput.current
        if (!input || !failedDraft?.diagnostic) return
        const offset = Math.min(failedDraft.diagnostic.offset, input.value.length)
        input.focus()
        input.setSelectionRange(offset, offset + 1)
    }

    return <Stack alignItems="center" spacing={0.5}>
        <Typography color="text.secondary">Или</Typography>
        <Button variant="text" aria-haspopup="dialog" onClick={() => setOpen(true)} style={{ fontWeight: 600 }} sx={{
            '&&': { color: 'var(--teal-hover)', textTransform: 'none' },
        }}>
            {label}
        </Button>
        {undo && <Button onClick={() => { undo(); setUndo(null) }}>Отменить</Button>}
        <Dialog open={open} onClose={() => { if (!pending) setOpen(false) }} aria-labelledby={titleId} fullWidth maxWidth="sm">
            <form onSubmit={submit}>
            <DialogTitle id={titleId}>{label}</DialogTitle>
            <DialogContent>
                <TextField autoFocus fullWidth multiline minRows={4} margin="dense"
                    label={promptLabel}
                    value={prompt} onChange={event => setPrompt(event.target.value)}
                    slotProps={{ htmlInput: { maxLength: 4000 } }} disabled={pending} />
                {entity === 'contest' && creating && <label>
                    <input type="checkbox" checked={withTasks} disabled={pending}
                        onChange={event => setWithTasks(event.target.checked)} /> Сгенерировать задачи вместе с курсом
                </label>}
                {(readingFileName || attachment) && <Stack direction="row" alignItems="center" spacing={1} sx={{ mt: 1 }}>
                    <Typography role="status" variant="body2" sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                        {readingFileName ? `Читаем файл: ${readingFileName}` : `Прикреплён файл: ${attachment?.name}`}
                    </Typography>
                    {!readingFile && <Button type="button" size="small" disabled={pending} sx={{ flexShrink: 0 }}
                        onClick={() => { setAttachment(undefined); setError('') }}>
                        Удалить файл
                    </Button>}
                </Stack>}
                {error && <Stack alignItems="flex-start" spacing={0.25}>
                    <Typography role="alert" color="error">{error}</Typography>
                    {failedDraft && <Button type="button" onClick={() => {
                        setRevisionPrompt(undefined)
                        setRevisionError('')
                        setResultOpen(true)
                    }}
                        sx={{ px: 0, minWidth: 0, fontWeight: 600, textTransform: 'none' }}>
                        Просмотреть ответ
                    </Button>}
                </Stack>}
            </DialogContent>
            <DialogActions sx={{ flexWrap: 'wrap', rowGap: 0.5 }}>
                <input type="file" hidden ref={fileInput} onChange={attachFile} aria-label="Файл для запроса к ИИ" />
                <Button type="button" startIcon={<AttachFileIcon />} disabled={pending || readingFile}
                    onClick={() => fileInput.current?.click()} title="Word (.docx), PDF или текстовый файл UTF-8"
                    sx={{ mr: 'auto', color: 'text.secondary', textTransform: 'none' }}>
                    Прикрепить файл
                </Button>
                <Button disabled={pending} onClick={() => setOpen(false)}>Закрыть</Button>
                <Button variant="contained" type="submit" disabled={pending || readingFile || !prompt.trim()}
                    sx={{ '&&': { fontWeight: 600 } }}>
                    {pending ? 'Генерируем…' : 'Отправить запрос к ИИ'}
                </Button>
            </DialogActions>
            </form>
        </Dialog>
        <Dialog open={resultOpen} onClose={() => { if (!pending) setResultOpen(false) }} fullWidth maxWidth="md"
            aria-labelledby={`${titleId}-result`}
            scroll="paper" sx={{
                '& .MuiDialog-container': { alignItems: 'flex-start' },
                '& .MuiDialog-paper': { mt: { xs: 1, sm: 4 }, maxHeight: { xs: 'calc(100% - 16px)', sm: 'calc(100% - 64px)' } },
            }}>
            <DialogTitle id={`${titleId}-result`}>Результат DeepSeek</DialogTitle>
            <DialogContent>
                <TextField autoFocus inputRef={jsonInput} fullWidth multiline minRows={12} maxRows={22} margin="dense"
                    label="Результат DeepSeek (JSON)" value={failedDraft?.rawResult ?? ''}
                    onChange={event => {
                        const rawResult = event.target.value
                        setFailedDraft(current => current && { ...current, rawResult, diagnostic: undefined })
                        setRevisionError('')
                    }}
                    helperText="Исправьте JSON прямо в этом поле. Проверка не отправляет запрос в DeepSeek."
                    disabled={pending} slotProps={{ htmlInput: { spellCheck: false, style: { fontFamily: 'monospace' } } }} />
                {failedDraft?.diagnostic && <Stack spacing={0.5} alignItems="flex-start" sx={{ mt: 1 }}>
                    <Typography color="error" fontWeight={600}>
                        Строка {failedDraft.diagnostic.line}, столбец {failedDraft.diagnostic.column}: {failedDraft.diagnostic.message}
                    </Typography>
                    {failedDraft.rawResult && <Button disabled={pending} onClick={focusError} sx={{ textTransform: 'none' }}>
                        Перейти к ошибке
                    </Button>}
                </Stack>}
                {revisionPrompt !== undefined && <TextField autoFocus fullWidth multiline minRows={3} margin="dense"
                    label="Что доработать" value={revisionPrompt} onChange={event => setRevisionPrompt(event.target.value)}
                    slotProps={{ htmlInput: { maxLength: 4000 } }} disabled={pending} />}
                {revisionError && <Typography role="alert" color="error">{revisionError}</Typography>}
            </DialogContent>
            <DialogActions sx={{ flexWrap: 'wrap', rowGap: 1, px: 3, pb: 2 }}>
                <Button variant="text" color="error" disabled={pending} onClick={() => setResultOpen(false)}
                    sx={{ fontWeight: 600, textTransform: 'none' }}>
                    Х Отменить
                </Button>
                <Button variant="outlined"
                    disabled={pending || !failedDraft?.rawResult.trim() || (revisionPrompt !== undefined && !revisionPrompt.trim())}
                    onClick={() => {
                        if (revisionPrompt === undefined) setRevisionPrompt('')
                        else void submitResult('revise')
                    }}
                    sx={{ fontWeight: 600, textTransform: 'none' }}>
                    {pending && !checkingJson ? 'Дорабатываем…' : revisionPrompt === undefined ? 'Доработать' : 'Отправить'}
                </Button>
                <Button variant="contained" disabled={pending || !failedDraft?.rawResult.trim()}
                    onClick={() => void submitResult('validate')} sx={{ fontWeight: 600, textTransform: 'none' }}>
                    {checkingJson ? 'Проверяем…' : 'Проверить и применить'}
                </Button>
            </DialogActions>
        </Dialog>
    </Stack>
}
