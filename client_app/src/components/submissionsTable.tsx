import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Link, TableContainer, Paper, Table, TableHead, TableRow, TableCell, TableBody } from "@mui/material"
import { useId, useState } from "react"
import type { Submission } from "./codeTaskView"
import { blue, green, red } from "@mui/material/colors"

type Props = {
    taskName : string
    submissions : Submission[]
    showContent: boolean
}

export default ({ taskName, submissions, showContent } : Props) => {
    const [selected, setSelected] = useState<Submission | null>(null)
    const titleId = useId()

    return (<>
            <TableContainer
                component={Paper}
                sx={{ width: '100%', margin: 'auto', mt: 4, borderRadius: 2, overflowX: 'auto' }}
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
                            fontSize: '24px',
                            borderTopLeftRadius: '12px',
                            borderBottomLeftRadius: '12px',
                            backgroundColor: '#e0e0e0',
                        }}
                    >
                        Задача
                    </TableCell>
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
                { submissions.map((submission, index) => {
                    const { timestamp, verdict, points } = submission
                    return (
                    <TableRow
                    key={submission.submission_id}
                    sx={{
                        borderTop: index === 0 ? '1px solid #444' : undefined,
                        borderBottom: index === submissions.length - 1 ? '1px solid #444' : undefined,
                    }}
                    >
                    <TableCell sx={{ whiteSpace: 'pre-line', fontSize : '20px' }} >{taskName.length > 20 ? taskName.slice(0, 17) + '...' : taskName}</TableCell>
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
                            <Link component="button" type="button" underline="always" onClick={() => setSelected(submission)}>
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
