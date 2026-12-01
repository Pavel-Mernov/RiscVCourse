import logger from './logger/logger'

import dotenv from 'dotenv'

dotenv.config()

export const JWT_SECRET = process.env.JWT_SECRET ?? 'jwt-secret'

import express from 'express'
import contestsRouter from './routes/contests/contests'
import tasksRouter from './routes/contests/tasks'
import testsRouter from './routes/contests/tests'
import { initDB, mongoClient } from './mongo/db'
import cors from 'cors'


import { getMetrics, requestCounterFunction } from './routes/metrics'



const app = express()

/*
const allowedOrigins = [
  'http://localhost:5173',
  'https://riscvcourse.ru',
  'https://www.riscvcourse.ru',
  'http://riscvcourse.ru'  
];

const originFunction = (origin : any, callback : any) => {

    if (!origin || allowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
      callback(new Error('Not allowed by CORS'));
    }

}

const corsOptions = {
  origin: originFunction,
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'], // необходимые методы
  allowedHeaders: ['Content-Type', 'Authorization'],
}

app.use(cors(corsOptions));

app.options('*', cors(corsOptions));

*/

app.use(requestCounterFunction);

app.use(express.json())
app.use('/api', contestsRouter, tasksRouter, testsRouter)

// Маршрут для отдачи метрик в Prometheus-формате
app.get('/metrics', getMetrics);

// console.log(`JWT Secret: ${JWT_SECRET}`)

async function connectWithRetry(retries = 15, delay = 2000) {
  for (let i = 0; i < retries; i++) {
    try {
      await mongoClient.connect()
      return
    } catch (err) {
      logger.error(`Не удалось подключиться к БД, попытка ${i+1}/${retries}`)
      await new Promise(res => setTimeout(res, delay))
    }
  }

  const error = 'Не удалось подключиться к базе после нескольких попыток'

  logger.error(error)
  throw new Error(error)
}



await connectWithRetry()
    .then(initDB)
    .then(() => {
        const port = process.env.PORT || 3002
        app.listen(port, () => logger.info(`Contest Service running on port ${port}`))
    })
    .catch(async error => {
      logger.error(error)
      await mongoClient.close()
      process.exitCode = 1
    })



for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    await mongoClient.close()
    process.exit(0)
  })
}
