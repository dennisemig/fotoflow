import { useState, useEffect } from 'react'
import { supabase } from '../lib/supabase'
import { kr } from '../lib/faktura'

// Kundens egne priser på pakker og tillæg. Tomt felt = standardprisen fra Pakker & Tillæg.
export default function KundePrisliste({ kundeId, toast }) {
  const [pakker, setPakker] = useState([])
  const [tillaeg, setTillaeg] = useState([])
  const [vaerdier, setVaerdier] = useState({}) // "type|navn" -> tekst i feltet
  const [gemt, setGemt] = useState({}) // "type|navn" -> pris i databasen
  const [fejl, setFejl] = useState(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => { hent() }, [kundeId])

  async function hent() {
    const [{ data: p }, { data: t }, { data: kp, error }] = await Promise.all([
      supabase.from('pakker').select('id, navn, pris').order('pris'),
      supabase.from('tillaeg').select('id, navn, pris').order('pris'),
      supabase.from('kunde_priser').select('type, navn, pris').eq('kunde_id', kundeId)
    ])
    setPakker(p || []); setTillaeg(t || [])
    if (error) { setFejl('Tabellen kunde_priser findes ikke endnu – kør SQL\'en fra supabase-fakturering.sql'); return }
    setFejl(null)
    const m = {}
    for (const r of kp || []) m[`${r.type}|${r.navn}`] = Number(r.pris)
    setGemt(m)
    setVaerdier(Object.fromEntries(Object.entries(m).map(([k, v]) => [k, String(v)])))
  }

  async function gem() {
    setSaving(true)
    const alle = [...pakker.map(p => ['pakke', p.navn]), ...tillaeg.map(t => ['tillaeg', t.navn])]
    const upsert = [], slet = []
    for (const [type, navn] of alle) {
      const k = `${type}|${navn}`
      const tekst = String(vaerdier[k] ?? '').trim().replace(',', '.')
      if (tekst === '') { if (k in gemt) slet.push({ type, navn }); continue }
      const pris = Number(tekst)
      if (!Number.isFinite(pris)) { toast(`Ugyldig pris for ${navn}`, 'error'); setSaving(false); return }
      if (gemt[k] !== pris) upsert.push({ kunde_id: kundeId, type, navn, pris })
    }
    let error = null
    if (upsert.length) ({ error } = await supabase.from('kunde_priser').upsert(upsert, { onConflict: 'kunde_id,type,navn' }))
    for (const s of slet) {
      if (error) break
      ;({ error } = await supabase.from('kunde_priser').delete().eq('kunde_id', kundeId).eq('type', s.type).eq('navn', s.navn))
    }
    setSaving(false)
    if (error) { toast('Kunne ikke gemme priser: ' + error.message, 'error'); return }
    toast('✓ Priser gemt')
    hent()
  }

  const raekke = (type, item) => {
    const k = `${type}|${item.navn}`
    const egen = String(vaerdier[k] ?? '').trim() !== ''
    return (
      <div key={k} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0', borderBottom: '.5px solid var(--brd)' }}>
        <div style={{ flex: 1, fontSize: 13 }}>{item.navn}</div>
        <div style={{ fontSize: 11, color: 'var(--muted)', whiteSpace: 'nowrap', textDecoration: egen ? 'line-through' : 'none' }}>{kr(item.pris)}</div>
        <input
          inputMode="decimal"
          value={vaerdier[k] ?? ''}
          onChange={e => setVaerdier(v => ({ ...v, [k]: e.target.value }))}
          placeholder="Standard"
          style={{ width: 100, textAlign: 'right', padding: '5px 8px', fontSize: 13 }}
        />
      </div>
    )
  }

  return (
    <div className="card">
      <div className="section-hd">Priser for kunden</div>
      <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 10 }}>
        Skriv kundens pris ekskl. moms. Tomt felt bruger standardprisen. Bruges når sager faktureres i Billy.
      </div>
      {fejl && <div style={{ fontSize: 12, color: '#b45309', marginBottom: 10 }}>⚠ {fejl}</div>}
      {pakker.length > 0 && <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '.05em', marginTop: 4 }}>Pakker</div>}
      {pakker.map(p => raekke('pakke', p))}
      {tillaeg.length > 0 && <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '.05em', marginTop: 14 }}>Tillæg</div>}
      {tillaeg.map(t => raekke('tillaeg', t))}
      {pakker.length + tillaeg.length === 0 && <div style={{ fontSize: 13, color: 'var(--muted)' }}>Opret pakker og tillæg under Pakker & Tillæg først.</div>}
      <button className="btn btn-primary btn-sm" style={{ marginTop: 12 }} onClick={gem} disabled={saving || !!fejl}>
        {saving ? 'Gemmer...' : '💾 Gem priser'}
      </button>
    </div>
  )
}
