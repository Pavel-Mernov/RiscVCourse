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

export type CodeTests = string[] | Test[]

export function manualTests(tests: CodeTests): tests is Test[] {
  return tests.length > 0 && typeof tests[0] !== 'string'
}

// Older local drafts used expected_output for ready-made answers.
export function referenceInputs(tests: CodeTests): string[] {
  return manualTests(tests) ? tests.map(pair => pair.input ?? '') : tests
}

export function draftTests(tests: CodeTests): CodeTests {
  if (!manualTests(tests)) return tests
  return tests.map((test: Test & { expected_output?: string }) => ({
    input: test.input ?? '', output: test.output ?? test.expected_output ?? '',
  }))
}

export function codePayload(data: CodeData & { tests_shown?: number }, tests: CodeTests): CodeData {
  const { solutions, tests_shown, ...fields } = data
  if (manualTests(tests)) {
    const previewTests = fields.previewTests ?? (tests_shown !== undefined ? tests.slice(0, tests_shown) : [])
    return { ...fields, tests, previewTests }
  }
  return { ...fields, tests, solutions }
}
