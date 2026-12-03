import type { Client, Pool } from "pg";
import type { Language, Submission } from "../Submission";
import { sqlPool } from "./sqlPool";

const script = `
    SELECT * FROM submissions;
`

export async function getSubmissions(connection : Pool | Client = sqlPool) {
    const result = await connection.query(script)

    const submissions = result.rows.map(({ language, ...row }: Omit<Submission, 'language'> & { language?: Language | null }) =>
        language == null ? row : { ...row, language })

    return submissions
}
