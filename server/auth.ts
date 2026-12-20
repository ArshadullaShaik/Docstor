import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { Router } from 'express'
import { Schema, model, type Types } from 'mongoose'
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

const scrypt = promisify(scryptCb)

async function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex')
  const derived = await scrypt(password, salt, 64) as Buffer
  return salt + ':' + derived.toString('hex')
}

async function verifyPassword(password: string, stored: string) {
  const [salt, hex] = stored.split(':')
  if (!salt || !hex) return false
  const derived = await scrypt(password, salt, 64) as Buffer
  const expected = Buffer.from(hex, 'hex')
  return derived.length === expected.length && timingSafeEqual(derived, expected)
}

async function issueSession(userId: Types.ObjectId) {
  const token = randomBytes(32).toString('hex')
  await Session.create({ _id: digest(token), userId, expiresAt: new Date(Date.now() + 8 * 3600000) })
  return token
}

auth.post('/signup', async (req, res) => {
  const input = z.strictObject({
    name: z.string().trim().min(1).max(80),
    email: z.string().trim().toLowerCase().email(),
    password: z.string().min(6).max(128)
  }).safeParse(req.body)
  if (!input.success) return res.status(400).json({ error: 'Provide name, valid email, and password (6+ chars).' })
  const { name, email, password } = input.data
  if (await User.exists({ email })) return res.status(409).json({ error: 'An account with this email already exists.' })
  const user = await User.create({ name, email, passwordHash: await hashPassword(password) })
  res.status(201).json({ token: await issueSession(user._id) })
})

auth.post('/login', async (req, res) => {
  const input = z.object({ email: z.string().trim().toLowerCase(), password: z.string().min(1) }).safeParse(req.body)
  if (!input.success) return res.status(401).json({ error: 'Incorrect email or password.' })
  const user = await User.findOne({ email: input.data.email })
  const valid = user?.passwordHash
    ? await verifyPassword(input.data.password, user.passwordHash)
    : passwords.get(input.data.email) === input.data.password
  if (!user || !valid) return res.status(401).json({ error: 'Incorrect email or password.' })
  res.json({ token: await issueSession(user._id) })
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
