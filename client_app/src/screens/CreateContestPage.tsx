import { Button, Checkbox, Stack, TextField, Typography } from "@mui/material"
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useState } from "react"
import ContestMembers, { type ContestMemberLists } from '../components/ContestMembers'
import ContestTasks from '../components/ContestTasks'
import CourseSalesControl from '../components/CourseSalesControl'
import AiPromptAction, { contestDeadlineInput, type GeneratedContest } from '../components/AiPromptAction'
import { contestDraftTasksKey, type TaskDraft } from './CreateTaskPage'
import { riscvCourseTemplates } from './riscvCourseTemplates'
import { useAuth } from "../context/AuthContext"
import { Navigate, useNavigate } from "../navigation"
import { useServerConnection } from "../context/ServerConnectionContext"
import { useLocalStorage } from "../localStorage/useLocalStorage"
import CodeTaskEditor from '../components/codeTaskEditor'
import { codePayload, referenceInputs, type CodeData, type Contest } from "../types/types"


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
    const contestPath = `/contests/${encodeURIComponent(contestId)}`
    return <Stack className="frame content" spacing={3}>
        <Stack key={contestId} spacing={3} alignSelf='center' className="surface author-form">
            <Typography component="h1" variant="h5">Курс создан</Typography>
            <ContestMembers id={contestId} token={token} />
            <ContestTasks id={contestId} token={token} />
            <CourseSalesControl courseId={contestId} token={token} />
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
                <Button component={Link} href={contestPath} variant="contained" className="editor-save-button">Открыть курс</Button>
                <Button component={Link} href={`${contestPath}/edit`} variant="outlined">Изменить курс</Button>
                <Button component={Link} href="/contests">К списку курсов</Button>
            </Stack>
        </Stack>
    </Stack>
}

