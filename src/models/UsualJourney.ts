import { Schema, model } from 'mongoose'

export const MODES = ['walk', 'bike', 'bus', 'train', 'tram', 'car'] as const
export const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const
export const DISTANCE_SOURCES = ['estimated', 'calculated', 'entered'] as const
export const PURPOSES = ['Study', 'Work', 'Errands', 'Leisure', 'Other'] as const

export const legSchema = new Schema(
  {
    mode: { type: String, enum: MODES, required: true },
    fromName: { type: String, required: true, trim: true },
    toName: { type: String, required: true, trim: true },
    distanceKm: { type: Number, default: null },
    durationMin: { type: Number, default: null },
    distanceSource: { type: String, enum: DISTANCE_SOURCES, default: null },
    carType: { type: String, enum: ['combustion', 'electric'], default: null },
    people: { type: Number, default: null },
  },
  { _id: true },
)

const usualJourneySchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    fromPlaceId: { type: Schema.Types.ObjectId, ref: 'Place', required: true },
    toPlaceId: { type: Schema.Types.ObjectId, ref: 'Place', required: true },
    startTime: { type: String, default: null },
    days: [{ type: String, enum: DAYS }],
    legs: [legSchema],
    purposes: [{ type: String, enum: PURPOSES }],
  },
  { timestamps: true },
)

export const UsualJourney = model('UsualJourney', usualJourneySchema)