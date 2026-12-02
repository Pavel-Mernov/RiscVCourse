import { Client, Pool } from "pg";
import type { Submission } from "../controllers/submissionController";
import { sqlPool } from "./sqlPool";

export async function createSubmission(submission : Submission, connection : Pool | Client = sqlPool) {
    
    const { submission_id, task_id, student_id, timestamp, text, verdict, points } = submission

    const query = `
        INSERT INTO submissions(submission_id, task_id, student_id, timestamp, text, verdict, points)
        VALUES ($1, $2, $3, $4, $5, $6, $7);
    `

    // pg sends strings and arrays as SQL values. The text column expects JSON.
    await connection.query(query, [submission_id, task_id, student_id, timestamp, JSON.stringify(text), verdict, points])
}
