import express from 'express'
import { docxText } from './docx.ts'
import { fileExtension } from '../formats.ts'
import { isUtf8 } from 'node:buffer'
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

function visibleTo(id: string) {
  return { $or: [{ ownerId: id }, { 'collaborators.userId': id }] }
}

api.get('/documents', async (_, res) => {
  const id = res.locals.userId
  const docs = await Document.find(visibleTo(id))
    .select('title updatedAt ownerId collaborators').sort({ updatedAt: -1 })
  res.json(docs.map(doc => ({
    id: doc.id, title: doc.title, updatedAt: doc.updatedAt,
    role: doc.ownerId.equals(id) ? 'owner' : doc.collaborators.find(c => c.userId.equals(id))?.role
  })))
})

api.get('/documents/:id', async (req, res) => {
  if (!/^[a-f0-9]{24}$/i.test(req.params.id)) return res.status(400).json({ error: 'Invalid document ID.' })
  const doc = await Document.findOne({ _id: req.params.id, ...visibleTo(res.locals.userId) })
    .select('title content version')
  if (!doc) return res.status(404).json({ error: 'Document unavailable.' })
  res.json(doc)
})

const readUpload = express.raw({ type: ['text/plain', 'application/octet-stream'], limit: '2mb' })

api.post('/documents', readUpload, async (req, res) => {
  let title: string
  let content
  if (Buffer.isBuffer(req.body)) {
    const name = req.query.filename
    const ext = typeof name === 'string' && fileExtension(name)
    if (!ext || typeof name !== 'string') return res.status(400).json({ error: 'Unsupported file format.' })
    let text: string
    if (ext === '.docx') {
      try {
        text = await docxText(req.body)
      } catch {
        return res.status(400).json({ error: 'Cannot read this Word file. Try exporting it as UTF-8 text.' })
      }
    } else {
      if (req.body.length > 102400) return res.status(413).json({ error: 'Text files must be 100 KB or smaller.' })
      if (!isUtf8(req.body) || req.body.includes(0)) return res.status(400).json({ error: 'Choose a UTF-8 text file.' })
      text = new TextDecoder().decode(req.body)
    }
    if (Buffer.byteLength(text) > 102400) return res.status(413).json({ error: 'Extracted text exceeds 100 KB.' })
    if (!text.trim()) return res.status(400).json({ error: 'The file contains no text.' })
    title = name.slice(0, -ext.length).trim() || 'Untitled document'
    if (title.length > 150) return res.status(400).json({ error: 'Shorten the filename to 150 characters.' })
    content = {
      type: 'doc',
      content: text.split(/\r\n?|\n/).map(line => line
        ? { type: 'paragraph', content: [{ type: 'text', text: line }] }
        : { type: 'paragraph' })
    }
  } else {
    const result = z.strictObject({ title: z.string().trim().min(1).max(150).default('Untitled document') }).safeParse(req.body)
    if (!result.success) return res.status(400).json({ error: 'Provide only a title of 1–150 characters.' })
    title = result.data.title
  }
  const doc = await Document.create({ title, content, ownerId: res.locals.userId })
  res.status(201).json({ id: doc.id, title: doc.title, updatedAt: doc.updatedAt, role: 'owner' })
})

api.use((_, res) => res.status(404).json({ error: 'Unknown route.' }))
const handleError: express.ErrorRequestHandler = (err, _, res, next) => {
  if (res.headersSent) return next(err)
  if (err.status === 413) return res.status(413).json({ error: 'Request exceeds the allowed size.' })
  if (err.status === 400) return res.status(400).json({ error: 'Invalid request body.' })
  console.error(err)
  res.status(500).json({ error: 'Database request failed. Please retry.' })
}
api.use(handleError)
