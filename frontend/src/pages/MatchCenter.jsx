import WicketAlerts from "../components/WicketAlerts"
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import useMatchSocket from '../hooks/useMatchSocket.js'
import { useAuth } from '../context/AuthContext.jsx'
import { simulate } from '../services/matchService.js'
import { errorMessage } from '../services/api.js'
import Scoreboard from '../components/Scoreboard.jsx'
import Scorecard from '../components/Scorecard.jsx'
import Commentary from '../components/Commentary.jsx'
import Predictions from '../components/Predictions.jsx'
import Leaderboard from '../components/Leaderboard.jsx'
import FanChat from '../components/FanChat.jsx'
import AskMatch from '../components/AskMatch.jsx'
import Icon from '../components/Icon.jsx'

const tabs = [{id:'commentary',label:'Commentary',icon:'ball'},{id:'predictions',label:'Predictions',icon:'trophy'},{id:'leaderboard',label:'Leaderboard',icon:'chart'},{id:'chat',label:'Fan chat',icon:'chat'},{id:'scorecard',label:'Scorecard',icon:'chart'}]
export default function MatchCenter(){
 const { matchId } = useParams()
 const { user } = useAuth()
 const { match,balls,leaderboard,messages,connection,loading,error,retry,refreshPredictionsSignal } = useMatchSocket(matchId)
 const [tab,setTab] = useState('commentary'), [busy,setBusy] = useState(false), [simulationError,setSimulationError] = useState('')
 const addBall = async () => {setBusy(true);setSimulationError('');try { await simulate(matchId) } catch(err) {setSimulationError(errorMessage(err))}finally{setBusy(false)}}
 const onTabKeyDown = (event,index) => {
  const next = event.key === 'ArrowRight' ? (index+1)%tabs.length : event.key === 'ArrowLeft' ? (index-1+tabs.length)%tabs.length : event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length-1 : null
  if(next === null) return
  event.preventDefault()
  setTab(tabs[next].id)
  event.currentTarget.parentElement.querySelectorAll('[role="tab"]')[next]?.focus()
 }
 if(loading && !match) return <div className="mx-auto max-w-[1240px] space-y-5 px-4 py-10 sm:px-6 lg:px-8"><div className="skeleton h-6 w-44"/><div className="skeleton h-80"/><div className="grid gap-5 lg:grid-cols-3"><div className="skeleton h-72 lg:col-span-2"/><div className="skeleton h-72"/></div></div>
 if(!match) return <div className="mx-auto max-w-xl px-4 py-24 text-center"><Icon name="ball" size={40} className="mx-auto mb-5 text-slate-300"/><h1 className="display-font text-3xl font-bold">Match unavailable</h1><p className="mt-2 text-sm text-slate-500">{error || 'We couldn’t find this match.'}</p><div className="mt-6 flex justify-center gap-3"><button onClick={retry} className="action-secondary">Try again</button><Link to="/" className="action-primary">Back to matches</Link></div></div>
 return <div className="mx-auto max-w-[1240px] px-4 py-7 sm:px-6 sm:py-10 lg:px-8"><Link to="/#matches" className="mb-5 inline-flex items-center gap-2 text-xs font-bold text-slate-500 hover:text-green-600"><Icon name="back" size={15}/> All matches</Link>{error && <div role="alert" className="notice-error mb-4 flex items-center justify-between gap-3"><span>{error}</span><button onClick={retry} className="font-bold underline">Reconnect</button></div>}<Scoreboard match={match} balls={balls} connection={connection}/>{matchId==='demo'&&<WicketAlerts key={user?._id} user={user}/>}{user?.role === 'admin' && <div className="mt-4 flex flex-wrap items-center gap-3"><button type="button" disabled={busy} onClick={addBall} className="action-secondary"><Icon name="bolt" size={16}/>{busy?'Delivering…':'Simulate a ball'}</button>{simulationError && <p role="alert" className="text-xs text-red-600">{simulationError}</p>}</div>}
 <div className="mt-7 flex gap-1 overflow-x-auto border-b border-slate-200 scrollbar-thin" role="tablist" aria-label="Match sections">{tabs.map((item,index)=><button type="button" role="tab" id={`match-tab-${item.id}`} tabIndex={tab===item.id?0:-1} aria-selected={tab===item.id} aria-controls="match-tab-panel" key={item.id} onClick={()=>setTab(item.id)} onKeyDown={event=>onTabKeyDown(event,index)} className={`inline-flex shrink-0 items-center gap-2 border-b-2 px-3 py-3 text-xs font-bold transition-colors sm:px-5 sm:text-sm ${tab===item.id?'border-green-600 text-green-700':'border-transparent text-slate-500 hover:text-slate-800'}`}><Icon name={item.icon} size={17}/>{item.label}</button>)}</div><div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_350px]"><div id="match-tab-panel" role="tabpanel" aria-labelledby={`match-tab-${tab}`} tabIndex={0} className="min-w-0">{tab==='commentary'&&<Commentary balls={balls}/>} {tab==='predictions'&&<Predictions matchId={matchId} signal={refreshPredictionsSignal}/>} {tab==='leaderboard'&&<Leaderboard leaderboard={leaderboard}/>} {tab==='chat'&&<FanChat matchId={matchId} messages={messages}/>} {tab==='scorecard'&&<Scorecard match={match}/>}</div><aside className="grid min-w-0 gap-5"><AskMatch matchId={matchId}/>{tab!=='leaderboard'&&<div className="hidden lg:block"><Leaderboard leaderboard={leaderboard}/></div>}</aside></div></div>
}
