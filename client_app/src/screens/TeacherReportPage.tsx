import { Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, TextField, Typography } from "@mui/material";
import StudentLink from "../components/titleLink"
import { useAuth } from "../context/AuthContext";
import { Navigate } from "../navigation"
import { useServerConnection } from "../context/ServerConnectionContext";
import { useCallback, useEffect, useRef, useState } from "react";

type Student = {
    email : string
    firstName : string
    lastName : string
    added_by?: string
}

export default function TeacherReportPage() {
    const { isTokenValid, isUserValidTeacher, accessToken, setAccessToken, getLogin } = useAuth()

    const [students, setStudents] = useState<Student[] | undefined>(undefined)
    const [error, setError] = useState('')
    const [saving, setSaving] = useState(false)
    const [addOpen, setAddOpen] = useState(false)
    const [listError, setListError] = useState(false)
    const [notice, setNotice] = useState('')

    const { authApiUrl } = useServerConnection()

    const refreshInFlight = useRef<Promise<string | undefined> | null>(null)
    const requestStudents = useCallback(async (init: RequestInit = {}) => {
        const url = `${authApiUrl}/students`
        const send = (token: string) => {
            const headers = new Headers(init.headers)
            headers.set('Authorization', `Bearer ${token}`)
            return fetch(url, { ...init, headers })
        }
        if (!accessToken) return new Response(null, { status: 401 })

        const response = await send(accessToken)
        if (response.status !== 401) return response

        refreshInFlight.current ??= (async () => {
            const refresh = await fetch(`${authApiUrl}/refresh`, {
                method: 'POST',
                credentials: 'include',
                signal: AbortSignal.timeout(8000),
            })
            if (!refresh.ok) return undefined
            const result = await refresh.json()
            if (typeof result.accessToken !== 'string' || !result.accessToken) return undefined
            setAccessToken(result.accessToken)
            return result.accessToken as string
        })().finally(() => { refreshInFlight.current = null })

        const token = await refreshInFlight.current
        return token ? send(token) : response
    }, [accessToken, authApiUrl, setAccessToken])

    useEffect(() => {
        if ( !accessToken || !isUserValidTeacher() || !isTokenValid()) {
            return
        }

        let active = true
        const fetchStudents = async () => {
            try {
                const studentsList = await requestStudents()
                if (!studentsList.ok) throw new Error('Error from server')

                const studentsData: Student[] = await studentsList.json()

                if (!Array.isArray(studentsData)) {
                    throw new Error('Error from server')
                }

                if (active) {
                    setStudents(studentsData)
                    setListError(false)
                }
            }
            catch {
                if (active) setListError(true)
            }
        }

        fetchStudents()
        return () => { active = false }
    }, [requestStudents])

    async function addStudent(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (saving) return
        const formElement = event.currentTarget
        const form = new FormData(formElement)
        setError('')
        setNotice('')
        setSaving(true)
        try {
            const response = await requestStudents({
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(Object.fromEntries(form)),
            })
            const result = await response.json().catch(() => ({}))
            if (!response.ok) {
                setError(response.status === 401
                    ? 'Сессию не удалось подтвердить. Войдите в аккаунт преподавателя заново.'
                    : result.error || 'Не удалось добавить студента')
                return
            }
            setStudents(current => [...(current ?? []).filter(student => student.email !== result.email), result])
            setAddOpen(false)
            setNotice('Студент добавлен. Для первого входа ему нужно открыть приглашение из письма и задать постоянный пароль.')
        } catch {
            setError('Не удалось получить ответ сервера. Проверьте список студентов перед повторной отправкой.')
        } finally {
            setSaving(false)
        }
    }

    if (!isTokenValid()) {
        return <Navigate to='/login' />
    }

    if (!isUserValidTeacher()) {
        return (
            <Stack className="frame content" spacing={3}>


                <Typography 
                    variant="h1" 
                    alignSelf='center'
                    fontSize='clamp(1.75rem, 4vw, 2.5rem)' 
                    fontWeight='bold'
                >
                    403 Доступ запрещён
                </Typography>
            </Stack>
        );        
    }

    

    const teacherEmail = getLogin()?.trim().toLowerCase()
    const isMine = (student: Student) => Boolean(teacherEmail && student.added_by?.trim().toLowerCase() === teacherEmail)
    const groups = [
        { title: 'Мои студенты', students: students?.filter(isMine) },
        { title: 'Остальные студенты', students: students?.filter(student => !isMine(student)) },
    ]

    return (
        <Stack className="frame content" spacing={3}>
            <div>
                <h1 className="teacher-students-heading">Студенты</h1>
                <button type="button" className="teacher-add-student" onClick={() => {
                    setError('')
                    setAddOpen(true)
                }}>Добавить студента</button>
            </div>

            {listError && <p role="alert">Не удалось загрузить список студентов.</p>}
            {notice && <p role="status">{notice}</p>}
            {!students && !listError && <p role="status">Загружаем студентов…</p>}
            {groups.map(group => (
                <section className="surface author-form" key={group.title}>
                    <Stack spacing={2}>
                        <h2>{group.title}</h2>
                        {group.students?.length === 0 && <p>В этом списке пока нет студентов.</p>}
                        {group.students?.map(({ email, lastName, firstName }) => (
                            <StudentLink
                                key={email}
                                title={[lastName, firstName].filter(Boolean).join(' ') || email}
                                link={`/report?userId=${encodeURIComponent(email)}`}
                            />
                        ))}
                    </Stack>
                </section>
            ))}

            <Dialog open={addOpen} onClose={saving ? undefined : () => setAddOpen(false)}
                aria-labelledby="add-student-title" fullWidth maxWidth="sm">
                <form onSubmit={addStudent}>
                    <DialogTitle id="add-student-title">Добавить студента</DialogTitle>
                    <DialogContent>
                        <Stack spacing={2} sx={{ pt: 1 }}>
                            <Typography>На email студента придёт приглашение для установки постоянного пароля.</Typography>
                            <TextField name="firstName" label="Имя" autoFocus required />
                            <TextField name="lastName" label="Фамилия" required />
                            <TextField name="email" label="Email" type="email" required />
                            <TextField name="password" label="Временный пароль (минимум 8 символов)"
                                type="password" autoComplete="new-password" inputProps={{ minLength: 8 }} required />
                            {error && <p role="alert">{error}</p>}
                        </Stack>
                    </DialogContent>
                    <DialogActions>
                        <Button type="button" disabled={saving} onClick={() => setAddOpen(false)}>Отменить</Button>
                        <Button type="submit" variant="contained" disabled={saving}>
                            <span style={{ fontWeight: 600 }}>{saving ? 'Добавляем…' : 'Добавить'}</span>
                        </Button>
                    </DialogActions>
                </form>
            </Dialog>
        </Stack>
    )
}
