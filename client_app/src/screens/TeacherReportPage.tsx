import { Button, Stack, TextField, Typography } from "@mui/material";
import StudentLink from "../components/titleLink"
import { useAuth } from "../context/AuthContext";
import { Navigate } from "../navigation"
import { useServerConnection } from "../context/ServerConnectionContext";
import { useEffect, useState } from "react";

type Student = {
    email : string
    firstName : string
    lastName : string
}

export default function TeacherReportPage() {
    const { isTokenValid, isUserValidTeacher } = useAuth()

    const [students, setStudents] = useState<Student[] | undefined>(undefined)
    const [error, setError] = useState('')

    const { authApiUrl } = useServerConnection()

    const { accessToken } = useAuth()

    useEffect(() => {
        if ( !accessToken || !isUserValidTeacher() || !isTokenValid()) {
            return
        }

        const fetchStudents = async () => {
            try {
                const url = `${authApiUrl}/students`

                const studentsList = await fetch(url, {
                    method : 'GET',
                    headers : {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${accessToken}`
                    }
                })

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
    }, [accessToken, authApiUrl])

    async function addStudent(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (!accessToken) return
        const formElement = event.currentTarget
        const form = new FormData(formElement)
        setError('')
        const response = await fetch(`${authApiUrl}/students`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${accessToken}` },
            body: JSON.stringify(Object.fromEntries(form)),
        })
        const result = await response.json().catch(() => ({}))
        if (!response.ok) { setError(result.error || 'Не удалось добавить студента'); return }
        setStudents(current => [...(current ?? []), result])
        formElement.reset()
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
                <Button type="submit" variant="contained">Добавить</Button>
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
