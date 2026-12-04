import { Typography } from '@mui/material'
import { parseInline, parseText } from '../textParser/parseText'
import MappedText from './MappedText'
import CodeInTextView from './CodeInTextView'

export default function UrlText({ children }: { children: string }) {
    return <div className="task-statement">
        {parseText(children).map((part, index) => {
            if (typeof part === 'string') {
                return <MappedText key={index} splitParts={parseInline(part)} />
            }
            if ('plain' in part) {
                return <MappedText key={index} splitParts={[part.plain]} color="#000" />
            }
            if ('heading' in part) {
                return <Typography key={index} component={`h${part.level}` as 'h2' | 'h3' | 'h4' | 'h5' | 'h6'}
                    variant="h5" marginBlock="16px 8px">
                    {part.heading}
                </Typography>
            }
            if ('code' in part) {
                return <CodeInTextView key={index} language={part.language}>{part.code}</CodeInTextView>
            }
            return <Typography component="ul" key={index} marginBlock="12px">
                {part.ul.map((item, itemIndex) => {
                    if (typeof item === 'object' && 'code' in item) {
                        return <li key={itemIndex}><CodeInTextView>{item.code}</CodeInTextView></li>
                    }
                    return <MappedText key={itemIndex} splitParts={typeof item === 'string' ? parseInline(item) : item}
                        li />
                })}
            </Typography>
        })}
    </div>
}
