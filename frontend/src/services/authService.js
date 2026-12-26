import api from './api'

export async function login(credentials) {
  return (await api.post('/api/auth/login', credentials)).data
}

export async function signup(credentials) {
  return (await api.post('/api/auth/signup', credentials)).data
}
