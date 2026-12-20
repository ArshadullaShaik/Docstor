import { auth } from './auth.ts'
import { getSchema } from '@tiptap/core'
import { extensions } from '../extensions.ts'
import express from 'express'
import { docxText } from './docx.ts'
import { fileExtension } from '../formats.ts'
import { isUtf8 } from 'node:buffer'
import { z } from 'zod'
import { Document, User } from './models.ts'

export const api = express.Router()
api.use(express.json({ limit: '1mb' }))

api.use(auth)

const objectId = /^[a-f0-9]{24}$/i
api.param('id', (_, res, next, id) => {
  if (!objectId.test(id)) return res.status(400).json({ error: 'Invalid document ID.' })
  next()
})

function visibleTo(id: string) {
  return { $or: [{ ownerId: id }, { 'collaborators.userId': id }] }
}

api.get('/documents', async (_, res) => {
  const id = res.locals.userId
  const docs = await Document.find(visibleTo(id))
    .select('title updatedAt ownerId collaborators').sort({ updatedAt: -1 }).lean()
  res.json(docs.map(doc => ({
    id: doc._id, title: doc.title, updatedAt: doc.updatedAt,
    role: doc.ownerId.equals(id) ? 'owner' : doc.collaborators.find(c => c.userId.equals(id))?.role
  })))
})

api.get('/documents/:id', async (req, res) => {
  const doc = await Document.findOne({ _id: req.params.id, ...visibleTo(res.locals.userId) })
    .select('title content version ownerId collaborators comments').lean()
  if (!doc) return res.status(404).json({ error: 'Document unavailable.' })
  const user = res.locals.userId
  const role = doc.ownerId.equals(user) ? 'owner' : doc.collaborators.find(c => c.userId.equals(user))?.role
  res.json({ comments: doc.comments, _id: doc._id, title: doc.title, content: doc.content, version: doc.version, role })
})

// ponytail: in-memory presence map (single Node process; use Redis pub/sub for multi-instance).
type PresenceEntry = { name: string, typingUntil: number, timer?: ReturnType<typeof setTimeout>, clients: Set<express.Response> }
const presence = new Map<string, Map<string, PresenceEntry>>()

function sendToRoom(docId: string, chunk: string) {
  const room = presence.get(docId)
  if (!room) return
  for (const entry of room.values()) {
    for (const client of entry.clients) client.write(chunk)
  }
}

function broadcastPresence(docId: string) {
  const room = presence.get(docId)
  if (!room) return
  const now = Date.now()
  sendToRoom(docId, 'data: ' + JSON.stringify([...room.entries()].map(([userId, entry]) => ({
    userId, name: entry.name, typing: entry.typingUntil > now
  }))) + '\n\n')
}

api.get('/documents/:id/presence', async (req, res) => {
  const docId = req.params.id
  const userId = res.locals.userId
  if (!await Document.exists({ _id: docId, ...visibleTo(userId) })) {
    return res.status(404).json({ error: 'Document unavailable.' })
  }
  const user = await User.findById(userId).select('name').lean()
  if (!user) return res.status(401).json({ error: 'Account unavailable.' })
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' })
  res.flushHeaders()

  const room = presence.get(docId) ?? new Map<string, PresenceEntry>()
  presence.set(docId, room)
  const entry = room.get(userId) ?? { name: user.name, typingUntil: 0, clients: new Set() }
  entry.clients.add(res)
  room.set(userId, entry)
  broadcastPresence(docId)

  req.on('close', () => {
    entry.clients.delete(res)
    if (!entry.clients.size && entry.typingUntil <= Date.now()) {
      if (entry.timer) clearTimeout(entry.timer)
      room.delete(userId)
      if (!room.size) presence.delete(docId)
    }
    broadcastPresence(docId)
  })
})

api.post('/documents/:id/presence', async (req, res) => {
  const docId = req.params.id
  const userId = res.locals.userId
  const parsed = z.strictObject({ typing: z.boolean() }).safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: 'Invalid presence payload.' })
  if (!await Document.exists({ _id: docId, ...visibleTo(userId) })) {
    return res.status(404).json({ error: 'Document unavailable.' })
  }
  const user = await User.findById(userId).select('name').lean()
  if (!user) return res.status(401).json({ error: 'Account unavailable.' })

  const room = presence.get(docId) ?? new Map<string, PresenceEntry>()
  presence.set(docId, room)
  const entry = room.get(userId) ?? { name: user.name, typingUntil: 0, clients: new Set() }
  if (entry.timer) clearTimeout(entry.timer)
  entry.typingUntil = parsed.data.typing ? Date.now() + 3000 : 0
  if (parsed.data.typing) {
    entry.timer = setTimeout(() => {
      entry.typingUntil = 0
      if (!entry.clients.size) room.delete(userId)
      if (!room.size) presence.delete(docId)
      broadcastPresence(docId)
    }, 3100)
    entry.timer.unref()
  }
  room.set(userId, entry)
  broadcastPresence(docId)
  res.json({ ok: true })
})

const comment = z.strictObject({
  thread: z.string().regex(objectId).optional(),
  text: z.string().trim().min(1).max(2000).optional(),
  resolved: z.boolean().optional()
})

