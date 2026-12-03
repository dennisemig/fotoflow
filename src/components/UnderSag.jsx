import { useState, useEffect } from 'react'
import { supabase } from '../lib/supabase'

// Under-sager: en ny sag på samme adresse (genbesøg, ekstra billeder o.l.), der hænger
// sammen med en eksisterende sag via sager.parent_sag_id. Under-sagen er en helt
// almindelig sag (egen dato, status, billeder og levering), så den vises også i
// kalender og kørsel.

const fmtDato = d => d ? new Date(d + 'T12:00:00').toLocaleDateString('da-DK', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : 'Ingen dato'
const fmtTid = (fra, til) => fra ? `${String(fra).slice(0, 5)}${til ? `–${String(til).slice(0, 5)}` : ''}` : ''
const statusLabel = s => ({ ny: 'Ny', aktiv: 'Aktiv', afventer: 'Afventer', afsluttet: 'Afsluttet', leveret: 'Leveret' }[s] || 'Ny')
const badgeClass = s => ({ aktiv: 'active', afventer: 'pending', leveret: 'leveret', ny: 'new', afsluttet: 'done' }[s] || 'new')

export const MANGLER_SQL = 'Kør supabase-under-sager.sql i Supabase først'

// Henter forælder (hvis sagen selv er en under-sag) og sagens egne under-sager.
// Fejler stille hvis kolonnen parent_sag_id ikke findes endnu.
export function useUnderSager(sag) {
  const [foraelder, setForaelder] = useState(null)
  const [under, setUnder] = useState([])
  const [klar, setKlar] = useState(true) // false = SQL ikke kørt
  const hent = async () => {
    if (!sag?.id) return
    const { data, error } = await supabase.from('sager')
      .select('id, adresse, dato, tidspunkt, tidspunkt_slut, status, noter')
      .eq('parent_sag_id', sag.id).order('dato', { ascending: true })
    if (error) { setKlar(false); setUnder([]); return }
    setKlar(true); setUnder(data || [])
  }
  useEffect(() => {
    hent()
    if (sag?.parent_sag_id) {
      supabase.from('sager').select('id, adresse, dato, status').eq('id', sag.parent_sag_id).single()
        .then(({ data }) => setForaelder(data || null))
    } else setForaelder(null)
  }, [sag?.id, sag?.parent_sag_id])
  return { foraelder, under, klar, hentIgen: hent }
}

export function ForaelderBanner({ foraelder, onOpenSag }) {
  if (!foraelder) return null
  return (
    <div className="card" style={{ marginBottom: 16, background: '#eef2f6', border: '1px solid var(--brd)', display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
      <div style={{ flex: 1, minWidth: 0, fontSize: 13 }}>
        ↳ <b>Under-sag</b> af {foraelder.adresse} · {fmtDato(foraelder.dato)}
      </div>
      <button className="btn btn-outline btn-sm" onClick={() => onOpenSag(foraelder.id)}>Åbn hovedsag →</button>
    </div>
  )
}

export function UnderSagerKort({ under, klar, onOpenSag, onNy }) {
  return (
    <div className="card">
      <div className="section-hd">Under-sager{under.length > 0 ? ` (${under.length})` : ''}</div>
      {under.length === 0
        ? <div style={{ color: 'var(--muted)', fontSize: 13, marginBottom: 10 }}>Skal du ud på adressen igen? Book en under-sag med ny dato.</div>
        : under.map(u => (
          <div key={u.id} onClick={() => onOpenSag(u.id)}
            style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px', border: '.5px solid var(--brd)', borderRadius: 8, marginBottom: 6, cursor: 'pointer', background: '#fff' }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 600, fontSize: 13 }}>📅 {fmtDato(u.dato)}{u.tidspunkt ? ` · ${fmtTid(u.tidspunkt, u.tidspunkt_slut)}` : ''}</div>
              {u.noter && <div style={{ fontSize: 12, color: 'var(--muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>📝 {u.noter}</div>}
            </div>
            <span className={`badge badge-${badgeClass(u.status)}`}>{statusLabel(u.status)}</span>
          </div>
        ))}
      {klar
        ? <button className="btn btn-primary btn-sm" style={{ marginTop: 4 }} onClick={onNy}>+ Book under-sag</button>
        : <div className="warn-box" style={{ fontSize: 12 }}>{MANGLER_SQL} for at bruge under-sager.</div>}
    </div>
  )
}

// Opretter under-sagen. Kopierer adresse, kunde, mægler, sagsnummer, type, BBR og km
// fra hovedsagen; dato/tid, pakke/tillæg, freelancer og noter vælges her.
export function UnderSagModal({ sag, freelancere, onClose, onOprettet, toast }) {
  const [form, setForm] = useState({ dato: '', tidspunkt: '09:00', tidspunkt_slut: '10:00', noter: '', pakke: '', tillaeg: [], freelancer_id: '', maks_billeder: '' })
  const [pakker, setPakker] = useState([])
  const [tillaeg, setTillaeg] = useState([])
  const [saving, setSaving] = useState(false)
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }))

  useEffect(() => {
    supabase.from('pakker').select('id, navn').eq('aktiv', true).order('pris').then(({ data }) => setPakker(data || []))
    supabase.from('tillaeg').select('id, navn').eq('aktiv', true).order('pris').then(({ data }) => setTillaeg(data || []))
  }, [])

  // En under-sag af en under-sag hænger på den oprindelige hovedsag, så der kun er ét niveau
  const hovedId = sag.parent_sag_id || sag.id

  async function gem() {
    if (!form.dato) { toast('Vælg en dato', 'error'); return }
    setSaving(true)
    const ny = {
      parent_sag_id: hovedId,
      adresse: sag.adresse,
      dato: form.dato,
      tidspunkt: form.tidspunkt || null,
      tidspunkt_slut: form.tidspunkt_slut || null,
      type: sag.type || 'ejendom',
      status: 'ny',
      kunde_id: sag.kunde_id || null,
      freelancer_id: form.freelancer_id || null,
      maks_billeder: form.maks_billeder ? parseInt(form.maks_billeder) : (sag.maks_billeder || 20),
      noter: form.noter.trim() || null,
      pakke: form.pakke || null,
      tillaeg: form.tillaeg,
      maegler_navn: sag.maegler_navn || null,
      maegler_email: sag.maegler_email || null,
      maegler_firma: sag.maegler_firma || null,
      maegler_sagsnummer: sag.maegler_sagsnummer || null,
      bbr_data: sag.bbr_data || null,
      km_distance: sag.km_distance ?? null,
    }
    const { data, error } = await supabase.from('sager').insert([ny]).select().single()
    setSaving(false)
    if (error) {
      toast(/parent_sag_id/.test(error.message) ? MANGLER_SQL : 'Fejl: ' + error.message, 'error')
      return
    }
    onOprettet(data)
  }

  const toggleTillaeg = navn => set('tillaeg', form.tillaeg.includes(navn) ? form.tillaeg.filter(t => t !== navn) : [...form.tillaeg, navn])

  return (
    <div className="modal-bg" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <div className="modal-title">Book under-sag<button className="modal-close" onClick={onClose}>✕</button></div>
        <div style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 14 }}>
          📍 {sag.adresse}<br />
          Kunde, mægler og sagsnummer kopieres fra hovedsagen.
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
          <div className="form-group"><label>Dato *</label><input type="date" autoFocus value={form.dato} onChange={e => set('dato', e.target.value)} /></div>
          <div className="form-group"><label>Fra</label><input type="time" value={form.tidspunkt} onChange={e => set('tidspunkt', e.target.value)} /></div>
          <div className="form-group"><label>Til</label><input type="time" value={form.tidspunkt_slut} onChange={e => set('tidspunkt_slut', e.target.value)} /></div>
        </div>
        <div className="form-group"><label>Hvad skal laves?</label>
          <textarea value={form.noter} onChange={e => set('noter', e.target.value)} placeholder="f.eks. Genbesøg: haven i sol, manglende værelse…"
            style={{ width: '100%', minHeight: 60, padding: 10, border: '1px solid var(--brd)', borderRadius: 8, fontSize: 13, fontFamily: 'inherit', resize: 'vertical' }} />
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <div className="form-group"><label>Pakke (valgfri)</label>
            <select value={form.pakke} onChange={e => set('pakke', e.target.value)}>
              <option value="">— Ingen —</option>
              {pakker.map(p => <option key={p.id} value={p.navn}>{p.navn}</option>)}
            </select>
          </div>
          <div className="form-group"><label>Freelancer</label>
            <select value={form.freelancer_id} onChange={e => set('freelancer_id', e.target.value)}>
              <option value="">— Mig selv —</option>
              {freelancere.map(f => <option key={f.id} value={f.id}>{f.navn}</option>)}
            </select>
          </div>
        </div>
        {tillaeg.length > 0 && (
          <div className="form-group"><label>Tillæg (valgfri)</label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {tillaeg.map(t => {
                const valgt = form.tillaeg.includes(t.navn)
                return (
                  <button key={t.id} type="button" onClick={() => toggleTillaeg(t.navn)} className={`btn btn-sm ${valgt ? 'btn-primary' : 'btn-outline'}`}>
                    {valgt ? '✓ ' : '+ '}{t.navn}
                  </button>
                )
              })}
            </div>
          </div>
        )}
        <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
          <button className="btn btn-green" onClick={gem} disabled={saving}>{saving ? 'Opretter…' : '✓ Opret under-sag'}</button>
          <button className="btn btn-outline" onClick={onClose}>Annuller</button>
        </div>
      </div>
    </div>
  )
}
