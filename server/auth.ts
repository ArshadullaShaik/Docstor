import { createHash, randomBytes } from 'node:crypto'
import { Router } from 'express'
import { Schema, model } from 'mongoose'
import { z } from 'zod'
import { User } from './models.ts'

// shortcut: published demo credentials only. Replace with an identity provider for private accounts.
const passwords = new Map([
  ['alex@example.com', process.env.ALEX_PASSWORD || 'Alex-demo-42'],
  ['maya@example.com', process.env.MAYA_PASSWORD || 'Maya-demo-42'],
  ['sam@example.com', process.env.SAM_PASSWORD || 'Sam-demo-42']
])

const Session = model('Session', new Schema({
  _id: String,
  userId: { type: Schema.Types.ObjectId, required: true },
  expiresAt: { type: Date, required: true, expires: 0 }
}))

function digest(token: string) {
  return createHash('sha256').update(token).digest('hex')
}

export const auth = Router()
auth.use((_, res, next) => {
  res.set('Cache-Control', 'no-store')
  next()
})

auth.post('/login', async (req, res) => {
  const input = z.object({ email: z.string().trim().toLowerCase(), password: z.string().min(1) }).safeParse(req.body)
  if (!input.success || passwords.get(input.data.email) !== input.data.password) {
    return res.status(401).json({ error: 'Incorrect email or password.' })
  }
  const user = await User.findOne({ email: input.data.email })
  if (!user) return res.status(401).json({ error: 'Account unavailable.' })
  const token = randomBytes(32).toString('hex')
  await Session.create({ _id: digest(token), userId: user._id, expiresAt: new Date(Date.now() + 8 * 3600000) })
  res.json({ token })
})

auth.use(async (req, res, next) => {
  const token = /^Bearer ([a-f0-9]{64})$/.exec(req.get('Authorization') ?? '')?.[1]
  const session = token && await Session.findOne({ _id: digest(token), expiresAt: { $gt: new Date() } }).lean()
  if (!session) return res.status(401).json({ error: 'Session expired. Copy unsaved edits before signing in again.' })
  res.locals.userId = String(session.userId)
  res.locals.sessionId = session._id
  next()
})

auth.post('/logout', async (_, res) => {
  await Session.deleteOne({ _id: res.locals.sessionId })
  res.json({ ok: true })
})

auth.get('/users', async (_, res) => {
  res.json({ currentId: res.locals.userId, users: await User.find().select('name email').sort({ name: 1 }).lean() })
})
