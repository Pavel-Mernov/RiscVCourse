import { Button, Checkbox, Stack, TextField, Typography } from "@mui/material"
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useState } from "react"
import ContestMembers, { type ContestMemberLists } from '../components/ContestMembers'
import ContestTasks from '../components/ContestTasks'
import { CreateTaskForm } from './CreateTaskPage'
import { useAuth } from "../context/AuthContext"
import { Navigate, useNavigate } from "../navigation"
import { useServerConnection } from "../context/ServerConnectionContext"
import { useLocalStorage } from "../localStorage/useLocalStorage"
import type { Contest } from "../types/types"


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

function toTimestampTz(dateStr: string): string | undefined {
    if (!isValidDate(dateStr)) return undefined;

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

export default function CreateContestPage() {
    const { isTokenValid, isUserValidTeacher, accessToken } = useAuth()
    const contestId = useSearchParams().get('contestId')

    if (!isTokenValid() || !accessToken) return <Navigate to='/login' />
    if (!isUserValidTeacher()) return (
        <Stack className="frame content" spacing={3}>
            <Typography variant="h2" fontSize='30px' fontWeight='semiBold'>403 Доступ Запрещён</Typography>
        </Stack>
    )

    if (!contestId) return <CreateContestForm token={accessToken} />
    return <CreatedContest key={contestId} contestId={contestId} token={accessToken} />
}

function CreatedContest({ contestId, token }: { contestId: string; token: string }) {
    const [addingTask, setAddingTask] = useState(false)
    const [taskListVersion, setTaskListVersion] = useState(0)
    const contestPath = `/contests/${encodeURIComponent(contestId)}`
    return <Stack className="frame content" spacing={3}>
        <Stack key={contestId} spacing={3} alignSelf='center' className="surface author-form">
            <Typography component="h1" variant="h5">Контест создан</Typography>
            <ContestMembers id={contestId} token={token} />
            <ContestTasks key={taskListVersion} id={contestId} token={token}
                onAdd={() => setAddingTask(true)} hideAdd={addingTask} />
            {addingTask && <CreateTaskForm contestId={contestId} inline={{
                onCancel: () => setAddingTask(false),
                onCreated: () => {
                    setAddingTask(false)
                    setTaskListVersion(version => version + 1)
                },
            }} />}
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
                <Button component={Link} href={contestPath} variant="contained" className="editor-save-button">Открыть контест</Button>
                <Button component={Link} href={`${contestPath}/edit`} variant="outlined">Изменить контест</Button>
                <Button component={Link} href="/contests">К списку контестов</Button>
            </Stack>
        </Stack>
    </Stack>
}

function CreateContestForm({ token }: { token: string }) {

    const [number, setNumber, removeNumber] = useLocalStorage<number | undefined>('newContest:number', undefined)

    const [title, setTitle, removeTitle] = useLocalStorage('newContest:title', '')
    const [titleError, setTitleError] = useState(false)
    const [submitError, setSubmitError] = useState('')
    const [saving, setSaving] = useState(false)
    const [members, setMembers] = useState<ContestMemberLists>({ canRead: [], canWrite: [] })

    const [description, setDescription, removeDescription] = useLocalStorage<string | undefined>('newContest:description', undefined)
    const [authorized_only, setAuthorizedOnly, removeAuthorizedOnly] = useLocalStorage('newContest:authorized_only', false)

    const [deadline, setDeadline, removeDeadline] = useLocalStorage('newContest:deadline', '')
    const [deadLineError, setDeadlineError] = useState('')

    const [is_active, setActive, removeActive] = useLocalStorage('newContest:is_active', true)

    const { contestApiUrl } = useServerConnection()

    const navigate = useNavigate()
    const router = useRouter()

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
        if (!title.trim()) {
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

    const fetchAddContest = async () => {
        setSubmitError('')
        if (saving || !isValid()) return

        const newContest: Omit<Contest, 'id'> & Partial<ContestMemberLists> = {
            title: title.trim(),
            description,
            authorized_only,
            number,
            deadline: toTimestampTz(deadline),
            is_active,
            ...(members.canRead.length ? { canRead: members.canRead } : {}),
            ...(members.canWrite.length ? { canWrite: members.canWrite } : {}),
        }

        setSaving(true)
        let createdContest = false
        try {
            const response = await fetch(`${contestApiUrl}/contests`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${token}`,
                },
                body: JSON.stringify(newContest),
            })
            if (!response.ok) {
                const error = response.status === 401 || response.status === 403
                    ? 'Сервер отклонил авторизацию. Войдите снова под учётной записью преподавателя.'
                    : `Не удалось добавить контест (HTTP ${response.status}).`
                setSubmitError(error)
                return
            }

            const created: Contest = await response.json()
            if (typeof created?.id !== 'string' || !created.id) {
                throw new Error('Contest API did not return the created contest ID')
            }
            const query = new URLSearchParams({ contestId: created.id })
            router.replace(`/create-contest?${query}`)
            createdContest = true

            removeTitle()
            removeDescription()
            removeAuthorizedOnly()
            removeDeadline()
            removeActive()
            removeNumber()
        } catch {
            if (!createdContest) setSubmitError('Не удалось получить ответ сервера. Проверьте каталог перед повторной отправкой.')
        } finally {
            if (!createdContest) setSaving(false)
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
                    onClick={() => {                       

                        navigate(-1) 
                    }}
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
                        checked={authorized_only}
                        onChange={(e) => { setAuthorizedOnly(e.target.checked) }}
                    />
                </Stack>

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
                        checked={is_active}
                        onChange={(e) => { setActive(e.target.checked) }}
                    />
                </Stack>

                <ContestMembers token={token} draft={members}
                    onChange={(list, emails) => setMembers(current => ({ ...current, [list]: emails }))} />

                <Typography color="text.secondary">Создание и редактирование задач откроется после сохранения контеста на этой странице.</Typography>

                {submitError && <p role="alert">{submitError}</p>}
                <Button
                    sx={{
                        backgroundColor: 'var(--teal)',
                        color: '#fff',
                        fontSize: '1rem',
                        fontFamily: 'var(--font-display)',
                        fontWeight: 850,
                        '&:hover': { backgroundColor: '#0f5346' },
                    }}
                    variant="contained"
                    onClick={fetchAddContest}
                    disabled={saving}
                >
                    {saving ? 'Сохраняем…' : 'Добавить контест'}
                </Button>
            </Stack>
        </Stack>
    )
}
