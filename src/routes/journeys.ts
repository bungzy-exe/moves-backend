import { Router } from 'express'
import type { Types } from 'mongoose'
import { z } from 'zod'
import { requireUser } from '../auth/sessions.js'
import { Journey } from '../models/Journey.js'
import { NoTravelDay } from '../models/NoTravelDay.js'
import { Place } from '../models/Place.js'
import { DAYS, UsualJourney } from '../models/UsualJourney.js'
import { NewPlaceSchema, placeFields } from './places.js'
import { LegSchema, PurposesSchema } from './usualJourneys.js'

export const journeysRouter = Router()

export function todayKey() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Vienna' }).format(new Date())
}

export function isLaterToday(date: string, startTime: string | null | undefined) {
  if (date !== todayKey() || !startTime) return false
  const now = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Vienna',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date())
  return startTime > now
}

export function isRealDate(value: string) {
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}

export const DateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(isRealDate)
journeysRouter.use(requireUser)

export const ObjectIdSchema = z.string().regex(/^[a-f0-9]{24}$/)

const JourneyPlaceSchema = z.union([
  z.object({ placeId: ObjectIdSchema }),
  NewPlaceSchema.extend({ save: z.boolean().default(false) }),
])

const NewJourneySchema = z.object({
  date: DateSchema,
  startTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .nullish(),
  from: JourneyPlaceSchema,
  to: JourneyPlaceSchema,
  legs: z.array(LegSchema).min(1).max(10),
  purposes: PurposesSchema,
  reasons: z.array(z.string().trim().min(1).max(40)).max(10).default([]),
  reasonNote: z.string().trim().max(500).default(''),
  usualJourneyId: ObjectIdSchema.nullish(),
  repeatDays: z.array(z.enum(DAYS)).min(1).max(7).optional(),
})

const AnswerSchema = z.object({
  usualJourneyId: ObjectIdSchema,
  date: DateSchema,
  answer: z.enum(['usual', 'skipped']),
})

const LegDistanceSchema = z.object({ distanceKm: z.number().positive().max(2000) })

type JourneyPlace = z.infer<typeof JourneyPlaceSchema>

async function resolveJourneyPlace(choice: JourneyPlace, userId: Types.ObjectId) {
  if ('placeId' in choice) {
    const place = await Place.findOne({ _id: choice.placeId, userId })
    return place ? { placeId: place._id, name: place.name } : null
  }
  if (!choice.save) {
    return { placeId: null, name: choice.name }
  }
  const existing = await Place.findOne({ userId, name: choice.name })
  const place =
    existing ?? (await Place.create({ userId, ...placeFields(choice) }))
  return { placeId: place._id, name: place.name }
}

journeysRouter.get('/', async (req, res) => {
  const date = DateSchema.safeParse(req.query.date)
  if (!date.success) {
    res.status(400).json({ error: 'invalid_date' })
    return
  }

  const journeys = await Journey.find({
    userId: res.locals.userId,
    date: date.data,
    deletedAt: null,
  }).sort({
    startTime: 1,
    createdAt: 1,
  })
  const noTravel = await NoTravelDay.exists({ userId: res.locals.userId, date: date.data })
  res.json({
    journeys: journeys.filter((journey) => !journey.planned),
    planned: journeys.filter((journey) => journey.planned),
    noTravel: noTravel !== null,
  })
})

journeysRouter.get('/upcoming', async (_req, res) => {
  const planned = await Journey.find({
    userId: res.locals.userId,
    planned: true,
    deletedAt: null,
  }).sort({ date: 1, startTime: 1 })
  res.json({ planned })
})