api.post('/documents/:id/comments', async (req, res) => {
  const parsed = comment.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: 'Invalid comment.' })
  const { thread, text, resolved } = parsed.data
  if (!text && !(thread && resolved !== undefined)) return res.status(400).json({ error: 'Enter a comment.' })
  const userId = res.locals.userId
  const author = (await User.findById(userId).orFail()).name
  const doc = await Document.findOneAndUpdate({
    _id: req.params.id, ...writableBy(userId), ...(thread && { 'comments._id': thread })
  }, !thread ? { $push: { comments: { text, author } } }
    : text ? { $push: { 'comments.$.replies': { text, author } } }
    : { $set: { 'comments.$.resolved': resolved } }, { returnDocument: 'after' }).select('comments')
  if (!doc) return res.status(403).json({ error: 'Cannot update this thread.' })
  sendToRoom(req.params.id, 'event: comments\ndata: ' + JSON.stringify(doc.comments) + '\n\n')
  res.json(doc.comments)
})

function writableBy(userId: string) {
  return { $or: [{ ownerId: userId }, { collaborators: { $elemMatch: { userId, role: 'editor' } } }] }
}

const share = z.strictObject({
  userId: z.string().regex(objectId).toLowerCase(),
  role: z.enum(['viewer', 'editor'])
})

const shares = '/documents/:id/shares'
api.use(shares, (req, res, next) => {
  res.locals.owner = { _id: req.params.id, ownerId: res.locals.userId }
  next()
})

api.get(shares, async (_, res) => {
  const doc = await Document.findOne(res.locals.owner).select('collaborators').lean()
  if (!doc) return res.status(403).json({ error: 'Only the owner can manage sharing.' })
  res.json(doc.collaborators)
})

// A failed conditional write can mean either lost access or stale sharing state.
async function shareFailure(res: express.Response, status: number, error: string) {
  if (!await Document.exists(res.locals.owner)) return res.status(403).json({ error: 'Only the owner can manage sharing.' })
  res.status(status).json({ error })
}

api.post(shares, async (req, res) => {
  const input = share.safeParse(req.body)
  if (!input.success || input.data.userId === res.locals.userId) {
    return res.status(400).json({ error: 'Choose another user and a valid role.' })
  }
  const { userId } = input.data
  if (!await User.exists({ _id: userId })) return res.status(404).json({ error: 'User unavailable.' })
  const doc = await Document.findOneAndUpdate(
    { ...res.locals.owner, 'collaborators.userId': { $ne: userId } },
    { $push: { collaborators: input.data } }, { returnDocument: 'after' }
  ).select('collaborators').lean()
  if (!doc) return shareFailure(res, 409, 'Already shared. Reopen sharing to refresh.')
  res.status(201).json(doc.collaborators)
})

api.route(shares + '/:userId').patch(changeAccess).delete(changeAccess)

async function changeAccess(req: express.Request, res: express.Response) {
  const userId = req.params.userId
  if (typeof userId !== 'string' || !objectId.test(userId)) {
    return res.status(400).json({ error: 'Invalid user.' })
  }
  const remove = req.method === 'DELETE'
  const role = share.shape.role.safeParse(req.body?.role)
  if (!remove && !role.success) return res.status(400).json({ error: 'Invalid role.' })
  const doc = await Document.findOneAndUpdate(
    { ...res.locals.owner, 'collaborators.userId': userId },
    remove ? { $pull: { collaborators: { userId } } } : { $set: { 'collaborators.$.role': role.data } },
    { returnDocument: 'after' }
  ).select('collaborators').lean()
  if (!doc) return shareFailure(res, 404, 'Access changed. Reopen sharing to refresh.')
  res.json(doc.collaborators)
}

const schema = getSchema(extensions)
const documentTitle = z.string().trim().min(1).max(150)
const docContent = z.object({ type: z.literal('doc') }).passthrough()
const create = z.strictObject({ title: documentTitle.default('Untitled document'), content: docContent.optional() })
const edit = z.strictObject({
  title: documentTitle.optional(),
  version: z.number().int().positive(),
  content: docContent.optional()
}).refine(data => data.title !== undefined || data.content !== undefined)

function parseContent(raw: unknown) {
  const node = schema.nodeFromJSON(raw)
  node.check()
  node.descendants(child => {
    if (child.type.name === 'heading' && ![1, 2, 3].includes(child.attrs.level)) throw new Error('Invalid heading')
  })
  return node.toJSON()
}

api.patch('/documents/:id', async (req, res) => {
  const parsed = edit.safeParse(req.body)
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid document or title.' })
  }
  const { title, version } = parsed.data
  const changes: { title?: string, content?: object } = {}
  if (title !== undefined) changes.title = title
  if (parsed.data.content) {
    try {
      changes.content = parseContent(parsed.data.content)
    } catch {
      return res.status(400).json({ error: 'Unsupported document structure.' })
    }
  }
  const userId = res.locals.userId
  const writable = { _id: req.params.id, ...writableBy(userId) }
  const saved = await Document.updateOne({ ...writable, version },
    { $set: changes, $inc: { version: 1 } })
  if (saved.matchedCount) return res.json({ version: version + 1 })
  if (!await Document.exists(writable)) return res.status(403).json({ error: 'Editing access unavailable.' })
  res.status(409).json({ error: 'Newer edits exist. Copy your draft before reopening.' })
})

api.delete('/documents/:id', async (req, res) => {
  const result = await Document.deleteOne({ _id: req.params.id, ownerId: res.locals.userId })
  if (!result.deletedCount) return res.status(403).json({ error: 'Only the owner can delete this document.' })
  res.json({ ok: true })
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
    const result = create.safeParse(req.body)
    if (!result.success) return res.status(400).json({ error: 'Provide only a title of 1–150 characters.' })
    title = result.data.title
    if (result.data.content) {
      try {
        content = parseContent(result.data.content)
      } catch {
        return res.status(400).json({ error: 'Unsupported document structure.' })
      }
    }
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
