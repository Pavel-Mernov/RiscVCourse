import { Button, Stack, TextField, Typography } from "@mui/material";
import StudentLink from "../components/titleLink"
import { useAuth } from "../context/AuthContext";
import { Navigate } from "../navigation"
import { useServerConnection } from "../context/ServerConnectionContext";
import { useCallback, useEffect, useRef, useState } from "react";

type Student = {
    email : string
    firstName : string
    lastName : string
}

export default function TeacherReportPage() {
    const { isTokenValid, isUserValidTeacher, accessToken, setAccessToken } = useAuth()

    const [students, setStudents] = useState<Student[] | undefined>(undefined)
    const [error, setError] = useState('')
    const [saving, setSaving] = useState(false)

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

        const fetchStudents = async () => {
            try {
                const studentsList = await requestStudents()
                if (!studentsList.ok) return

                const studentsData = await studentsList.json()
                    .then(data => data as any[])
                    .then( data => data.map(({ email, firstName, lastName } : Student) => { return { email, firstName, lastName } as Student }))

                

                if (!Array.isArray(studentsData)) {
                    throw new Error('Error from server')
                }

                setStudents(studentsData)
            }
            catch (error : any) {
                console.log(error)
            }
        }

        fetchStudents()
    }, [requestStudents])

    async function addStudent(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (saving) return
        const formElement = event.currentTarget
        const form = new FormData(formElement)
        setError('')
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
            formElement.reset()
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

    

    return (
        <Stack className="frame content" spacing={3}>


            <Typography
                variant="h1"
                alignSelf='center'
                fontSize='clamp(1.75rem, 4vw, 2.5rem)'
                fontWeight='bold'
            >
                Отчёты об успеваемости студентов
            </Typography>

            <Stack component="form" className="surface author-form" spacing={2} onSubmit={addStudent}>
                <Typography variant="h2">Добавить студента</Typography>
                <TextField name="firstName" label="Имя" required />
                <TextField name="lastName" label="Фамилия" required />
                <TextField name="email" label="Email" type="email" required />
                <TextField name="password" label="Временный пароль (минимум 8 символов)" type="password" inputProps={{ minLength: 8 }} required />
                {error && <p role="alert">{error}</p>}
                <Button type="submit" variant="contained" disabled={saving}>
                    <span style={{ fontWeight: 600 }}>{saving ? 'Добавляем…' : 'Добавить'}</span>
                </Button>
            </Stack>

            <Stack
                spacing='25px'
                width="100%"
                alignSelf='center'
                alignItems='center'
            >
                {
                    students && students.map(({ email, lastName, firstName }) => (
                        <StudentLink
                            key={email}
                            title={`${lastName} ${firstName}`}
                            link={`/report?userId=${email}`}
                        />
                    ))
                }
            </Stack>
        </Stack>
    );
}
