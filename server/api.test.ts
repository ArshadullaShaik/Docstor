import { readFile } from 'node:fs/promises'
import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import express from 'express'
import mongoose from 'mongoose'
import { api } from './api.ts'
import { seedUsers } from './models.ts'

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
  const [alex, maya] = await (await fetch(base + '/users')).json()
  const docs = (user: string, body?: object) => fetch(base + '/documents', {
    headers: { 'X-User-Id': user, 'Content-Type': 'application/json' },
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
      method: 'PATCH', headers: { 'Content-Type': 'application/json', 'X-User-Id': user },
      body: JSON.stringify({ title: 'Updated', version: 1, content: value })
    })
    assert.equal((await patch(maya._id, content)).status, 403)
    assert.equal((await patch(alex._id, { type: 'doc', content: [{ type: 'script' }] })).status, 400)
    assert.equal((await patch(alex._id, content)).status, 200)
    assert.equal((await patch(alex._id, content)).status, 409)
    const saved = await (await fetch(url, { headers: { 'X-User-Id': alex._id } })).json()
    assert.equal(saved.title, 'Updated')
    assert.equal(saved.version, 2)
    assert.deepEqual(saved.content, content)
  })

  await t.test('import preserves plain text and rejects invalid uploads without creating documents', async () => {
    const upload = (body: string | Uint8Array<ArrayBuffer>, filename = 'Notes.TXT') =>
      fetch(base + '/documents?filename=' + filename, {
        method: 'POST', headers: { 'X-User-Id': alex._id, 'Content-Type': 'application/octet-stream' }, body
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
    const open = (user: string) => fetch(base + '/documents/' + id, { headers: { 'X-User-Id': user } })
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
      const saved = await (await fetch(base + '/documents/' + summary.id, { headers: { 'X-User-Id': alex._id } })).json()
      assert.deepEqual(saved.content.content.map((p: { content: { text: string }[] }) => p.content[0].text), expected.split('\n'))
    }
  })
})
