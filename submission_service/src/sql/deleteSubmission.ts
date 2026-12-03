import type { Client, Pool } from "pg";

export async function deleteSubmission(submission_id : string, connection : Pool | Client) {
    const query = `
    DELETE FROM submissions
    WHERE submission_id = $1;
    `

    await connection.query(query, [submission_id])
}
