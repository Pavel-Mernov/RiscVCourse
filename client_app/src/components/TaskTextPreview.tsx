import UrlText from './urlText'

export default function TaskTextPreview({ text }: { text: string }) {
    if (!text.trim()) return null
    return <details>
        <summary>Предпросмотр условия</summary>
        <UrlText>{text}</UrlText>
    </details>
}
