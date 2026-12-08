import { Router } from 'express'
import { z } from 'zod'
import { requireUser } from '../auth/sessions.js'
import { Place } from '../models/Place.js'

export const placesRouter = Router()
placesRouter.use(requireUser)

export const NewPlaceSchema = z.object({
  name: z.string().trim().min(1).max(60),
  address: z.string().trim().max(200).nullish(),
})

placesRouter.get('/', async (_req, res) => {
  const places = await Place.find({ userId: res.locals.userId }).sort({ createdAt: 1 })
  res.json({ places })
})

placesRouter.post('/', async (req, res) => {
  const parsed = NewPlaceSchema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'invalid_input' })
    return
  }

  const place = await Place.create({
    userId: res.locals.userId,
    name: parsed.data.name,
    address: parsed.data.address ?? null,
  })
  res.status(201).json({ place })
})