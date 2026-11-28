import { Stack, Typography } from "@mui/material";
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

    const { serverIp, mockAuth } = useServerConnection()

    const { accessToken } = useAuth()

    useEffect(() => {
        if ( !accessToken || !isUserValidTeacher() || !isTokenValid()) {
            return
        }

        const fetchStudents = async () => {
            try {
                const url = `https://${serverIp}/${mockAuth}/api/students`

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
    }, [])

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
