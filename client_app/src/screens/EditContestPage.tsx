import { Button, Checkbox, Stack, TextField, Typography } from "@mui/material";
import { useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation"
import { Navigate, useNavigate } from "../navigation"
import { useAuth } from "../context/AuthContext";
import DeletionDialog from "../components/deletionDialog";
import ContestMembers from "../components/ContestMembers";
import ContestTasks from "../components/ContestTasks";
import CourseSalesControl from "../components/CourseSalesControl";
import AiPromptAction, { contestDeadlineInput, type GeneratedContest, type GeneratedTask } from "../components/AiPromptAction";
import { useServerConnection } from "../context/ServerConnectionContext";
import { useLocalStorage } from "../localStorage/useLocalStorage";
import type { Task } from "../types/types";

const isValidDate = (dateStr: string) => {
    // Регулярное выражение для двух форматов: с временем и без
    const regex = /^(\d{2})\.(\d{2})\.(\d{4})(?: (\d{2}):(\d{2}))?$/;
    const match = dateStr.match(regex);
    if (!match) return false;

    const day = Number(match[1]);
    const month = Number(match[2]);
    const year = Number(match[3]);

    const hour = match[4] !== undefined ? Number(match[4]) : 0;
    const minute = match[5] !== undefined ? Number(match[5]) : 0;

    
    // Проверка диапазонов
    if (
        month < 1 || month > 12 ||
        day < 1 || day > 31 ||
        year < 2000 || year > 2099 ||
        hour < 0 || hour > 23 ||
        minute < 0 || minute > 59
    ) return false;

    // Проверяем, что дата корректная с учётом месяца и високосных лет
    const date = new Date(year, month - 1, day, hour, minute);
    if (
        date.getFullYear() !== year ||
        date.getMonth() !== month - 1 ||
        date.getDate() !== day ||
        date.getHours() !== hour ||
        date.getMinutes() !== minute
    ) return false;

    return true;
}

function toTimestampTz(dateStr: string): string | null {
    if (!isValidDate(dateStr)) return null;

    const regex = /^(\d{2})\.(\d{2})\.(\d{4})(?: (\d{2}):(\d{2}))?$/;
    const match = dateStr.match(regex)!;

    const day = Number(match[1]);
    const month = Number(match[2]);
    const year = Number(match[3]);
    const hour = match[4] !== undefined ? Number(match[4]) : 0;
    const minute = match[5] !== undefined ? Number(match[5]) : 0;

    // Создаём объект Date в локальном времени
    const date = new Date(year, month - 1, day, hour, minute);

    // Преобразуем в ISO строку в UTC (формат timestamptz)
    return date.toISOString();
}

function toInputDate(dateStr : string) {
    if (!dateStr) {
        return ''
    }

    try {
        const options: Intl.DateTimeFormatOptions = {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
            // timeZone: 'Europe/Moscow', // или другая нужная зона

        };

        const date = new Date(dateStr).toLocaleString(undefined, options).replace(',', '')

        

        return date
    }
    catch {
        return ''
    }
}

export default () => {
    const { id } = useParams<{ id: string }>()

    const { isTokenValid, isUserValidTeacher, accessToken } = useAuth()

    const [number, setNumber, removeNumber] = useLocalStorage<number | undefined>(`contests:${id}:number`, undefined)

    const [title, setTitle, removeTitle] = useLocalStorage(`contests:${id}:title`, '')
    const [titleError, setTitleError] = useState(false)
    const [submitError, setSubmitError] = useState('')
    const [saving, setSaving] = useState(false)
    const aiTasks = useRef<Task[]>([])
    const [tasksRevision, setTasksRevision] = useState(0)

    const [description, setDescription, removeDescription] = useLocalStorage(`contests:${id}:description`, '')
    const [publishedPaid, setPublishedPaid] = useState(false)
    const [enablePaid, setEnablePaid] = useState(false)
    const [authorized_only, setAuthorizedOnly, removeAuthorizedOnly] 
        = useLocalStorage<boolean | undefined>(`contests:${id}:authorized_only`, undefined)

    const [deadline, setDeadline, removeDeadline] = useLocalStorage(`contests:${id}:deadline`, '')
    const [deadLineError, setDeadlineError] = useState('')

    const [isDeletionDialogOpen, setDeletionDialogOpen] = useState(false)

    const [is_active, setActive, removeActive] = useLocalStorage<boolean | undefined>(`contests:${id}:is_active`, undefined)

    const navigate = useNavigate()

    const { contestApiUrl } = useServerConnection()

    useEffect(() => { 
        const fetchContest = async () => {

            const url = `${contestApiUrl}/contests/${id}`

            const response = await fetch(url, {
                method: 'GET',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${accessToken}`,
                },
                
            })
            .then(resp => resp.json())
            
            if (typeof response == 'object' && 'error' in response) {
                console.error('Error fetch: ' + response.error)
                return
            }

            if (!number) {
                setNumber(response.number)
            }

            if (!title) {
                setTitle(response.title)
            }
            if (!description) setDescription(response.description || '')

            setPublishedPaid(response.paid_access === true)
            setEnablePaid(response.paid_access === true)
            if (authorized_only == undefined) {
                setAuthorizedOnly(response.authorized_only)
            }

            if (!deadline) {
                setDeadline(toInputDate(response.deadline))
            }

            if (is_active === undefined) {
                setActive(response.is_active)
            }
        }

        fetchContest()
    }, [])

    const formatDateTime = (value : string) => {
        const digits = value.replace(/\D/g, '').slice(0, 12); // только цифры, максимум 12 (ДДММГГГГччмм)
        let formatted = '';

        if (digits.length <= 2) {
            formatted = digits;
        } else if (digits.length <= 4) {
            formatted = digits.slice(0, 2) + '.' + digits.slice(2);
        } else if (digits.length <= 8) {
            formatted = digits.slice(0, 2) + '.' + digits.slice(2, 4) + '.' + digits.slice(4, 8);
        } else if (digits.length <= 10) {
            formatted = digits.slice(0, 2) + '.' + digits.slice(2, 4) + '.' + digits.slice(4, 8) + ' ' + digits.slice(8, 10);
        } else {
            formatted = digits.slice(0, 2) + '.' + digits.slice(2, 4) + '.' + digits.slice(4, 8) + ' ' + digits.slice(8, 10) + ':' + digits.slice(10, 12);
        }

        return formatted;
    };

    const handleChange = (e : { target : { value : string } }) => {
        const rawValue = e.target.value;
        // Извлекаем только цифры из ввода (ДДММГГГГччмм)
        const digitsOnly = rawValue.replace(/\D/g, '').slice(0, 12);
        
        
        
        // Максимум 8 цифр для даты + максимум 4 цифр для времени (ччмм)
        const formattedDate = formatDateTime(digitsOnly)

        setDeadlineError('')
        setDeadline(formattedDate); 
    };

    const isValid = () => {
        if (!title) {
            setTitleError(true)
            return false;
        }

        if (deadline) {
            if (deadline.length != 10 && deadline.length != 16) {
                
                setDeadlineError('Введите дату в формате ДД.ММ.ГГГГ или ДД.ММ.ГГГГ чч:мм')
                return false
            }

            if (!isValidDate(deadline)) {
                setDeadlineError('Некорректный формат даты. Введите дату в формате ДД.ММ.ГГГГ или ДД.ММ.ГГГГ чч:мм')
                return false
            }
        }

        return true;
    } 

    if (!isTokenValid()) {
        return <Navigate to='/login' />
    }

    if (!isUserValidTeacher()) {
        return (
            <Stack
                className="frame content" spacing={3}
            >


                <Typography variant="h2" fontSize='30px' fontWeight='semiBold'>
                    403 Доступ Запрещён
                </Typography>
            </Stack>
        )
    }

    const fetchUpdateContest = async () => {
                        if (!isValid() ) {
                            return
                        }
                        setSubmitError('')
                        setSaving(true)

                        const deadlineTimestampTz = toTimestampTz(deadline)

                        const newContest = {
                            id,
                            title,
                            description,
                            number,
                            authorized_only,
                            is_active,
                            paid_access: enablePaid,
                            deadline : deadlineTimestampTz
                        }

                        const url = `${contestApiUrl}/contests/${id}`

                        try {
                            if (publishedPaid && !enablePaid) {
                                const salesResponse = await fetch(`/api/agent/course-sales/${encodeURIComponent(id)}`, {
                                    method: 'PUT',
                                    headers: {
                                        'Content-Type': 'application/json',
                                        'Authorization': `Bearer ${accessToken}`,
                                    },
                                    body: JSON.stringify({ active: false }),
                                })
                                if (!salesResponse.ok) {
                                    const body = await salesResponse.json().catch(() => ({}))
                                    setSubmitError(body.detail || 'Не удалось закрыть продажи курса.')
                                    return
                                }
                            }
                            const response = await fetch(url, {
                                method: 'PUT',
                                headers: {
                                    'Content-Type': 'application/json',
                                    'Authorization': `Bearer ${accessToken}`,
                                },
                                body: JSON.stringify(newContest),
                            })
                            if (!response.ok) {
                                const body = await response.json().catch(() => ({}))
                                setSubmitError(body.error || 'Не удалось сохранить изменения курса.')
                                return
                            }

                            removeTitle()
                            removeDescription()
                            removeAuthorizedOnly()
                            removeDeadline()
                            removeActive()
                            removeNumber()

                            navigate(-1)
                        } catch {
                            setSubmitError('Сервис курсов недоступен.')
                        } finally {
                            setSaving(false)
                        }
                    }

    const fetchDeleteContest = async () => {

                    try {
                        const url = `${contestApiUrl}/contests/${id}`

                        // const response = 
                        await fetch(url, {
                            method: 'DELETE',
                            headers: {
                                'Content-Type': 'application/json',
                                'Authorization': `Bearer ${accessToken}`,
                            }
                            
                        }) 
                        // .then(resp => resp.json()) 

                        removeDescription()
                        removeTitle()
                        removeAuthorizedOnly()
                        removeDeadline()
                        removeActive()
                        removeNumber()

                        navigate('/contests')
                    }
                    catch {
                        return
                    }
                    }

    return (
        <Stack
            className="frame content" spacing={3}>


            <Stack
                spacing={3}
                alignSelf='center'
                className="surface author-form author-form-tall-inputs">

                <Button
                    variant="outlined"
                    
                    sx={{ maxWidth : '300px', fontWeight : 'bold', fontSize : '18px' }}
                    onClick={() => { navigate(-1) }}
                >
                    Назад
                </Button>

                <TextField
                    fullWidth
                    label="Номер курса"
                    value={number ?? ""}
                    onChange={(e) => {
                        const value = e.target.value.replace(/[^0-9]/g, '')
                        const numberValue = value ? Number(value) : undefined
                        setNumber(numberValue)
                    }}
                    inputProps={{ inputMode: "numeric" }}
                />

                <TextField 
                    fullWidth
                    variant="filled" 
                    value={title} 
                    onChange={(e) => { 
                        setTitleError(false)
                        setTitle(e.target.value) 
                    }} 
                    label="Введите название курса"
                    helperText={ titleError ? "Название курса не может быть пустым" : "" }
                    error={titleError}    
                />

                <TextField 
                    fullWidth
                    variant="filled" 
                    value={description ?? ''}
                    multiline
                    minRows={3}
                    onChange={(e) => { 
                        setDescription(e.target.value) 
                    }} 
                    label="Введите описание"   
                />

                <Stack
                    direction='row'
                    alignItems='center'
                    spacing='15px'
                >
                    <Typography
                        fontSize='24px'
                    >
                        Только для авторизованных пользователей:
                    </Typography>
                    <Checkbox
                        checked={!!authorized_only}
                        onChange={(e) => {
                            setAuthorizedOnly(e.target.checked)
                            if (!e.target.checked) setEnablePaid(false)
                        }}
                    />
                </Stack>

                <label>
                    <Checkbox checked={enablePaid}
                        onChange={event => {
                            setEnablePaid(event.target.checked)
                            if (event.target.checked) setAuthorizedOnly(true)
                        }} />
                    Доступен только после оплаты
                </label>

                <TextField
                    fullWidth
                    label="Введите дедлайн"
                    value={deadline}
                    onChange={handleChange}
                    variant="outlined"
                    error={!!deadLineError}
                    placeholder="ДД.ММ.ГГГГ чч:мм"
                    helperText={deadLineError}
                    inputProps={{ maxLength: 17 }} // учтем 8 (дата) + 4 (время) + 2 точки
                />

                <Stack
                    direction='row'
                    alignItems='center'
                    spacing='15px'
                >
                    <Typography
                        fontSize='24px'
                    >
                        Сделать курс активным:
                    </Typography>
                    <Checkbox
                        checked={!!is_active}
                        onChange={(e) => { setActive(e.target.checked) }}
                    />
                </Stack>

                <Button 
                    className="editor-save-button"
                    variant="contained"
                    onClick={fetchUpdateContest}
                    disabled={saving}
                >
                    {saving ? 'Сохраняем…' : 'Изменить курс'}
                </Button>
                {submitError && <p role="alert">{submitError}</p>}
                {accessToken && publishedPaid && <CourseSalesControl courseId={id} token={accessToken} />}
                <AiPromptAction mode="edit" entity="contest"
                    context={{ contest: { id, title, description, number, authorized_only, is_active, deadline: toTimestampTz(deadline) } }}
                    loadTasks={async () => {
                        const credentials = { headers: { Authorization: `Bearer ${accessToken}` } }
                        const response = await fetch(`${contestApiUrl}/contests/${encodeURIComponent(id)}/tasks`, credentials)
                        if (!response.ok) throw Object.assign(new Error('Не удалось загрузить задачи курса.'), { status: response.status })
                        const tasks: { id: string }[] = await response.json()
                        if (tasks.length > 20) throw new Error('Генерация поддерживает до 20 задач в контексте.')
                        const loaded = await Promise.all(tasks.map(async task => {
                            const result = await fetch(`${contestApiUrl}/tasks/${encodeURIComponent(task.id)}/teacher`, credentials)
                            if (!result.ok) throw Object.assign(new Error('Не удалось загрузить данные задачи.'), { status: result.status })
                            return result.json()
                        }))
                        aiTasks.current = loaded
                        return loaded
                    }}
                    apply={async result => {
                        const generated = result as GeneratedContest
                        const changedTasks = generated.tasks ?? []
                        const originals = new Map(aiTasks.current.map(task => [task.id, task]))
                        const changedIds = new Set<string>()
                        const updates = changedTasks.map(task => {
                            if (!task.id || !originals.has(task.id)) {
                                throw new Error('ИИ вернул изменённую задачу без исходного идентификатора.')
                            }
                            if (changedIds.has(task.id)) throw new Error('ИИ повторил одну задачу несколько раз.')
                            changedIds.add(task.id)
                            return task
                        })
                        const saveTask = async (task: GeneratedTask | Task) => {
                            const { id: taskId, answer_type, task_data, ...fields } = task
                            if (!taskId) throw new Error('У задачи отсутствует идентификатор.')
                            const response = await fetch(`${contestApiUrl}/tasks/${encodeURIComponent(taskId)}`, {
                                method: 'PUT',
                                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
                                body: JSON.stringify({
                                    ...fields,
                                    ...(answer_type ? { answer_type, task_data } : { answer_type: null }),
                                }),
                            })
                            if (!response.ok) {
                                const result = await response.json().catch(() => null)
                                throw new Error(`Не удалось сохранить задачу «${task.name}». ${result?.error ?? ''}`)
                            }
                        }
                        const saved: GeneratedTask[] = []
                        try {
                            for (const task of updates) {
                                await saveTask(task)
                                saved.push(task)
                            }
                        } catch (cause) {
                            await Promise.allSettled(saved.map(task => saveTask(originals.get(task.id!)!)))
                            throw cause
                        }
                        if (updates.length) {
                            aiTasks.current = aiTasks.current.map(task =>
                                changedIds.has(task.id) ? updates.find(update => update.id === task.id)! as Task : task)
                            setTasksRevision(current => current + 1)
                        }
                        setTitle(generated.title)
                        setDescription(generated.description ?? '')
                        setNumber(generated.number)
                        setAuthorizedOnly(generated.authorized_only ?? authorized_only)
                        setDeadline(contestDeadlineInput(generated.deadline))
                        setActive(generated.is_active)
                        return async () => {
                            if (updates.length) {
                                await Promise.all(updates.map(task => saveTask(originals.get(task.id!)!)))
                                aiTasks.current = [...originals.values()]
                                setTasksRevision(current => current + 1)
                            }
                            setTitle(title)
                            setDescription(description)
                            setNumber(number)
                            setAuthorizedOnly(authorized_only)
                            setDeadline(deadline)
                            setActive(is_active)
                        }
                    }} />

                <Button 
                    className="editor-delete-button"
                    variant="text"
                    onClick={() => setDeletionDialogOpen(true)}
                >
                    Удалить курс
                </Button>

                {accessToken && <ContestMembers key={id} id={id} token={accessToken} />}
                {accessToken && <ContestTasks key={`tasks-${id}-${tasksRevision}`} id={id} token={accessToken} />}
            </Stack>

            {
                isDeletionDialogOpen && <DeletionDialog 
                    onClose={() => setDeletionDialogOpen(false)} 
                    onDelete={async () => {
                        await fetchDeleteContest()
                        setDeletionDialogOpen(false)
                    }} 
                    title='Подтверждение удаления курса'
                    content='Вы действительно хотите удалить курс?'
                />
            }
        </Stack>
    )
}
