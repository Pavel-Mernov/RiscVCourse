export type RequestOptions = {
  method?: string
  headers?: { [key: string]: string }
  body?: { [key: string]: any }
}

export type UpstreamResult = {
  status?: number
  error?: string
  output?: string
  contest_id?: string
  submission_id?: string
  answer_type?: string
  task_data?: any
  [key: string]: any
}

export function startServer(handler: (request: any) => Promise<any>): void
export function requestJson(url: string, options?: RequestOptions): Promise<UpstreamResult>
export function compileCode(url: string, request: { code?: string, input?: string, language?: string, timeout?: number, deadline?: number }): Promise<UpstreamResult>
export function checkDeadline(timeout: number): number
export function isCompileOnly(language?: string): boolean
export function hasRunner(language?: string): boolean
export function checkWithRunner(language: string | undefined, code: string | undefined, tests: { input?: string, expected_output: string }[], timeout: number): Promise<string>
export function compileArtifact(url: string, language: string | undefined, code: string | undefined, timeout: number): Promise<{ kind: 'compilation', success: boolean, diagnostics: string }>
export function contestUrl(): string
export function submissionUrl(): string
export function compilerUrl(language?: string): string
export function allowsCodeLanguage(languages?: string[], language?: string): boolean
export function internalToken(): string
export function encode(value: string): string
export function trim(value?: string): string
export function timeoutFor(value?: number): number
export function isExpired(value: string): boolean
export function correctAnswerNumbers(answers?: any[]): number[]
export function sameNumberSet(left?: number[], right?: number[]): boolean
export function hasTrimmedAnswer(answers?: string[], answer?: string): boolean
export function submissionText(body: { [key: string]: any }, task: { [key: string]: any }): string | string[]
export function withVerdict(submission: { [key: string]: any }, verdict: string, points?: number): { [key: string]: any }
