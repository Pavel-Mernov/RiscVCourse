import type { Client, Pool } from "pg";
import type { Submission } from "../Submission";
import { sqlPool } from "./sqlPool";

export async function createSubmission(submission : Submission, connection : Pool | Client = sqlPool) {
    
    const { submission_id, task_id, student_id, timestamp, text, verdict, points, language } = submission

    const query = `
        INSERT INTO submissions(submission_id, task_id, student_id, timestamp, text, verdict, points, language)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8);
    `

    // pg sends strings and arrays as SQL values. The text column expects JSON.
    await connection.query(query, [submission_id, task_id, student_id, timestamp, JSON.stringify(text), verdict, points, language])
}
