import mongoose from 'mongoose'
import express from 'express'
import { api } from './api.ts'
import { seedUsers } from './models.ts'

await mongoose.connect(process.env.MONGODB_URI ?? 'mongodb://127.0.0.1:27019/docstor')
await seedUsers()
const app = express()
app.use('/api/v1', api)
const production = process.argv.includes('--production')
if (production) {
  app.use(express.static('dist'))
} else {
  const { createServer } = await import('vite')
  const vite = await createServer({ configLoader: "runner", server: { middlewareMode: true } })
  app.use(vite.middlewares)
}
const port = Number(process.env.PORT ?? 3000)
app.listen(port, production ? '0.0.0.0' : '127.0.0.1', () => console.log('Docstor http://127.0.0.1:' + port))
