import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { getPredictionEligibility, getPredictionHistory, submitPrediction } from '../services/matchService.js'
import { errorMessage } from '../services/api.js'
import { useAuth } from '../context/AuthContext.jsx'
import Icon from './Icon.jsx'

const buckets = [{ value:'0-5', title:'0–5 runs', detail:'A tight over' }, { value:'6-10', title:'6–10 runs', detail:'Steady scoring' }, { value:'11+', title:'11+ runs', detail:'Big over' }]
export default function Predictions({ matchId, signal }) {
  const { user } = useAuth()
  const [eligibility,setEligibility] = useState(null)
  const [history,setHistory] = useState([])
  const [selected,setSelected] = useState('')
  const [busy,setBusy] = useState(false)
  const [loading,setLoading] = useState(false)
  const [error,setError] = useState('')
  const [success,setSuccess] = useState('')
  const revision = useRef(0)
  const targetKey = useRef('')
  const load = useCallback(async () => {
    if (!user || user.role !== 'fan') return
    const request = ++revision.current
    setLoading(true)
    try {
      const result = await getPredictionEligibility(matchId)
      if (request !== revision.current) return
      const { matchCycle, innings, over } = result.target
      const key = [matchId, matchCycle, innings, over].join('/')
      if (targetKey.current !== key) {
        targetKey.current = key
        setSelected('')
        setSuccess('')
      }
      setEligibility(result)
      setError('')
      const rows = await getPredictionHistory(matchId)
      if (request === revision.current) setHistory(rows || [])
    } catch (err) {
      if (request === revision.current) setError(errorMessage(err))
    } finally {
      if (request === revision.current) setLoading(false)
    }
  },[matchId,user])
  useEffect(() => {
    let active = true
    queueMicrotask(() => { if (active) load() })
    return () => { active = false }
  }, [load, signal])
  const submit = async () => {
    if (!selected || !eligibility?.open || busy) return
    setBusy(true)
    setError('')
    setSuccess('')
    const { innings, over } = eligibility.target
    try {
      await submitPrediction(matchId, { innings, over, bucket: selected })
      setSelected('')
      setSuccess(`Over ${over}: your ${selected} runs prediction is locked in.`)
      await load()
    } catch (err) {
      await load()
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }
  return <section className="surface overflow-hidden"><div className="border-b border-slate-100 px-5 py-5 sm:px-6"><p className="eyebrow mb-1 text-green-600">Get in the game</p><h2 className="display-font mb-1 text-lg font-bold">Predict the next over</h2><p className="text-xs text-slate-500">Pick a run range before the over begins. Exact range: 10 pts · adjacent range: 3 pts · otherwise: 0 pts.</p></div><div className="p-5 sm:p-6">{!user ? <div className="rounded-xl bg-slate-50 p-5 text-center"><Icon name="trophy" size={25} className="mx-auto mb-3 text-green-600"/><p className="mb-1 text-sm font-bold">Your call. Your points.</p><p className="mb-4 text-xs text-slate-500">Join the fan community to make predictions.</p><Link to="/login" className="action-primary">Log in to predict <Icon name="arrow" size={15}/></Link></div> : user.role !== 'fan' ? <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-500">Predictions are available to fan accounts.</p> : <>{loading && !eligibility ? <div className="skeleton h-32"/> : eligibility && <><div className="mb-4 flex flex-wrap items-center justify-between gap-2"><p className="text-xs font-bold text-slate-700">Cycle {eligibility.target?.matchCycle} · Innings {eligibility.target?.innings} · Over {eligibility.target?.over}</p><span className={`pill ${eligibility.open?'pill-live':'pill-muted'}`}>{eligibility.open?'Open for picks':'Pick locked'}</span></div>{eligibility.open ? <><div className="grid gap-2 sm:grid-cols-3">{buckets.map(b=><button type="button" key={b.value} onClick={()=>setSelected(b.value)} aria-pressed={selected===b.value} className={`rounded-xl border px-3 py-4 text-left transition-colors ${selected===b.value?'border-green-500 bg-green-50 ring-2 ring-green-500/10':'border-slate-200 hover:border-green-300'}`}><span className="display-font block text-base font-bold">{b.title}</span><span className="mt-1 block text-[11px] text-slate-500">{b.detail}</span></button>)}</div><button type="button" onClick={submit} disabled={!selected || busy} className="action-primary mt-4 w-full">{busy?'Submitting…':'Lock in prediction'} <Icon name="arrow" size={15}/></button></> : <div className="rounded-xl border border-green-100 bg-green-50 p-4"><p className="text-sm font-bold text-green-800">Prediction submitted</p><p className="mt-1 text-xs text-green-700">Your pick for this over is locked. Come back for the next over.</p>{eligibility.prediction?.bucket && <p className="mt-2 text-xs font-extrabold text-green-800">Your pick: {eligibility.prediction.bucket} runs</p>}</div>}</>}{error && <p role="alert" className="notice-error mt-4">{error}</p>}{success && <p role="status" className="notice-success mt-4">{success}</p>}{history.length > 0 && <div className="mt-6 border-t border-slate-100 pt-5"><h3 className="display-font mb-3 text-sm font-bold">Your predictions</h3><div className="space-y-2">{history.slice(0,20).map((item,index)=><div key={item._id || index} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-3 text-xs"><div><p className="font-bold text-slate-800">Cycle {item.matchCycle} · Innings {item.innings} · Over {item.over}</p><p className="mt-1 text-slate-500">Pick: {item.bucket} runs · Actual: {item.actualRuns ?? (item.status==='void' ? 'Not played' : 'Pending')}</p></div><span className="font-bold text-slate-800">{item.status==='scored'?`${item.points} pts`:item.status==='void'?'Void':item.status || 'Pending'}</span></div>)}</div></div>}</>}</div></section>
}
