import { Schema, model } from 'mongoose'

export const PLACE_KINDS = ['home', 'work', 'study', 'other'] as const

const placeSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    name: { type: String, required: true, trim: true },
    address: { type: String, trim: true, default: null },
    kind: { type: String, enum: PLACE_KINDS },
    lat: { type: Number, default: null },
    lon: { type: Number, default: null },
  },
  { timestamps: true },
)

export const Place = model('Place', placeSchema)