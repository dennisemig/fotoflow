import { supabase } from './supabase'

// Ledige datoer i Dennis' kalender, beregnet som på booking-siden (Booking.jsx):
// arbejdstider fra indstillinger, sager uden freelancer, og kalender_blokeringer.
// Bruges til at foreslå datoer i SMS til sælger.

const STANDARD_ARBEJDSTIDER = { 1:{aktiv:true,fra:'08:00',til:'16:00'}, 2:{aktiv:true,fra:'08:00',til:'16:00'}, 3:{aktiv:true,fra:'08:00',til:'16:00'}, 4:{aktiv:true,fra:'08:00',til:'16:00'}, 5:{aktiv:true,fra:'08:00',til:'14:00'}, 6:{aktiv:false,fra:'09:00',til:'13:00'}, 0:{aktiv:false,fra:'09:00',til:'13:00'} }
const SAG_VARIGHED = 90 // minutter, som i Booking.jsx

const tidTilMin = t => { if (!t) return null; const [h, m] = String(t).slice(0, 5).split(':').map(Number); return h * 60 + m }
const datoStr = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

function slotsForDag(arbejdstider, ugedag) {
  const dag = arbejdstider[ugedag]
  if (!dag?.aktiv) return []
  const slots = []
  for (let m = tidTilMin(dag.fra); m < tidTilMin(dag.til); m += 60) slots.push(m)
  return slots
}

function ledigeSlots(slots, optaget) {
  if (optaget.some(s => s.heldag)) return []
  return slots.filter(start => !optaget.some(s => {
    const sagStart = tidTilMin(s.tidspunkt)
    if (sagStart == null) return false
    const sagSlut = s.tidspunkt_slut ? tidTilMin(s.tidspunkt_slut) : sagStart + SAG_VARIGHED
    return start < sagSlut && start + SAG_VARIGHED > sagStart
  }))
}

// Returnerer [{ dato: 'YYYY-MM-DD', fra: 'HH:MM', til: 'HH:MM', heltLedig }]
// fraOmDage: første dag der foreslås (2 = i overmorgen, så sælger kan nå at svare).
// Foretrækker helt ledige dage og spreder forslagene, så de ikke alle ligger i træk.
export async function hentLedigeDatoer({ antal = 3, fraOmDage = 2, dageFrem = 28 } = {}) {
  const start = new Date(); start.setHours(12, 0, 0, 0); start.setDate(start.getDate() + fraOmDage)
  const slut = new Date(start); slut.setDate(slut.getDate() + dageFrem)
  const [{ data: sager }, { data: blok }, { data: indst }] = await Promise.all([
    supabase.from('sager').select('dato, tidspunkt, tidspunkt_slut, freelancer_id, status').gte('dato', datoStr(start)).lte('dato', datoStr(slut)),
    supabase.from('kalender_blokeringer').select('dato, tidspunkt, tidspunkt_slut').gte('dato', datoStr(start)).lte('dato', datoStr(slut)),
    supabase.from('indstillinger').select('vaerdi').eq('noegle', 'arbejdstider').maybeSingle()
  ])
  const arbejdstider = indst?.vaerdi || STANDARD_ARBEJDSTIDER
  const optaget = [
    ...(sager || []).filter(s => !s.freelancer_id && s.status !== 'afsluttet')
      .map(s => ({ dato: s.dato, tidspunkt: s.tidspunkt, tidspunkt_slut: s.tidspunkt_slut, heldag: false })),
    ...(blok || []).map(b => ({ dato: b.dato, tidspunkt: b.tidspunkt, tidspunkt_slut: b.tidspunkt_slut,
      heldag: !b.tidspunkt || (String(b.tidspunkt).startsWith('00:00') && (!b.tidspunkt_slut || String(b.tidspunkt_slut).startsWith('23:59'))) }))
  ]

  const kandidater = []
  for (const d = new Date(start); d <= slut; d.setDate(d.getDate() + 1)) {
    const dato = datoStr(d)
    const slots = slotsForDag(arbejdstider, d.getDay())
    if (!slots.length) continue
    const dagensOptaget = optaget.filter(s => s.dato === dato)
    const ledige = ledigeSlots(slots, dagensOptaget)
    if (!ledige.length) continue
    const til = Math.min(ledige[ledige.length - 1] + 60, tidTilMin(arbejdstider[d.getDay()].til))
    const hhmm = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
    kandidater.push({ dato, fra: hhmm(ledige[0]), til: hhmm(til), heltLedig: dagensOptaget.length === 0 })
  }

  // Vælg: helst helt ledige dage, mindst én dag imellem; fyld op med resten
  const valgt = []
  const afstandOk = k => valgt.every(v => Math.abs(new Date(v.dato) - new Date(k.dato)) >= 2 * 864e5)
  for (const krav of [k => k.heltLedig && afstandOk(k), k => afstandOk(k), () => true]) {
    for (const k of kandidater) {
      if (valgt.length >= antal) break
      if (!valgt.includes(k) && krav(k)) valgt.push(k)
    }
  }
  return valgt.sort((a, b) => a.dato.localeCompare(b.dato))
}

// "tirsdag d. 2. dec. kl. 8-16"
export function datoTekst({ dato, fra, til }) {
  const d = new Date(dato + 'T12:00:00')
  const dag = d.toLocaleDateString('da-DK', { weekday: 'long' })
  const mdr = d.toLocaleDateString('da-DK', { month: 'short' }).replace('.', '')
  const kl = t => { const [h, m] = t.split(':'); return m === '00' ? String(Number(h)) : `${Number(h)}.${m}` }
  return `${dag.charAt(0).toUpperCase() + dag.slice(1)} d. ${d.getDate()}. ${mdr} kl. ${kl(fra)}-${kl(til)}`
}
