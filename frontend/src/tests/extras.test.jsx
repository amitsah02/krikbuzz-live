import { it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import VoiceInput from '../components/VoiceInput'
import OfflineScore from '../components/OfflineScore'
import WicketAlerts from '../components/WicketAlerts'
import api from '../services/api'
import { listMatches } from '../services/matchService'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
})

it('dictates an editable question without submitting', () => {
  const onText = vi.fn()
  let input
  vi.stubGlobal('SpeechRecognition', class {
    start() { input = this }
    abort() {}
  })
  render(<VoiceInput onText={onText}/>)
  fireEvent.click(screen.getByText('Ask by voice'))
  input.onresult({ results: [[{ transcript: ' Current score? ' }]] })
  expect(onText).toHaveBeenCalledWith('Current score?')
})

it('saves public match fields and displays a timestamped scorecard offline', async () => {
  vi.spyOn(api, 'get').mockResolvedValue({ data: { matches: [{
    matchId: 'demo', lastSeq: 12, scoreboard: { totalRuns: 38, wickets: 2, battingTeam: 'Tigers' }, token: 'private'
  }] } })
  await listMatches()
  expect(localStorage.getItem('krikbuzz.lastScore')).not.toContain('private')
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  render(<OfflineScore/>)
  expect(screen.getByText(/Last saved/)).toBeVisible()
  expect(screen.getByText(/38\/2/)).toBeVisible()
})

it('asks for permission on click only and supports stopping alerts', async () => {
  const permission = vi.fn().mockResolvedValue('granted')
  const unsubscribe = vi.fn()
  const subscription = { unsubscribe, toJSON: () => ({ endpoint: 'test' }) }
  const manager = { getSubscription: vi.fn().mockResolvedValue(null), subscribe: vi.fn().mockResolvedValue(subscription) }
  vi.stubGlobal('Notification', { requestPermission: permission })
  vi.stubGlobal('PushManager', class {})
  vi.stubGlobal('navigator', { serviceWorker: { getRegistration: async () => ({ active: true, pushManager: manager }) } })
  vi.spyOn(api, 'get').mockResolvedValue({ data: { publicKey: 'public' } })
  vi.spyOn(api, 'put').mockResolvedValue({ data: { expiresAt: new Date(Date.now()+60000).toISOString() } })
  vi.spyOn(api, 'delete').mockResolvedValue({})
  render(<WicketAlerts user={{ _id: '1' }}/>)
  expect(permission).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button'))
  await screen.findByText('Stop wicket alerts')
  manager.getSubscription.mockResolvedValue(subscription)
  fireEvent.click(screen.getByRole('button'))
  await waitFor(() => expect(unsubscribe).toHaveBeenCalled())
})
