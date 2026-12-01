import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useToast, ToastContainer } from '../hooks/useToast'
import { hentPrisgrundlag, linjerForSag, sumLinjer } from '../lib/faktura'
import FakturerModal from '../components/FakturerModal'

export default function Fakturaer() {
  const [sager, setSager] = useState([])
  const [sagYdelser, setSagYdelser] = useState({}) // sag_id -> [ydelser]
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState('ikke-faktureret')
  const [søgning, setSøgning] = useState('')
  const [sortering, setSortering] = useState('dato_desc')
  const [valgtFirma, setValgtFirma] = useState(null)
  const [grundlag, setGrundlag] = useState({ pakker: [], tillaeg: [], kundePriser: [] })
  const [valgte, setValgte] = useState(() => new Set())
  const [visFakturer, setVisFakturer] = useState(false)
  const navigate = useNavigate()
  const { toasts, toast } = useToast()

  useEffect(() => { fetchSager() }, [filter])

  async function fetchSager() {
    setLoading(true)
    const basis = 'id, adresse, dato, status, maegler_navn, maegler_firma, maegler_email, kunde_id, faktureret, faktureret_dato, created_at, maegler_sagsnummer, pakke, tillaeg'
    const byg = (kolonner) => {
      let q = supabase.from('sager').select(kolonner).order('dato', { ascending: false })
      if (filter === 'faktureret') q = q.eq('faktureret', true)
      if (filter === 'ikke-faktureret') q = q.or('faktureret.is.null,faktureret.eq.false')
      return q
    }
    let { data, error } = await byg(`${basis}, faktura_linjer, billy_faktura_id, kunder(id, navn, email, billy_contact_id)`)
    // Kolonnerne fra supabase-fakturering.sql findes ikke endnu → hent uden dem
    if (error) ({ data, error } = await byg(`${basis}, kunder(id, navn, email)`))
    if (error) console.error(error)
    const sagerData = data || []
    setSager(sagerData)
    setValgte(v => new Set([...v].filter(id => sagerData.some(s => s.id === id && !s.faktureret))))
    hentPrisgrundlag(sagerData.map(s => s.kunde_id)).then(setGrundlag).catch(e => console.error('Priser:', e))

    // Hent ydelser for alle sager
    if (sagerData.length > 0) {
      const sagIds = sagerData.map(s => s.id)
      const { data: ydData } = await supabase
        .from('sag_ydelser')
        .select('*')
        .in('sag_id', sagIds)

      const map = {}
      if (ydData) {
        ydData.forEach(y => {
          if (!map[y.sag_id]) map[y.sag_id] = []
          map[y.sag_id].push(y)
        })
      }
      setSagYdelser(map)
    }

    setLoading(false)
  }

  async function toggleFaktureret(sag) {
    const nyVærdi = !sag.faktureret
    await supabase.from('sager').update({
      faktureret: nyVærdi,
      faktureret_dato: nyVærdi ? new Date().toISOString() : null
    }).eq('id', sag.id)
    setSager(s => s.map(x => x.id === sag.id ? { ...x, faktureret: nyVærdi, faktureret_dato: nyVærdi ? new Date().toISOString() : null } : x))
    if (nyVærdi) setValgte(v => { const n = new Set(v); n.delete(sag.id); return n })
    toast(nyVærdi ? '✓ Markeret som faktureret' : '✓ Fakturering fjernet')
  }

  function kopierAdresseliste() {
    const adresser = filtered.map(s => s.adresse).filter(Boolean).join('\n')
    navigator.clipboard.writeText(adresser).then(() => {
      toast(`✓ ${filtered.length} adresse${filtered.length !== 1 ? 'r' : ''} kopieret til udklipsholder`)
    }).catch(() => {
      toast('Kunne ikke kopiere – prøv manuelt', 'error')
    })
  }

  const getFirma = s => s.maegler_firma || s.kunder?.navn || null
  const getNavn = s => s.maegler_navn || s.kunder?.navn || null

  // Linjer fra prislisten / rettede priser. Ældre sager med sag_ydelser bruger dem, hvis intet andet findes.
  const getLinjer = sag => {
    const linjer = linjerForSag(sag, grundlag)
    if (linjer.length) return linjer
    return (sagYdelser[sag.id] || []).map(y => ({ tekst: y.navn, pris: (Number(y.pris) || 0) * (y.antal || 1) }))
  }
  const getSagTotal = sag => sumLinjer(getLinjer(sag))

  const valgteSager = sager.filter(s => valgte.has(s.id))
  const valgtKundeId = valgteSager[0]?.kunde_id || null
  function toggleValgt(s) {
    if (s.faktureret) return
    if (!s.kunde_id) { toast('Sagen har ingen kunde – vælg kunden på sagen først', 'error'); return }
    if (!valgte.has(s.id) && valgtKundeId && s.kunde_id !== valgtKundeId) { toast('Vælg kun sager for samme kunde – én faktura pr. kunde', 'error'); return }
    setValgte(v => { const n = new Set(v); n.has(s.id) ? n.delete(s.id) : n.add(s.id); return n })
  }

  const filtered = sager
    .filter(s => {
      const søg = søgning.toLowerCase()
      const firmaMatch = !valgtFirma || getFirma(s) === valgtFirma
      const søgMatch = !søgning || (s.adresse || '').toLowerCase().includes(søg) ||
        (s.maegler_navn || '').toLowerCase().includes(søg) ||
        (s.maegler_firma || '').toLowerCase().includes(søg)
      return firmaMatch && søgMatch
    })
    .sort((a, b) => {
      if (sortering === 'dato_desc') return new Date(b.dato) - new Date(a.dato)
      if (sortering === 'dato_asc') return new Date(a.dato) - new Date(b.dato)
      if (sortering === 'maegler') return (getNavn(a) || '').localeCompare(getNavn(b) || '')
      if (sortering === 'firma') return (getFirma(a) || '').localeCompare(getFirma(b) || '')
      return 0
    })

  const kanVaelges = filtered.filter(s => !s.faktureret && s.kunde_id)
  const alleValgt = kanVaelges.length > 0 && kanVaelges.every(s => valgte.has(s.id))
  function toggleAlle() {
    if (alleValgt) { setValgte(new Set()); return }
    const kunder = new Set(kanVaelges.map(s => s.kunde_id))
    if (kunder.size > 1) { toast('Listen har sager for flere kunder – vælg et firma ovenfor eller søg først', 'error'); return }
    setValgte(new Set(kanVaelges.map(s => s.id)))
  }

  const ikkeFaktureret = sager.filter(s => !s.faktureret).length
  const faktureret = sager.filter(s => s.faktureret).length

  // Gruppér uafakturerede sager per firma med beløb
  const grupperetMæglere = [...new Set(sager.filter(s => !s.faktureret && getFirma(s)).map(s => getFirma(s)))]

  const getFirmaTotal = firma => {
    return sager
      .filter(s => !s.faktureret && getFirma(s) === firma)
      .reduce((sum, s) => sum + getSagTotal(s), 0)
  }

  const getFirmaAntal = firma => sager.filter(s => !s.faktureret && getFirma(s) === firma).length

  // Total for valgt firma (eller alle)
  const visTotal = filtered.reduce((sum, s) => sum + getSagTotal(s), 0)

  return (
    <div>
      <ToastContainer toasts={toasts} />
      <div className="page-title">Fakturaer</div>
      {visFakturer && valgteSager.length > 0 && (
        <FakturerModal
          kunde={valgteSager[0].kunder || { id: valgtKundeId, navn: valgteSager[0].maegler_firma || 'Kunde' }}
          sager={valgteSager.map(s => ({ ...s, _linjer: getLinjer(s) }))}
          grundlag={grundlag}
          toast={toast}
          onClose={() => setVisFakturer(false)}
          onDone={besked => { setVisFakturer(false); if (besked) { setValgte(new Set()); toast(besked) } fetchSager() }}
        />
      )}

      {/* STATISTIK */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12, marginBottom: 16 }}>
        <div className="card" style={{ textAlign: 'center', padding: 16 }}>
          <div style={{ fontSize: 24, fontWeight: 700, color: '#e53e3e' }}>{ikkeFaktureret}</div>
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>Afventer fakturering</div>
        </div>
        <div className="card" style={{ textAlign: 'center', padding: 16 }}>
          <div style={{ fontSize: 24, fontWeight: 700, color: '#2e7d4f' }}>{faktureret}</div>
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>Faktureret</div>
        </div>
        <div className="card" style={{ textAlign: 'center', padding: 16 }}>
          <div style={{ fontSize: 24, fontWeight: 700, color: 'var(--pr)' }}>{sager.length}</div>
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>Sager i alt</div>
        </div>
      </div>

      {/* AFVENTER FAKTURERING PER MÆGLER – klikbar */}
      {filter === 'ikke-faktureret' && grupperetMæglere.length > 0 && (
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="section-hd">Afventer per mæglerfirma</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {grupperetMæglere.map(firma => {
              const antal = getFirmaAntal(firma)
              const total = getFirmaTotal(firma)
              const aktiv = valgtFirma === firma
              return (
                <div
                  key={firma}
                  onClick={() => setValgtFirma(aktiv ? null : firma)}
                  style={{
                    background: aktiv ? 'var(--pr)' : '#fff5f5',
                    border: `1px solid ${aktiv ? 'var(--pr)' : '#fed7d7'}`,
                    borderRadius: 8,
                    padding: '8px 14px',
                    fontSize: 13,
                    cursor: 'pointer',
                    color: aktiv ? '#fff' : 'inherit',
                    transition: 'all 0.15s'
                  }}
                >
                  <div><b>{firma}</b>: {antal} sag{antal !== 1 ? 'er' : ''}</div>
                  {total > 0 && (
                    <div style={{ fontSize: 12, marginTop: 2, opacity: aktiv ? 0.85 : 0.7 }}>
                      {total.toLocaleString('da-DK')} kr. ex moms
                    </div>
                  )}
                </div>
              )
            })}
            {valgtFirma && (
              <div
                onClick={() => setValgtFirma(null)}
                style={{ background: '#f7fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: '8px 14px', fontSize: 13, cursor: 'pointer', color: 'var(--muted)', display: 'flex', alignItems: 'center' }}
              >
                ✕ Vis alle
              </div>
            )}
          </div>

          {/* Total + adresseliste for valgt firma */}
          {valgtFirma && (
            <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--brd)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                <div style={{ fontSize: 13, color: 'var(--muted)' }}>{valgtFirma} — {filtered.length} sag{filtered.length !== 1 ? 'er' : ''} afventer</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <button
                    onClick={kopierAdresseliste}
                    className="btn btn-outline btn-sm"
                    style={{ fontSize: 12 }}
                  >
                    📋 Kopiér adresseliste
                  </button>
                  <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--pr)' }}>
                    {visTotal > 0 ? `${visTotal.toLocaleString('da-DK')} kr. ex moms` : 'Ingen priser tilknyttet'}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TOOLBAR */}
      <div className="toolbar" style={{ flexWrap: 'wrap', gap: 8 }}>
        <input value={søgning} onChange={e => setSøgning(e.target.value)} placeholder="🔍 Søg adresse, mægler, firma..." style={{ flex: 1, minWidth: 200 }} />
        <div style={{ display: 'flex', gap: 6 }}>
          {['ikke-faktureret', 'faktureret', 'alle'].map(f => (
            <button key={f} className={`btn btn-sm ${filter === f ? 'btn-primary' : 'btn-outline'}`} onClick={() => { setFilter(f); setValgtFirma(null) }}>
              {f === 'ikke-faktureret' ? '⏳ Afventer' : f === 'faktureret' ? '✅ Faktureret' : 'Alle'}
            </button>
          ))}
        </div>
        <select value={sortering} onChange={e => setSortering(e.target.value)}
          style={{ padding: '6px 10px', borderRadius: 8, border: '1px solid var(--brd)', fontSize: 13, fontFamily: 'inherit' }}>
          <option value="dato_desc">Nyeste først</option>
          <option value="dato_asc">Ældste først</option>
          <option value="maegler">Mægler A-Z</option>
          <option value="firma">Firma A-Z</option>
        </select>
      </div>

      {/* VALGTE SAGER → FAKTURA */}
      {valgte.size > 0 && (
        <div className="card" style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 12, background: '#eef2f6', position: 'sticky', top: 64, zIndex: 5 }}>
          <div style={{ flex: 1, fontSize: 13 }}>
            <b>{valgte.size} sag{valgte.size !== 1 ? 'er' : ''} valgt</b> · {valgteSager[0]?.kunder?.navn || 'Kunde'} · {valgteSager.reduce((s, x) => s + getSagTotal(x), 0).toLocaleString('da-DK')} kr. ex moms
          </div>
          <button className="btn btn-outline btn-sm" onClick={() => setValgte(new Set())}>Ryd</button>
          <button className="btn btn-primary btn-sm" onClick={() => setVisFakturer(true)}>🧾 Fakturér valgte</button>
        </div>
      )}

      {/* LISTE */}
      <div className="card">
        {loading ? (
          <div style={{ padding: 32, textAlign: 'center', color: 'var(--muted)' }}>Indlæser...</div>
        ) : filtered.length === 0 ? (
          <div className="empty-state"><div className="empty-icon">🧾</div>Ingen sager fundet</div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table>
              <thead>
                <tr>
                  <th style={{ width: 28 }}>
                    {kanVaelges.length > 0 && <input type="checkbox" checked={alleValgt} onChange={toggleAlle} title="Vælg alle (samme kunde)" style={{ width: 16, height: 16, accentColor: 'var(--pr)' }} />}
                  </th>
                  <th>Dato</th>
                  <th>Adresse</th>
                  <th>Sagsnr.</th>
                  <th>Mægler</th>
                  <th>Firma</th>
                  <th>Beløb</th>
                  <th>Status</th>
                  <th>Faktura</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {filtered.map(s => {
                  const total = getSagTotal(s)
                  const linjer = getLinjer(s)
                  return (
                    <tr key={s.id} style={valgte.has(s.id) ? { background: '#eef2f6' } : undefined}>
                      <td>
                        {!s.faktureret && (
                          <input type="checkbox" checked={valgte.has(s.id)} onChange={() => toggleValgt(s)}
                            title={s.kunde_id ? 'Vælg til faktura' : 'Sagen har ingen kunde'}
                            style={{ width: 16, height: 16, accentColor: 'var(--pr)', opacity: s.kunde_id ? 1 : .35 }} />
                        )}
                      </td>
                      <td style={{ whiteSpace: 'nowrap', fontSize: 12 }}>
                        {s.dato ? new Date(s.dato + 'T12:00:00').toLocaleDateString('da-DK') : '—'}
                      </td>
                      <td onClick={() => navigate(`/sager/${s.id}`)} style={{ cursor: 'pointer', color: 'var(--pr)', fontWeight: 500 }}>
                        {s.adresse || '—'}
                      </td>
                      <td style={{ fontSize: 12, color: 'var(--muted)' }}>
                        {s.maegler_sagsnummer || '—'}
                      </td>
                      <td>{s.maegler_navn || s.kunder?.navn || '—'}</td>
                      <td>{s.maegler_firma || '—'}</td>
                      <td>
                        {total > 0 ? (
                          <div>
                            <div style={{ fontWeight: 600, fontSize: 13 }}>{total.toLocaleString('da-DK')} kr.</div>
                            {linjer.length > 0 && (
                              <div style={{ fontSize: 11, color: 'var(--muted)' }}>{linjer.map(l => l.tekst).join(', ')}{Array.isArray(s.faktura_linjer) && s.faktura_linjer.length ? ' · rettet' : ''}</div>
                            )}
                          </div>
                        ) : (
                          <span style={{ fontSize: 12, color: 'var(--muted)' }}>—</span>
                        )}
                      </td>
                      <td>
                        <span className={`badge badge-${s.status === 'leveret' ? 'leveret' : s.status === 'aktiv' ? 'active' : 'done'}`}>
                          {({ ny: 'Ny', aktiv: 'Aktiv', afventer: 'Afventer', afsluttet: 'Afsluttet', leveret: 'Leveret' }[s.status] || s.status)}
                        </span>
                      </td>
                      <td>
                        {s.faktureret ? (
                          <div style={{ fontSize: 12, color: '#2e7d4f', fontWeight: 600 }}>
                            ✅ {s.faktureret_dato ? new Date(s.faktureret_dato).toLocaleDateString('da-DK') : ''}
                            {s.billy_faktura_id && <div style={{ fontSize: 10, fontWeight: 500, color: 'var(--muted)' }}>Billy-kladde</div>}
                          </div>
                        ) : (
                          <div style={{ fontSize: 12, color: '#e53e3e' }}>⏳ Afventer</div>
                        )}
                      </td>
                      <td>
                        <button
                          className="btn btn-sm"
                          style={{ background: s.faktureret ? '#f0fdf4' : 'var(--pr)', color: s.faktureret ? '#2e7d4f' : '#fff', border: s.faktureret ? '1px solid #86efac' : 'none', fontSize: 11, whiteSpace: 'nowrap' }}
                          onClick={() => toggleFaktureret(s)}>
                          {s.faktureret ? '↩ Fortryd' : '🧾 Fakturer'}
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
