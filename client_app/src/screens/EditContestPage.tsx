import { Button, Checkbox, IconButton, Stack, TextField, Typography } from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import Link from "next/link";
import type { Task } from "../types/types";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation"
import { Navigate, useNavigate } from "../navigation"
import { useAuth } from "../context/AuthContext";
import DeletionDialog from "../components/deletionDialog";
import ContestMembers from "../components/ContestMembers";
import { useServerConnection } from "../context/ServerConnectionContext";
import { useLocalStorage } from "../localStorage/useLocalStorage";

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

    const [description, setDescription, removeDescription] = useLocalStorage(`contests:${id}:description`, '')
    const [publishedPaid, setPublishedPaid] = useState(false)
    const [enablePaid, setEnablePaid] = useState(false)
    const [authorized_only, setAuthorizedOnly, removeAuthorizedOnly] 
        = useLocalStorage<boolean | undefined>(`contests:${id}:authorized_only`, undefined)

    const [deadline, setDeadline, removeDeadline] = useLocalStorage(`contests:${id}:deadline`, '')
    const [deadLineError, setDeadlineError] = useState('')

    const [isDeletionDialogOpen, setDeletionDialogOpen] = useState(false)
    const [tasks, setTasks] = useState<Task[] | null>(null)
    const [taskLoadError, setTaskLoadError] = useState(false)
    const [taskToDelete, setTaskToDelete] = useState<Task | null>(null)
    const [deletingTask, setDeletingTask] = useState(false)
    const [taskDeleteError, setTaskDeleteError] = useState('')

    const [is_active, setActive, removeActive] = useLocalStorage<boolean | undefined>(`contests:${id}:is_active`, undefined)

    const navigate = useNavigate()

    const { contestApiUrl } = useServerConnection()

    useEffect(() => {
        if (!id || !accessToken) return
        const controller = new AbortController()
        setTasks(null)
        setTaskLoadError(false)
        fetch(`${contestApiUrl}/contests/${id}/tasks`, {
            signal: controller.signal,
            headers: { Authorization: `Bearer ${accessToken}` },
        }).then(async response => {
            if (!response.ok) throw new Error('Failed to load tasks')
            const list: Task[] = await response.json()
            if (!Array.isArray(list)) throw new Error('Invalid task list')
            if (!controller.signal.aborted) {
                setTasks(list.sort((a, b) => (a.number_in_contest ?? Infinity) - (b.number_in_contest ?? Infinity)))
            }
        }).catch(() => {
            if (!controller.signal.aborted) setTaskLoadError(true)
        })
        return () => controller.abort()
    }, [id, contestApiUrl, accessToken])

    async function deleteSelectedTask() {
        if (!taskToDelete || !accessToken || deletingTask) return
        setDeletingTask(true)
        setTaskDeleteError('')
        try {
            const response = await fetch(`${contestApiUrl}/tasks/${taskToDelete.id}`, {
                method: 'DELETE',
                headers: { Authorization: `Bearer ${accessToken}` },
            })
            if (!response.ok) throw new Error('Failed to delete task')
            setTasks(list => list?.filter(task => task.id !== taskToDelete.id) ?? null)
            setTaskToDelete(null)
        } catch {
            setTaskDeleteError('Не удалось удалить задачу. Попробуйте ещё раз.')
        } finally {
            setDeletingTask(false)
        }
    }

    useEffect(() => { 
        const fetchContest = async () => {

            const url = `${contestApiUrl}/contests/${id}`

            const response = await fetch(url, {
                method: 'GET',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer: ${accessToken}`,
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

                        const deadlineTimestampTz = toTimestampTz(deadline)

                        const newContest = {
                            id,
                            title,
                            description,
                            number,
                            authorized_only,
                            ...(enablePaid && !publishedPaid ? { paid_access: true } : {}),
                            deadline : deadlineTimestampTz
                        }

                        const url = `${contestApiUrl}/contests/${id}`

                        // const response = 
                        await fetch(url, {
                            method: 'PUT',
                            headers: {
                                'Content-Type': 'application/json',
                                'Authorization': `Bearer: ${accessToken}`,
                            },
                            body: JSON.stringify(newContest),
                            
                        }) 
                        .then(resp => resp.json()) 

                        removeTitle()
                        removeDescription()
                        removeAuthorizedOnly()
                        removeDeadline()
                        removeActive()
                        removeNumber()

                        navigate(-1)
                    }

    const fetchDeleteContest = async () => {

                    try {
                        const url = `${contestApiUrl}/contests/${id}`

                        // const response = 
                        await fetch(url, {
                            method: 'DELETE',
                            headers: {
                                'Content-Type': 'application/json',
                                'Authorization': `Bearer: ${accessToken}`,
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
                    }
                    }

    return (
        <Stack
            className="frame content" spacing={3}>


            <Stack
                spacing={3}
                alignSelf='center'
                className="surface author-form">

                <Button
                    variant="outlined"
                    
                    sx={{ maxWidth : '300px', fontWeight : 'bold', fontSize : '18px' }}
                    onClick={() => { navigate(-1) }}
                >
                    Назад
                </Button>

                <TextField
                    label="Номер контеста"
                    value={number ?? ""}
                    onChange={(e) => {
                        const value = e.target.value.replace(/[^0-9]/g, '')
                        const numberValue = value ? Number(value) : undefined
                        setNumber(numberValue)
                    }}
                    inputProps={{ inputMode: "numeric" }}
                />

                <TextField 
                    sx={{marginTop: '50px', background : 'white'}} 
                    variant="filled" 
                    value={title} 
                    onChange={(e) => { 
                        setTitleError(false)
                        setTitle(e.target.value) 
                    }} 
                    label="Введите название контеста"
                    helperText={ titleError ? "Название контеста не может быть пустым" : "" }
                    error={titleError}    
                />

                <TextField 
                    sx={{marginTop: '20px', background : 'white'}} 
                    variant="filled" 
                    value={description} 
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
                        onChange={(e) => { setAuthorizedOnly(e.target.checked) }}
                    />
                </Stack>

                <label>
                    <Checkbox checked={publishedPaid || enablePaid} disabled={publishedPaid}
                        onChange={event => setEnablePaid(event.target.checked)} />
                    Доступ после покупки курса
                </label>

                <TextField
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
                        Сделать контест активным:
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
                >
                    Изменить контест
                </Button>

                <Button 
                    className="editor-delete-button"
                    variant="text"
                    onClick={() => setDeletionDialogOpen(true)}
                >
                    Удалить контест
                </Button>

                {accessToken && <ContestMembers key={id} id={id} token={accessToken} />}

                <section aria-labelledby="edit-contest-tasks-title">
                    <h2 id="edit-contest-tasks-title">Изменить задачи</h2>
                    {taskLoadError && <p role="alert">Не удалось загрузить задачи.</p>}
                    {!tasks && !taskLoadError && <p role="status">Загружаем задачи…</p>}
                    {tasks?.length === 0 && <p>В контесте пока нет задач.</p>}
                    {!!tasks?.length && <ul className="contest-edit-task-list">
                        {tasks.map(task => (
                            <li key={task.id}>
                                <Link href={`/tasks/${task.id}/edit`}>{task.name}</Link>
                                <IconButton className="editor-delete-button" aria-label={`Удалить задачу «${task.name}»`} onClick={() => {
                                    setTaskDeleteError('')
                                    setTaskToDelete(task)
                                }}>
                                    <CloseIcon />
                                </IconButton>
                            </li>
                        ))}
                    </ul>}
                    <Link className="contest-add-task-link" href={`/contests/${id}/create-task`}>Добавить задачу</Link>
                </section>
            </Stack>

            {taskToDelete && <DeletionDialog
                onClose={() => setTaskToDelete(null)}
                onDelete={deleteSelectedTask}
                title="Удаление задачи"
                content={`Вы действительно хотите удалить задачу «${taskToDelete.name}»?`}
                pending={deletingTask}
                error={taskDeleteError}
            />}

            {
                isDeletionDialogOpen && <DeletionDialog 
                    onClose={() => setDeletionDialogOpen(false)} 
                    onDelete={async () => {
                        await fetchDeleteContest()
                        setDeletionDialogOpen(false)
                    }} 
                    title='Подтверждение удаления контеста'
                    content='Вы действительно хотите удалить контест?'
                />
            }
        </Stack>
    )
}
