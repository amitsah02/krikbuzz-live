import { afterAll, beforeAll, expect, test, vi } from 'vitest'
import { MongoMemoryServer } from 'mongodb-memory-server-core'
import mongoose from 'mongoose'
import request from 'supertest'
import app from './app.js'
import { sendWicket } from './services/wicketPush.js'

let db
beforeAll(async () => {
  vi.stubEnv('JWT_SECRET', 'test-only-secret-for-push-123456789')
  db = await MongoMemoryServer.create()
  await mongoose.connect(db.getUri())
}, 60000)
afterAll(async () => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  await mongoose.disconnect()
  await db?.stop()
})

test('authenticated push, endpoint validation, delivery and unsubscribe', async () => {
  const path = '/api/matches/demo/push'
  const http = request(app)
  await http.get(path).expect(401)
  const { body } = await http.post('/api/auth/signup').send({ name: 'QA', email: 'qa@example.com', password: 'testing123' })
  const headers = { Authorization: 'Bearer ' + body.token }
  const key = (await http.get(path).set(headers).expect(200)).body
  expect(Object.keys(key)).toEqual(['publicKey'])
  const keys = { auth: 'a'.repeat(22), p256dh: 'b'.repeat(87) }
  await http.put(path).set(headers).send({ keys, endpoint: 'https://localhost/push' }).expect(400)
  await http.put(path).set(headers).send({ keys, endpoint: 'https://fcm.googleapis.com/fcm/send/test' }).expect(200)
  const send = vi.fn().mockResolvedValue({})
  const ball = { matchId: 'demo', seq: 5, scoreboard: { battingTeam: 'Tigers', totalRuns: 42, wickets: 2, overs: '4.3' },timestamp:new Date() }
  await sendWicket(ball, send)
  expect(send).not.toHaveBeenCalled()
  ball.isWicket = true
  await sendWicket(ball, send)
  expect(send.mock.calls[0][1]).toContain('42/2')
  await http.delete(path).set(headers).expect(204)
  await sendWicket(ball, send)
  expect(send).toHaveBeenCalledTimes(1)
})
