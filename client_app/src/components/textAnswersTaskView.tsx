import { Stack, Typography, Button, TextField } from "@mui/material"
import { green, red } from "@mui/material/colors"
import { useEffect, useState } from "react"
import { useAuth } from "../context/AuthContext"
import CorrectIcon from "@mui/icons-material/Done"
import { Alert } from "@mui/material"
import WrongIcon from "@mui/icons-material/Cancel"
import type { Submission } from "./codeTaskView"
import SubmissionsTable from "./submissionsTable"
import { redirectToLogin } from "../loginUrl"
import { useServerConnection } from "../context/ServerConnectionContext"
import { useLocalStorage } from "../localStorage/useLocalStorage"
import type { TextAnswer } from "../types/types"

function Correct() {
    return (
        <Stack
            direction='row'
            spacing='5px'
            padding='5px'
            alignContent='center'
            sx={{
                borderRadius : '5px',
                background : green[200]
            }}
        >
            <CorrectIcon sx={{ color : green[800] }} />

            <Typography
                variant='body2'
                fontSize='15px'
                fontWeight='bold'
                sx={{ color : green[900] }}
            >
                Правильно
            </Typography>
        </Stack>
    )
}

function Wrong() {
    return (
        <Stack
            direction='row'
            spacing='5px'
            padding='5px'
            alignContent='center'
            sx={{
                borderRadius : '5px',
                background : red[200],

            }}
        >
            <WrongIcon sx={{ color : red[800] }} />

            <Typography
                variant='body2'
                fontSize='15px'
                fontWeight='bold'
                sx={{ color : red[900] }}
            >
                Неправильно
            </Typography>
        </Stack>
    )
}

interface Props {
    taskId : string
    taskName : string
    deadline ?: string
    taskData : Pick<TextAnswer, 'attempts' | 'points'>
}

export default ({ taskId, taskName, 'taskData' : { attempts, points } } : Props) => {

    const [answer, setAnswer] = useLocalStorage(`tasks:${taskId}:textAnswer`, '')

    const [answerVerdict, setAnswerVerdict] = useState<'OK' | 'WA' | null>(null)

    const { isTokenValid, isUserValidTeacher, getLogin } = useAuth()

    const [submissions, setSubmissions] = useState<Submission[]>([])

    const [emptyCodeError, setEmptyCodeError] = useState(false)

    const { submissionApiUrl, checkApiUrl } = useServerConnection()

    useEffect(() => { 

        if (!getLogin() || !isTokenValid()) {
            return
        }

        const fetchSubmissions = async () => {

            const submissionUrl1 = `${submissionApiUrl}/submissions?userId=${getLogin()}&taskId=${taskId}`
            const submissionMethod1 = 'GET'        

            const text = await fetch(submissionUrl1, {
                method : submissionMethod1,
                headers: {
                    'Content-Type': 'application/json',
                },
            })
            .then(resp => resp.text())

            const submissionsData = JSON.parse(text) as Submission[]

            const sortedSubmissions = submissionsData.sort((a, b) => ( +(new Date(b.timestamp)) - +new Date(a.timestamp) ))


            setSubmissions(sortedSubmissions)
        }

        fetchSubmissions()
    }, [])


    const [submissionError, setSubmissionError] = useState(false)

    const sendAnswer = async () => {
        setSubmissionError(false)

        if (!answer || !answer.trim()) {
            setEmptyCodeError(true)
            return
        }


        if (!isTokenValid()) return

        const login = getLogin()

        if (!login) return


        if (answer.trim() === '') return

            const submissionUrl1 = `${checkApiUrl}/check?taskId=${encodeURIComponent(taskId)}&studentId=${encodeURIComponent(login)}`
            const submissionMethod1 = 'POST'

            const submissionBody1 = { answer: answer.trim() }

            try {
            setAnswerVerdict(null)
            const response = await fetch(submissionUrl1, {
                method : submissionMethod1,
                headers: {
                    'Content-Type': 'application/json',
                },
                body : JSON.stringify(submissionBody1)
            })
            if (response.status === 401) {
                redirectToLogin()
                return
            }
            if (!response.ok) throw new Error(`Check returned HTTP ${response.status}`)

            const data = await response.json()
            if (data.verdict !== 'OK' && data.verdict !== 'WA') throw new Error('Invalid check verdict')

            if (!('error' in data)) {
                setAnswerVerdict(data.verdict === 'OK' || data.verdict === 'WA' ? data.verdict : null)
                setSubmissions([data as Submission, ...submissions])
                
            }
            }
            catch (err : any) {
                console.error(err)
                setSubmissionError(true)
            }
    }

    const isSendButtonDisabled = () => !isUserValidTeacher() && !!attempts && submissions.length >= attempts

    return (
        <Stack
            spacing='80px'
        >
            <Stack 
                spacing='20px'
            >
                <Typography
                    variant="h4"
                    fontSize='28px'
                    fontWeight='bold'
                >
                    Введите текстовый ответ:
                </Typography>

                
            <Stack spacing='10px' >

                <TextField
                    fullWidth
                    multiline
                    label="Введите ответ"
                    error={ emptyCodeError }
                    helperText={ emptyCodeError ? 'Ответ не может быть пустым' : '' }
                    value={answer}
                    onChange={(e) => { 
                        setAnswer(e.target.value)
                        setAnswerVerdict(null)
                        setEmptyCodeError(false)
                    }}
                />
                {
                    answerVerdict === 'OK' && <Correct />
                }
                {
                    answerVerdict === 'WA' && <Wrong />
                }
            </Stack>
            </Stack>

            {submissionError && (
                <Alert severity="error">Ошибка сервиса проверки. Попробуйте ещё раз позже.</Alert>
            )}
            <Button
                variant='contained'
                className="task-submit-button"
                disabled={ isSendButtonDisabled() }
                onClick={sendAnswer}
            >
                Отправить ответ
            </Button>

            <Stack
                spacing='20px'
            >
                {   points && isTokenValid() &&
                    <Typography>
                        <Typography
                            component="span"
                            fontWeight={700}
                            fontSize="25px"
                        >
                            Баллы за задачу:
                        </Typography>

                        <Typography
                            component="span"
                            fontSize="24px"
                            sx={{ marginLeft: "6px" }}
                        >
                            { points }.
                        </Typography>
                    </Typography>
                }
                { !isUserValidTeacher() && attempts && isTokenValid() &&
                    <Typography>
                        <Typography
                            component="span"
                            fontWeight={700}
                            fontSize="25px"
                        >
                            Максимальное количество попыток:
                        </Typography>

                        <Typography
                            component="span"
                            fontSize="24px"
                            sx={{ marginLeft: "6px" }}
                        >
                            { attempts }.
                        </Typography>
                    </Typography>
                }
            </Stack>

            {
                isTokenValid() && submissions.length > 0 && <Stack spacing='20px'>

                <Typography
                    variant="h2"
                    fontSize='28px'
                    fontWeight='bold'
                >
                    Посылки:
                </Typography>

                    <SubmissionsTable taskName={taskName} submissions={submissions} showContent={isUserValidTeacher() || attempts !== 1} />
                </Stack>
                
            }

        </Stack>
    )
}
