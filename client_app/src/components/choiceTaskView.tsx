import { Button, colors, FormControlLabel, Radio, RadioGroup, Stack, Typography } from "@mui/material"
import { useEffect, useState } from "react"
import CorrectIcon from "@mui/icons-material/Done"
import WrongIcon from "@mui/icons-material/Cancel"
import { green, red } from "@mui/material/colors"
import { useAuth } from "../context/AuthContext"
import SubmissionsTable from "./submissionsTable"
import type { Submission } from "./codeTaskView"
import { useServerConnection } from "../context/ServerConnectionContext"
import { useLocalStorage } from "../localStorage/useLocalStorage"
import type { ChoiceAnswers } from "../types/types"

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
    taskData : Pick<ChoiceAnswers, 'answers' | 'points'>
}

export default ({ taskId, taskName, 'taskData' : { answers, points } } : Props) => {

    const [selectedAnswer, setselectedAnswer] = useLocalStorage(`tasks:${taskId}:answer`, -1)

    const [answerVerdict, setAnswerVerdict] = useState<'OK' | 'WA' | null>(null)

    const [submissions, setSubmissions] = useState<Submission[]>([])

    const { isTokenValid, getLogin } = useAuth()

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

    const sendAnswer = async () => {


        if (!isTokenValid()) return

        const login = getLogin()

        if (!login) return

        if (selectedAnswer == -1) return

            const submissionUrl1 = `${checkApiUrl}/check?taskId=${encodeURIComponent(taskId)}&studentId=${encodeURIComponent(login)}`
            const submissionMethod1 = 'POST'

            const submissionBody1 = { answerNumber: selectedAnswer }

            try {
            const text = await fetch(submissionUrl1, {
                method : submissionMethod1,
                headers: {
                    'Content-Type': 'application/json',
                },
                body : JSON.stringify(submissionBody1)
            })
            .then(resp => resp.text())

            

            const data = JSON.parse(text)

            if (!('error' in data)) {
                setAnswerVerdict(data.verdict === 'OK' || data.verdict === 'WA' ? data.verdict : null)
                setSubmissions([data as Submission, ...submissions])
                
            }
            }
            catch (err : any) {
                console.error(err)
            }
        

    }

    const isSendButtonDisabled = () => submissions.length >= 1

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
                    Выберите один ответ:
                </Typography>

                <RadioGroup
                    value={selectedAnswer}
                    onChange={e => { 
                        setAnswerVerdict(null)
                        setselectedAnswer(parseInt(e.target.value))
                    }}

                >
                {
                    answers.map((ans, i) => {
                    return    (
                        <FormControlLabel
                            key={i}
                            value={i}
                            control={<Radio />}
                            label={<Stack spacing='10px' direction='row'>
                                    <Typography variant="body1" fontSize='24px'>{ ans }</Typography>
                                    {
                                        answerVerdict === 'OK' && i === selectedAnswer && <Correct />
                                    }
                                    {
                                        answerVerdict === 'WA' && i === selectedAnswer && <Wrong />
                                    }
                                </Stack>}
                        />
                        )
                    })
                }
                </RadioGroup>
            </Stack>

            <Button
                variant='contained'
                sx={{
                    padding : '10px',
                    background : colors.green[500],
                    fontWeight : 'bold',
                    fontSize : '25px',
                    border : 'solid',
                    borderWidth : '2px',
                    borderRadius : '15px',
                    borderColor : isSendButtonDisabled() ? colors.grey[600] : colors.green[800],
                    maxWidth : '30%',
                    
                }}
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

                    <SubmissionsTable taskName={taskName} submissions={submissions} />    
                </Stack>
                
            }

        </Stack>
    )
}
