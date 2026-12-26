import OfflineScore from "./components/OfflineScore"
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { AuthProvider } from './context/AuthContext.jsx'
import './index.css'
import App from './App.jsx'

createRoot(document.getElementById('root')).render(<StrictMode><BrowserRouter><AuthProvider><OfflineScore><App/></OfflineScore></AuthProvider></BrowserRouter></StrictMode>)

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => console.warn('Offline features unavailable'))
}
