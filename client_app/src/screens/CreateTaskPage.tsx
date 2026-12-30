import { useParams, useRouter } from "next/navigation"
import { Navigate, useNavigate } from "../navigation"
import { useAuth } from "../context/AuthContext"
import { Button, InputLabel, MenuItem, Select, Stack, TextField, Typography } from "@mui/material"
import { useEffect, useState } from "react"
import ChoiceAnswersEditor from "../components/choiceAnswersEditor"
import MultichoiceEditor from "../components/multichoiceEditor"
import TextAnswersEditor from "../components/textAnswersEditor"
import CodeTaskEditor from "../components/codeTaskEditor"
import AiPromptAction, { type GeneratedTask } from "../components/AiPromptAction"
import TopicSelect from "../components/TopicSelect"
import TaskTextPreview from "../components/TaskTextPreview"
import { useServerConnection } from "../context/ServerConnectionContext"
import { useLocalStorage } from "../localStorage/useLocalStorage"
import { defaultTaskAnswers, type AnswerType, type AnswerTypeNames, type ChoiceAnswers, type CodeData, type MultichoiceAnswers, type TaskAnswers, type TaskCreate, referenceInputs, codePayload, type CodeTests, type TextAnswer } from "../types/types"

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

export type TaskDraft = { task: Omit<TaskCreate, 'contest_id'>; tests: CodeTests; referenceTemplate?: string }
export const contestDraftTasksKey = 'newContest:tasks'

export function DraftTaskPage() {
    const router = useRouter()
    const [error, setError] = useState(false)
    const [authorizedOnly] = useLocalStorage('newContest:authorized_only', false)
    return <>
        {error && <p className="frame" role="alert">Не удалось сохранить черновик в браузере.</p>}
        <CreateTaskForm authorizedOnly={authorizedOnly} onCancel={() => router.replace('/create-contest')}
            onDraft={draft => {
                try {
                    const stored = localStorage.getItem(contestDraftTasksKey)
                    const tasks: TaskDraft[] = stored ? JSON.parse(stored) : []
                    localStorage.setItem(contestDraftTasksKey, JSON.stringify([...tasks, draft]))
                } catch {
                    setError(true)
                    return false
                }
                router.replace('/create-contest')
                return true
            }} />
    </>
}

