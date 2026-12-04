import { Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, TextField, Typography } from '@mui/material'
import { useEffect, useId, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { redirectToLogin } from '../loginUrl'
import type { Contest, Task, Test } from '../types/types'

export type GeneratedTask = Omit<Task, 'task_data'> & {
    task_data?: NonNullable<Task['task_data']> & { tests?: Test[] }
}
export type GeneratedContest = Contest & { tasks?: GeneratedTask[] }
export type AiDraft = GeneratedTask | GeneratedContest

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
    apply: (draft: AiDraft) => () => void
    loadTasks?: () => Promise<unknown[]>
}) {
    const { accessToken } = useAuth()
    const [open, setOpen] = useState(false)
    const [prompt, setPrompt] = useState('')
    const [withTasks, setWithTasks] = useState(false)
    const [pending, setPending] = useState(false)
    const [error, setError] = useState('')
    const [undo, setUndo] = useState<(() => void) | null>(null)
    const draftKey = `aiPrompt:${mode}:${entity}`
    const titleId = useId()
    const creating = mode === 'create'
    const label = creating ? 'Создать с помощью ИИ' : 'Изменить с помощью ИИ'
    const promptLabel = creating
        ? (entity === 'task' ? 'Опишите задачу' : 'Опишите контест')
        : (entity === 'task' ? 'Опишите изменения задачи' : 'Опишите нужные изменения')

    function storageKey() {
        return `${draftKey}:${window.location.pathname}${window.location.search}`
    }

    function savePrompt(value: string, reopen = false) {
        try {
            sessionStorage.setItem(storageKey(), JSON.stringify({ prompt: value, reopen }))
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
            if (saved.reopen) {
                setOpen(true)
                sessionStorage.setItem(key, JSON.stringify({ prompt: saved.prompt, reopen: false }))
            }
        } catch {
            // Ignore an unreadable draft.
        }
    }, [draftKey])

    function signIn() {
        savePrompt(prompt, true)
        redirectToLogin()
    }

    async function submit(event: React.FormEvent) {
        event.preventDefault()
        if (pending || !prompt.trim()) return
        if (!accessToken) {
            signIn()
            return
        }
        setPending(true)
        setError('')
        try {
            const snapshot = loadTasks ? { ...context, tasks: await loadTasks() } : context
            const kind = entity === 'task' ? 'task' : withTasks ? 'contest_with_tasks' : 'contest'
            const response = await fetch('/api/agent/authoring', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
                body: JSON.stringify({ kind, mode, prompt: prompt.trim(), context: snapshot }),
                signal: AbortSignal.timeout(30000),
            })
            if (response.status === 401) {
                signIn()
                return
            }
            const result = await response.json()
            if (!response.ok) throw new Error(result.detail || 'Не удалось подготовить черновик.')
            const restore = apply(result)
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

    return <Stack alignItems="center" spacing={0.5}>
        <Typography color="text.secondary">Или</Typography>
        <Button variant="text" aria-haspopup="dialog" onClick={() => setOpen(true)} style={{ fontWeight: 600 }} sx={{
            '&&': { color: '#0f5346', textTransform: 'none' },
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
                    value={prompt} onChange={event => {
                        setPrompt(event.target.value)
                        savePrompt(event.target.value)
                    }}
                    slotProps={{ htmlInput: { maxLength: 4000 } }} disabled={pending} />
                {entity === 'contest' && creating && <label>
                    <input type="checkbox" checked={withTasks} disabled={pending}
                        onChange={event => setWithTasks(event.target.checked)} /> Сгенерировать задачи вместе с контестом
                </label>}
                {error && <Typography role="alert" color="error">{error}</Typography>}
            </DialogContent>
            <DialogActions>
                <Button disabled={pending} onClick={() => setOpen(false)}>Закрыть</Button>
                <Button variant="contained" type="submit" disabled={pending || !prompt.trim()}
                    sx={{ '&&': { fontWeight: 600 } }}>
                    {pending ? 'Генерируем…' : 'Отправить запрос к ИИ'}
                </Button>
            </DialogActions>
            </form>
        </Dialog>
    </Stack>
}
