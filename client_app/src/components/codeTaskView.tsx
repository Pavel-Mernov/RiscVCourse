import CorrectIcon from "@mui/icons-material/Done"
import { Alert, MenuItem } from "@mui/material"
import { codeLanguages } from "./codeLanguages"
import WrongIcon from "@mui/icons-material/Cancel"
import { Stack, Typography, TextField, Button, Paper, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, ButtonGroup, Box } from "@mui/material"
import { green, grey, red } from "@mui/material/colors"
import { useEffect, useState } from "react"
import { useAuth } from "../context/AuthContext"
import { redirectToLogin } from "../loginUrl"
import SubmissionsTable from "./submissionsTable"
import UrlText from "./urlText"
import { useServerConnection } from "../context/ServerConnectionContext"
import { useLocalStorage } from "../localStorage/useLocalStorage"
import type { Test, CodeData } from "../types/types"
import type { TutorDraft } from "./TaskTutor"

type Verdict = 'OK' | 'WA' | 'RE' | 'TL'

export interface Submission {
  submission_id: string;
  task_id: string;
  student_id: string;
  timestamp: string; // ISO string
  text: string | string[];
  language?: typeof codeLanguages[number]['id'];
  verdict?: Verdict | undefined;
  points?: number;
}

function Correct() {
    return (
        <Stack
            role="status"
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
            role="status"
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
    deadline ?: string,
    tests : Test[]
    taskData : CodeData
    onTutorDraft?: (draft: TutorDraft) => void
}

const isTextUnder10KB = (text : string) => {
    return new TextEncoder().encode(text).length <= 10 * 1024
} 

type FileError = '' | 'Файл не выбран или пуст' | 'Превышен максимальный размер входного файла: 10 КБайт'

type CodeError = '' | 'Код не может быть пустым' | 'Превышен максимальный размер кода: 10 КБайт'

export default ({ taskId, taskName, 'taskData' : { time_limit_ms, memory_limit_kb, attempts, points, tests_shown, input_data_format, output_data_format, languages },
        tests, onTutorDraft } : Props) => {

    const availableLanguages = codeLanguages.filter(({ id }) => !languages?.length || languages.includes(id))
    const [preferredLanguage, setPreferredLanguage] = useLocalStorage(`tasks:${taskId}:language`, '')
    const language = availableLanguages.find(({ id }) => id === preferredLanguage)?.id ?? availableLanguages[0]?.id
    const [textAnswer, setTextAnswer] = useLocalStorage(`tasks:${taskId}:textAnswer`, '')

    const [fileAnswer, setFileAnswer] = useState('')

    const [fileName, setFileName] = useState('')

    const [isCorrectAnswerShown, setCorrectAnswerShown] = useState(false)

    const { isTokenValid, isUserValidTeacher, getLogin } = useAuth()

    const [verdict, setVerdict] = useState<Verdict | undefined>(undefined)
    const [submissionError, setSubmissionError] = useState('')
    const [compilation, setCompilation] = useState<{ success: boolean; diagnostics: string } | null>(null)
    const [isSubmitting, setIsSubmitting] = useState(false)

    const [codeHereError, setCodeHereError] = useState<CodeError>('')

    const [fileError, setFileError] = useState<FileError>('')

    const [submissions, setSubmissions] = useState<Submission[]>([])

    const [codeInputMode, setCodeInputMode] = useState<'here' | 'file'>('here')

    const { submissionApiUrl, checkApiUrl } = useServerConnection()

    const draftInput = codeInputMode === 'here' ? textAnswer : fileAnswer
    const currentCode = typeof draftInput === 'string' ? draftInput : ''
    const latestVerdict = verdict ?? submissions[0]?.verdict
    useEffect(() => {
        const code = currentCode.length <= 6000 ? currentCode
            : currentCode.slice(0, 4000) + '\n[…]\n' + currentCode.slice(-1900)
        const tutorVerdict = compilation?.success === false ? 'CE'
            : latestVerdict && ['OK', 'WA', 'RE', 'TL'].includes(latestVerdict) ? latestVerdict : undefined
        onTutorDraft?.({ taskId, code, language, verdict: tutorVerdict })
    }, [onTutorDraft, taskId, currentCode, language, latestVerdict, compilation])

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

            if (sortedSubmissions.length > 0 && textAnswer.length == 0 && !textAnswer) {
                setTextAnswer(sortedSubmissions[0].text as string)
            }

            setSubmissions(sortedSubmissions)
        }

        fetchSubmissions()
    }, [])

    const verdictFeedback = isCorrectAnswerShown && verdict && (
        verdict === 'OK' ? <Correct /> :
        verdict === 'WA' ? <Wrong /> :
        verdict === 'RE' ? <Alert severity="error">Ошибка выполнения программы</Alert> :
        verdict === 'TL' ? <Alert severity="error">Превышено ограничение по времени</Alert> :
        <Alert severity="info">Вердикт: {verdict}</Alert>
    )

    const testsShown = tests_shown ?? 3

    const sendAnswer = async () => {
        if (!language || isSubmitting) return
        setSubmissionError('')
        setCompilation(null)

        if (codeInputMode == 'here' && (!textAnswer || !textAnswer.trim() || !isTextUnder10KB(textAnswer))) {
            setCodeHereError(!isTextUnder10KB(textAnswer) ? 'Превышен максимальный размер кода: 10 КБайт' : 'Код не может быть пустым')
            return
        }
        else if (codeInputMode == 'file' && (!fileAnswer || !fileAnswer.trim() || !isTextUnder10KB(fileAnswer))) {
            setFileError((!fileAnswer || !fileAnswer.trim()) ? 'Файл не выбран или пуст' : 'Превышен максимальный размер входного файла: 10 КБайт')
            return
        }

        setCorrectAnswerShown(false)

        setVerdict(undefined);

        const login = getLogin()
        if (!login || !isTokenValid()) return

        const signal = AbortSignal.timeout(Math.max(25_000, Math.min(time_limit_ms ?? 25_000, 60_000)) + 40_000)
        setIsSubmitting(true)
        try {
            const response = await fetch(`${checkApiUrl}/check?taskId=${encodeURIComponent(taskId)}&studentId=${encodeURIComponent(login)}`, {
                method: 'POST',
                signal,
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    answer: codeInputMode == 'here' ? textAnswer : fileAnswer,
                    language,
                }),
            })
            if (response.status === 401) {
                redirectToLogin()
                return
            }
            if (response.status === 501) {
                setSubmissionError('Для выбранного языка автоматическая проверка пока не подключена.')
                return
            }
            if (response.status === 504) {
                setSubmissionError('Истекло время компиляции или проверки. Попробуйте ещё раз позже.')
                return
            }
            if (response.status === 422) {
                setSubmissionError('В настройках задачи указан недопустимый лимит времени (допустимо от 1 до 60000 мс).')
                return
            }
            const data = await response.json() as (Submission & { kind?: never; error?: string }) |
                { kind: 'compilation'; success: boolean; diagnostics: string; error?: never }
            if (!response.ok || data.error) throw new Error(data.error || 'Не удалось проверить решение')
            if (data.kind === 'compilation') {
                setCompilation(data)
                return
            }

            setVerdict(data.verdict)
            setSubmissions(previous => [data, ...previous])
            setCorrectAnswerShown(true)
        } catch (err) {
            console.error(err)
            setSubmissionError(signal.aborted
                ? 'Сервис проверки не ответил вовремя. Проверьте историю посылок перед повторной отправкой.'
                : 'Ошибка сервиса проверки. Попробуйте ещё раз позже.')
        } finally {
            setIsSubmitting(false)
        }


    }

    const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        if (!file) return;

        const text = await file.text();

        
        setFileAnswer(text);
        setFileName(file.name);

        const fileErrorValue = isTextUnder10KB(text) ? '' : 'Превышен максимальный размер входного файла: 10 КБайт'

        setFileError(fileErrorValue)
    };

    const isSendButtonDisabled = () => !isUserValidTeacher() && !!attempts && submissions.length >= attempts

    return (
        <Stack
            spacing={3}
        >
            { input_data_format &&
                <Stack
                    spacing='10px'
                >
                    <Typography
                        variant="h2"
                        fontWeight='bold'
                        fontSize='28px'
                    >
                        Формат входных данных
                    </Typography>

                    <UrlText>{input_data_format}</UrlText>
                </Stack>
            }

            { output_data_format &&
                <Stack
                    spacing='10px'
                >
                    <Typography
                        variant="h2"
                        fontWeight='bold'
                        fontSize='28px'
                    >
                        Формат выходных данных
                    </Typography>

                    <UrlText>{output_data_format}</UrlText>
                </Stack>
            }
            
            <Stack
                spacing='20px'
            >
                {   time_limit_ms &&
                    <Typography>
                        <Typography
                            component="span"
                            fontWeight={700}
                            fontSize="25px"
                        >
                            Ограничения по времени, мс:
                        </Typography>

                        <Typography
                            component="span"
                            fontSize="24px"
                            sx={{ marginLeft: "6px" }}
                        >
                            { time_limit_ms }.
                        </Typography>
                    </Typography>
                }
                { memory_limit_kb &&
                    <Typography>
                        <Typography
                            component="span"
                            fontWeight={700}
                            fontSize="25px"
                        >
                            Ограничение по памяти, кБ:
                        </Typography>

                        <Typography
                            component="span"
                            fontSize="24px"
                            sx={{ marginLeft: "6px" }}
                        >
                            { memory_limit_kb }.
                        </Typography>
                    </Typography>
                }
            </Stack>

            <TableContainer
                component={Paper}
                sx={{ maxWidth: '100%', borderRadius: 2, overflowX: 'auto' }}
            >
            <Table>
                <TableHead>
                <TableRow
                    sx={{
                    backgroundColor: '#f5f5f5',
                    MozBorderRadiusTopright: '12px', // Работает для TableContainer, для TableRow нет
                    MozBorderRadiusTopleft: '12px', // Работает для TableContainer, для TableRow нет
                    }}
                >
                    <TableCell
                        sx={{
                            fontWeight: 'bold',
                            
                            borderTopLeftRadius: '12px',
                            borderBottomLeftRadius: '12px',
                            backgroundColor: '#e0e0e0',
                        }}
                    >
                    Входные данные
                    </TableCell>
                    <TableCell
                    sx={{
                        fontWeight: 'bold',
                        borderTopRightRadius: '12px',
                        borderBottomRightRadius: '12px',
                        backgroundColor: '#e0e0e0',
                    }}
                    >
                    Выходные данные
                    </TableCell>
                </TableRow>
                </TableHead>
                <TableBody>
                { tests.slice(0, testsShown).map((row, index) => (
                    <TableRow
                    key={index}
                    sx={{
                        borderTop: index === 0 ? '1px solid #444' : undefined,
                        borderBottom: index === tests.length - 1 ? '1px solid #444' : undefined,
                    }}
                    >
                    <TableCell sx={{ whiteSpace: 'pre-line', fontSize : '20px' }} >{row.input}</TableCell>
                    <TableCell sx={{ whiteSpace: 'pre-line', fontSize : '20px' }} >{row.expected_output}</TableCell>
                    </TableRow>
                ))}
                </TableBody>
            </Table>
            </TableContainer>

            <TextField
                select
                label="Язык решения"
                value={language ?? ''}
                disabled={availableLanguages.length === 0}
                helperText={!language ? 'В настройках задачи нет доступных языков.' : undefined}
                onChange={event => {
                    setPreferredLanguage(event.target.value)
                    setSubmissionError('')
                    setCompilation(null)
                }}
            >
                {availableLanguages.map(({ id, label }) => (
                    <MenuItem key={id} value={id}>{label}</MenuItem>
                ))}
            </TextField>
            <ButtonGroup
                variant="contained"
                
                sx={{
                    width: 'fit-content',
                    maxWidth: '100%',
                    "& .MuiButtonGroup-grouped": {
                    backgroundColor: grey[200],
                    borderColor: grey[700],
                    
                    fontSize: '0.95rem',
                    fontWeight: 600,
                    color: "black",
                    "&:hover": {
                        backgroundColor: grey[300],
                    },
                    },
                }}
            >
                <Button
                    disabled={ codeInputMode == 'here' }
                    onClick={() => setCodeInputMode('here')}
                    sx={{
                        ...(codeInputMode == 'here' && {
                            backgroundColor: grey[700],
                            color: "white",
                            fontWeight: "bold",
                            "&.Mui-disabled": {
                            backgroundColor: grey[700],
                            color: "white",
                            },
                        }),
                        }}
                >
                    Ввести код здесь
                </Button>
                <Button
                    disabled={ codeInputMode == 'file' }
                    onClick={() => setCodeInputMode('file')}
                    sx={{
                        ...(codeInputMode == 'file' && {
                            backgroundColor: grey[700],
                            color: "white",
                            fontWeight: "bold",
                            "&.Mui-disabled": {
                            backgroundColor: grey[700],
                            color: "white",
                            },
                        }),
                        }}
                >
                    Выбрать файл
                </Button>
            </ButtonGroup>

            {
                codeInputMode == 'file' &&
                    <Box gap='10px'>
                        {/* Скрытый input */}
                        <input
                            accept=".s,.asm"
                            style={{ display: "none" }}
                            id="file-upload"
                            type="file"
                            onChange={handleFileChange}
                        />

                        {/* Кнопка MUI */}
                        <label htmlFor="file-upload">
                            <Button 
                                variant="contained" 
                                component="span"
                                sx={{
                                    backgroundColor: grey[200],
                                    fontSize : '20px',
                                    fontWeight : 'bold',
                                    color : grey[700],
                                    borderRadius : '10px',
                                    border : '2px solid',
                                    borderColor : fileError ? 'red' : grey[400],
                                    paddingInline : '50px'
                                }}
                            >
                            Загрузить
                            </Button>
                        </label>

                        { fileName &&
                            <Typography
                                variant='body1'
                                sx={{
                                    marginTop : '18px',
                                    color : fileError ? 'red' : grey[700],
                                    fontSize : '22px',
                                    fontWeight : 'semiBold'
                                }}
                            >
                                { fileName }
                            </Typography>
                        }
                        
                            {
                                fileError &&
                                    <Typography
                                        variant='body1'
                                        sx={{
                                            marginTop : '18px',
                                            color : 'red',
                                            fontSize : '22px',
                                            fontWeight : 'semiBold'
                                        }}
                                    >
                                        { fileError }
                                    </Typography>

                            }

                            {verdictFeedback}
                    
                    </Box>
            }

            { codeInputMode == 'here' &&
                <Stack 
                    spacing='20px'
                >
                    <Typography
                        variant="h4"
                        fontSize='28px'
                        fontWeight='bold'
                    >
                        Код решения
                    </Typography>

                    
                    <Stack spacing='10px' >

                        <TextField
                            fullWidth
                            multiline
                            className="code-field"
                            minRows={10}
                            maxRows={15}
                            error={ !!codeHereError }
                            helperText={ codeHereError }
                            slotProps={{ htmlInput: { 'aria-label': 'Введите код' } }}
                            value={textAnswer}
                            onChange={(e) => { 
                                setTextAnswer(e.target.value)
                                setCorrectAnswerShown(false)
                                setCodeHereError('')
                            }}
                        />
                        {verdictFeedback}
                    </Stack>
                </Stack>
            }

            {submissionError && (
                <Alert severity="error">{submissionError}</Alert>
            )}
            {compilation && (
                <Alert severity={compilation.success ? 'info' : 'error'}>
                    {compilation.success
                        ? 'Код скомпилирован. Запуск тестов для этого языка пока не подключён.'
                        : 'Ошибка компиляции.'}
                    {compilation.diagnostics && (
                        <Box component="pre" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                            {compilation.diagnostics}
                        </Box>
                    )}
                </Alert>
            )}
            <Button
                variant='contained'
                className="task-submit-button"
                disabled={ isSubmitting || !language || isSendButtonDisabled() }
                onClick={sendAnswer}
            >
                {isSubmitting ? 'Проверяем…' : 'Отправить на проверку'}
            </Button>
            {isSubmitting && <Typography role="status">Выполняются тесты задачи.</Typography>}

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

                    <SubmissionsTable taskName={taskName} submissions={submissions} showLanguage showContent={isUserValidTeacher() || attempts !== 1} />
                </Stack>
                
            }
            

        </Stack>
    )
}
