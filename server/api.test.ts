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
})
