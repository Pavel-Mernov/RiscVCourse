import { Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, TextField } from '@mui/material'
import { useEffect, useState } from 'react'

type Sales = { configured: boolean; active: boolean; amount: string | null; currency: string; days: number; paid_access: boolean }

export default function CourseSalesControl({ courseId, token }: { courseId: string; token: string }) {
  const [sales, setSales] = useState<Sales>()
  const [dialog, setDialog] = useState(false)
  const [amount, setAmount] = useState('')
  const [days, setDays] = useState('30')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const url = `/api/agent/course-sales/${encodeURIComponent(courseId)}`

  useEffect(() => {
    const controller = new AbortController()
    fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: controller.signal })
      .then(async response => {
        const body = await response.json()
        if (!response.ok) throw new Error(body.detail || 'Не удалось проверить продажи.')
        setSales(body)
        setAmount(body.amount && Number(body.amount) > 0 ? body.amount : '')
        setDays(String(body.days || 30))
      })
      .catch(cause => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Не удалось проверить продажи.') })
    return () => controller.abort()
  }, [token, url])

  if (!sales) return error ? <span role="alert">{error}</span> : null
  if (!sales.paid_access) return null

  async function update(active: boolean) {
    setBusy(true)
    setError('')
    try {
      const response = await fetch(url, {
        method: 'PUT', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(active ? { active, amount: amount.replace(',', '.'), days: Number(days) } : { active }),
      })
      const body = await response.json()
      if (!response.ok) throw new Error(body.detail || 'Не удалось изменить состояние продаж.')
      setSales(body)
      setDialog(false)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось изменить состояние продаж.')
    } finally {
      setBusy(false)
    }
  }

  return <Stack spacing={1} alignItems="flex-start" className="course-sales-control">
    {sales?.active
      ? <Button variant="outlined" color="warning" disabled={busy} onClick={() => void update(false)}>Закрыть продажи</Button>
      : <Button variant="contained" disabled={busy || !sales} onClick={() => setDialog(true)}>Открыть продажи</Button>}
    {sales?.active && <span className="muted">Продажи открыты: {sales.amount} ₽, доступ на {sales.days} дн.</span>}
    {error && <span role="alert">{error}</span>}
    <Dialog open={dialog} onClose={() => !busy && setDialog(false)} aria-labelledby="open-sales-title">
      <DialogTitle id="open-sales-title">Открыть продажи курса</DialogTitle>
      <DialogContent className="author-form-tall-inputs"><Stack spacing={2} sx={{ pt: 1, minWidth: { sm: 360 } }}>
        <TextField label="Цена, ₽" value={amount} onChange={event => setAmount(event.target.value)}
          inputProps={{ inputMode: 'decimal' }} />
        <TextField label="Срок доступа, дней" value={days} onChange={event => setDays(event.target.value)}
          inputProps={{ inputMode: 'numeric' }} />
      </Stack></DialogContent>
      <DialogActions>
        <Button disabled={busy} onClick={() => setDialog(false)}>Отмена</Button>
        <Button variant="contained" disabled={busy || !/^\d+(?:[.,]\d{1,2})?$/.test(amount) || Number(days) < 1}
          onClick={() => void update(true)}>Открыть продажи</Button>
      </DialogActions>
    </Dialog>
  </Stack>
}
