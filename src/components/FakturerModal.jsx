import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { standardLinjer, sumLinjer, kr, billyBeskrivelse, opretBillyFaktura } from '../lib/faktura'

const ens = (a, b) => JSON.stringify(a.map(l => [l.tekst, Number(l.pris)])) === JSON.stringify(b.map(l => [l.tekst, Number(l.pris)]))

// Viser de valgte sager med linjer og priser, som kan rettes, og laver én fakturakladde i Billy.
// props: kunde ({id, navn, email, billy_contact_id}), sager (med startlinjer i s._linjer), grundlag, onClose, onDone(besked)
export default function FakturerModal({ kunde, sager, grundlag, onClose, onDone, toast }) {
  const [raekker, setRaekker] = useState(() => sager.map(s => ({ sag: s, linjer: s._linjer.map(l => ({ tekst: l.tekst, pris: String(l.pris ?? '') })) })))
  const [busy, setBusy] = useState(null) // 'gem' | 'billy'

  const tal = v => Number(String(v).trim().replace(',', '.'))
  const linjerTal = linjer => linjer.filter(l => l.tekst.trim()).map(l => ({ tekst: l.tekst.trim(), pris: tal(l.pris) }))

  function saetLinje(i, j, felt, v) {
    setRaekker(r => r.map((x, ix) => ix !== i ? x : { ...x, linjer: x.linjer.map((l, jx) => jx !== j ? l : { ...l, [felt]: v }) }))
  }
  const tilfoej = i => setRaekker(r => r.map((x, ix) => ix !== i ? x : { ...x, linjer: [...x.linjer, { tekst: '', pris: '' }] }))
  const fjern = (i, j) => setRaekker(r => r.map((x, ix) => ix !== i ? x : { ...x, linjer: x.linjer.filter((_, jx) => jx !== j) }))
  const nulstil = i => setRaekker(r => r.map((x, ix) => ix !== i ? x : { ...x, linjer: standardLinjer(x.sag, grundlag).map(l => ({ tekst: l.tekst, pris: String(l.pris) })) }))

  const ugyldig = raekker.some(x => x.linjer.some(l => l.tekst.trim() && !Number.isFinite(tal(l.pris))))
  const tomme = raekker.filter(x => linjerTal(x.linjer).length === 0)
  const nulSager = raekker.filter(x => linjerTal(x.linjer).length > 0 && sumLinjer(linjerTal(x.linjer)) === 0)
  const total = raekker.reduce((s, x) => s + sumLinjer(linjerTal(x.linjer)), 0)

  // Gemmer rettede priser på sagerne (null = følg prislisten)
  async function gemLinjer(ekstra = {}) {
    for (const x of raekker) {
      const linjer = linjerTal(x.linjer)
      const faktura_linjer = ens(linjer, standardLinjer(x.sag, grundlag)) ? null : linjer
      let { error } = await supabase.from('sager').update({ faktura_linjer, ...ekstra }).eq('id', x.sag.id)
      if (error && Object.keys(ekstra).length) {
        // Kolonnerne fra supabase-fakturering.sql mangler → markér i det mindste som faktureret
        ;({ error } = await supabase.from('sager').update({ faktureret: ekstra.faktureret, faktureret_dato: ekstra.faktureret_dato }).eq('id', x.sag.id))
      }
      if (error) throw new Error(error.message)
    }
  }

  async function gem() {
    setBusy('gem')
    try { await gemLinjer(); toast('✓ Priser gemt på sagerne'); onDone(null) }
    catch (e) { toast('Kunne ikke gemme: ' + e.message, 'error') }
    setBusy(null)
  }

  async function opret() {
    if (ugyldig) { toast('Ret de ugyldige priser først', 'error'); return }
    if (tomme.length) { toast(`${tomme[0].sag.adresse || 'En sag'} har ingen linjer`, 'error'); return }
    setBusy('billy')
    try {
      const linjer = raekker.map(x => {
        const l = linjerTal(x.linjer)
        return { beskrivelse: billyBeskrivelse(x.sag, l), pris: sumLinjer(l) }
      })
      const svar = await opretBillyFaktura({ kunde, linjer })
      if (svar.contactId && svar.contactId !== kunde.billy_contact_id) {
        await supabase.from('kunder').update({ billy_contact_id: svar.contactId }).eq('id', kunde.id)
      }
      await gemLinjer({ faktureret: true, faktureret_dato: new Date().toISOString(), billy_faktura_id: svar.fakturaId })
      onDone(`✓ Fakturakladde${svar.fakturaNr ? ` nr. ${svar.fakturaNr}` : ''} oprettet i Billy med ${raekker.length} sag${raekker.length !== 1 ? 'er' : ''}`)
    } catch (e) {
      toast(e.message, 'error')
      setBusy(null)
    }
  }

  const inp = { padding: '5px 8px', fontSize: 13 }

  return (
    <div className="modal-bg" onClick={e => e.target === e.currentTarget && !busy && onClose()}>
      <div className="modal" style={{ maxWidth: 680, width: '100%' }}>
        <div className="modal-title">Fakturér {raekker.length} sag{raekker.length !== 1 ? 'er' : ''} – {kunde.navn}<button className="modal-close" onClick={onClose} disabled={!!busy}>✕</button></div>
        <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 12 }}>
          Priserne kommer fra kundens prisliste og kan rettes her. Der laves én fakturakladde i Billy med en linje pr. sag (priser ekskl. moms). Kladden godkendes og sendes i Billy.
        </div>

        <div style={{ maxHeight: '55vh', overflowY: 'auto', margin: '0 -4px', padding: '0 4px' }}>
          {raekker.map((x, i) => {
            const sum = sumLinjer(linjerTal(x.linjer))
            return (
              <div key={x.sag.id} style={{ border: '.5px solid var(--brd)', borderRadius: 10, padding: 12, marginBottom: 10 }}>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 8 }}>
                  <div style={{ flex: 1, fontWeight: 600, fontSize: 14 }}>
                    {x.sag.adresse || '—'}
                    <span style={{ fontWeight: 400, fontSize: 12, color: 'var(--muted)' }}>
                      {x.sag.dato ? ` · ${new Date(x.sag.dato + 'T12:00:00').toLocaleDateString('da-DK')}` : ''}
                      {x.sag.maegler_sagsnummer ? ` · ${x.sag.maegler_sagsnummer}` : ''}
                    </span>
                  </div>
                  <div style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>{kr(sum)}</div>
                </div>
                {x.linjer.map((l, j) => (
                  <div key={j} style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
                    <input value={l.tekst} onChange={e => saetLinje(i, j, 'tekst', e.target.value)} placeholder="Ydelse" style={{ ...inp, flex: 1, minWidth: 0 }} />
                    <input value={l.pris} inputMode="decimal" onChange={e => saetLinje(i, j, 'pris', e.target.value)} placeholder="0"
                      style={{ ...inp, width: 100, textAlign: 'right', borderColor: l.tekst.trim() && !Number.isFinite(tal(l.pris)) ? '#e53e3e' : undefined }} />
                    <button className="btn btn-outline btn-sm" onClick={() => fjern(i, j)} title="Fjern linje">✕</button>
                  </div>
                ))}
                {x.linjer.length === 0 && <div style={{ fontSize: 12, color: '#e53e3e', marginBottom: 6 }}>Sagen har ingen pakke eller tillæg – tilføj en linje.</div>}
                <div style={{ display: 'flex', gap: 6 }}>
                  <button className="btn btn-outline btn-sm" style={{ fontSize: 11 }} onClick={() => tilfoej(i)}>+ Linje</button>
                  <button className="btn btn-outline btn-sm" style={{ fontSize: 11 }} onClick={() => nulstil(i)} title="Brug kundens prisliste igen">↺ Prisliste</button>
                </div>
              </div>
            )
          })}
        </div>

        {nulSager.length > 0 && (
          <div style={{ fontSize: 12, color: '#b45309', marginTop: 4 }}>⚠ {nulSager.length} sag{nulSager.length !== 1 ? 'er' : ''} står til 0 kr. – mangler der en pris?</div>
        )}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
          <div style={{ flex: 1, fontSize: 16, fontWeight: 700, color: 'var(--pr)' }}>I alt {kr(total)} <span style={{ fontSize: 12, fontWeight: 400, color: 'var(--muted)' }}>ekskl. moms</span></div>
          <button className="btn btn-outline btn-sm" onClick={gem} disabled={!!busy || ugyldig}>{busy === 'gem' ? 'Gemmer...' : 'Gem priser'}</button>
          <button className="btn btn-green btn-sm" onClick={opret} disabled={!!busy}>{busy === 'billy' ? 'Opretter i Billy...' : '🧾 Opret fakturakladde i Billy'}</button>
        </div>
      </div>
    </div>
  )
}
