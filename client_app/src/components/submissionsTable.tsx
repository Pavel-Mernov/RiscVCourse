import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Link, Pagination, TableContainer, Paper, Table, TableHead, TableRow, TableCell, TableBody } from "@mui/material"
import { useId, useState } from "react"
import type { Submission } from "./codeTaskView"
import { blue, green, red } from "@mui/material/colors"
import { codeLanguages } from './codeLanguages'

type Props = {
    taskName : string
    submissions : Submission[]
    showContent: boolean
    showLanguage?: boolean
}

const pageSize = 10
const languageLabels = new Map<string, string>(codeLanguages.map(({ id, label }) => [id, label]))

export default ({ taskName, submissions, showContent, showLanguage = false } : Props) => {
    const [selected, setSelected] = useState<Submission | null>(null)
    const [requestedPage, setPage] = useState(1)
    const titleId = useId()
    const pageCount = Math.ceil(submissions.length / pageSize)
    const page = Math.min(requestedPage, Math.max(1, pageCount))
    const visible = submissions.slice((page - 1) * pageSize, page * pageSize)

    return (<>
            <TableContainer
                component={Paper}
                sx={{ width: '100%', margin: 'auto', mt: 4, borderRadius: 2, overflowX: 'auto' }}
            >
            <Table sx={{
                minWidth: showLanguage ? '40rem' : '30rem',
                '& .MuiTableCell-head': { whiteSpace: 'nowrap' },
            }}>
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
                            fontSize: '24px',
                            borderTopLeftRadius: '12px',
                            borderBottomLeftRadius: '12px',
                            backgroundColor: '#e0e0e0',
                        }}
                    >
                        Задача
                    </TableCell>
                    {showLanguage && (
                        <TableCell sx={{ fontWeight: 'bold', fontSize: '24px', backgroundColor: '#e0e0e0' }}>
                            Язык
                        </TableCell>
                    )}
                    <TableCell
                        sx={{
                            fontWeight: 'bold',
                            fontSize: '24px',
                            backgroundColor: '#e0e0e0',
                        }}
                    >
                        Дата отправки
                    </TableCell>
                    <TableCell
                        sx={{
                            fontWeight: 'bold',
                            fontSize: '24px',
                            backgroundColor: '#e0e0e0',
                        }}
                    >
                        Вердикт
                    </TableCell>

                    <TableCell
                        sx={{
                            fontWeight: 'bold',
                            borderTopRightRadius: showContent ? undefined : '12px',
                            fontSize: '24px',
                            borderBottomRightRadius: showContent ? undefined : '12px',
                            backgroundColor: '#e0e0e0',
                        }}
                    >
                        Баллы
                    </TableCell>
                    {showContent && (
                        <TableCell sx={{ fontWeight: 'bold', fontSize: '24px', backgroundColor: '#e0e0e0', borderRadius: '0 12px 12px 0' }}>
                            Код
                        </TableCell>
                    )}
                </TableRow>
                </TableHead>
                <TableBody>
                { visible.map((submission, index) => {
                    const { timestamp, verdict, points, language } = submission
                    return (
                    <TableRow
                    key={submission.submission_id}
                    sx={{
                        borderTop: index === 0 ? '1px solid #444' : undefined,
                        borderBottom: index === visible.length - 1 ? '1px solid #444' : undefined,
                    }}
                    >
                    <TableCell sx={{ whiteSpace: 'pre-line', fontSize : '20px' }} >{taskName.length > 20 ? taskName.slice(0, 17) + '...' : taskName}</TableCell>
                    {showLanguage && <TableCell sx={{ fontSize: '20px' }}>{language ? languageLabels.get(language) ?? language : '—'}</TableCell>}
                    <TableCell sx={{ whiteSpace: 'pre-line', fontSize : '20px' }} >{new Intl.DateTimeFormat('ru-RU', {
                            timeZone: 'Europe/Moscow',
                            dateStyle: 'medium',
                            timeStyle: 'short'
                        }).format(new Date(timestamp))}
                    </TableCell>
                    <TableCell sx={{ whiteSpace: 'pre-line', fontSize : '20px', color : (!verdict) ? blue[500] : (verdict == 'OK') ? green[500] : red[500] }} >
                        { verdict || 'Waiting' }
                    </TableCell>
                    <TableCell sx={{ whiteSpace: 'pre-line', fontSize : '20px' }} >
                        { points }
                    </TableCell>
                    {showContent && (
                        <TableCell>
                            <Link component="button" type="button" underline="always" sx={{ whiteSpace: 'nowrap', fontSize: '18px' }} onClick={() => setSelected(submission)}>
                                Смотреть
                            </Link>
                        </TableCell>
                    )}
                </TableRow>

                    )
                })}
                </TableBody>
            </Table>
            </TableContainer>
            {pageCount > 1 && <Pagination count={pageCount} page={page} onChange={(_, value) => setPage(value)}
                aria-label="Страницы посылок" size="small" sx={{ display: 'flex', justifyContent: 'center', mt: 2 }} />}
            {showContent && (
                <Dialog open={selected !== null} onClose={() => setSelected(null)} aria-labelledby={titleId} fullWidth maxWidth="md">
                    <DialogTitle id={titleId}>Содержимое посылки</DialogTitle>
                    <DialogContent dividers>
                        <Box component="pre" sx={{ m: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontFamily: 'monospace' }}>
                            {Array.isArray(selected?.text) ? selected.text.join('\n') : selected?.text}
                        </Box>
                    </DialogContent>
                    <DialogActions>
                        <Button onClick={() => setSelected(null)}>Закрыть</Button>
                    </DialogActions>
                </Dialog>
            )}
    </>)
}
