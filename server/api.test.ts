import { saveDelay } from '../src/autosave.ts'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import express from 'express'
import mongoose from 'mongoose'
import { api } from './api.ts'
import { seedUsers } from './models.ts'

test('autosave waits for a pause and bounds the wait during continuous edits', () => {
  assert.equal(saveDelay(0, 0, 0), 5000)
  assert.equal(saveDelay(0, 4000, 5000), 4000)
  assert.equal(saveDelay(0, 29000, 29000), 1000)
  assert.equal(saveDelay(0, 31000, 31000), 0)
})

test('only the selected owner sees a new document and cannot assign it to another account', async t => {
  await mongoose.connect('mongodb://127.0.0.1:27019/docstor_test_' + crypto.randomUUID(), { serverSelectionTimeoutMS: 3000 })
  t.after(async () => {
    await mongoose.connection.dropDatabase()
    await mongoose.disconnect()
  })
  await seedUsers()
  const server = express().use(api).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => { server.close() })
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const base = 'http://127.0.0.1:' + address.port
  const login = (email: string, password: string) => fetch(base + '/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password })
  })
  assert.equal((await login('alex@example.com', 'bad')).status, 401)
  const tokens = new Map<string, string>()
  for (const name of ['Alex', 'Maya', 'Sam']) {
    const response = await login(name.toLowerCase() + '@example.com', process.env[name.toUpperCase() + '_PASSWORD'] || name + '-demo-42')
    assert.equal(response.status, 200)
    tokens.set(name, 'Bearer ' + (await response.json()).token)
  }
  const { users: [alex, maya, sam] } = await (await fetch(base + '/users', { headers: { Authorization: tokens.get('Alex')! } })).json()
  const bearer = (id: string) => tokens.get([alex, maya, sam].find(user => user._id === id)?.name) ?? ''
  assert.equal((await fetch(base + '/documents', { headers: { 'X-User-Id': alex._id } })).status, 401)
  const docs = (user: string, body?: object) => fetch(base + '/documents', {
    headers: { Authorization: bearer(user), 'Content-Type': 'application/json' },
    method: body ? 'POST' : 'GET', body: JSON.stringify(body)
  })
  assert.equal((await docs('unknown')).status, 401)
  assert.equal((await docs(alex._id, { ownerId: maya._id })).status, 400)
  assert.equal((await docs(alex._id, { title: 'Plan' })).status, 201)
  const list = await (await docs(alex._id)).json()
  assert.equal(list.length, 1)
  assert.equal(list[0].title, 'Plan')
  assert.equal(list[0].role, 'owner')
  assert.deepEqual(await (await docs(maya._id)).json(), [])

  await t.test('formatting survives reopen and stale or unauthorized writes fail', async () => {
    const url = base + '/documents/' + list[0].id
    const content = { type: 'doc', content: [
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Plan' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'Hello', marks: [{ type: 'bold' }] }] }
    ] }
    const patch = (user: string, value: object) => fetch(url, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: bearer(user) },
      body: JSON.stringify({ title: 'Updated', version: 1, content: value })
    })
    assert.equal((await patch(maya._id, content)).status, 403)
    assert.equal((await patch(alex._id, { type: 'doc', content: [{ type: 'script' }] })).status, 400)
    assert.equal((await docs(alex._id, { title: 'Bad copy', content: { type: 'doc', content: [{ type: 'script' }] } })).status, 400)
    const copy = await docs(alex._id, { title: 'Draft (copy)', content })
    assert.equal(copy.status, 201)
    const copyId = (await copy.json()).id
    assert.deepEqual((await (await fetch(base + '/documents/' + copyId, { headers: { Authorization: bearer(alex._id) } })).json()).content, content)
    assert.equal((await fetch(base + '/documents/' + copyId, { method: 'DELETE', headers: { Authorization: bearer(alex._id) } })).status, 200)
    assert.equal((await patch(alex._id, content)).status, 200)
    assert.equal((await patch(alex._id, content)).status, 409)
    const saved = await (await fetch(url, { headers: { Authorization: bearer(alex._id) } })).json()
    assert.equal(saved.title, 'Updated')
    assert.equal(saved.version, 2)
    assert.deepEqual(saved.content, content)
  })

  await t.test('partial saves keep untouched fields and reject empty changes', async () => {
    const url = base + '/documents/' + list[0].id
    const headers = { Authorization: bearer(alex._id), 'Content-Type': 'application/json' }
    const read = async () => (await fetch(url, { headers })).json()
    const patch = (data: object) => fetch(url, { headers, method: 'PATCH', body: JSON.stringify(data) })
    const { content, version } = await read()
    assert.equal((await patch({ version })).status, 400)
    assert.equal((await patch({ version, title: 'Rename' })).status, 200)
    assert.deepEqual((await read()).content, content)
    const next = { type: 'doc', content: [{ type: 'paragraph' }] }
    assert.equal((await patch({ version, content: next })).status, 409)
    assert.equal((await patch({ version: version + 1, content: next })).status, 200)
    assert.equal((await read()).title, 'Rename')
    assert.deepEqual((await read()).content, next)
  })

  await t.test('only owners manage roles and revocation blocks an open editor', async () => {
    const url = base + '/documents/' + list[0].id
    const call = (user: string, path = '', method = 'GET', body?: object) => fetch(url + path, {
      method, headers: { Authorization: bearer(user), 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    })
    const grant = (userId: string, role: string) => call(alex._id, '/shares', 'POST', { userId, role })
    const target = '/shares/' + maya._id
    assert.equal((await call(maya._id, '/shares')).status, 403)
    assert.equal((await call(maya._id, '/shares', 'POST', { userId: sam._id, role: 'editor' })).status, 403)
    assert.deepEqual(await (await call(alex._id, '/shares')).json(), [])
    assert.equal((await grant(alex._id, 'viewer')).status, 400)
    assert.equal((await grant(maya._id, 'owner')).status, 400)
    assert.equal((await grant(maya._id, 'viewer')).status, 201)
    assert.equal((await grant(maya._id, 'editor')).status, 409)
    assert.equal((await grant(sam._id, 'editor')).status, 201)
    assert.equal((await (await call(alex._id, '/shares')).json()).length, 2)
    assert.equal((await (await docs(maya._id)).json())[0].role, 'viewer')
    const { version, content } = await (await call(maya._id)).json()
    const save = (v: number) => call(maya._id, '', 'PATCH', { title: 'Shared edit', version: v, content })
    assert.equal((await save(version)).status, 403)
    assert.equal((await call(alex._id, target, 'PATCH', { role: 'editor' })).status, 200)
    assert.equal((await (await call(maya._id)).json()).role, 'editor')
    assert.equal((await call(maya._id, target, 'DELETE')).status, 403)
    assert.equal((await call(sam._id, target, 'PATCH', { role: 'viewer' })).status, 403)
    assert.equal((await save(version)).status, 200)
    assert.equal((await call(alex._id, target, 'DELETE')).status, 200)
    assert.equal((await save(version + 1)).status, 403)
    assert.equal((await call(maya._id)).status, 404)
    assert.deepEqual(await (await docs(maya._id)).json(), [])
    assert.equal((await call(sam._id)).status, 200)
  })

  await t.test('import preserves plain text and rejects invalid uploads without creating documents', async () => {
    const upload = (body: string | Uint8Array<ArrayBuffer>, filename = 'Notes.TXT') =>
      fetch(base + '/documents?filename=' + filename, {
        method: 'POST', headers: { Authorization: bearer(alex._id), 'Content-Type': 'application/octet-stream' }, body
      })
    assert.equal((await upload('bad zip', 'fake.docx')).status, 400)
    assert.equal((await upload('x'.repeat(2097153), 'large.docx')).status, 413)
    assert.equal((await upload('x', 'notes.pdf')).status, 400)
    assert.equal((await upload('  ')).status, 400)
    assert.equal((await upload(new Uint8Array([255]))).status, 400)
    assert.equal((await upload('x'.repeat(102401))).status, 413)
    const imported = await upload('Café\r\n\r\n<b>literal</b>')
    assert.equal(imported.status, 201)
    const { id, title } = await imported.json()
    assert.equal(title, 'Notes')
    const open = (user: string) => fetch(base + '/documents/' + id, { headers: { Authorization: bearer(user) } })
    assert.equal((await open(maya._id)).status, 404)
    const doc = await (await open(alex._id)).json()
    assert.deepEqual(doc.content.content, [
      { type: 'paragraph', content: [{ type: 'text', text: 'Café' }] },
      { type: 'paragraph' },
      { type: 'paragraph', content: [{ type: 'text', text: '<b>literal</b>' }] }
    ])
    assert.equal((await (await docs(alex._id)).json()).length, 2)
    const word = new Uint8Array(await readFile(new URL('./fixtures/notes.docx', import.meta.url)))
    for (const [name, body, expected] of [
      ['notes.docx', word, 'Project notes\nCafé & tea'],
      ['notes.md', '# Title', '# Title'],
      ['notes.markdown', '**bold**', '**bold**'],
      ['notes.csv', 'a,b', 'a,b']
    ] as const) {
      const response = await upload(body, name)
      assert.equal(response.status, 201, name)
      const summary = await response.json()
      assert.equal(summary.title, 'notes')
      const saved = await (await fetch(base + '/documents/' + summary.id, { headers: { Authorization: bearer(alex._id) } })).json()
      assert.deepEqual(saved.content.content.map((p: { content: { text: string }[] }) => p.content[0].text), expected.split('\n'))
    }
  })
  await t.test('comments support replies and resolution', async () => {
    const { id } = await (await docs(alex._id, { title: 'Plan' })).json()
    const url = base + '/documents/' + id
    const headers = { Authorization: bearer(alex._id), 'Content-Type': 'application/json' }
    const { content, version } = await (await fetch(url, { headers })).json()
    assert.equal((await fetch(url, { method: 'PATCH', headers, body: JSON.stringify({content,version}) })).status, 200)
    const send = (body: object) => fetch(url + '/comments', { headers, method:'POST', body:JSON.stringify(body) })
    const [entry] = await (await send({ text: 'Ready?' })).json()
    const thread = entry._id
    assert.equal((await (await send({ thread, text:'Yes' })).json())[0].replies[0].text, 'Yes')
    assert.equal((await (await send({ thread, resolved:true })).json())[0].resolved, true)
  })
  await t.test('only the owner can delete a document', async () => {
    const created = await (await docs(alex._id, { title: 'Disposable' })).json()
    assert.equal((await fetch(base + '/documents/' + created.id, { method: 'DELETE', headers: { Authorization: bearer(maya._id) } })).status, 403)
    assert.equal((await fetch(base + '/documents/' + created.id, { method: 'DELETE', headers: { Authorization: bearer(alex._id) } })).status, 200)
    assert.equal((await fetch(base + '/documents/' + created.id, { headers: { Authorization: bearer(alex._id) } })).status, 404)
  })
  await t.test('real-time presence streams active users and typing status to authorized collaborators', async () => {
    const created = await (await docs(alex._id, { title: 'Live Doc' })).json()
    const docUrl = base + '/documents/' + created.id
    assert.equal((await fetch(docUrl + '/shares', {
      method: 'POST', headers: { Authorization: bearer(alex._id), 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: maya._id, role: 'editor' })
    })).status, 201)
    assert.equal((await fetch(docUrl + '/presence', {
      method: 'POST', headers: { Authorization: bearer(sam._id), 'Content-Type': 'application/json' },
      body: JSON.stringify({ typing: true })
    })).status, 404)

    const ac = new AbortController()
    const stream = await fetch(docUrl + '/presence', { headers: { Authorization: bearer(alex._id) }, signal: ac.signal })
    assert.equal(stream.status, 200)
    const reader = stream.body!.getReader()
    const decoder = new TextDecoder()

    // Trigger Maya typing and post a comment
    assert.equal((await fetch(docUrl + '/presence', {
      method: 'POST', headers: { Authorization: bearer(maya._id), 'Content-Type': 'application/json' },
      body: JSON.stringify({ typing: true })
    })).status, 200)
    assert.equal((await fetch(docUrl + '/comments', {
      method: 'POST', headers: { Authorization: bearer(maya._id), 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Live note' })
    })).status, 200)

    let sawMayaTyping = false
    let sawLiveComment = false
    let buf = ''
    while (!sawMayaTyping || !sawLiveComment) {
      const { done, value } = await reader.read()
      if (done) break
      buf += decoder.decode(value, { stream: true })
      if (buf.includes('"name":"Maya"') && buf.includes('"typing":true')) sawMayaTyping = true
      if (buf.includes('event: comments') && buf.includes('Live note')) sawLiveComment = true
    }
    ac.abort()
    assert.ok(sawMayaTyping)
    assert.ok(sawLiveComment)
  })
  assert.equal((await fetch(base + '/logout', { method: 'POST', headers: { Authorization: bearer(alex._id) } })).status, 200)
  assert.equal((await docs(alex._id)).status, 401)
  await t.test('signup creates a new account, rejects duplicates, and supports login', async () => {
    const signup = (body: object) => fetch(base + '/signup', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    })
    assert.equal((await signup({ name: 'Jordan', email: 'jordan@example.com', password: 'short' })).status, 400)
    const created = await signup({ name: 'Jordan', email: 'jordan@example.com', password: 'password123' })
    assert.equal(created.status, 201)
    const { token } = await created.json()
    assert.equal((await fetch(base + '/documents', { headers: { Authorization: 'Bearer ' + token } })).status, 200)
    assert.equal((await signup({ name: 'Jordan', email: 'jordan@example.com', password: 'password123' })).status, 409)
    assert.equal((await login('jordan@example.com', 'wrongpass')).status, 401)
    assert.equal((await login('jordan@example.com', 'password123')).status, 200)
  })
})
