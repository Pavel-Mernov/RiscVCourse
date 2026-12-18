import { Stack, Typography } from "@mui/material";
import { useAuth } from "../context/AuthContext";
import { redirect, useSearchParams } from "next/navigation"
import { Navigate } from "../navigation"
import { useEffect, useState } from "react";
import { useServerConnection } from "../context/ServerConnectionContext";
import ReportTable from "../components/ReportTable";
import type { Contest } from "../types/types";

export interface TaskDict {
    [contestId : string] : {
        title : string
        tasks : {
            [taskId : string] : { points: number | undefined, name : string }
        }
    }
}

interface ReportUser {
    email: string
    firstName?: string
    lastName?: string
}

export default function ReportPage() {
  
    const { getLogin, isUserValidTeacher, isTokenValid, accessToken } = useAuth()
    const { contestApiUrl, submissionApiUrl, authApiUrl } = useServerConnection()


    const [pointsForAllTasks, setPointsForAllTasks] = useState<TaskDict | undefined | 'user not found'>(undefined)
    const [reportUser, setReportUser] = useState<ReportUser | undefined>(undefined)

    const params = useSearchParams()

    const userIdParam = params.get("userId")
    const personalView = params.get("view") === "personal"

    useEffect(() => {

        if (!getLogin() || !isTokenValid() || (isUserValidTeacher() && !userIdParam && !personalView)) {
            return
        }

        const login = (isUserValidTeacher() && userIdParam) ? userIdParam : getLogin()!


        const checkUserExists = async () => {
            const url = `${authApiUrl}/users/${encodeURIComponent(login)}`

            const user = await fetch(url, {
                method : 'GET',
                    headers : {
                    'Content-Type': 'application/json',
                    'Authorization' : `Bearer ${accessToken}`
                }
                })
                .then(resp => resp.json())

            return user
        }

        const fetchContests = async () => {
            const url = `${contestApiUrl}/contests`

            const contestList = await fetch(url, {
                method : 'GET',
                headers : {
                    'Content-Type': 'application/json'
                        
                }
            })
            .then(resp => resp.json())
            .then(resp => resp as any[])
            .then(resp => resp.map((c : any) => c as Contest))
            .then(resp => resp.filter(({ is_active }) => isUserValidTeacher() || is_active))
            .then(c => c.map(({ id, title }) => ({ id, title })))
            

            return contestList            
        }

        const fetchTaskNames = async (contestId : string) => {
            const url = `${contestApiUrl}/contests/${contestId}/tasks`

            const taskList = await fetch(url, {
                    method : 'GET',
                    headers : {
                        'Content-Type': 'application/json',
                        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
                    }
                })
                .then(resp => resp.json())
                .then(resp => resp as any[])
                .then(resp => resp.map(({ id, name }) => { return { id, name } }))

            return taskList
        }

        const fetchPointsForTask = async (taskId : string) => {
            const url = `${submissionApiUrl}/points?userId=${login}&taskId=${taskId}`

            const points = await fetch(url, {
                method : 'GET',
                headers : {
                    'Content-Type': 'application/json'
                },
                })
                .then(resp => resp.json())
                .then(resp => resp.points as number | undefined)

            return points
        }

        const fetchPoints = async () => {

            const foundUser = await checkUserExists()
            .then(user => {
                if (!user || !user.email || 'error' in user) {
                    setPointsForAllTasks('user not found')
                    return false
                }
                setReportUser(user as ReportUser)
                return true
            })

            if (!foundUser) {
                return
            }
            
            const contestList = await fetchContests()

            const pointsDict : TaskDict = {}

            for (const { id : contestId, title } of contestList) {

                const taskList = await fetchTaskNames(contestId)

                pointsDict[contestId] = { title, tasks: {} }
                for (const { id, name } of taskList) {

                    const points = await fetchPointsForTask(id)

                    pointsDict[contestId].tasks[id] = { points, name }
                }
            }

            setPointsForAllTasks(pointsDict)
        }

        fetchPoints()
    }, [])

    if (!isTokenValid()) {
    
        return <Navigate to="/login" />
    }

    if (isUserValidTeacher() && !userIdParam && !personalView) {
        redirect("https://students.riscvcourse.ru")
    }

    return (
        <Stack
            className="frame content" spacing={3}
        >


            <Stack 
                spacing={3}
                alignItems='center'
            >
                { pointsForAllTasks == 'user not found' &&
                    <Typography 
                        variant='h1' 
                        fontSize='clamp(1.75rem, 4vw, 3rem)' 
                        fontWeight='bold'
                        >
                        Пользователь не найден
                    </Typography>
                }
                { pointsForAllTasks !== 'user not found' &&
                    <Typography 
                        variant='h1' 
                        fontSize='clamp(1.75rem, 4vw, 3rem)' 
                        fontWeight='bold'
                        >
                        Отчёт об успеваемости пользователя
                    </Typography>
                }
                { reportUser && pointsForAllTasks !== 'user not found' &&
                    <Stack spacing={0.75} alignItems='center' sx={{ width: '100%', mb: 2 }}>
                        <Typography
                            fontSize='clamp(1rem, 2vw, 1.3rem)'
                            fontWeight='bold'
                        >
                            Пользователь
                        </Typography>
                        <Typography
                            fontSize='clamp(1.15rem, 2.5vw, 1.65rem)'
                            fontWeight={600}
                            color='primary.main'
                            textAlign='center'
                        >
                            {[reportUser.lastName, reportUser.firstName].filter(Boolean).join(' ') || reportUser.email}
                            {(reportUser.firstName || reportUser.lastName) && <Typography component='span' variant='inherit' fontWeight={500} color='text.secondary'>
                                {' '}({reportUser.email})
                            </Typography>}
                        </Typography>
                    </Stack>
                }
                { pointsForAllTasks === 'user not found' && userIdParam &&
                    <Typography 
                        variant='h1' 
                        fontSize='clamp(1.75rem, 4vw, 3rem)' 
                        fontWeight='bold'
                        >
                        Пользователь {userIdParam} не найден
                    </Typography>
                }
                {
                    (pointsForAllTasks && pointsForAllTasks !== 'user not found') && <ReportTable pointsForAllTasks={pointsForAllTasks} />
                }
            </Stack>
        </Stack>
    );
}
