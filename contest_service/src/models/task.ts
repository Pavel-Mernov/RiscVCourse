export interface ChoiceAnswers {
  correct_answer: number, // индекс правильного ответа
  answers: string[], // все ответы
  points?: number
  attempts?: number
}

export interface MultichoiceAnswers {
  answers: {
    answer: string,
    is_correct: boolean
  }[]

  points?: number
  attempts?: number
}

export const languages = ['riscv', 'asm', 'python3', 'js', 'ts', 'jn', 'java', 'kotlin', 'c', 'c++', 'c#', 'php', 'go', 'rust'] as const
export type Language = typeof languages[number]

export type Test = {
  input?: string
  output: string
}

export type CodeData = {
  time_limit_ms?: number
  memory_limit_kb?: number
  points?: number
  attempts?: number
  previewTests?: Test[]

  languages?: Language[]
  input_data_format?: string
  output_data_format?: string
} & ({
  tests?: string[]
  solutions?: Partial<Record<Language, string>>
} | {
  tests?: Test[]
  solutions?: never
})

export interface TextAnswer {
  correct_answers: string[]
  points?: number
  attempts?: number
}

export type Task = {
  id: string
  contest_id: string
  name: string
  number_in_contest?: number
  learning_topic?: string
  text: string
} & (
  {
    answer_type?: null
  } |
  {
    answer_type: 'choice'
    task_data: ChoiceAnswers | MultichoiceAnswers
  } |
  {
    answer_type: 'text'
    task_data: TextAnswer
  } |
  {
    answer_type: 'code'
    task_data: CodeData
  }
)

// Only legacy records may store ready-made pairs. New tasks need a reference.
export type NewCodeData = CodeData & {
  tests: string[]
  solutions: Partial<Record<Language, string>>
}

type CreateFields<T extends Task> = T extends { answer_type: 'code' }
  ? Omit<T, 'id' | 'contest_id' | 'task_data'> & { task_data: NewCodeData }
  : Omit<T, 'id' | 'contest_id'>

export type TaskCreate = CreateFields<Task>
