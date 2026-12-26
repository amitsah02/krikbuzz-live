import { Route, Routes } from 'react-router-dom'
import Layout from './components/Layout.jsx'
import Home from './pages/Home.jsx'
import MatchCenter from './pages/MatchCenter.jsx'
import Auth from './pages/Auth.jsx'
import NotFound from './pages/NotFound.jsx'
export default function App(){ return <Layout><Routes><Route path="/" element={<Home/>}/><Route path="/matches/:matchId" element={<MatchCenter/>}/><Route path="/login" element={<Auth mode="login"/>}/><Route path="/signup" element={<Auth mode="signup"/>}/><Route path="*" element={<NotFound/>}/></Routes></Layout> }
