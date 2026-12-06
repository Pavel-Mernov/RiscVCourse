import type { Client, Pool } from 'pg'
import { submissionLanguages } from '../Submission'

const allowedLanguages = submissionLanguages.map(language => `'${language}'`).join(', ')

const script = `
    CREATE TABLE IF NOT EXISTS submissions (
    submission_id    VARCHAR(255) PRIMARY KEY,
    task_id          VARCHAR(255) NOT NULL,
    student_id       VARCHAR(255) NOT NULL,
    timestamp        TIMESTAMP    NOT NULL,
    text             JSONB        NOT NULL,
    verdict          VARCHAR(2),
    points           NUMERIC,
    CONSTRAINT verdict_check CHECK (verdict IN ('OK', 'WA', 'RE', 'TL', 'IG') OR verdict IS NULL)
    );
    CREATE INDEX IF NOT EXISTS submissions_student_task_idx ON submissions (student_id, task_id);
    ALTER TABLE submissions ADD COLUMN IF NOT EXISTS language TEXT;
    DO $$
    BEGIN
        IF NOT EXISTS (
            SELECT 1 FROM pg_constraint
            WHERE conrelid = 'submissions'::regclass AND conname = 'submission_language_check'
        ) THEN
            ALTER TABLE submissions ADD CONSTRAINT submission_language_check
                CHECK (language IN (${allowedLanguages}));
        END IF;
    END;
    $$;
`

export async function initDB(connection : Pool | Client) {
    await connection.query(script)
}