journeysRouter.post('/', async (req, res) => {
  const parsed = NewJourneySchema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'invalid_input' })
    return
  }

  const userId: Types.ObjectId = res.locals.userId

  let usualJourneyId: Types.ObjectId | null = null
  if (parsed.data.usualJourneyId) {
    const usual = await UsualJourney.findOne({ _id: parsed.data.usualJourneyId, userId })
    if (!usual) {
      res.status(400).json({ error: 'unknown_usual_journey' })
      return
    }
    const answered = await Journey.exists({
      userId,
      usualJourneyId: usual._id,
      date: parsed.data.date,
      deletedAt: null,
    })
    if (answered) {
      res.status(409).json({ error: 'already_answered' })
      return
    }
    usualJourneyId = usual._id
  }

  const repeatDays = usualJourneyId ? undefined : parsed.data.repeatDays
  const keepPlace = (choice: JourneyPlace): JourneyPlace =>
    repeatDays && !('placeId' in choice) ? { ...choice, save: true } : choice
  const from = await resolveJourneyPlace(keepPlace(parsed.data.from), userId)
  const to = await resolveJourneyPlace(keepPlace(parsed.data.to), userId)
  if (!from || !to) {
    res.status(400).json({ error: 'unknown_place' })
    return
  }

  const legs = parsed.data.legs.map((leg) => ({
    ...leg,
    distanceKm: leg.distanceKm ?? null,
    durationMin: leg.durationMin ?? null,
    distanceSource: leg.distanceSource ?? null,
  }))

  if (repeatDays) {
    if (!from.placeId || !to.placeId) {
      res.status(400).json({ error: 'unknown_place' })
      return
    }
    const usual = await UsualJourney.create({
      userId,
      fromPlaceId: from.placeId,
      toPlaceId: to.placeId,
      startTime: parsed.data.startTime ?? null,
      days: [...new Set(repeatDays)],
      purposes: [...new Set(parsed.data.purposes)],
      legs,
    })
    usualJourneyId = usual._id
  }

  const planned =
    parsed.data.date > todayKey() || isLaterToday(parsed.data.date, parsed.data.startTime)
  if (!planned) await NoTravelDay.deleteOne({ userId, date: parsed.data.date })
  const journey = await Journey.create({
    userId,
    date: parsed.data.date,
    startTime: parsed.data.startTime ?? null,
    fromPlaceId: from.placeId,
    fromName: from.name,
    toPlaceId: to.placeId,
    toName: to.name,
    legs,
    reasons: [...new Set(parsed.data.reasons)],
    purposes: [...new Set(parsed.data.purposes)],
    reasonNote: parsed.data.reasons.includes('Other') ? parsed.data.reasonNote : '',
    source: usualJourneyId && !repeatDays ? 'changed' : 'added', 
    usualJourneyId,
    planned,
  })

  res.status(201).json({ journey, usualJourneyAdded: repeatDays !== undefined })
})

journeysRouter.post('/answers', async (req, res) => {
  const parsed = AnswerSchema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'invalid_input' })
    return
  }

  const userId: Types.ObjectId = res.locals.userId
  const usual = await UsualJourney.findOne({ _id: parsed.data.usualJourneyId, userId })
  if (!usual) {
    res.status(400).json({ error: 'unknown_usual_journey' })
    return
  }

  const answered = await Journey.exists({
    userId,
    usualJourneyId: usual._id,
    date: parsed.data.date,
    deletedAt: null,
  })
  if (answered) {
    res.status(409).json({ error: 'already_answered' })
    return
  }

  const [fromPlace, toPlace] = await Promise.all([
    Place.findOne({ _id: usual.fromPlaceId, userId }),
    Place.findOne({ _id: usual.toPlaceId, userId }),
  ])
  if (!fromPlace || !toPlace) {
    res.status(400).json({ error: 'unknown_place' })
    return
  }

  const asUsual = parsed.data.answer === 'usual'
  if (asUsual) await NoTravelDay.deleteOne({ userId, date: parsed.data.date })
  const journey = await Journey.create({
    userId,
    date: parsed.data.date,
    startTime: usual.startTime,
    fromPlaceId: fromPlace._id,
    fromName: fromPlace.name,
    toPlaceId: toPlace._id,
    toName: toPlace.name,
    legs: asUsual
      ? usual.legs.map((leg) => ({
          mode: leg.mode,
          fromName: leg.fromName,
          toName: leg.toName,
          distanceKm: leg.distanceKm,
          durationMin: leg.durationMin,
          distanceSource: leg.distanceSource,
          carType: leg.carType,
          people: leg.people,
        }))
      : [],
      purposes: asUsual ? usual.purposes : [],
    source: parsed.data.answer,
    usualJourneyId: usual._id,
  })

  res.status(201).json({ journey })
})

journeysRouter.get('/:id', async (req, res) => {
  const id = ObjectIdSchema.safeParse(req.params.id)
  const journey = id.success
    ? await Journey.findOne({ _id: id.data, userId: res.locals.userId, deletedAt: null })
    : null
  if (!journey) {
    res.status(404).json({ error: 'not_found' })
    return
  }
  res.json({ journey })
})