function CreateTaskForm({ contestId, onCancel, onDraft, authorizedOnly }: {
    contestId?: string
    onCancel?: () => void
    onDraft?: (draft: TaskDraft) => boolean
    authorizedOnly?: boolean
}) {
    const { isTokenValid, isUserValidTeacher, accessToken } = useAuth()
    const navigate = useNavigate()
    const [contestFound, setContestFound] = useState<boolean | null>(null)
    const [savedContestAuthorizedOnly, setContestForAuthorizedOnly] = useState(false)
    const isContestForAuthorizedOnly = authorizedOnly ?? savedContestAuthorizedOnly
    const draftKey = onDraft ? 'newContestTask' : 'newTask'

    const [number_in_contest, setNumberInContest, removeNumberInContest] 
        = useLocalStorage<number | undefined>(draftKey + ':' + 'number_in_contest', undefined)

    const [name, setName, removeName] = useLocalStorage(draftKey + ':' + 'name', '')
    const [nameError, setNameError] = useState(false)
    const [learningTopic, setLearningTopic, removeLearningTopic] = useLocalStorage(draftKey + ":learningTopic", '')

    const [text, setText, removeText] = useLocalStorage(draftKey + ':' + 'text', '')
    const [saveError, setSaveError] = useState('')
    const [saving, setSaving] = useState(false)
    const [textError, setTextError] = useState(false)

    const [answer_type, setAnswerType, removeAnswerType] = useLocalStorage<AnswerType>(draftKey + ':' + 'answer_type', 'theory')

    const [taskAnswers, setTaskAnswers, removeTaskAnswers] = useLocalStorage<TaskAnswers>(draftKey + ':' + 'taskAnswers', defaultTaskAnswers)

    const [savedTests, setTests, removeTests] = useLocalStorage<CodeTests>(draftKey + ':' + 'tests', [])
    const tests = referenceInputs(savedTests)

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

    if (contestId && contestFound === null) return <p role="status">Загружаем курс…</p>

    if (!onDraft && (!contestId || !contestFound)) {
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

    const fetchAddTask = async () => {
                        if (saving) return
                        setSaveError('')
                        if (!name ) {
                            setNameError(true)
                            return
                        }

                        if (!text ) {
                            setTextError(true)
                            return
                        }


                        if (answer_type === 'code') {
                            if (!Object.values(taskAnswers.code.solutions ?? {}).some(code => code.trim())) {
                                setSaveError('Добавьте эталонное решение.')
                                return
                            }
                            if (!tests.length) {
                                setSaveError('Добавьте хотя бы один проверочный тест.')
                                return
                            }
                        }

                        const task : TaskDraft['task'] = {
                            name,
                            text,
                            number_in_contest,
                            ...(learningTopic && { learning_topic: learningTopic }),
                            ...(answer_type === 'theory' ? {} : {
                                answer_type: answer_type === 'multichoice' ? 'choice' : answer_type,
                            }),
                            ...(answer_type === 'theory' ? {} : {
                                task_data: answer_type === 'code'
                                    ? codePayload(taskAnswers.code, tests)
                                    : taskAnswers[answer_type as Exclude<AnswerType, 'theory'>],
                            }),
                        }
                        const draftTests = answer_type === 'code' ? tests : []
                        if (onDraft) {
                            if (!onDraft({ task, tests: draftTests })) return
                        } else {

                            const url = `${contestApiUrl}/contests/${contestId}/tasks`

                            setSaving(true)
                            const addedTask = await fetch(url, {
                                method: 'POST',
                                headers: {
                                    'Content-Type': 'application/json',
                                    'Authorization': `Bearer ${accessToken}`,
                                },
                                body: JSON.stringify({ ...task, contest_id: contestId }),

                            }).catch(() => null)
                            setSaving(false)
                            if (!addedTask?.ok) {
                                const result = await addedTask?.json().catch(() => null)
                                setSaveError(result?.error || 'Не удалось сохранить задачу.')
                                return
                            }
                        }

                        removeName()
                        removeText()
                        removeAnswerType()
                        removeTaskAnswers()
                        removeNumberInContest()
                        removeLearningTopic()
                        removeTests()

                        if (!onDraft) navigate(-1)
                    }

    return (
        <Stack
            className="frame content" spacing={3}
        >


            <Stack
                spacing={3}
                alignSelf="center"
                className="surface author-form"
            >
                <Button
                    variant="outlined"
                    
                    sx={{ maxWidth : '300px', fontWeight : 'bold', fontSize : '18px' }}
                    onClick={() => { if (onCancel) onCancel(); else navigate(-1) }}
                >
                    Назад
                </Button>

                <TopicSelect value={learningTopic} onChange={setLearningTopic}
                    contestApiUrl={contestApiUrl} accessToken={accessToken} />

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
                <TaskTextPreview text={text} />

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
                        '&:hover': { backgroundColor: 'var(--teal-hover)' },
                    }}
                    variant="contained"
                    disabled={saving}
                    onClick={fetchAddTask}
                >
                    <span className="create-task-button-label">{saving ? 'Сохраняем…' : 'Добавить задачу'}</span>
                </Button>
                {saveError && <Typography role="alert" color="error">{saveError}</Typography>}
                <AiPromptAction mode="create" entity="task"
                    context={{ task: {
                        name, text, number_in_contest, contest_id: contestId,
                        ...(answer_type === 'theory' ? {} : {
                            answer_type: answer_type === 'multichoice' ? 'choice' : answer_type,
                        }),
                        task_data: answer_type === 'theory' ? undefined : answer_type === 'code'
                            ? codePayload(taskAnswers.code, tests) : taskAnswers[answer_type],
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
                        if (generatedTests) setTests(generatedTests)
                        return () => {
                            setName(name)
                            setText(text)
                            setNumberInContest(number_in_contest)
                            setAnswerType(answer_type)
                            setTaskAnswers(taskAnswers)
                            setTests(tests)
                        }
                    }} />
            </Stack>
        </Stack>
    )
}
