import 'dotenv/config'
import cors from 'cors'
import express, { type RequestHandler } from 'express'
import { setTimeout as delay } from 'node:timers/promises'
import { authenticateInternal } from './authenticate/authenticateInternal'
import { authenticateTeacher } from './authenticate/authenticateTeacher'
import { metricsMiddleware } from './controllers/metrics'
import logger from './logger/logger'
import { initDB } from './sql/initdb'
import { sqlPool } from './sql/sqlPool'

const app = express()
app.use(cors({
    origin: ['http://localhost:5173', 'https://riscvcourse.ru', 'https://www.riscvcourse.ru', 'http://riscvcourse.ru'],
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
}))
app.use(express.json())
app.use(metricsMiddleware)

export function registerRoute(method: 'get' | 'post' | 'put' | 'delete', path: string, handler: RequestHandler, access?: 'internal' | 'teacher') {
    if (access === 'internal') app[method](path, authenticateInternal, handler)
    else if (access === 'teacher') app[method](path, authenticateTeacher, handler)
    else app[method](path, handler)
}

async function connectWithRetry() {
    for (let attempt = 1; ; attempt++) {
        try {
            await sqlPool.query('SELECT 1')
            return
        } catch (error) {
            if (attempt === 15) throw error
            logger.info(`Не удалось подключиться к БД, попытка ${attempt}/15`)
            await delay(2000)
        }
    }
}

export async function startServer() {
    try {
        await connectWithRetry()
        await initDB(sqlPool)
        const port = Number(process.env.PORT || 3004)
        const server = app.listen(port, () => logger.info(`Submission Service running on port ${port}`))
        const stop = () => server.close(() => void sqlPool.end())
        process.once('SIGINT', stop)
        process.once('SIGTERM', stop)
    } catch (error) {
        logger.error(`Failed to initialize submission database: ${String(error)}`)
        await sqlPool.end()
        process.exitCode = 1
    }
}
