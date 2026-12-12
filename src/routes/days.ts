import { Router } from 'express'
import type { Types } from 'mongoose'
import { requireUser } from '../auth/sessions.js'
import { Journey } from '../models/Journey.js'
import { NoTravelDay } from '../models/NoTravelDay.js'
import { Place } from '../models/Place.js'
import { User } from '../models/User.js'
import { UsualJourney } from '../models/UsualJourney.js'
import { DateSchema } from './journeys.js'

export const daysRouter = Router()
daysRouter.use(requireUser)

const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const
const LOOK_BACK_DAYS = 7

function shiftDate(date: string, days: number) {
  const shifted = new Date(`${date}T00:00:00Z`)
  shifted.setUTCDate(shifted.getUTCDate() + days)
  return shifted.toISOString().slice(0, 10)
}

daysRouter.get('/missing', async (req, res) => {
  const today = DateSchema.safeParse(req.query.today)
  const offset = Number(req.query.offset ?? 0)
  if (!today.success || !Number.isInteger(offset) || Math.abs(offset) > 14 * 60) {
    res.status(400).json({ error: 'invalid_date' })
    return
  }

  const userId: Types.ObjectId = res.locals.userId
  const user = await User.findById(userId)
  const localCreated = user
    ? new Date(user.createdAt.getTime() - offset * 60 * 1000).toISOString().slice(0, 10)
    : today.data
  const firstDay = shiftDate(localCreated, 1)

  const days: string[] = []
  for (let back = 1; back <= LOOK_BACK_DAYS; back += 1) {
    const day = shiftDate(today.data, -back)
    if (day < firstDay) break
    days.push(day)
  }

 const [journeys, noTravel, usualJourneys] = await Promise.all([
    Journey.find({ userId, date: { $in: days }, deletedAt: null }),
    NoTravelDay.find({ userId, date: { $in: days } }),
    UsualJourney.find({ userId }),
  ])
  const noTravelDates = new Set(noTravel.map((day) => day.date))

  const missing: { date: string; recorded: number; toAnswer: number }[] = []
  for (const day of days) {
    if (noTravelDates.has(day)) continue
    const dayJourneys = journeys.filter((journey) => journey.date === day)
    const recorded = dayJourneys.filter(
      (journey) => !journey.planned && journey.source !== 'skipped',
    ).length
    const answered = new Set(
      dayJourneys
        .filter((journey) => !journey.planned && journey.usualJourneyId)
        .map((journey) => String(journey.usualJourneyId)),
    )
    const weekday = WEEKDAYS[new Date(`${day}T00:00:00Z`).getUTCDay()]
    const usualOpen = usualJourneys.filter((usual) => {
      const createdLocal = new Date(usual.createdAt.getTime() - offset * 60 * 1000).toISOString()
      const created = createdLocal.slice(0, 10)
      const createdTime = createdLocal.slice(11, 16)
      const startsAfterCreation = !usual.startTime || usual.startTime > createdTime
      return (
        (usual.days.length === 0 || usual.days.includes(weekday)) &&
        (created < day || (created === day && startsAfterCreation)) &&
        !answered.has(String(usual._id))
      )
    }).length
    const toAnswer = usualOpen + dayJourneys.filter((journey) => journey.planned).length
    if (toAnswer > 0 || recorded === 0) missing.push({ date: day, recorded, toAnswer })
  }

  res.json({ dates: missing.map((day) => day.date), days: missing })
})

daysRouter.post('/:date/no-travel', async (req, res) => {
  const parsed = DateSchema.safeParse(req.params.date)
  if (!parsed.success) {
    res.status(400).json({ error: 'invalid_date' })
    return
  }

  const date = parsed.data
  const userId: Types.ObjectId = res.locals.userId
  const travelled = await Journey.exists({
    userId,
    date,
    deletedAt: null,
    source: { $ne: 'skipped' },
    planned: { $ne: true }
  })
  if (travelled) {
    res.status(409).json({ error: 'has_journeys' })
    return
  }

  await NoTravelDay.updateOne({ userId, date }, { $setOnInsert: { userId, date } }, { upsert: true })

  const weekday = WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()]
  const usualJourneys = await UsualJourney.find({ userId })
  const forThisDay = usualJourneys.filter(
    (usual) => usual.days.length === 0 || usual.days.includes(weekday),
  )

  const answered = await Journey.find({ userId, date, deletedAt: null, usualJourneyId: { $ne: null } })
  const answeredIds = new Set(answered.map((journey) => String(journey.usualJourneyId)))
  const open = forThisDay.filter((usual) => !answeredIds.has(String(usual._id)))

  const places = await Place.find({
    userId,
    _id: { $in: open.flatMap((usual) => [usual.fromPlaceId, usual.toPlaceId]) },
  })
  const placeName = new Map(places.map((place) => [String(place._id), place.name]))

  const skipped = await Journey.insertMany(
    open.map((usual) => ({
      userId,
      date,
      startTime: usual.startTime,
      fromPlaceId: usual.fromPlaceId,
      fromName: placeName.get(String(usual.fromPlaceId)) ?? 'Unknown place',
      toPlaceId: usual.toPlaceId,
      toName: placeName.get(String(usual.toPlaceId)) ?? 'Unknown place',
      legs: [],
      source: 'skipped',
      usualJourneyId: usual._id,
      fromNoTravel: true,
    })),
  )

  res.status(201).json({ skipped: skipped.length })
})

daysRouter.delete('/:date/no-travel', async (req, res) => {
  const parsed = DateSchema.safeParse(req.params.date)
  if (!parsed.success) {
    res.status(400).json({ error: 'invalid_date' })
    return
  }

  const userId: Types.ObjectId = res.locals.userId
  await NoTravelDay.deleteOne({ userId, date: parsed.data })
  await Journey.updateMany(
    { userId, date: parsed.data, fromNoTravel: true, deletedAt: null },
    { deletedAt: new Date() },
  )
  res.status(204).end()
})
