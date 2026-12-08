import crypto from 'node:crypto'
import type { NextFunction, Request, Response } from 'express'
import type { Types } from 'mongoose'
import { Session } from '../models/Session.js'

export const SESSION_COOKIE = 'moves_session'

const SESSION_DAYS = 30

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex')
}

function cookieOptions(expires?: Date) {
  return {
    httpOnly: true, 
    sameSite: 'lax' as const, 
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    expires,
  }
}


export async function startSession(res: Response, userId: Types.ObjectId): Promise<void> {
  const token = crypto.randomBytes(32).toString('base64url')
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000)

  await Session.create({ tokenHash: hashToken(token), userId, expiresAt })
  res.cookie(SESSION_COOKIE, token, cookieOptions(expiresAt))
}


export async function endSession(req: Request, res: Response): Promise<void> {
  const token: unknown = req.cookies?.[SESSION_COOKIE]
  if (typeof token === 'string') {
    await Session.deleteOne({ tokenHash: hashToken(token) })
  }
  res.clearCookie(SESSION_COOKIE, cookieOptions())
}


export async function requireUser(req: Request, res: Response, next: NextFunction): Promise<void> {
  const token: unknown = req.cookies?.[SESSION_COOKIE]
  if (typeof token !== 'string') {
    res.status(401).json({ error: 'not_logged_in' })
    return
  }

  const session = await Session.findOne({
    tokenHash: hashToken(token),
    expiresAt: { $gt: new Date() },
  })
  if (!session) {
    res.clearCookie(SESSION_COOKIE, cookieOptions())
    res.status(401).json({ error: 'session_expired' })
    return
  }

  res.locals.userId = session.userId
  next()
}