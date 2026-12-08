import { Schema, model } from 'mongoose'

const noTravelDaySchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    date: { type: String, required: true },
  },
  { timestamps: true },
)

noTravelDaySchema.index({ userId: 1, date: 1 }, { unique: true })

export const NoTravelDay = model('NoTravelDay', noTravelDaySchema)
