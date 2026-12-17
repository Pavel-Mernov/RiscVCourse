import { Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, TextField, Typography } from '@mui/material'
import { useEffect, useState } from 'react'

type Topic = { key: string; name: string }
const addTopicValue = '__add_topic__'

export default function TopicSelect({ value, onChange, contestApiUrl, accessToken }: {
  value: string
  onChange: (value: string) => void
  contestApiUrl: string
  accessToken?: string
}) {
  const [topics, setTopics] = useState<Topic[]>([])
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    fetch(`${contestApiUrl}/topics`, { signal: controller.signal })
      .then(response => response.ok ? response.json() : [])
      .then(result => { if (Array.isArray(result)) setTopics(result) })
      .catch(() => undefined)
    return () => controller.abort()
  }, [contestApiUrl])

  async function addTopic() {
    if (!name.trim() || saving || !accessToken) return
    setSaving(true)
    setError('')
    try {
      const response = await fetch(`${contestApiUrl}/topics`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ name: name.trim() }),
      })
      const result = await response.json()
      if (!response.ok || typeof result.key !== 'string' || typeof result.name !== 'string') {
        throw new Error(result.error || 'Не удалось добавить тему.')
      }
      setTopics(current => [...current.filter(topic => topic.key !== result.key), result]
        .sort((left, right) => left.name.localeCompare(right.name, 'ru')))
      onChange(result.key)
      setName('')
      setOpen(false)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось добавить тему.')
    } finally {
      setSaving(false)
    }
  }

  const selected = topics.find(topic => topic.key === value)

  return <>
    <TextField select fullWidth label="Учебная тема" value={value}
      onChange={event => {
        if (event.target.value === addTopicValue) {
          setError('')
          setOpen(true)
        } else {
          onChange(event.target.value)
        }
      }}>
      <MenuItem value="">Без темы</MenuItem>
      {value && !selected && <MenuItem value={value}>{value}</MenuItem>}
      {topics.map(topic => <MenuItem key={topic.key} value={topic.key}>{topic.name}</MenuItem>)}
      <MenuItem value={addTopicValue} sx={{ color: '#0f6b5b', fontWeight: 600 }}>
        + Добавить тему
      </MenuItem>
    </TextField>
    <Dialog open={open} onClose={() => { if (!saving) setOpen(false) }} fullWidth maxWidth="xs">
      <DialogTitle>Добавить тему</DialogTitle>
      <DialogContent>
        <TextField autoFocus fullWidth margin="dense" label="Название темы" value={name}
          onChange={event => setName(event.target.value)} inputProps={{ maxLength: 80 }} disabled={saving} />
        {error && <Typography role="alert" color="error">{error}</Typography>}
      </DialogContent>
      <DialogActions>
        <Button disabled={saving} onClick={() => setOpen(false)}>Отменить</Button>
        <Button variant="contained" disabled={saving || !name.trim() || !accessToken} onClick={addTopic}>
          {saving ? 'Добавляем…' : 'Добавить'}
        </Button>
      </DialogActions>
    </Dialog>
  </>
}
