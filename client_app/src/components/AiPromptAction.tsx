import { Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, TextField, Typography } from '@mui/material'
import { useId, useState } from 'react'

export default function AiPromptAction({ mode, entity }: { mode: 'create' | 'edit'; entity: 'contest' | 'task' }) {
    const [open, setOpen] = useState(false)
    const [prompt, setPrompt] = useState('')
    const titleId = useId()
    const creating = mode === 'create'
    const label = creating ? 'Создать с помощью ИИ' : 'Изменить с помощью ИИ'
    const promptLabel = creating
        ? (entity === 'task' ? 'Опишите задачу' : 'Опишите контест')
        : (entity === 'task' ? 'Опишите изменения задачи' : 'Опишите нужные изменения')
    return <Stack alignItems="center" spacing={0.5}>
        <Typography color="text.secondary">Или</Typography>
        <Button variant="text" aria-haspopup="dialog" onClick={() => setOpen(true)} sx={{
            '&&': { color: '#0f5346', fontWeight: 600, textTransform: 'none' },
        }}>
            {label}
        </Button>
        <Dialog open={open} onClose={() => setOpen(false)} aria-labelledby={titleId} fullWidth maxWidth="sm">
            <DialogTitle id={titleId}>{label}</DialogTitle>
            <DialogContent>
                <TextField autoFocus fullWidth multiline minRows={4} margin="dense"
                    label={promptLabel}
                    value={prompt} onChange={event => setPrompt(event.target.value)}
                    helperText="Отправка промпта пока недоступна." />
            </DialogContent>
            <DialogActions>
                <Button onClick={() => setOpen(false)}>Закрыть</Button>
            </DialogActions>
        </Dialog>
    </Stack>
}
