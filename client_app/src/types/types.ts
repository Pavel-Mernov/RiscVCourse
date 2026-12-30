export interface Contest {
  id: string
  deadline?: string 
  title: string
  number?: number
  description?: string
  authorized_only ?: boolean
  paid_access?: boolean
  is_active : boolean
}

export type AnswerType = 'theory' | 'choice' | 'multichoice' | 'text' | 'code'

export type AnswerTypeNames = {
    [answer_type in AnswerType] : string
}

export type TaskAnswers = {
    choice : ChoiceAnswers,
    multichoice : MultichoiceAnswers
    text : TextAnswer
    code : CodeData
}

export const defaultTaskAnswers : TaskAnswers = {
    choice : {
        correct_answer: 0,
        answers: [''],
    },
    multichoice : {
        answers: [{
            answer: "",
            is_correct: false
        }]
    },
    text : {
        correct_answers : ['']
    },
    code : {}
} as const

export interface ChoiceAnswers {
  correct_answer : number,
  answers : [string, ...string[]], // все ответы
  points?: number
}

export interface MultichoiceAnswer {
    answer : string
    is_correct : boolean
}

export interface MultichoiceAnswers {
  answers : [
    MultichoiceAnswer,
    ...MultichoiceAnswer[]],
    
  points?: number
}

export interface CodeData {
  tests?: CodeTests
  solutions?: Record<string, string>
  languages?: string[]
  time_limit_ms?: number
  memory_limit_kb?: number
  points?: number
  attempts?: number
  previewTests?: Test[]
  input_data_format ?: string
  output_data_format ?: string
}

export interface TextAnswer {
  correct_answers : [string, ...string[]]
  points?: number
  attempts?: number
}

export interface TaskCreate {

  contest_id: string
  name: string
  number_in_contest?: number
  learning_topic?: string
  text: string
  
  answer_type?: AnswerType | null
  
  task_data ?: CodeData | ChoiceAnswers | MultichoiceAnswers | TextAnswer
}

export type Task = TaskCreate & { id : string }

export interface Test {
  input?: string
  output: string
}

export type CodeTests = string[]

// Local storage may still contain drafts from the old editor.
export function referenceInputs(tests: (string | { input?: string | null })[]): CodeTests {
  return tests.map(test => typeof test === 'string' ? test : test.input ?? '')
}

export function codePayload(data: CodeData & { tests_shown?: number; expected_outputs?: string[] }, tests: CodeTests): CodeData {
  const payload = { ...data, tests }
  delete payload.tests_shown
  delete payload.expected_outputs
  return payload
}

export function codeValidationError(data: CodeData, tests: CodeTests) {
  if (!Object.values(data.solutions ?? {}).some(code => code.trim())) return 'Добавьте эталонное решение.'
  if (!tests.length) return 'Добавьте хотя бы один проверочный тест.'
  return ''
}
