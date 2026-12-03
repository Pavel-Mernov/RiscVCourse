import { Pool } from "pg";

export const sqlPool = new Pool({
    user : process.env.DB_USER ?? 'pavel_mernov',
    password : process.env.DB_PASSWORD ?? '0867',
    database: process.env.DB_NAME ?? 'submission_database',
    host : process.env.DB_HOST ?? 'submission-db',
    port : Number(process.env.DB_PORT ?? 5432)
})
