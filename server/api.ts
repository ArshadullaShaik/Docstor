import express from 'express'
import { z } from 'zod'
import { Document, User } from './models.ts'

export const api = express.Router()
api.use(express.json())

api.get('/users', async (_, res) => {
  res.json(await User.find().select('name email').sort({ name: 1 }))
})

// shortcut: demo identity is selectable by anyone. Replace with a verified session before storing private data.
api.use(async (req, res, next) => {
  const id = req.get('X-User-Id')
  if (!id || !/^[a-f0-9]{24}$/i.test(id) || !await User.exists({ _id: id })) {
    return res.status(401).json({ error: 'Choose a demo user.' })
  }
  res.locals.userId = id.toLowerCase()
  next()
})

api.get('/documents', async (_, res) => {
  const id = res.locals.userId
  const docs = await Document.find({ $or: [{ ownerId: id }, { 'collaborators.userId': id }] })
    .select('title updatedAt ownerId collaborators').sort({ updatedAt: -1 })
  res.json(docs.map(doc => ({
    id: doc.id, title: doc.title, updatedAt: doc.updatedAt,
    role: doc.ownerId.equals(id) ? 'owner' : doc.collaborators.find(c => c.userId.equals(id))?.role
  })))
})

api.post('/documents', async (req, res) => {
  const result = z.strictObject({ title: z.string().trim().min(1).max(150).default('Untitled document') }).safeParse(req.body)
  if (!result.success) return res.status(400).json({ error: 'Provide only a title of 1–150 characters.' })
  const doc = await Document.create({ title: result.data.title, ownerId: res.locals.userId })
  res.status(201).json({ id: doc.id, title: doc.title, updatedAt: doc.updatedAt, role: 'owner' })
})

api.use((_, res) => res.status(404).json({ error: 'Unknown route.' }))
const handleError: express.ErrorRequestHandler = (err, _, res, next) => {
  if (res.headersSent) return next(err)
  if (err.status === 400 || err.status === 413) return res.status(err.status).json({ error: 'Invalid request body.' })
  console.error(err)
  res.status(500).json({ error: 'Database request failed. Please retry.' })
}
api.use(handleError)
