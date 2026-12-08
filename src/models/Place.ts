import { Schema, model } from 'mongoose'

const placeSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    name: { type: String, required: true, trim: true },
    address: { type: String, trim: true, default: null },
  },
  { timestamps: true },
)

export const Place = model('Place', placeSchema)