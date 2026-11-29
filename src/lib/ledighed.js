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
// Sælger skal have tid til at gøre boligen klar, så forslagene er:
// første ledige dag fra om 3 dage, første ledige dag fra om en uge, og en ledig dag midt imellem.
export async function hentLedigeDatoer({ foersteOmDage = 3, sidsteOmDage = 7, dageFrem = 28 } = {}) {
  const fraOmDage = foersteOmDage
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

  if (!kandidater.length) return []
  const dageTil = k => Math.round((new Date(k.dato + 'T12:00:00') - start) / 864e5) + fraOmDage
  const foerste = kandidater[0]
  const sidste = kandidater.find(k => dageTil(k) >= Math.max(sidsteOmDage, dageTil(foerste) + 2))
  if (!sidste) return [foerste]
  const midt = (dageTil(foerste) + dageTil(sidste)) / 2
  const imellem = kandidater
    .filter(k => dageTil(k) > dageTil(foerste) && dageTil(k) < dageTil(sidste))
    .sort((x, y) => Math.abs(dageTil(x) - midt) - Math.abs(dageTil(y) - midt))[0]
    || kandidater.find(k => dageTil(k) > dageTil(sidste))
  return [foerste, imellem, sidste].filter(Boolean).sort((x, y) => x.dato.localeCompare(y.dato))
}

// "tirsdag d. 2. dec. kl. 8-16"
export function datoTekst({ dato, fra, til }) {
  const d = new Date(dato + 'T12:00:00')
  const dag = d.toLocaleDateString('da-DK', { weekday: 'long' })
  const mdr = d.toLocaleDateString('da-DK', { month: 'short' }).replace('.', '')
  const kl = t => { const [h, m] = t.split(':'); return m === '00' ? String(Number(h)) : `${Number(h)}.${m}` }
  return `${dag.charAt(0).toUpperCase() + dag.slice(1)} d. ${d.getDate()}. ${mdr} kl. ${kl(fra)}-${kl(til)}`
}
