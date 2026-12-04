import { useParams } from "next/navigation"
import { Navigate, useNavigate } from "../navigation"
import { useAuth } from "../context/AuthContext"
import { Button, InputLabel, MenuItem, Select, Stack, TextField, Typography } from "@mui/material"
import { useEffect, useState } from "react"
import ChoiceAnswersEditor from "../components/choiceAnswersEditor"
import MultichoiceEditor from "../components/multichoiceEditor"
import TextAnswersEditor from "../components/textAnswersEditor"
import CodeTaskEditor from "../components/codeTaskEditor"
import { useServerConnection } from "../context/ServerConnectionContext"
import { useLocalStorage } from "../localStorage/useLocalStorage"
import { defaultTaskAnswers, type AnswerType, type AnswerTypeNames, type ChoiceAnswers, type CodeData, type MultichoiceAnswers, type TaskAnswers, type TaskCreate, type Test, type TextAnswer } from "../types/types"

const answerTypeNames : AnswerTypeNames = {
    theory: "Теория",
    choice: "Выбор одного ответа",
    multichoice : 'Выбор нескольких ответов',
    text : 'Ввод текстового ответа',
    code : 'Задача на программирование'
}

export default function CreateTaskPage() {
    const { id } = useParams<{ id: string }>()
    return <CreateTaskForm key={id} contestId={id} />
}

