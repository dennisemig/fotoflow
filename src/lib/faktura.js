import { supabase } from './supabase'

// Priser: kundens egen pris (kunde_priser) → ellers standardprisen fra Pakker & Tillæg.
// Sager gemmer pakke og tillæg som navne, så der matches på navn (uden forskel på store/små bogstaver).
// En sag kan have egne linjer (sager.faktura_linjer), som så bruges i stedet for prislisten.

const norm = s => String(s || '').trim().toLowerCase()

export async function hentPrisgrundlag(kundeIds = []) {
  const ids = [...new Set(kundeIds.filter(Boolean))]
  const [{ data: pakker }, { data: tillaeg }, kp] = await Promise.all([
    supabase.from('pakker').select('id, navn, pris'),
    supabase.from('tillaeg').select('id, navn, pris'),
    ids.length ? supabase.from('kunde_priser').select('kunde_id, type, navn, pris').in('kunde_id', ids) : Promise.resolve({ data: [] })
  ])
  return { pakker: pakker || [], tillaeg: tillaeg || [], kundePriser: kp?.data || [] }
}

export function prisFor(grundlag, kundeId, type, navn) {
  const kp = grundlag.kundePriser.find(p => p.kunde_id === kundeId && p.type === type && norm(p.navn) === norm(navn))
  if (kp) return Number(kp.pris)
  const std = (type === 'pakke' ? grundlag.pakker : grundlag.tillaeg).find(p => norm(p.navn) === norm(navn))
  return std ? Number(std.pris) : null
}

// Linjer ud fra prislisten (ingen manuelle rettelser)
export function standardLinjer(sag, grundlag) {
  const linjer = []
  if (sag.pakke) linjer.push({ tekst: sag.pakke, pris: prisFor(grundlag, sag.kunde_id, 'pakke', sag.pakke) ?? 0 })
  for (const t of sag.tillaeg || []) {
    if (t) linjer.push({ tekst: t, pris: prisFor(grundlag, sag.kunde_id, 'tillaeg', t) ?? 0 })
  }
  return linjer
}

export function linjerForSag(sag, grundlag) {
  if (Array.isArray(sag.faktura_linjer) && sag.faktura_linjer.length) return sag.faktura_linjer
  return standardLinjer(sag, grundlag)
}

export const sumLinjer = linjer => (linjer || []).reduce((s, l) => s + (Number(l.pris) || 0), 0)

export const kr = n => `${(Number(n) || 0).toLocaleString('da-DK', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} kr.`

// Tekst til fakturalinjen i Billy: adresse (+ sagsnr.) og indhold
export function billyBeskrivelse(sag, linjer) {
  const dato = sag.dato ? new Date(sag.dato + 'T12:00:00').toLocaleDateString('da-DK') : null
  const hoved = [sag.adresse || 'Sag', sag.maegler_sagsnummer ? `sagsnr. ${sag.maegler_sagsnummer}` : null, dato].filter(Boolean).join(' · ')
  const indhold = (linjer || []).map(l => l.tekst).filter(Boolean).join(', ')
  return indhold ? `${hoved}\n${indhold}` : hoved
}

export async function opretBillyFaktura({ kunde, linjer }) {
  const { data: { session } } = await supabase.auth.getSession()
  const r = await fetch('/api/billy', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {})
    },
    body: JSON.stringify({ kunde, linjer })
  })
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(d.error || `Fejl ${r.status}`)
  return d
}
