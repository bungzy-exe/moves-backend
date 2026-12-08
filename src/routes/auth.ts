import { hash, verify } from '@node-rs/argon2'
import { Router } from 'express'
import { endSession, requireUser, startSession } from '../auth/sessions.js'
import { User } from '../models/User.js'

export const authRouter = Router()

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const MIN_PASSWORD_LENGTH = 8
const MAX_PASSWORD_LENGTH = 256

const DUMMY_HASH = await hash('not-a-real-password')

function readCredentials(body: unknown): { email: string; password: string } | null {
  const { email, password } = (body ?? {}) as { email?: unknown; password?: unknown }
  if (typeof email !== 'string' || typeof password !== 'string') return null

  const cleanEmail = email.trim().toLowerCase()
  if (!EMAIL_PATTERN.test(cleanEmail)) return null
  if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) return null

  return { email: cleanEmail, password }
}

authRouter.post('/register', async (req, res) => {
  const credentials = readCredentials(req.body)
  if (!credentials) {
    res.status(400).json({ error: 'invalid_input' })
    return
  }

  if (await User.exists({ email: credentials.email })) {
    res.status(409).json({ error: 'email_in_use' })
    return
  }

  const passwordHash = await hash(credentials.password)
  const user = await User.create({ email: credentials.email, passwordHash })

  await startSession(res, user._id)
  res.status(201).json({ user: { id: user.id, email: user.email } })
})

authRouter.post('/login', async (req, res) => {
  const credentials = readCredentials(req.body)
  const user = credentials ? await User.findOne({ email: credentials.email }) : null

  const passwordMatches = await verify(user?.passwordHash ?? DUMMY_HASH, credentials?.password ?? '')
  if (!user || !passwordMatches) {
    res.status(401).json({ error: 'wrong_email_or_password' })
    return
  }

  await startSession(res, user._id)
  res.json({ user: { id: user.id, email: user.email } })
})

authRouter.post('/logout', async (req, res) => {
  await endSession(req, res)
  res.status(204).end()
})

authRouter.get('/me', requireUser, async (_req, res) => {
  const user = await User.findById(res.locals.userId)
  if (!user) {
    res.status(401).json({ error: 'not_logged_in' })
    return
  }
  res.json({ user: { id: user.id, email: user.email } })
})