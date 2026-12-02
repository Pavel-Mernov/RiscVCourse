export const codeLanguages = [
    { id: 'riscv', label: 'RISC-V' },
    { id: 'asm', label: 'Assembly x64 (NASM)' },
    { id: 'python3', label: 'Python 3' },
    { id: 'js', label: 'JavaScript' },
    { id: 'ts', label: 'TypeScript' },
    { id: 'jn', label: 'JunoScript' },
    { id: 'java', label: 'Java' },
    { id: 'kotlin', label: 'Kotlin' },
    { id: 'c', label: 'C' },
    { id: 'c++', label: 'C++' },
    { id: 'c#', label: 'C#' },
    { id: 'php', label: 'PHP' },
    { id: 'go', label: 'Go' },
    { id: 'rust', label: 'Rust' },
] as const

export type CodeLanguage = typeof codeLanguages[number]['id']

// Keep in sync with the languages accepted by check_service.
export const checkableCodeLanguages: ReadonlySet<CodeLanguage> = new Set(['riscv', 'python3'])
