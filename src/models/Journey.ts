import { Schema, model } from 'mongoose'
import { legSchema, PURPOSES } from './UsualJourney.js'

export const JOURNEY_SOURCES = ['added', 'usual', 'changed', 'skipped'] as const

const journeySchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    date: { type: String, required: true },
    startTime: { type: String, default: null },
    fromPlaceId: { type: Schema.Types.ObjectId, ref: 'Place', default: null },
    fromName: { type: String, required: true, trim: true },
    toPlaceId: { type: Schema.Types.ObjectId, ref: 'Place', default: null },
    toName: { type: String, required: true, trim: true },
    legs: [legSchema],
    purposes: [{ type: String, enum: PURPOSES }],
    reasons: [{ type: String }],
    reasonNote: { type: String, default: '', trim: true },
    source: { type: String, enum: JOURNEY_SOURCES, default: 'added' },
    usualJourneyId: { type: Schema.Types.ObjectId, ref: 'UsualJourney', default: null },
    deletedAt: { type: Date, default: null },
    fromNoTravel: { type: Boolean, default: false },
    planned: { type: Boolean, default: false },
    asPlanned: { type: Boolean, default: false },
  },
  { timestamps: true },
)

journeySchema.index({ userId: 1, date: 1 })
journeySchema.index({ deletedAt: 1 }, { expireAfterSeconds: 24 * 60 * 60 })

export const Journey = model('Journey', journeySchema)