function CreateContestForm({ token }: { token: string }) {

    const [number, setNumber, removeNumber] = useLocalStorage<number | undefined>('newContest:number', undefined)

    const [title, setTitle, removeTitle] = useLocalStorage('newContest:title', '')
    const [titleError, setTitleError] = useState(false)
    const [editingTask, setEditingTask] = useState<number>()
    const [submitError, setSubmitError] = useState('')
    const [saving, setSaving] = useState(false)
    const [savedContestId, setSavedContestId, removeSavedContestId] = useLocalStorage<string | undefined>('newContest:savedId', undefined)
    const [draftTasks, setDraftTasks, removeDraftTasks] = useLocalStorage<(TaskDraft & { serverId?: string })[]>(contestDraftTasksKey, [])
    const [members, setMembers, removeMembers] = useLocalStorage<ContestMemberLists>('newContest:members', { canRead: [], canWrite: [] })

    const [description, setDescription, removeDescription] = useLocalStorage<string | undefined>('newContest:description', undefined)
    const [paidAccess, setPaidAccess, removePaidAccess] = useLocalStorage('newContest:paidAccess', false)
    const [templateKey, setTemplateKey] = useState('')
    const selectedTemplate = riscvCourseTemplates.find(template => template.key === templateKey)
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
        if (saving || (!savedContestId && !isValid())) return

        const newContest: Omit<Contest, 'id'> & Partial<ContestMemberLists> = {
            title: title.trim(),
            description,
            authorized_only,
            ...(paidAccess ? { paid_access: true } : {}),
            number,
            deadline: toTimestampTz(deadline),
            is_active,
            ...(members.canRead.length ? { canRead: members.canRead } : {}),
            ...(members.canWrite.length ? { canWrite: members.canWrite } : {}),
        }

        setSaving(true)
        let createdContest = false
        let contestId = savedContestId
        const post = (path: string, body: unknown) => fetch(`${contestApiUrl}${path}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify(body),
        })
        try {
            if (!contestId) {
                const response = await post('/contests', newContest)
                if (!response.ok) {
                    const error = response.status === 401 || response.status === 403
                        ? 'Сервер отклонил авторизацию. Войдите снова под учётной записью преподавателя.'
                        : `Не удалось добавить курс (HTTP ${response.status}).`
                    setSubmitError(error)
                    return
                }

                const created: Contest = await response.json()
                if (typeof created?.id !== 'string' || !created.id) {
                    throw new Error('Contest API did not return the created contest ID')
                }
                contestId = created.id
                setSavedContestId(contestId)
            }
            const contestPath = `/contests/${encodeURIComponent(contestId)}`
            for (const [index, draft] of draftTasks.entries()) {
                if (draft.serverId) continue
                const { answer_type, task_data, ...theoryTask } = draft.task
                const taskPayload = !answer_type || answer_type === 'theory'
                    ? theoryTask
                    : { ...theoryTask, answer_type: answer_type === 'multichoice' ? 'choice' : answer_type,
                        task_data: answer_type === 'code' ? codePayload((task_data ?? {}) as CodeData, referenceInputs(draft.tests)) : task_data,
                        reference_template: draft.referenceTemplate }
                const response = await post(`${contestPath}/tasks`, { ...taskPayload, contest_id: contestId })
                if (!response.ok) {
                    const result = await response.json().catch(() => null)
                    if (answer_type === 'code') setEditingTask(index)
                    throw new Error(`Не удалось сохранить задачу «${draft.task.name}». ${result?.error ?? ''}`)
                }
                const result: { id?: string } = await response.json()
                if (typeof result.id !== 'string' || !result.id) throw new Error('Сервер не вернул ID задачи.')
                setDraftTasks(current => current.map((item, i) => i === index ? { ...item, serverId: result.id } : item))
            }
            const query = new URLSearchParams({ contestId })
            router.replace(`/create-contest?${query}`)
            createdContest = true

            removeTitle()
            removeDescription()
            removePaidAccess()
            removeAuthorizedOnly()
            removeDeadline()
            removeActive()
            removeNumber()
            removeSavedContestId()
            removeDraftTasks()
            removeMembers()
            setSavedContestId(undefined)
            setDraftTasks([])
        } catch (error) {
            setSubmitError(contestId
                ? `Курс создан. ${error instanceof Error ? error.message : ''} Нажмите «Сохранить задачи», чтобы продолжить.`
                : 'Не удалось получить ответ сервера. Проверьте каталог перед повторной отправкой.')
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

                {!savedContestId && <section className="course-template" aria-label="Шаблоны курсов">
                    <label htmlFor="riscv-course-template">Готовая программа RISC‑V</label>
                    <div className="actions">
                        <select id="riscv-course-template" value={templateKey}
                            onChange={event => {
                                const key = event.target.value
                                const template = riscvCourseTemplates.find(item => item.key === key)
                                setTemplateKey(key)
                                if (template) {
                                    setTitle(template.title)
                                    setTitleError(false)
                                }
                            }}>
                            <option value="">Выберите курс</option>
                            {riscvCourseTemplates.map(template => <option key={template.key} value={template.key}>
                                {template.title}
                            </option>)}
                        </select>
                        <Button disabled={!selectedTemplate || Boolean(
                            title.trim() !== selectedTemplate.title || description?.trim() || draftTasks.length
                        )}
                            onClick={() => {
                                const template = selectedTemplate
                                if (!template) return
                                setTitle(template.title)
                                setTitleError(false)
                                setDescription(template.description)
                                setPaidAccess(template.paid)
                                if (template.paid) setAuthorizedOnly(true)
                                setActive(false)
                                setDraftTasks(template.tasks)
                            }}>
                            Загрузить программу
                        </Button>
                    </div>
                    <p className="muted">Шаблон заполняет пустой черновик. Проверьте программу перед публикацией курса.</p>
                </section>}

                <TextField
                    className="create-contest-field"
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
                    className="create-contest-field"
                    fullWidth
                    variant="outlined"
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
                    sx={{marginTop: '20px', background : 'white'}} 
                    variant="filled" 
                    value={description ?? ''}
                    multiline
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
                        onChange={(e) => {
                            setAuthorizedOnly(e.target.checked)
                            if (!e.target.checked) setPaidAccess(false)
                        }}
                    />
                </Stack>

                <label>
                    <Checkbox checked={paidAccess} onChange={event => {
                        setPaidAccess(event.target.checked)
                        if (event.target.checked) setAuthorizedOnly(true)
                    }} />
                    Доступен только после оплаты
                </label>

                <TextField
                    className="create-contest-field"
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
                        checked={is_active}
                        onChange={(e) => { setActive(e.target.checked) }}
                    />
                </Stack>

                <ContestMembers token={token} draft={members}
                    onChange={(list, emails) => setMembers(current => ({ ...current, [list]: emails }))} />

                <section aria-label="Задачи курса">
                    {draftTasks.length > 0 && <ul>
                        {draftTasks.map(({ task, tests, serverId, referenceTemplate }, index) => <li key={index}>
                            {task.name}
                            {!serverId && task.answer_type === 'code' &&
                                <Button disabled={saving} onClick={() => setEditingTask(editingTask === index ? undefined : index)}>
                                    {editingTask === index ? 'Свернуть' : 'Эталон и тесты'}
                                </Button>}
                            {!serverId && <Button disabled={saving}
                                onClick={() => {
                                    setEditingTask(undefined)
                                    setDraftTasks(current => current.filter((_, i) => i !== index))
                                }}>
                                Убрать
                            </Button>}
                            {!serverId && !saving && editingTask === index && task.answer_type === 'code' && <>
                                {referenceTemplate && <p>Используется эталон из шаблона. Чтобы заменить его, введите своё решение.</p>}
                                <CodeTaskEditor taskData={(task.task_data ?? {}) as CodeData} enableSetPointsAndAttempts={!!authorized_only}
                                    tests={referenceInputs(tests)}
                                    setTests={inputs => setDraftTasks(current => current.map((item, i) =>
                                        i === index ? { ...item, tests: inputs } : item))}
                                    setData={data => setDraftTasks(current => current.map((item, i) =>
                                        i === index ? { ...item, task: { ...item.task, task_data: data } } : item))}
                                />
                            </>}
                        </li>)}
                    </ul>}
                    {!savedContestId && !saving && <Link className="contest-add-task-link"
                        href="/create-contest/create-task">Добавить задачу</Link>}
                </section>

                {submitError && <p role="alert">{submitError}</p>}
                <Button
                    className="create-contest-submit"
                    sx={{
                        backgroundColor: 'var(--teal)',
                        fontSize: '1rem',
                        fontFamily: 'var(--font-display)',
                        '&:hover': { backgroundColor: 'var(--teal-hover)' },
                    }}
                    variant="contained"
                    onClick={fetchAddContest}
                    disabled={saving}
                >
                    {saving ? 'Сохраняем…' : savedContestId ? 'Сохранить задачи' : 'Добавить курс'}
                </Button>
                {!savedContestId && <AiPromptAction mode="create" entity="contest"
                    context={{
                        contest: { title: title.trim(), description, number, authorized_only, is_active, deadline: toTimestampTz(deadline) },
                        tasks: draftTasks.map(({ task, tests }) => ({
                            ...task,
                            answer_type: task.answer_type === 'multichoice' ? 'choice' : task.answer_type,
                            task_data: task.answer_type === 'code' ? codePayload((task.task_data ?? {}) as CodeData, referenceInputs(tests)) : task.task_data,
                        })),
                    }}
                    apply={result => {
                        const generated = result as GeneratedContest
                        setTitle(generated.title.trim())
                        setTitleError(false)
                        setDescription(generated.description ?? '')
                        setNumber(generated.number)
                        setAuthorizedOnly(generated.authorized_only ?? authorized_only)
                        setDeadline(contestDeadlineInput(generated.deadline))
                        setActive(generated.is_active)
                        const addedTasks = generated.tasks?.map(task => {
                            const { tests = [], ...taskData } = task.task_data ?? {}
                            return { task: {
                                name: task.name, text: task.text, number_in_contest: task.number_in_contest,
                                ...(task.answer_type && task.answer_type !== 'theory' ? {
                                    answer_type: task.answer_type,
                                    task_data: taskData as TaskDraft['task']['task_data'],
                                } : {}),
                            }, tests }
                        })
                        const key = (entry: TaskDraft) => JSON.stringify([
                            entry.task.name.trim(), entry.task.text.trim(), entry.task.answer_type,
                        ])
                        const existing = new Set(draftTasks.map(key))
                        const additions = new Set<TaskDraft>(addedTasks?.filter(entry => {
                            const signature = key(entry)
                            if (existing.has(signature)) return false
                            existing.add(signature)
                            return true
                        }))
                        if (additions.size) setDraftTasks(current => [...current, ...additions])
                        return () => {
                            setTitle(title)
                            setDescription(description)
                            setNumber(number)
                            setAuthorizedOnly(authorized_only)
                            setDeadline(deadline)
                            setActive(is_active)
                            if (additions.size) setDraftTasks(current => current.filter(entry => !additions.has(entry)))
                        }
                    }} />}
            </Stack>
        </Stack>
    )
}
