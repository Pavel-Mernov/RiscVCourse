import { InputLabel, MenuItem, Select, Stack, TextField, Typography } from "@mui/material"
import Button from "@mui/material/Button"
import { useState, useEffect } from "react"
import { useParams } from "next/navigation"
import { useNavigate, Navigate } from "../navigation"
import { useAuth } from "../context/AuthContext"
import DeletionDialog from "../components/deletionDialog"
import ChoiceAnswersEditor from "../components/choiceAnswersEditor"
import MultichoiceEditor from "../components/multichoiceEditor"
import TextAnswersEditor from "../components/textAnswersEditor"
import CodeTaskEditor from "../components/codeTaskEditor"
import AiPromptAction, { type GeneratedTask } from "../components/AiPromptAction"
import { learningTopics, topicTitle } from "../learning/topics"
import TaskTextPreview from "../components/TaskTextPreview"
import { useServerConnection } from "../context/ServerConnectionContext"
import { useLocalStorage } from "../localStorage/useLocalStorage"
import { defaultTaskAnswers, type ChoiceAnswers, type CodeData, type MultichoiceAnswers, type TaskAnswers, type Test, type TextAnswer } from "../types/types"

type AnswerType = 'theory' | 'choice' | 'multichoice' | 'text' | 'code'

type AnswerTypeNames = {
    [answer_type in AnswerType] : string
}

const answerTypeNames : AnswerTypeNames = {
    theory: "Теория",
    choice: "Выбор одного ответа",
    multichoice : 'Выбор нескольких ответов',
    text : 'Ввод текстового ответа',
    code : 'Задача на программирование'
}

interface TaskUpdate {

  contest_id: string
  name: string
  number_in_contest?: number
  learning_topic?: string
  text: string
  
  answer_type?: Exclude<AnswerType, 'theory'> | null
  
  task_data ?: CodeData | ChoiceAnswers | MultichoiceAnswers | TextAnswer
}

