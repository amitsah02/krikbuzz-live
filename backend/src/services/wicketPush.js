import mongoose from 'mongoose'
import * as webpush from 'web-push'
import { Router } from 'express'
import { authenticate } from '../middleware/auth.js'

// A dedicated key pair survives deployments. Never include privateKey in API output.
const Key = mongoose.model('PushKey', new mongoose.Schema({
  _id: String, publicKey: String, privateKey: String
}))
const Subscription = mongoose.model('WicketSubscription', new mongoose.Schema({
  _id: String, // one active device per account
  endpoint: { type: String, unique: true },
  keys: { auth: String, p256dh: String },
  expiresAt: { type: Date, expires: 0 }
}))

async function signingKey() {
  const existing = await Key.findById('demo')
  if (existing) return existing
  return Key.findOneAndUpdate({ _id: 'demo' }, { $setOnInsert: webpush.generateVAPIDKeys() },
    { upsert: true, returnDocument: 'after' })
}

function valid({ endpoint, keys } = {}) {
  if (typeof endpoint !== 'string' || endpoint.length > 2048) return false
  let url
  try { url = new URL(endpoint) } catch { return false }
  // Never send requests to arbitrary user-supplied hosts.
  const trusted = ['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'web.push.apple.com']
  return url.protocol === 'https:' && !url.username && !url.password && !url.port &&
    !url.hash && !url.search && trusted.includes(url.hostname) &&
    /^\/[A-Za-z0-9_/:.=-]+$/.test(url.pathname) && endpoint === url.href &&
    typeof keys?.auth === 'string' && /^[\w-]{22}$/.test(keys.auth) &&
    typeof keys.p256dh === 'string' && /^[\w-]{87}$/.test(keys.p256dh)
}

export const pushRoutes = Router()
pushRoutes.get('/demo/push', authenticate, async (req, res) => {
  const { publicKey } = await signingKey()
  res.json({ publicKey })
})
pushRoutes.put('/demo/push', authenticate, async (req, res) => {
  if (!req.body || !valid(req.body)) return res.status(400).json({ error: 'Unsupported push subscription' })
  const { endpoint, keys: { auth, p256dh } } = req.body
  const expiresAt = new Date(Date.now() + 30 * 60000)
  try {
    await Subscription.updateOne({ _id: req.user.id }, { $set: { endpoint, keys: { auth, p256dh }, expiresAt } }, { upsert: true })
    res.json({ expiresAt })
  } catch (error) {
    if (error.code !== 11000) throw error
    res.status(409).json({ error: 'This browser already receives alerts for another account.' })
  }
})
pushRoutes.delete('/demo/push', authenticate, async (req, res) => {
  await Subscription.deleteOne({ _id: req.user.id })
  res.sendStatus(204)
})

export async function sendWicket(ball, notify = webpush.sendNotification) {
  if (ball.matchId !== 'demo' || !ball.isWicket || Date.now() - Date.parse(ball.timestamp) > 30000) return
  const subscribers = Subscription.find({ expiresAt: { $gt: new Date() } }).lean().cursor()
  const { battingTeam, totalRuns, wickets, overs } = ball.scoreboard
  const body = JSON.stringify({ seq: ball.seq, text: `${battingTeam} ${totalRuns}/${wickets} after ${overs} overs` })
  let vapidDetails
  await subscribers.eachAsync(async sub => {
    if (!vapidDetails) {
      const { publicKey, privateKey } = await signingKey()
      vapidDetails = { publicKey, privateKey, subject: 'https://github.com/amitsah02/krikbuzz-live' }
    }
    try {
      await notify({ endpoint: sub.endpoint, keys: sub.keys }, body,
        { TTL: 30, timeout: 5000, vapidDetails })
    } catch (error) {
      if ([404, 410].includes(error.statusCode)) await Subscription.deleteOne({ _id: sub._id, endpoint: sub.endpoint })
      else console.warn('Wicket alert unavailable', error.statusCode || 'delivery failed')
    }
  }, { parallel: 6 })
}
