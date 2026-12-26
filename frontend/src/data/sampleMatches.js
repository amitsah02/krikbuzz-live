// Illustrative demo data for the homepage.
//
// Everything in this file is invented. These are not real fixtures or real results, the
// competitions do not exist, and none of these matches is stored on the backend. Only a match
// returned by /api/matches can be opened in the match center.

// "color" is the text color of a team badge and "tint" is its background.
export const sampleTeams = {
  IND: { name: 'India', color: '#1D4ED8', tint: '#DBEAFE' },
  AUS: { name: 'Australia', color: '#854D0E', tint: '#FEF9C3' },
  SA: { name: 'South Africa', color: '#166534', tint: '#DCFCE7' },
  NZ: { name: 'New Zealand', color: '#111827', tint: '#E5E7EB' },
  SL: { name: 'Sri Lanka', color: '#3730A3', tint: '#E0E7FF' },
  BAN: { name: 'Bangladesh', color: '#065F46', tint: '#D1FAE5' },
  PAK: { name: 'Pakistan', color: '#115E59', tint: '#CCFBF1' },
  ENG: { name: 'England', color: '#B91C1C', tint: '#FEE2E2' },
  AFG: { name: 'Afghanistan', color: '#075985', tint: '#E0F2FE' },
  WI: { name: 'West Indies', color: '#831843', tint: '#FCE7F3' },
}

// A fixture has no fixed date. "daysFromToday" keeps it in the future on any day the demo runs.
// "time" is India Standard Time.
export const upcomingMatches = [
  { id: 'sample-fixture-1', teams: ['IND', 'AUS'], format: 'T20', series: 'Krikbuzz Demo T20 Cup', stage: 'Match 1', daysFromToday: 1, time: '7:00 PM', venue: 'Wankhede Stadium, Mumbai' },
  { id: 'sample-fixture-2', teams: ['SA', 'NZ'], format: 'ODI', series: 'Krikbuzz Demo ODI Cup', stage: 'Match 1', daysFromToday: 2, time: '1:30 PM', venue: 'Newlands, Cape Town' },
  { id: 'sample-fixture-3', teams: ['SL', 'BAN'], format: 'T20', series: 'Krikbuzz Demo T20 Cup', stage: 'Match 2', daysFromToday: 3, time: '7:00 PM', venue: 'R. Premadasa Stadium, Colombo' },
  { id: 'sample-fixture-4', teams: ['PAK', 'ENG'], format: 'Test', series: 'Krikbuzz Demo Test Series', stage: '1st Test', daysFromToday: 5, time: '10:30 AM', venue: 'Gaddafi Stadium, Lahore' },
  { id: 'sample-fixture-5', teams: ['AFG', 'WI'], format: 'ODI', series: 'Krikbuzz Demo ODI Cup', stage: 'Match 2', daysFromToday: 7, time: '2:30 PM', venue: 'Sharjah Cricket Stadium, Sharjah' },
  { id: 'sample-fixture-6', teams: ['AUS', 'NZ'], format: 'T20', series: 'Krikbuzz Demo T20 Cup', stage: 'Match 3', daysFromToday: 9, time: '1:10 PM', venue: 'Melbourne Cricket Ground, Melbourne' },
]

// The team that batted first comes first. Ten wickets means the side was all out.
// The result line is worked out from these scores by matchResult below.
export const completedMatches = [
  { id: 'sample-result-1', format: 'T20', series: 'Krikbuzz Demo T20 Cup', stage: 'Warm-up 1',
    innings: [{ team: 'ENG', runs: 176, wickets: 5, overs: '20' }, { team: 'SL', runs: 161, wickets: 9, overs: '20' }] },
  { id: 'sample-result-2', format: 'ODI', series: 'Krikbuzz Demo ODI Cup', stage: 'Warm-up 1',
    innings: [{ team: 'PAK', runs: 268, wickets: 8, overs: '50' }, { team: 'NZ', runs: 271, wickets: 5, overs: '48.2' }] },
  { id: 'sample-result-3', format: 'T20', series: 'Krikbuzz Demo T20 Cup', stage: 'Warm-up 2',
    innings: [{ team: 'WI', runs: 149, wickets: 10, overs: '19.3' }, { team: 'SA', runs: 150, wickets: 4, overs: '17.5' }] },
  { id: 'sample-result-4', format: 'ODI', series: 'Krikbuzz Demo ODI Cup', stage: 'Warm-up 2',
    innings: [{ team: 'AFG', runs: 243, wickets: 9, overs: '50' }, { team: 'BAN', runs: 219, wickets: 10, overs: '47.4' }] },
]

// Sample results are T20 or ODI only. A Test has no fixed number of balls.
export const BALLS_PER_INNINGS = { T20: 120, ODI: 300 }

// "48.2" overs means 48 overs and 2 balls.
export function ballsBowled(overs) {
  const [whole, balls = 0] = String(overs).split('.').map(Number)
  return whole * 6 + balls
}

const count = (number, word) => `${number} ${word}${number === 1 ? '' : 's'}`

// Works the result out from the two scores, so the result line can never disagree with them.
export function matchResult({ format, innings: [first, second] }) {
  if (second.runs > first.runs) {
    const wicketsLeft = 10 - second.wickets
    const ballsLeft = BALLS_PER_INNINGS[format] - ballsBowled(second.overs)
    return { winner: second.team, text: `${sampleTeams[second.team].name} won by ${count(wicketsLeft, 'wicket')} (${count(ballsLeft, 'ball')} left)` }
  }
  if (first.runs > second.runs) {
    return { winner: first.team, text: `${sampleTeams[first.team].name} won by ${count(first.runs - second.runs, 'run')}` }
  }
  return { winner: null, text: 'Match tied' }
}

const INDIA_OFFSET_MS = 5.5 * 60 * 60 * 1000

// The calendar day in India that lies "daysFromToday" after "now".
// It is returned at midnight UTC, so format it with the UTC time zone.
export function fixtureDate(daysFromToday, now) {
  const india = new Date(now.getTime() + INDIA_OFFSET_MS)
  return new Date(Date.UTC(india.getUTCFullYear(), india.getUTCMonth(), india.getUTCDate() + daysFromToday))
}

// For example "Sat, 26 Dec".
export function formatFixtureDate(date) {
  return date.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
}
