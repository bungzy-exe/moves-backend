import { Router } from 'express'
import { z } from 'zod'
import { requireUser } from '../auth/sessions.js'
import { PLACE_KINDS, Place } from '../models/Place.js'
import { Journey } from '../models/Journey.js'
import { UsualJourney } from '../models/UsualJourney.js'

export const placesRouter = Router()
placesRouter.use(requireUser)

const roundPoint = (value: number) => Math.round(value * 1000) / 1000
  
export const NewPlaceSchema = z.object({
  name: z.string().trim().min(1).max(60),
  address: z.string().trim().max(200).nullish(),
  kind: z.enum(PLACE_KINDS).nullish(),
  lat: z.number().min(-90).max(90).nullish(),
  lon: z.number().min(-180).max(180).nullish(),
})
.refine((place) => (place.lat == null) === (place.lon == null), {
    message: 'lat and lon go together',
  })

placesRouter.get('/', async (_req, res) => {
  const places = await Place.find({ userId: res.locals.userId }).sort({ createdAt: 1 })
  res.json({ places })
})

export function placeFields(data: z.infer<typeof NewPlaceSchema>) {
  return {
    name: data.name,
    address: data.address ?? null,
    kind: data.kind ?? undefined,
    lat: data.lat == null ? null : roundPoint(data.lat),
    lon: data.lon == null ? null : roundPoint(data.lon),
  }
}

placesRouter.post('/', async (req, res) => {
  const parsed = NewPlaceSchema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'invalid_input' })
    return
  }

  const place = await Place.create({ userId: res.locals.userId, ...placeFields(parsed.data) })
  res.status(201).json({ place })
})

const ObjectIdSchema = z.string().regex(/^[a-f0-9]{24}$/)

placesRouter.put('/:id', async (req, res) => {
  const id = ObjectIdSchema.safeParse(req.params.id)
  const parsed = NewPlaceSchema.safeParse(req.body)
  if (!id.success) {
    res.status(404).json({ error: 'not_found' })
    return
  }
  if (!parsed.success) {
    res.status(400).json({ error: 'invalid_input' })
    return
  }

  const { name, address, lat, lon } = placeFields(parsed.data)
  const place = await Place.findOneAndUpdate(
    { _id: id.data, userId: res.locals.userId },
    { name, address, lat, lon },
    { returnDocument: 'after' },
  )
  if (!place) {
    res.status(404).json({ error: 'not_found' })
    return
  }
  res.json({ place })
})

placesRouter.delete('/:id', async (req, res) => {
  const id = ObjectIdSchema.safeParse(req.params.id)
  const place = id.success
    ? await Place.findOne({ _id: id.data, userId: res.locals.userId })
    : null
  if (!place) {
    res.status(404).json({ error: 'not_found' })
    return
  }

  const inUse = await UsualJourney.countDocuments({
    userId: res.locals.userId,
    $or: [{ fromPlaceId: place._id }, { toPlaceId: place._id }],
  })
  if (inUse > 0) {
    res.status(409).json({ error: 'place_in_use', count: inUse })
    return
  }

  await Journey.updateMany({ userId: res.locals.userId, fromPlaceId: place._id }, { $set: { fromPlaceId: null } })
  await Journey.updateMany({ userId: res.locals.userId, toPlaceId: place._id }, { $set: { toPlaceId: null } })
  await place.deleteOne()
  res.status(204).end()
})