journeysRouter.put('/:id', async (req, res) => {
  const id = ObjectIdSchema.safeParse(req.params.id)
  const parsed = NewJourneySchema.omit({ usualJourneyId: true, repeatDays: true }).safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'invalid_input' })
    return
  }

  const userId: Types.ObjectId = res.locals.userId
  const journey = id.success ? await Journey.findOne({ _id: id.data, userId, deletedAt: null }) : null
  if (!journey) {
    res.status(404).json({ error: 'not_found' })
    return
  }
  if (journey.source === 'skipped') {
    res.status(400).json({ error: 'skipped_journey' })
    return
  }

  const from = await resolveJourneyPlace(parsed.data.from, userId)
  const to = await resolveJourneyPlace(parsed.data.to, userId)
  if (!from || !to) {
    res.status(400).json({ error: 'unknown_place' })
    return
  }

  journey.set({
    date: parsed.data.date,
    startTime: parsed.data.startTime ?? null,
    fromPlaceId: from.placeId,
    fromName: from.name,
    toPlaceId: to.placeId,
    toName: to.name,
    legs: parsed.data.legs.map((leg) => ({
      ...leg,
      distanceKm: leg.distanceKm ?? null,
      durationMin: leg.durationMin ?? null,
      distanceSource: leg.distanceSource ?? null,
    })),
    reasons: [...new Set(parsed.data.reasons)],
    purposes: [...new Set(parsed.data.purposes)],
    reasonNote: parsed.data.reasons.includes('Other') ? parsed.data.reasonNote : '',
    source: journey.source === 'usual' || journey.asPlanned ? 'changed' : journey.source,
    asPlanned: false,
    planned:
      parsed.data.date > todayKey() || isLaterToday(parsed.data.date, parsed.data.startTime),
  })
  await journey.save()
  res.json({ journey })
})

journeysRouter.patch('/:id/legs/:legId', async (req, res) => {
  const id = ObjectIdSchema.safeParse(req.params.id)
  const legId = ObjectIdSchema.safeParse(req.params.legId)
  const parsed = LegDistanceSchema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'invalid_input' })
    return
  }

  const journey =
    id.success && legId.success
      ? await Journey.findOne({ _id: id.data, userId: res.locals.userId, deletedAt: null })
      : null
  const leg = journey && legId.success ? journey.legs.id(legId.data) : null
  if (!journey || !leg) {
    res.status(404).json({ error: 'not_found' })
    return
  }

  leg.distanceKm = parsed.data.distanceKm
  leg.distanceSource = 'entered'
  await journey.save()
  res.json({ journey })
})

journeysRouter.delete('/:id', async (req, res) => {
  const id = ObjectIdSchema.safeParse(req.params.id)
  const journey = id.success
    ? await Journey.findOne({ _id: id.data, userId: res.locals.userId, deletedAt: null })
    : null
  if (!journey) {
    res.status(404).json({ error: 'not_found' })
    return
  }
  journey.deletedAt = new Date()
  await journey.save()
  res.status(204).end()
})

journeysRouter.post('/:id/confirm', async (req, res) => {
  const id = ObjectIdSchema.safeParse(req.params.id)
  const userId: Types.ObjectId = res.locals.userId
  const journey = id.success
    ? await Journey.findOne({ _id: id.data, userId, deletedAt: null, planned: true })
    : null
  if (!journey) {
    res.status(404).json({ error: 'not_found' })
    return
  }
  if (journey.date > todayKey()) {
    res.status(409).json({ error: 'in_future' })
    return
  }
  journey.planned = false
  journey.asPlanned = true
  await NoTravelDay.deleteOne({ userId, date: journey.date })
  await journey.save()
  res.json({ journey })
})

journeysRouter.post('/:id/unconfirm', async (req, res) => {
  const id = ObjectIdSchema.safeParse(req.params.id)
  const userId: Types.ObjectId = res.locals.userId
  const journey = id.success
    ? await Journey.findOne({
        _id: id.data,
        userId,
        deletedAt: null,
        planned: false,
        asPlanned: true,
      })
    : null
  if (!journey) {
    res.status(404).json({ error: 'not_found' })
    return
  }
  journey.planned = true
  journey.asPlanned = false
  await journey.save()
  res.json({ journey })
})

journeysRouter.post('/:id/restore', async (req, res) => {
  const id = ObjectIdSchema.safeParse(req.params.id)
  const userId: Types.ObjectId = res.locals.userId
  const journey = id.success
    ? await Journey.findOne({ _id: id.data, userId, deletedAt: { $ne: null } })
    : null
  if (!journey) {
    res.status(404).json({ error: 'not_found' })
    return
  }

  if (journey.usualJourneyId) {
    const answered = await Journey.exists({
      userId,
      usualJourneyId: journey.usualJourneyId,
      date: journey.date,
      deletedAt: null,
    })
    if (answered) {
      res.status(409).json({ error: 'already_answered' })
      return
    }
  }

  journey.deletedAt = null
  await journey.save()
  res.json({ journey })
})
