import { Typography } from '@mui/material'
import Link from '@mui/material/Link'
import type { InlinePart } from '../textParser/parseText'
import CodeInTextView from './CodeInTextView'

export default function MappedText({ splitParts, li, fontSize }: {
    splitParts: InlinePart[]
    li?: boolean
    fontSize?: string
}) {
    return <Typography component={li ? 'li' : 'p'} variant="body1" fontSize={fontSize}
        marginBottom={li ? '5px' : '12px'} sx={{ whiteSpace: 'pre-line' }}>
        {splitParts.map((part, index) => {
            if (typeof part === 'string') return part
            if ('code' in part) return <CodeInTextView key={index} inline>{part.code}</CodeInTextView>
            if ('bold' in part) return <strong key={index}>{part.bold}</strong>
            return <Link key={index} href={part.url} target="_blank" rel="noopener noreferrer" underline="hover">
                {part.url}
            </Link>
        })}
    </Typography>
}