export default () => {
    const { isTokenValid, isUserValidTeacher, accessToken } = useAuth()
    const navigate = useNavigate()
    const { id } = useParams<{ id: string }>()
    const [taskFound, setTaskFound] = useState(false)

    const [name, setName, removeName] = useLocalStorage(`tasks:${id}:name`, '')
    const [nameError, setNameError] = useState(false)
    const [learningTopic, setLearningTopic, removeLearningTopic] = useLocalStorage(`tasks:${id}:learningTopic`, '')

    const [text, setText, removeText] = useLocalStorage(`tasks:${id}:text`, '')
    const [textError, setTextError] = useState(false)
    const [saveError, setSaveError] = useState('')
    const [saving, setSaving] = useState(false)

    const [contest_id, setContestId] = useState('')


    const [isContestForAuthorizedOnly, setContestForAuthorizedOnly, removeContestForAuthorizedOnly] 
        = useLocalStorage<boolean | undefined>(`contests:${id}:authorized_only`, undefined)

    const [isDeletionDialogOpen, setDeletionDialogOpen] = useState(false)

    const [answer_type, setAnswerType, removeAnswerType] = useLocalStorage<AnswerType>(`tasks:${id}:answer_type`, 'theory')

    const [taskAnswers, setTaskAnswers, removeTaskAnswers] 
        = useLocalStorage<TaskAnswers>(`tasks:${id}:taskAnswers`, defaultTaskAnswers)

    const [number_in_contest, setNumberInContest, removeNumberInContest] 
        = useLocalStorage<number | undefined>(`tasks:${id}:number_in_contest`, undefined)

    const [tests, setTests, removeTests] = useLocalStorage<Test[]>(`tasks:${id}:tests`, [])

    const [deletedTests, setDeletedTests, removeDeletedTests] = useLocalStorage<Test[]>(`tasks:${id}:deletedTests`, [])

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
        
        const findContest = async (contest_id : string) => {
            if (!contest_id) {
                console.log('no contest_id')
                return
            }

            const url = `${contestApiUrl}/contests/${contest_id}`
            const method = 'GET'

            const response = await fetch(url, {
            method,
            headers: {
                'Content-Type': 'application/json',
            },
            
            })
            .then(resp => resp.json())
            
            
            if ('error' in response) {
                return
            }
            else {

                if ('authorized_only' in response && response.authorized_only) {
                    setContestForAuthorizedOnly(true)
                    // console.log('Contest for authorized only: ' + (response.authorized_only))
                } 

                return
            }
        }

        const findTaskAndTests = async () => {
            if (!id) {
                setTaskFound(false)
                return
            }

            if (taskFound) {
                return
            }

            if (!accessToken) return
            const url = `${contestApiUrl}/tasks/${id}/teacher`
            const method = 'GET'

            const response = await fetch(url, {
            method,
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${accessToken}`,
            },
            
            })
            .then(resp => resp.json())
            
            if ('error' in response) {
                setTaskFound(false)
                return
            }
            else {

                

                setTaskFound(true)

                setNumberInContest(response.number_in_contest)
                setLearningTopic(response.learning_topic ?? '')

                setName(response.name || '')
                setText(response.text || '')

                setContestId(response.contest_id)

                await findContest(response.contest_id)

                const loadedType = response.answer_type === 'choice' &&
                    Array.isArray(response.task_data?.answers) && typeof response.task_data.answers[0] === 'object'
                    ? 'multichoice' : response.answer_type || 'theory'
                setAnswerType(loadedType)

                if (loadedType !== 'theory') setTaskAnswers({ ...taskAnswers, [loadedType] : response.task_data })

                setTests(response.answer_type === 'code' ? response.task_data?.tests ?? [] : [])

                return
            }
        }

        const findAll = async () => {
            await findTaskAndTests()
        }

        findAll()
    }, [accessToken, contestApiUrl, id])

    if (!id || !taskFound) {
        return (
            <Stack
                className="frame content" spacing={3}
            >


                <Typography 
                    variant="h2" 
                    fontSize='30px' 
                    fontWeight='semiBold'
                >                    
                    Курс не найден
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

    const fetchEditTask = async () => {
                        if (saving) return
                        if (!name ) {
                            setNameError(true)
                            return
                        }

                        if (!text ) {
                            setTextError(true)
                            return
                        }


                        const newTask : TaskUpdate = {
                            name,
                            text,
                            contest_id,
                            ...(answer_type === 'theory' ? { answer_type: null } : {
                                answer_type: answer_type === 'multichoice' ? 'choice' : answer_type,
                            }),
                            number_in_contest,
                            learning_topic: learningTopic,
                            ...(answer_type === 'theory' ? {} : {
                                task_data: taskAnswers[answer_type as Exclude<AnswerType, 'theory'>],
                            }),
                        }

                        const url = `${contestApiUrl}/tasks/${id}`

                        setSaving(true)
                        setSaveError('')
                        const response = await fetch(url, {
                            method: 'PUT',
                            headers: {
                                'Content-Type': 'application/json',
                                'Authorization': `Bearer ${accessToken}`,
                            },
                            body: JSON.stringify(newTask),
                            
                        })
                        if (!response.ok) {
                            const result = await response.json().catch(() => ({}))
                            setSaveError(result.error || 'Не удалось сохранить изменения задачи.')
                            setSaving(false)
                            return
                        }
                        

                        tests.filter(test => !test.id).forEach(async (test) => {
                            

                            const postUrl = `${contestApiUrl}/tasks/${id}/tests`

                            await fetch(postUrl, {
                                method: 'POST',
                                headers: {
                                    'Content-Type': 'application/json',
                                    'Authorization': `Bearer ${accessToken}`,
                                },
                                body : JSON.stringify(test)
                            })
                        })

                        tests.filter(test => !!test.id).forEach(async (test) => {
                            
                            const { id } = test

                            const putUrl = `${contestApiUrl}/tests/${id}`

                            await fetch(putUrl, {
                                method: 'PUT',
                                headers: {
                                    'Content-Type': 'application/json',
                                    'Authorization': `Bearer ${accessToken}`,
                                },
                                body : JSON.stringify(test)
                            })
                        })

                        deletedTests.forEach(async ({ id }) => {
                            if (id == undefined || id == null) {
                                return
                            }

                            const deleteUrl = `${contestApiUrl}/tests/${id}`

                            await fetch(deleteUrl, {
                                method: 'DELETE',
                                headers: {
                                    'Content-Type': 'application/json',
                                    'Authorization': `Bearer ${accessToken}`,
                                },
                                
                            })
                        })

                        removeName()
                        removeText()
                        removeAnswerType()
                        removeTaskAnswers()
                        removeNumberInContest()
                        removeLearningTopic()
                        removeTests()
                        removeDeletedTests()
                        removeContestForAuthorizedOnly()

                        setSaving(false)
                        navigate(-1)
                    }

    const fetchDeleteTask = async () => {

                        const url = `${contestApiUrl}/tasks/${id}`

                        await fetch(url, {
                            method: 'DELETE',
                            headers: {
                                'Content-Type': 'application/json',
                                'Authorization': `Bearer ${accessToken}`,
                            },
                            
                        })  
                        
                        

                        deletedTests.forEach(async ({ id }) => {
                            const url = `${contestApiUrl}/tests/${id}`

                            await fetch(url, {
                                method: 'DELETE',
                                headers: {
                                    'Content-Type': 'application/json',
                                    'Authorization': `Bearer ${accessToken}`,
                                },
                                
                            })
                            
                            
                        })



                        tests.forEach(async ({ id }) => {
                            const url = `${contestApiUrl}/tests/${id}`

                            await fetch(url, {
                                method: 'DELETE',
                                headers: {
                                    'Content-Type': 'application/json',
                                    'Authorization': `Bearer ${accessToken}`,
                                },
                                
                            })
                            
                        })

                        removeName()
                        removeText()
                        removeAnswerType()
                        removeTaskAnswers()
                        removeTests()
                        removeDeletedTests()
                        removeContestForAuthorizedOnly()

                        navigate(-2)
                    }

    return (
        <Stack
            className="frame content" spacing={3}
        >


            <Stack
                spacing={3}
                alignSelf='center'
                className="surface author-form"
            >
                <Button
                    variant="outlined"
                    
                    sx={{ maxWidth : '300px', fontWeight : 'bold', fontSize : '18px' }}
                    onClick={() => { navigate(-1) }}
                >
                    Назад
                </Button>

                <TextField select label="Учебная тема" value={learningTopic}
                    onChange={event => setLearningTopic(event.target.value)}>
                    <MenuItem value="">Без темы</MenuItem>
                    {learningTopic && !learningTopics.some(([key]) => key === learningTopic) &&
                        <MenuItem value={learningTopic}>{topicTitle(learningTopic)}</MenuItem>}
                    {learningTopics.map(([key, label]) => <MenuItem key={key} value={key}>{label}</MenuItem>)}
                </TextField>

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
                    helperText={ textError ? "Текст задачи не может быть пустым" : "" }
                    error={textError}    
                />
                <TaskTextPreview text={text} />

                <Stack spacing='10px'>
                    <InputLabel id="select-type">Выберите тип задачи</InputLabel>
                    <Select
                        labelId="select-type"
                        value={answer_type}
                        label="Выберите тип задачи"
                        onChange={e => { 
                            setAnswerType(e.target.value)
                            console.log(e.target.value) 
                        }}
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
                            setChoiceAnswers={setChoiceAnswers}
                            enableSetPointsAndAttempts={ !!isContestForAuthorizedOnly }
                            choiceAnswers={taskAnswers.choice} 
                        />
                }

                {
                    (answer_type == 'multichoice') &&
                        <MultichoiceEditor 
                            setAnswers={setMultichoiceAnswers}
                            enableSetPointsAndAttempts={ !!isContestForAuthorizedOnly }
                            multichoiceAnswers={taskAnswers.multichoice} 
                        />
                }

                {
                    (answer_type == 'text') &&
                        <TextAnswersEditor
                            setAnswers={setTextAnswers}
                            enableSetPointsAndAttempts={ !!isContestForAuthorizedOnly }
                            answers={taskAnswers.text} 
                        />
                }

                {
                    (answer_type == 'code') &&
                        <CodeTaskEditor
                            taskData={taskAnswers.code}
                            setData={setCodeData}
                            enableSetPointsAndAttempts={ !!isContestForAuthorizedOnly }
                            tests={tests}
                            setTests={setTests}
                            deleteTest={(test : Test) => { 
                                
                                if (test.id) {
                                    setDeletedTests([...deletedTests, test])
                                }
                            }} 
                        />
                }

                <Button 
                    className="editor-save-button"
                    sx={{ marginTop: '45px' }}
                    variant="contained"
                    onClick={fetchEditTask}
                    disabled={saving}
                >
                    {saving ? 'Сохраняем…' : 'Сохранить Изменения'}
                </Button>
                {saveError && <Typography role="alert" color="error">{saveError}</Typography>}
                <AiPromptAction mode="edit" entity="task"
                    context={{ task: {
                        id, contest_id, name, text, number_in_contest,
                        ...(answer_type === 'theory' ? {} : {
                            answer_type: answer_type === 'multichoice' ? 'choice' : answer_type,
                        }),
                        task_data: answer_type === 'theory' ? undefined : answer_type === 'code'
                            ? { ...taskAnswers.code, tests } : taskAnswers[answer_type],
                    } }}
                    apply={result => {
                        const task = result as GeneratedTask
                        const { tests: generatedTests, ...data } = task.task_data ?? {}
                        setName(task.name)
                        setText(task.text)
                        setNumberInContest(task.number_in_contest)
                        const generatedType = task.answer_type === 'choice' && 'answers' in data &&
                            Array.isArray(data.answers) && typeof data.answers[0] === 'object'
                            ? 'multichoice' : task.answer_type ?? 'theory'
                        setAnswerType(generatedType)
                        if (generatedType !== 'theory') setTaskAnswers({ ...taskAnswers, [generatedType]: data })
                        if (generatedTests || generatedType !== 'code') {
                            const remainingIds = new Set(tests.flatMap(test => test.id ? [test.id] : []))
                            const nextTests = (generatedTests ?? []).map(({ id, input, expected_output }) => ({
                                id: id && remainingIds.delete(id) ? id : undefined, input, expected_output,
                            }))
                            setTests(nextTests)
                            setDeletedTests([...deletedTests, ...tests.filter(test => test.id && remainingIds.has(test.id))])
                        }
                        return () => {
                            setName(name)
                            setText(text)
                            setNumberInContest(number_in_contest)
                            setAnswerType(answer_type)
                            setTaskAnswers(taskAnswers)
                            setTests(tests)
                            setDeletedTests(deletedTests)
                        }
                    }} />

                <Button 
                    className="editor-delete-button"
                    variant="text"
                    onClick={() => setDeletionDialogOpen(true)}
                >
                    Удалить задачу
                </Button>
            </Stack>

            {
                isDeletionDialogOpen &&
                <DeletionDialog 
                    onClose={() => setDeletionDialogOpen(false)} 
                    onDelete={async () => {
                        await fetchDeleteTask()
                        setDeletionDialogOpen(false)
                    }} 
                    title='Удаление задачи' 
                    content='Вы действительно хотите удалить задачу'                
                />
            }
        </Stack>
    )
}
