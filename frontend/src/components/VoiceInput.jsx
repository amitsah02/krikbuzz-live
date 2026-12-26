import { useEffect, useRef, useState } from 'react'
import { Mic, Square } from 'lucide-react'

export default function VoiceInput({ onText, disabled }) {
  const Recognizer = window.SpeechRecognition || window.webkitSpeechRecognition
  const current = useRef(null)
  const [listening, setListening] = useState(false)
  const [hint, setHint] = useState('')
  useEffect(() => () => {
    const active = current.current
    current.current = null
    active?.abort()
  }, [])
  if (!Recognizer) return null
  function toggle() {
    if (current.current) return current.current.stop()
    try {
      const speech = new Recognizer()
      speech.lang = 'en-IN'
      current.current = speech
      speech.onresult = event => {
        if (current.current !== speech) return
        onText(event.results[0][0].transcript.trim().slice(0, 500))
        setHint('Review your question, then press send.')
      }
      speech.onend = () => {
        if (current.current !== speech) return
        current.current = null
        setListening(false)
        setHint(value => value === 'Listening…' ? '' : value)
      }
      speech.onerror = () => {
        if (current.current === speech) setHint('Voice unavailable. Check microphone permission or type your question.')
      }
      setListening(true)
      setHint('Listening…')
      speech.start()
    } catch {
      current.current = null
      setListening(false)
      setHint('Voice unavailable. Type your question instead.')
    }
  }
  return <div className="mt-3 text-xs text-slate-700">
    <button type="button" onClick={toggle} disabled={disabled} aria-pressed={listening}
      className="inline-flex min-h-10 items-center gap-2 rounded-full border border-green-200 bg-white px-3 font-bold text-green-800">
      {listening ? <Square size={15}/> : <Mic size={15}/>}{listening ? 'Stop listening' : 'Ask by voice'}
    </button>
    <span className="ml-2" role="status">{hint}</span>
  </div>
}
