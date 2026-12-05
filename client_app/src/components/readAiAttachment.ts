const maxAttachmentBytes = 16 * 1024
const maxDocumentBytes = 5 * 1024 * 1024
class AttachmentLimitError extends Error {}

async function readPdf(buffer: ArrayBuffer) {
    const { getDocument, GlobalWorkerOptions } = await import('pdfjs-dist')
    GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString()
    const loadingTask = getDocument({ data: buffer, useWasm: false })
    try {
        const pdf = await loadingTask.promise
        if (pdf.numPages > 100) throw new AttachmentLimitError('PDF должен содержать не больше 100 страниц.')
        const pages: string[] = []
        const encoder = new TextEncoder()
        let size = 0
        for (let number = 1; number <= pdf.numPages; number++) {
            const page = await pdf.getPage(number)
            const { items } = await page.getTextContent()
            const text = items.map(item => 'str' in item ? item.str + (item.hasEOL ? '\n' : ' ') : '').join('').trim()
            if (text) {
                size += encoder.encode(text).byteLength + (pages.length ? 2 : 0)
                if (size > maxAttachmentBytes) throw new AttachmentLimitError('Текст вложения должен занимать не больше 16 КБ.')
                pages.push(text)
            }
        }
        return pages.join('\n\n')
    } finally {
        await loadingTask.destroy()
    }
}

export async function readAiAttachment(file: File) {
    const extension = file.name.split('.').pop()?.toLowerCase()
    if (extension === 'doc') throw new Error('Сохраните документ Word в формате .docx и прикрепите его снова.')
    const isDocument = extension === 'docx' || extension === 'pdf'
    if (file.size > (isDocument ? maxDocumentBytes : maxAttachmentBytes)) {
        throw new Error(isDocument ? 'Размер документа должен быть не больше 5 МБ.' : 'Размер файла должен быть не больше 16 КБ.')
    }

    let text: string
    try {
        const buffer = await file.arrayBuffer()
        if (extension === 'docx') {
            const { extractRawText } = await import('mammoth')
            text = (await extractRawText({ arrayBuffer: buffer })).value
        } else if (extension === 'pdf') {
            text = await readPdf(buffer)
        } else {
            text = new TextDecoder('utf-8', { fatal: true }).decode(buffer)
        }
    } catch (error) {
        if (error instanceof AttachmentLimitError) throw error
        throw new Error(isDocument ? 'Не удалось прочитать документ. Проверьте файл и защиту паролем.'
            : 'Выберите текстовый файл в кодировке UTF-8.')
    }
    if (!text.trim() || Array.from(text).some(char => char < ' ' && !'\t\r\n'.includes(char))) {
        throw new Error(extension === 'pdf' ? 'В PDF нет извлекаемого текста. Для скана понадобится распознавание текста.'
            : 'В файле нет доступного текста.')
    }
    if (new TextEncoder().encode(text).byteLength > maxAttachmentBytes) {
        throw new Error('Текст вложения должен занимать не больше 16 КБ.')
    }
    return text
}