export function CreateTaskForm({ contestId, inline }: {
    contestId: string
    inline?: { onCancel: () => void; onCreated: () => void }
}) {
    const { isTokenValid, isUserValidTeacher, accessToken } = useAuth()
    const navigate = useNavigate()
    const [contestFound, setContestFound] = useState<boolean | null>(null)
    const [isContestForAuthorizedOnly, setContestForAuthorizedOnly] = useState(false)

    const [number_in_contest, setNumberInContest, removeNumberInContest] 
        = useLocalStorage<number | undefined>('newTask:number_in_contest', undefined)

    const [name, setName, removeName] = useLocalStorage('newTask:name', '')
    const [nameError, setNameError] = useState(false)

    const [text, setText, removeText] = useLocalStorage('newTask:text', '')
    const [textError, setTextError] = useState(false)

    const [answer_type, setAnswerType, removeAnswerType] = useLocalStorage<AnswerType>('newTask:answer_type', 'theory')

    const [taskAnswers, setTaskAnswers, removeTaskAnswers] = useLocalStorage<TaskAnswers>('newTask:taskAnswers', defaultTaskAnswers)

    const [tests, setTests, removeTests] = useLocalStorage<Test[]>('newTask:tests', [])

    const { contestApiUrl } = useServerConnection()

    const setChoiceAnswers = (answer : ChoiceAnswers) => {
        
        const newAnswer : ChoiceAnswers = isContestForAuthorizedOnly ? 
            answer : { ...answer, points : undefined }

        const newTaskAnswers = { ...taskAnswers, choice : newAnswer } as TaskAnswers

        setTaskAnswers(newTaskAnswers)
    }

    const setMultichoiceAnswers = (answer : MultichoiceAnswers) => {

        const newAnswer : MultichoiceAnswers = isContestForAuthorizedOnly ? 
            answer : { ...answer, points : undefined }

        const newAnswers : TaskAnswers = { ...taskAnswers, multichoice : newAnswer }

        setTaskAnswers(newAnswers)
    }

    const setTextAnswers = (answer : TextAnswer) => {

        const newAnswer : TextAnswer = isContestForAuthorizedOnly ? 
            answer : { ...answer, points : undefined, attempts : undefined }

        const newAnswers : TaskAnswers = { ...taskAnswers, text : newAnswer }

        setTaskAnswers(newAnswers)
    }

    const setCodeData = (answer : CodeData) => {

        const newData : CodeData = isContestForAuthorizedOnly ? 
            answer : { ...answer, points : undefined, attempts : undefined }

        const newAnswers : TaskAnswers = { ...taskAnswers, code : newData }

        setTaskAnswers(newAnswers)
    }

    useEffect(() => { 
        const findContest = async () => {
            if (!contestId) {
                setContestFound(false)
                return
            }

            const url = `${contestApiUrl}/contests/${contestId}`
            const method = 'GET'

            const response = await fetch(url, {
            method,
            headers: {
                'Content-Type': 'application/json',
                ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
            },
            
            })
            .then(resp => resp.json())
            
            if ('error' in response) {
                setContestFound(false)
                setContestForAuthorizedOnly(false)
                return
            }
            else {
                setContestFound(true)

                if ('authorized_only' in response && response.authorized_only) {

                    setContestForAuthorizedOnly(true)
                } 

                return
            }
        }

        void findContest().catch(() => setContestFound(false))
    }, [accessToken, contestId, contestApiUrl])

    if (contestId && contestFound === null) return <p role="status">Загружаем контест…</p>

    if (!contestId || !contestFound) {
        return (
            <Stack
                className="frame content" spacing={3}
            >


                <Typography 
                    variant="h2" 
                    fontSize='30px' 
                    fontWeight='semiBold'
                >                    
                    Контест не найден
                </Typography>                
            </Stack>            
        )
    }

    if (!accessToken || !isTokenValid()) {
        return <Navigate to='/login' />
    }

    if (!isUserValidTeacher()) {
        return (
            <Stack
                className="frame content" spacing={3}
            >


                <Typography 
                    variant="h2" 
                    fontSize='30px' 
                    alignSelf='center'
                    fontWeight='bold'
                >                    
                    403 Доступ Запрещён
                </Typography>                
            </Stack>
        )
    }

    const fetchAddTask = async () => {
                        if (!name ) {
                            setNameError(true)
                            return
                        }

                        if (!text ) {
                            setTextError(true)
                            return
                        }


                        const newTask : TaskCreate = {
                            name,
                            text,
                            contest_id: contestId,
                            number_in_contest,
                            answer_type,
                            task_data : taskAnswers[answer_type as Exclude<AnswerType, 'theory'>]
                        }

                        const url = `${contestApiUrl}/contests/${contestId}/tasks`

                        const addedTask = await fetch(url, {
                            method: 'POST',
                            headers: {
                                'Content-Type': 'application/json',
                                'Authorization': `Bearer: ${accessToken}`,
                            },
                            body: JSON.stringify(newTask),
                            
                        })
                        .then( resp => resp.json() )

                        if ('error' in addedTask) {
                            return
                        }

                        const taskId = addedTask.id
                        
                        

                        removeName()
                        removeText()
                        removeAnswerType()
                        removeTaskAnswers()
                        removeNumberInContest()

                        if (answer_type == 'code') {
                            tests.forEach(async test => {

                                const url = `${contestApiUrl}/tasks/${taskId}/tests`

                                await fetch(url, {
                                    method: 'POST',
                                    headers: {
                                        'Content-Type': 'application/json',
                                        'Authorization': `Bearer: ${accessToken}`,
                                    },
                                    body: JSON.stringify(test),
                                    
                                })
                                .then( resp => resp.json() )
                            })
                        }

                        removeTests()

                        if (inline) inline.onCreated()
                        else navigate(-1)
                    }

    return (
        <Stack
            className={inline ? undefined : "frame content"} spacing={3}
        >


            <Stack
                spacing={3}
                alignSelf={inline ? 'stretch' : 'center'}
                className={inline ? undefined : "surface author-form"}
            >
                <Button
                    variant="outlined"
                    
                    sx={{ maxWidth : '300px', fontWeight : 'bold', fontSize : '18px' }}
                    onClick={() => { if (inline) inline.onCancel(); else navigate(-1) }}
                >
                    {inline ? 'Отмена' : 'Назад'}
                </Button>

                <TextField
                    label="Номер задачи"
                    value={number_in_contest ?? ""}
                    onChange={(e) => {
                        const value = e.target.value.replace(/[^0-9]/g, '')
                        const numberValue = value ? Number(value) : undefined
                        setNumberInContest(numberValue)
                    }}
                    inputProps={{ inputMode: "numeric" }}
                />

                <TextField 
                    sx={{marginTop: '50px', background : 'white'}} 
                    variant="filled" 
                    value={name} 
                    onChange={(e) => { 
                        setNameError(false)
                        setName(e.target.value) 
                    }} 
                    label="Введите название задачи" 
                    helperText={ nameError ? "Название задачи не может быть пустым" : "" }
                    error={nameError}    
                />
                
                <TextField 
                    sx={{marginTop: '50px', background : 'white'}} 
                    variant="filled" 
                    multiline
                    rows={5}
                    value={text} 
                    onChange={(e) => { 
                        setTextError(false)
                        setText(e.target.value) 
                    }} 
                    label="Введите текст задачи"
                    className="create-task-text-field"
                    helperText={ textError ? "Текст задачи не может быть пустым" : "" }
                    error={textError}    
                />

                <Stack spacing='10px'>
                    <InputLabel id="select-type">Выберите тип задачи</InputLabel>
                    <Select
                        labelId="select-type"
                        value={answer_type}
                        label="Выберите тип задачи"
                        onChange={e => setAnswerType(e.target.value)}
                    >
                        {
                            Object.keys(answerTypeNames).map(answer_type => {
                                return <MenuItem 
                                    key={ answer_type } 
                                    value={ answer_type }>
                                        { answerTypeNames[answer_type as AnswerType] }
                                    </MenuItem>
                            })
                        }
                    </Select>
                </Stack>
                
                {
                    (answer_type == 'choice') &&
                        <ChoiceAnswersEditor 
                            enableSetPointsAndAttempts={ isContestForAuthorizedOnly }
                            setChoiceAnswers={setChoiceAnswers}
                            choiceAnswers={taskAnswers.choice} 
                        />
                }

                {
                    (answer_type == 'multichoice') &&
                        <MultichoiceEditor 
                            enableSetPointsAndAttempts={ isContestForAuthorizedOnly }
                            setAnswers={setMultichoiceAnswers}
                            multichoiceAnswers={taskAnswers.multichoice} 
                        />
                }

                {
                    (answer_type == 'text') &&
                        <TextAnswersEditor 
                            enableSetPointsAndAttempts={ isContestForAuthorizedOnly }
                            setAnswers={setTextAnswers}
                            answers={taskAnswers.text} 
                        />
                }

                {
                    (answer_type == 'code') &&
                        <CodeTaskEditor 
                            enableSetPointsAndAttempts={isContestForAuthorizedOnly} 
                            taskData={taskAnswers.code} 
                            setData={setCodeData} 
                            tests={tests} 
                            setTests={setTests}                            
                        />
                }

                <Button
                    sx={{
                        backgroundColor: 'var(--teal)',
                        color: '#fff',
                        minHeight: '3rem',
                        '&:hover': { backgroundColor: '#0f5346' },
                    }}
                    variant="contained"
                    onClick={fetchAddTask}
                >
                    <span className="create-task-button-label">Добавить задачу</span>
                </Button>
            </Stack>
        </Stack>
    )
}
