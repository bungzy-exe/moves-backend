import express, { type ErrorRequestHandler } from 'express'
import cors from 'cors'
import cookieParser from 'cookie-parser'
import mongoose from 'mongoose'
import { authRouter } from './routes/auth.js'
import { placesRouter } from './routes/places.js'
import { daysRouter } from './routes/days.js'
import { journeysRouter } from './routes/journeys.js'
import { usualJourneysRouter } from './routes/usualJourneys.js'

const app = express()
app.use(cors({ origin: process.env.CLIENT_ORIGIN }))
app.use(express.json())
app.use(cookieParser())

app.get('/api/health', (_req, res) => {
  const connected = mongoose.connection.readyState === 1
  res.json({ status: 'ok', database: connected ? 'connected' : 'not connected' })
})

app.use('/api/auth', authRouter)
app.use('/api/places', placesRouter)
app.use('/api/usual-journeys', usualJourneysRouter)
app.use('/api/journeys', journeysRouter)
app.use('/api/days', daysRouter)

const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  if (error.type === 'entity.parse.failed') {
    res.status(400).json({ error: 'invalid_json' })
    return
  }
  console.error(error)
  res.status(500).json({ error: 'server_error' })
}
app.use(errorHandler)

const port = Number(process.env.PORT ?? 3000)

try {
  await mongoose.connect(process.env.MONGODB_URI ?? '')
  console.log('Connected to MongoDB')
} catch (error) {
  console.error('Could not connect to MongoDB:', (error as Error).message)
}

app.listen(port, () => {
  console.log(`Backend running on http://localhost:${port}`)
})