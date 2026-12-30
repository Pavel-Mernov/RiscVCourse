import { Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField, Typography } from '@mui/material'
import { useEffect, useState } from 'react'
import { courseAccessLabel, saleDeadline, type CourseAccess } from '../courseAccess'

type Sales = CourseAccess & { configured: boolean; active: boolean; amount: string | null; currency: string; paid_access: boolean }
type Period = 'months' | 'until' | 'range' | 'days' | ''

const moscowDate = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Moscow' }).format(new Date())

export default function CourseSalesControl({ courseId, token }: { courseId: string; token: string }) {
  const [sales, setSales] = useState<Sales>()
  const [dialog, setDialog] = useState(false)
  const [amount, setAmount] = useState('')
  const [period, setPeriod] = useState<Period>('months')
  const [count, setCount] = useState('')
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [cutoff, setCutoff] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const url = `/api/agent/course-sales/${encodeURIComponent(courseId)}`

  useEffect(() => {
    const controller = new AbortController()
    setSales(undefined)
    setDialog(false)
    setError('')
    fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: controller.signal })
      .then(async response => {
        const body = await response.json()
        if (!response.ok) throw new Error(body.detail || 'Не удалось проверить продажи.')
        if (!controller.signal.aborted) setSales(body)
      })
      .catch(cause => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Не удалось проверить продажи.') })
    return () => controller.abort()
  }, [token, url])

  if (!sales) return error ? <span role="alert">{error}</span> : null
  if (!sales.paid_access) return null

  function edit(current: Sales) {
    setAmount(current.amount && Number(current.amount) > 0 ? current.amount : '')
    const days = current.configured && (current.duration_hours
      ? current.duration_hours % 24 === 0 && current.duration_hours / 24
      : current.days)
    setPeriod(current.access_from ? 'range' : current.access_until ? 'until' : days ? 'days'
      : current.access_months || !current.configured || !Number(current.amount) ? 'months' : '')
    setCount(String(current.access_months || days || 1))
    setStart(current.access_from ?? '')
    setEnd(current.access_until ?? '')
    setCutoff(current.sale_until ?? '')
    setError('')
    setDialog(true)
  }

  const fixed = period === 'range' || period === 'until'
  const months = period === 'months'
  const today = moscowDate()
  const price = amount.replace(',', '.')
  const max = months ? 120 : 3650
  const validPrice = /^\d{1,8}(?:\.\d{1,2})?$/.test(price) && Number(price) > 0
  const validCount = /^\d+$/.test(count) && Number(count) >= 1 && Number(count) <= max
  const invalidEnd = fixed && end && (end < today || (period === 'range' && start > end))
  const invalidCutoff = cutoff && (cutoff < today || (fixed && end && cutoff > end))
  const valid = period && validPrice && !invalidCutoff && (fixed
    ? end && !invalidEnd && (period !== 'range' || start)
    : validCount)

  async function update(active: boolean) {
    setBusy(true)
    setError('')
    try {
      const access = fixed
        ? { access_until: end, access_from: period === 'range' ? start : undefined }
        : months ? { access_months: Number(count) } : { days: Number(count) }
      const response = await fetch(url, {
        method: 'PUT', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(active ? { active, amount: price, ...access, sale_until: cutoff || undefined } : { active }),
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
    <Stack direction="row" gap={1} flexWrap="wrap">
      <Button variant="contained" disabled={busy} onClick={() => edit(sales)}>
        {sales.active ? 'Изменить условия' : 'Открыть продажи'}
      </Button>
      {sales.active && <Button variant="outlined" color="warning" disabled={busy}
        onClick={() => void update(false)}>Закрыть продажи</Button>}
    </Stack>
    {sales.active && <span className="muted">
      Продажи открыты · {sales.amount} ₽ · {courseAccessLabel(sales)}
      {sales.sale_until && <><br />{saleDeadline(sales)}</>}
    </span>}
    {!dialog && error && <span role="alert">{error}</span>}
    <Dialog open={dialog} onClose={() => !busy && setDialog(false)} aria-labelledby="open-sales-title" fullWidth maxWidth="xs">
      <DialogTitle id="open-sales-title">{sales.active ? 'Условия продажи курса' : 'Открыть продажи курса'}</DialogTitle>
      <DialogContent className="author-form-tall-inputs"><Stack spacing={2} sx={{ pt: 1 }}>
        <TextField label="Цена, ₽" value={amount} onChange={event => setAmount(event.target.value)}
          error={!!amount && !validPrice} inputProps={{ inputMode: 'decimal' }} />
        <TextField select label="Срок доступа" value={period} onChange={event => {
          const next = event.target.value as Period
          setPeriod(next)
          if (next === 'days' || next === 'months') setCount(next === 'days' ? '30' : '1')
        }}>
          <MenuItem value="months">Количество месяцев</MenuItem>
          <MenuItem value="until">До определённой даты</MenuItem>
          <MenuItem value="range">Период с датой начала и окончания</MenuItem>
          <MenuItem value="days">Количество дней</MenuItem>
        </TextField>
        {!period ? <Typography variant="body2">Текущие условия задаёт оператор. Выберите новый срок доступа.</Typography>
          : fixed ? <>
          {period === 'range' && <TextField label="Начало доступа" type="date" value={start}
            slotProps={{ inputLabel: { shrink: true } }} onChange={event => setStart(event.target.value)} />}
          <TextField label="Последний день доступа" type="date" value={end} error={!!invalidEnd}
            slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: period === 'range' && start > today ? start : today } }}
            onChange={event => setEnd(event.target.value)}
            helperText={invalidEnd ? 'Укажите дату не раньше сегодняшней и начала доступа.' :
              period === 'range' ? 'Купить можно заранее. Занятия откроются с даты начала, но только после оплаты.' :
                'Доступ откроется сразу после оплаты.'} />
        </> : <TextField label={months ? 'Срок доступа, месяцев' : 'Срок доступа, дней'} value={count}
          error={!!count && !validCount} onChange={event => setCount(event.target.value)}
          inputProps={{ inputMode: 'numeric' }}
          helperText={!validCount ? `Введите целое число от 1 до ${max}.` :
            months ? 'Календарные месяцы с момента оплаты.' : 'Срок отсчитывается с момента оплаты.'} />}
        <TextField label="Принимать покупки по" type="date" value={cutoff} error={!!invalidCutoff}
          slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: today, max: fixed ? end : undefined } }}
          onChange={event => setCutoff(event.target.value)}
          helperText={invalidCutoff ? 'Проверьте дату. Продажи не могут закончиться позже доступа.' :
            fixed ? 'Если оставить пустым, продажи завершатся вместе с доступом.' : 'Необязательно. Без даты продажи открыты до ручного закрытия.'} />
        <Typography variant="body2" color="text.secondary">
          Все даты включительно, по московскому времени. Условия уже оплаченных подписок сохранятся.
        </Typography>
        {error && <span role="alert">{error}</span>}
      </Stack></DialogContent>
      <DialogActions>
        <Button disabled={busy} onClick={() => { setDialog(false); setError('') }}>Отмена</Button>
        <Button variant="contained" disabled={busy || !valid} onClick={() => void update(true)}>
          {sales.active ? 'Сохранить' : 'Открыть продажи'}
        </Button>
      </DialogActions>
    </Dialog>
  </Stack>
}
