import { Schema, model } from 'mongoose'

export const User = model('User', new Schema({
  name: { type: String, required: true },
  email: { type: String, required: true, unique: true },
  passwordHash: String
}, { timestamps: true }))

const documentSchema = new Schema({
  title: { type: String, trim: true, required: true, maxlength: 150 },
  ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  content: { type: Schema.Types.Mixed, default: () => ({ type: 'doc', content: [{ type: 'paragraph' }] }) },
  version: { type: Number, default: 1 },
  comments: [{
    author: String, text: String, createdAt: { type: Date, default: Date.now },
    resolved: { type: Boolean, default: false },
    replies: [{ author: String, text: String }]
  }],
  collaborators: [{
    _id: false,
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    role: { type: String, enum: ['viewer', 'editor'], required: true },
    sharedAt: { type: Date, default: Date.now }
  }]
}, { timestamps: true, versionKey: false })

documentSchema.index({ ownerId: 1, updatedAt: -1 })
documentSchema.index({ 'collaborators.userId': 1, updatedAt: -1 })
export const Document = model('Document', documentSchema)

export async function seedUsers() {
  for (const name of ['Alex', 'Maya', 'Sam']) {
    const email = name.toLowerCase() + '@example.com'
    await User.updateOne({ email }, { $setOnInsert: { name, email } }, { upsert: true })
  }
}
