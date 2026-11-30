import type { Contest } from '../models/contest'
import { contests } from './db'

export function getContests() {
  return contests.find<Contest>({}, { projection: { _id: 0 } }).toArray()
}

export async function createContest(contest: Contest) {
  await contests.insertOne({ ...contest })
}

export async function updateContest(contest: Contest) {
  await contests.replaceOne({ id: contest.id }, contest)
}

export async function deleteContest(id: string) {
  await contests.deleteOne({ id })
}
