import { Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, Stack, TextField } from '@mui/material'
import { useEffect, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { useServerConnection } from '../context/ServerConnectionContext'

type List = 'canRead' | 'canWrite'
export type ContestMemberLists = Record<List, string[]>
type Props = { token: string } & (
  { id: string; draft?: never; onChange?: never } |
  { id?: never; draft: ContestMemberLists; onChange: (list: List, emails: string[]) => void }
)
type Account = { email: string; firstName?: string; lastName?: string }
const labels = { canRead: 'Добавить участников', canWrite: 'Добавить редакторов' }
const fullName = (account: Account) => [account.lastName, account.firstName].filter(Boolean).join(' ')

export default function ContestMembers(props: Props) {
  const [list, setList] = useState<List | null>(null)
  return <>
    <div className="actions">
      <button className="contest-members-button" type="button" onClick={() => setList('canRead')}>{labels.canRead}{props.draft && ` (${props.draft.canRead.length})`}</button>
      <button className="contest-members-button" type="button" onClick={() => setList('canWrite')}>{labels.canWrite}{props.draft && ` (${props.draft.canWrite.length})`}</button>
    </div>
    {list && <MembersDialog key={list} {...props} list={list} close={() => setList(null)} />}
  </>
}

function MembersDialog({ id, token, draft, onChange, list, close }: Props & { list: List; close: () => void }) {
  const { authApiUrl, contestApiUrl } = useServerConnection()
  const { getLogin } = useAuth()
  const currentEmail = getLogin()?.trim().toLowerCase()
  const [data, setData] = useState<{ accounts: Account[]; owner?: string }>()
  const [selected, setSelected] = useState<string[]>([])
  const [filter, setFilter] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const contestUrl = id ? `${contestApiUrl}/contests/${encodeURIComponent(id)}` : undefined

  useEffect(() => {
    const controller = new AbortController()
    const options = { headers: { Authorization: `Bearer ${token}` }, signal: controller.signal }
    async function load() {
      let members = draft
      if (contestUrl) {
        const membersResponse = await fetch(`${contestUrl}/members`, options)
        if (membersResponse.status === 403) throw new Error('Недостаточно прав для управления списками курса.')
        if (!membersResponse.ok) throw new Error('Не удалось загрузить списки курса.')
        members = await membersResponse.json() as ContestMemberLists
      }
      const accountsResponse = await fetch(`${authApiUrl}/accounts${list === 'canWrite' ? '?role=teacher' : ''}`, options)
      if (!accountsResponse.ok) throw new Error('Не удалось загрузить список аккаунтов.')
      const accounts = (await accountsResponse.json() as Account[]).map(account => ({
        ...account, email: account.email.trim().toLowerCase(),
      }))
      if (controller.signal.aborted) return
      const active = (members?.[list] ?? []).map(email => email.trim().toLowerCase())
      const known = new Set(accounts.map(account => account.email))
      const entries = [...accounts, ...active.filter(email => !known.has(email)).map(email => ({ email }))]
      entries.sort((a, b) => (fullName(a) || a.email).localeCompare(fullName(b) || b.email, 'ru'))
      setSelected(active)
      setData({ accounts: entries, owner: contestUrl && list === 'canWrite' ? active[0] : undefined })
    }
    void load().catch(cause => {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Не удалось загрузить данные.')
    })
    return () => controller.abort()
  }, [authApiUrl, contestUrl, draft, list, token])

  async function save() {
    if (onChange) {
      onChange(list, selected)
      close()
      return
    }
    if (!contestUrl) return
    setSaving(true)
    setError('')
    try {
      const response = await fetch(contestUrl, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ [list]: selected }),
      })
      if (!response.ok) {
        const result = await response.json().catch(() => ({}))
        throw new Error(result.error || 'Не удалось сохранить список.')
      }
      close()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось сохранить список.')
    } finally {
      setSaving(false)
    }
  }

  const words = filter.toLowerCase().trim().split(/\s+/)
  const visible = data?.accounts.filter(account => {
    if (account.email.trim().toLowerCase() === currentEmail) return false
    const search = `${fullName(account)} ${account.email}`.toLowerCase()
    return words.every(word => search.includes(word))
  })
  return <Dialog open onClose={saving ? undefined : close} fullWidth maxWidth="xs" aria-labelledby="contest-members-title">
    <DialogTitle id="contest-members-title">{labels[list]}</DialogTitle>
    <DialogContent className="author-form-tall-inputs">
      <TextField autoFocus fullWidth margin="dense" label="ФИО или email"
        value={filter} onChange={event => setFilter(event.target.value)} />
      {error && <p role="alert">{error}</p>}
      {!data && !error && <p role="status">Загружаем аккаунты…</p>}
      {visible?.length === 0 && <p>Аккаунты не найдены.</p>}
      <Stack>
        {visible?.map(account => <FormControlLabel key={account.email}
          label={<span>{fullName(account) || account.email}{fullName(account) && <><br /><small>{account.email}</small></>}
            {account.email === data?.owner && <small> · Автор</small>}</span>}
          control={<Checkbox checked={selected.includes(account.email)} disabled={saving || account.email === data?.owner}
            onChange={(_, checked) => setSelected(current => checked
              ? [...current, account.email] : current.filter(email => email !== account.email))} />} />)}
      </Stack>
    </DialogContent>
    <DialogActions>
      <Button onClick={close} disabled={saving}>Отмена</Button>
      <Button variant="contained" onClick={() => void save()} disabled={!data || saving}>{saving ? 'Сохраняем…' : 'Сохранить'}</Button>
    </DialogActions>
  </Dialog>
}
