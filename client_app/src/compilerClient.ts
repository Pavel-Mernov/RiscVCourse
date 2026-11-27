interface CompileRequest {
    code: string
    input?: string
    timeout?: number
}

interface RegisterState {
    bank: string
    name: string
    hexValue: string
}

interface CompileResult {
    output: string
    error: string
    registers: RegisterState[]
}

export async function compile(url: string, request: CompileRequest): Promise<CompileResult> {
    const payload = new TextEncoder().encode(JSON.stringify({
        code: request.code,
        input: request.input,
        timeoutMs: request.timeout,
    }))
    const frame = new Uint8Array(5 + payload.length)
    new DataView(frame.buffer).setUint32(1, payload.length)
    frame.set(payload, 5)
    const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/grpc-web+json', 'X-Grpc-Web': '1' },
        body: frame,
        signal: AbortSignal.timeout(120_000),
    })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)

    const buffer = await response.arrayBuffer()
    const view = new DataView(buffer)
    const decoder = new TextDecoder()
    let status = response.headers.get('grpc-status')
    let message = response.headers.get('grpc-message')
    let result: Partial<CompileResult> | undefined
    for (let offset = 0; offset < buffer.byteLength;) {
        if (buffer.byteLength - offset < 5) throw new Error('Неполный заголовок gRPC-Web')
        const flags = view.getUint8(offset)
        const size = view.getUint32(offset + 1)
        offset += 5
        if (size > buffer.byteLength - offset) throw new Error('Неполный ответ gRPC-Web')
        const body = decoder.decode(new Uint8Array(buffer, offset, size))
        offset += size

        if (flags === 0) {
            result = JSON.parse(body)
        } else if (flags === 128) {
            for (const line of body.split('\r\n')) {
                const separator = line.indexOf(':')
                const value = line.slice(separator + 1).trim()
                switch (line.slice(0, separator).toLowerCase()) {
                    case 'grpc-status': status = value; break
                    case 'grpc-message': message = value; break
                }
            }
        } else {
            throw new Error('Неподдерживаемый формат ответа gRPC-Web')
        }
    }
    if (status !== '0' || !result) {
        throw new Error(message ? decodeURIComponent(message) : `Ошибка gRPC (${status ?? '?'})`)
    }
    return { output: result.output ?? '', error: result.error ?? '', registers: result.registers ?? [] }
}
