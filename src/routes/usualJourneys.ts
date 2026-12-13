import { Router } from 'express'
import type { Types } from 'mongoose'
import { z } from 'zod'
import { requireUser } from '../auth/sessions.js'
import { Place } from '../models/Place.js'
import { DAYS, DISTANCE_SOURCES, MODES, PURPOSES, UsualJourney } from '../models/UsualJourney.js'
import { NewPlaceSchema, placeFields } from './places.js'

export const usualJourneysRouter = Router()
usualJourneysRouter.use(requireUser)

const PlaceChoiceSchema = z.union([
  z.object({ placeId: z.string().regex(/^[a-f0-9]{24}$/) }),
  NewPlaceSchema,
])

export const LegSchema = z.object({
  mode: z.enum(MODES),
  fromName: z.string().trim().min(1).max(100),
  toName: z.string().trim().min(1).max(100),
  distanceKm: z.number().positive().max(2000).nullish(),
  durationMin: z.number().int().positive().max(1440).nullish(),
  distanceSource: z.enum(DISTANCE_SOURCES).nullish(),
  carType: z.enum(['combustion', 'electric']).nullish(),
  people: z.number().int().min(1).max(9).nullish(),
})

export const PurposesSchema = z.array(z.enum(PURPOSES)).max(PURPOSES.length).default([])

const NewUsualJourneySchema = z.object({
  from: PlaceChoiceSchema,
  to: PlaceChoiceSchema,
  startTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .nullish(),
  days: z.array(z.enum(DAYS)).max(7).default([]),
  legs: z.array(LegSchema).min(1).max(10),
  purposes: PurposesSchema,
})

type PlaceChoice = z.infer<typeof PlaceChoiceSchema>

async function resolvePlace(choice: PlaceChoice, userId: Types.ObjectId) {
  if ('placeId' in choice) {
    return Place.findOne({ _id: choice.placeId, userId })
  }
  const existing = await Place.findOne({ userId, name: choice.name })
  if (existing) return existing
  return Place.create({ userId, ...placeFields(choice) })
}

usualJourneysRouter.get('/', async (_req, res) => {
  const usualJourneys = await UsualJourney.find({ userId: res.locals.userId })
    .populate('fromPlaceId')
    .populate('toPlaceId')
    .sort({ createdAt: 1 })
  res.json({ usualJourneys })
})

usualJourneysRouter.post('/', async (req, res) => {
  const parsed = NewUsualJourneySchema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'invalid_input' })
    return
  }

  const userId: Types.ObjectId = res.locals.userId
  const fromPlace = await resolvePlace(parsed.data.from, userId)
  const toPlace = await resolvePlace(parsed.data.to, userId)
  if (!fromPlace || !toPlace) {
    res.status(400).json({ error: 'unknown_place' })
    return
  }

  const usualJourney = await UsualJourney.create({
    userId,
    fromPlaceId: fromPlace._id,
    toPlaceId: toPlace._id,
    startTime: parsed.data.startTime ?? null,
    days: [...new Set(parsed.data.days)],
    purposes: [...new Set(parsed.data.purposes)],
    legs: parsed.data.legs.map((leg) => ({
      ...leg,
      distanceKm: leg.distanceKm ?? null,
      durationMin: leg.durationMin ?? null,
      distanceSource: leg.distanceSource ?? null,
    })),
  })

  res.status(201).json({ usualJourney, places: [fromPlace, toPlace] })
})