import api from './api'

const path = id => `/api/matches/${encodeURIComponent(id)}`
export async function listMatches() { return (await api.get('/api/matches')).data.matches }
export async function getBalls(id, since = 0) { return (await api.get(`${path(id)}/balls`, { params: { since } })).data.balls }
export async function getLeaderboard(id) { return (await api.get(`${path(id)}/leaderboard`)).data.leaderboard }
export async function getChat(id, params = {}) { return (await api.get(`${path(id)}/chat`, { params })).data.messages }
export async function getPredictionEligibility(id) { return (await api.get(`${path(id)}/predictions`)).data }
export async function getPredictionHistory(id, limit = 20) { return (await api.get(`${path(id)}/predictions/history`, { params: { limit } })).data.predictions }
export async function submitPrediction(id, body) { return (await api.post(`${path(id)}/predictions`, body)).data.prediction }
export async function postChat(id, text) { return (await api.post(`${path(id)}/chat`, { text })).data.message }
export async function askMatch(id, question) { return (await api.post(`${path(id)}/ask`, { question })).data.answer }
export async function simulate(id) { return (await api.post(`${path(id)}/simulate`)).data.ball }
