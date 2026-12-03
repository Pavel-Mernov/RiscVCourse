// Типы
export type Verdict = 'OK' | 'WA' | 'RE' | 'TL' | 'IG' | 'PS';

export const submissionLanguages = ['riscv', 'asm', 'python3', 'js', 'ts', 'jn', 'java', 'kotlin', 'c', 'c++', 'c#', 'php', 'go', 'rust'] as const
export type Language = typeof submissionLanguages[number]

export interface Submission {
  submission_id: string;
  task_id: string;
  student_id: string;
  timestamp: string; // ISO string
  text: string | string[];
  language?: Language | undefined;
  verdict?: Verdict | undefined;
  points?: number | undefined;
}
