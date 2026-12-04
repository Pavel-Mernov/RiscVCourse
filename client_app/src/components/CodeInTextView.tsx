import { Typography } from '@mui/material'

export default function CodeInTextView({ children, inline, language }: {
    children: string
    inline?: boolean
    language?: string
}) {
    if (inline) {
        return <Typography component="code" sx={{ px: 0.5, bgcolor: '#edf0ef', borderRadius: 1, fontFamily: 'monospace' }}>
            {children}
        </Typography>
    }
    return <Typography component="pre" sx={{
        p: 2, my: 1, bgcolor: '#152538', color: '#fff', borderRadius: 2,
        whiteSpace: 'pre', overflowX: 'auto', fontFamily: 'monospace', fontSize: '0.95rem',
    }}>
        <code data-language={language}>{children}</code>
    </Typography>
}
