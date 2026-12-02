
export interface Contest {
  id: string
  deadline?: string
  authorized_only ?: boolean
  paid_access?: boolean
  canRead ?:  string[] // students' and teachers' emails who can read the contest, all / authorized if empty
  canWrite :  string[] // teachers' emails who can write the contest, at least the author's email
  title: string
  description?: string
  number?: number
  is_active: boolean
}

export type ContestCreate = Omit<Contest, 'id' | 'canWrite'> & { canWrite?: string[] }
