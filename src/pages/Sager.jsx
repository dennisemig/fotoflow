import { useState, useEffect } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useToast, ToastContainer } from '../hooks/useToast'
import { beregnKm } from '../lib/km'
import SagDetalje from './SagDetalje'
import { selgerFelter, venterPaaSelger, skalKontaktes, selgerLabel } from '../lib/selger'

// Statusser som sager kan have (samme som i SagDetalje). Sager uden status vises som "Ny".
const STATUSSER = [
  { key: 'ny', label: 'Nye' },
  { key: 'aktiv', label: 'Aktive' },
  { key: 'afventer', label: 'Afventer' },
  { key: 'leveret', label: 'Leveret' },
  { key: 'afsluttet', label: 'Afsluttet' },
]
const statusAf = s => s.status || 'ny'
// Tillæg gemmes som navne på sagen. Matcher fx "Nøgleafhentning", "Afhentning af nøgle", "Noegle"
const harNoegleTillaeg = s => (s.tillaeg || []).some(t => /n(ø|o|oe)gle/i.test(t || ''))
// Mærkat i dato-feltet for sager uden dato, hvor VANIA skal kontakte sælger
function SelgerMaerkat({ sag }) {
  const kontakt = skalKontaktes(sag)
  return (
    <span title={[sag.selger_navn, sag.selger_telefon].filter(Boolean).join(' · ') || undefined}
      style={{ display: 'inline-block', background: kontakt ? '#fdf3e1' : '#eef2f6', color: kontakt ? '#8a5a12' : 'var(--muted)', border: `1px solid ${kontakt ? '#e5a243' : 'var(--brd)'}`, borderRadius: 20, padding: '1px 9px', fontSize: 11, fontWeight: 600, whiteSpace: 'nowrap' }}>
      📞 {selgerLabel(sag)}
    </span>
  )
}
// Under denne bredde er der ikke plads til delt visning, så "Se sag" åbner sagen på egen side
const DELT_VISNING_MIN_BREDDE = 1100

const TYPES = ['ejendom', 'portræt', 'bryllup', 'event', 'mode', 'produkt']
const BBR_TOKEN = 'CPbVQka4R26OfpgOBMBi3sb6DnN63UVWn3kieXz844B6WJ0lxXqR8UPbOrM0eFHJ7vFmav9bw7w5pLM5Pcnk9Ws9Xyusxb7Ze'

export default function Sager() {
  const [sager, setSager] = useState([])
  const [search, setSearch] = useState('')
  const [datoFilter, setDatoFilter] = useState('')
  const [maanedFilter, setMaanedFilter] = useState('')
  const [loading, setLoading] = useState(true)
  const [showModal, setShowModal] = useState(false)
  const [params, setParams] = useSearchParams()
  const statusFilter = params.get('status') || ''
  const valgtId = params.get('sag') || ''
  const kontaktFilter = params.get('kontakt') === '1'
  const navigate = useNavigate()
  const { toasts, toast } = useToast()

  useEffect(() => { fetchSager() }, [])

  // Filter og åben sag ligger i URL'en (?status=leveret&sag=...), så de overlever genindlæsning og tilbage-knap
  function sætParam(navn, værdi) {
    setParams(p => {
      const ny = new URLSearchParams(p)
      if (værdi) ny.set(navn, værdi); else ny.delete(navn)
      return ny
    })
  }

  function åbnSag(id) {
    if (window.innerWidth < DELT_VISNING_MIN_BREDDE) { navigate(`/sager/${id}`); return }
    sætParam('sag', id)
  }

  async function fetchSager({ stille = false } = {}) {
    if (!stille) setLoading(true)
    const kolonner = 'id, adresse, dato, status, type, kunde_id, freelancer_id, created_at, maegler_navn, maegler_email, maegler_firma, maegler_sagsnummer, noter, tillaeg'
    let { data: sagerData, error } = await supabase
      .from('sager')
      .select(`${kolonner}, parent_sag_id, ${selgerFelter}`)
      .order('dato', { ascending: false })
    // Sælger-/under-sag-kolonnerne findes ikke før SQL'en er kørt → hent uden dem
    if (error) ({ data: sagerData, error } = await supabase.from('sager').select(`${kolonner}, ${selgerFelter}`).order('dato', { ascending: false }))
    if (error) ({ data: sagerData, error } = await supabase.from('sager').select(kolonner).order('dato', { ascending: false }))

    if (error) { console.error('Sager fejl:', error); setLoading(false); return }
    if (!sagerData || sagerData.length === 0) { setSager([]); setLoading(false); return }

    const kundeIds = [...new Set(sagerData.filter(s => s.kunde_id).map(s => s.kunde_id))]
    let kundeMap = {}
    if (kundeIds.length > 0) {
      const { data: kunderData } = await supabase.from('kunder').select('id, navn').in('id', kundeIds)
      if (kunderData) kunderData.forEach(k => { kundeMap[k.id] = k })
    }

    const flIds = [...new Set(sagerData.filter(s => s.freelancer_id).map(s => s.freelancer_id))]
    let flMap = {}
    if (flIds.length > 0) {
      const { data: flData } = await supabase.from('freelancere').select('id, navn').in('id', flIds)
      if (flData) flData.forEach(f => { flMap[f.id] = f })
    }

    setSager(sagerData.map(s => ({ ...s, kunde: kundeMap[s.kunde_id] || null, freelancer: flMap[s.freelancer_id] || null })))
    setLoading(false)
  }

  const filtered = sager.filter(s => {
    const søgMatch = !search ||
      (s.kunde?.navn || '').toLowerCase().includes(search.toLowerCase()) ||
      (s.maegler_navn || '').toLowerCase().includes(search.toLowerCase()) ||
      (s.adresse || '').toLowerCase().includes(search.toLowerCase()) ||
      (s.noter || '').toLowerCase().includes(search.toLowerCase())
    const datoMatch = !datoFilter || s.dato === datoFilter
    const maanedMatch = !maanedFilter || (s.dato && s.dato.startsWith(maanedFilter))
    return søgMatch && datoMatch && maanedMatch
  })
  const antalPrStatus = filtered.reduce((acc, s) => { acc[statusAf(s)] = (acc[statusAf(s)] || 0) + 1; return acc }, {})
  const antalKontakt = filtered.filter(skalKontaktes).length
  const vist = filtered
    .filter(s => !statusFilter || statusAf(s) === statusFilter)
    .filter(s => !kontaktFilter || skalKontaktes(s))
  const delt = !!valgtId

  const badgeClass = s => ({ aktiv: 'active', afventer: 'pending', leveret: 'leveret', ny: 'new', afsluttet: 'done' }[s] || 'new')
  const statusLabel = s => ({ ny: 'Ny', aktiv: 'Aktiv', afventer: 'Afventer', afsluttet: 'Afsluttet', leveret: 'Leveret' }[s] || 'Ny')

  return (
    <div>
      <ToastContainer toasts={toasts} />
      <div className="page-title">Sager</div>
      <div className="toolbar">
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="🔍  Søg på kunde, mægler, adresse eller noter..." />
        <input
          type="month"
          value={maanedFilter}
          onChange={e => { setMaanedFilter(e.target.value); setDatoFilter('') }}
          style={{ padding: '6px 10px', borderRadius: 8, border: '1px solid var(--brd)', fontSize: 13, fontFamily: 'inherit' }}
          title="Filtrer på måned"
        />
        <input
          type="date"
          value={datoFilter}
          onChange={e => { setDatoFilter(e.target.value); setMaanedFilter('') }}
          style={{ padding: '6px 10px', borderRadius: 8, border: '1px solid var(--brd)', fontSize: 13, fontFamily: 'inherit' }}
          title="Filtrer på specifik dag"
        />
        {(datoFilter || maanedFilter) && (
          <button className="btn btn-outline btn-sm" onClick={() => { setDatoFilter(''); setMaanedFilter('') }}>✕ Ryd filter</button>
        )}
        <button className="btn btn-primary btn-sm" onClick={() => setShowModal(true)}>+ Opret sag</button>
      </div>
      <div className="chip-raekke" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 16 }}>
        {[{ key: '', label: 'Alle' }, ...STATUSSER].map(st => {
          const antal = st.key ? (antalPrStatus[st.key] || 0) : filtered.length
          const aktiv = statusFilter === st.key
          return (
            <button key={st.key || 'alle'} className={`btn btn-sm ${aktiv ? 'btn-primary' : 'btn-outline'}`} onClick={() => sætParam('status', st.key)}>
              {st.label} <span style={{ opacity: .7, marginLeft: 2 }}>({antal})</span>
            </button>
          )
        })}
        {(antalKontakt > 0 || kontaktFilter) && (
          <button className={`btn btn-sm ${kontaktFilter ? 'btn-primary' : 'btn-outline'}`} onClick={() => sætParam('kontakt', kontaktFilter ? '' : '1')}
            title="Sager uden dato hvor VANIA skal kontakte sælger">
            📞 Kontakt sælger <span style={{ opacity: .7, marginLeft: 2 }}>({antalKontakt})</span>
          </button>
        )}
      </div>
      <div style={delt ? { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 16, alignItems: 'start' } : undefined}>
      <div className="card">
        {loading ? (
          <div style={{ padding: 32, textAlign: 'center', color: 'var(--muted)' }}>Indlæser sager...</div>
        ) : vist.length === 0 ? (
          <div className="empty-state"><div className="empty-icon">📋</div>Ingen sager fundet</div>
        ) : (
          <>
          {/* Mobil: kort i stedet for tabel */}
          <div className="kun-mobil">
            {vist.map(s => (
              <div key={s.id} className="sag-kort" onClick={() => åbnSag(s.id)}>
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                  <div style={{ flex: 1, minWidth: 0, fontWeight: 600, fontSize: 15 }}>
                    {s.adresse || '—'}
                    {harNoegleTillaeg(s) && <span title="Nøgleafhentning" style={{ marginLeft: 6 }}>🔑</span>}
                    {s.parent_sag_id && <span title="Under-sag (genbesøg på en eksisterende sag)" style={{ marginLeft: 6, fontSize: 11, color: 'var(--muted)', border: '.5px solid var(--brd)', borderRadius: 10, padding: '1px 6px', fontWeight: 400 }}>↳ under-sag</span>}
                  </div>
                  <span className={`badge badge-${badgeClass(s.status)}`} style={{ flexShrink: 0 }}>{statusLabel(s.status)}</span>
                </div>
                <div style={{ fontSize: 13, color: 'var(--muted)', marginTop: 3 }}>
                  {s.dato ? new Date(s.dato + 'T12:00:00').toLocaleDateString('da-DK', { weekday: 'short', day: 'numeric', month: 'short' }) : venterPaaSelger(s) ? <SelgerMaerkat sag={s} /> : 'Ingen dato'}
                  {' · '}{s.kunde?.navn || s.maegler_navn || '—'}
                  {s.freelancer?.navn && <> · 📷 {s.freelancer.navn}</>}
                </div>
                {s.noter && (
                  <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 3, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>📝 {s.noter}</div>
                )}
              </div>
            ))}
          </div>
          <div className="kun-computer" style={delt ? { overflow: 'auto', maxHeight: 'calc(100vh - 120px)' } : { overflowX: 'auto' }}>
            <table>
              <thead>
                {delt
                  ? <tr><th>Kunde / Mægler</th><th>Adresse</th><th>Dato</th><th>Status</th></tr>
                  : <tr><th>Kunde / Mægler</th><th>Adresse</th><th>Sagsnr.</th><th>Dato</th><th>Type</th><th>Freelancer</th><th>Status</th><th></th></tr>}
              </thead>
              <tbody>
                {vist.map(s => (
                  <tr key={s.id} onClick={() => åbnSag(s.id)}
                    style={s.id === valgtId ? { background: '#eef2f6', boxShadow: 'inset 3px 0 0 var(--pr)' } : undefined}>
                    <td>
                      {s.kunde?.navn
                        ? <b>{s.kunde.navn}</b>
                        : s.maegler_navn
                          ? <span><b>{s.maegler_navn}</b><br /><span style={{ fontSize: 11, color: 'var(--muted)' }}>{s.maegler_firma || 'Mægler'}</span></span>
                          : <span style={{ color: 'var(--muted)' }}>—</span>
                      }
                    </td>
                    <td>
                      {s.adresse || '—'}
                      {harNoegleTillaeg(s) && <span title="Nøgleafhentning" style={{ marginLeft: 6 }}>🔑</span>}
                    {s.parent_sag_id && <span title="Under-sag (genbesøg på en eksisterende sag)" style={{ marginLeft: 6, fontSize: 11, color: 'var(--muted)', border: '.5px solid var(--brd)', borderRadius: 10, padding: '1px 6px', fontWeight: 400 }}>↳ under-sag</span>}
                      {s.noter && (
                        <div title={s.noter} style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2, maxWidth: 320, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>📝 {s.noter}</div>
                      )}
                    </td>
                    {!delt && <td style={{ fontSize: 12, color: 'var(--muted)' }}>{s.maegler_sagsnummer || '—'}</td>}
                    <td style={{ whiteSpace: 'nowrap' }}>{s.dato ? new Date(s.dato + 'T12:00:00').toLocaleDateString('da-DK') : venterPaaSelger(s) ? <SelgerMaerkat sag={s} /> : '—'}</td>
                    {!delt && <td style={{ textTransform: 'capitalize' }}>{s.type || '—'}</td>}
                    {!delt && <td>{s.freelancer?.navn || <span style={{ color: 'var(--muted)', fontSize: 12 }}>Ingen</span>}</td>}
                    <td><span className={`badge badge-${badgeClass(s.status)}`}>{statusLabel(s.status)}</span></td>
                    {!delt && <td onClick={e => e.stopPropagation()}><button className="btn btn-outline btn-sm" onClick={() => åbnSag(s.id)}>Se sag</button></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
      </div>
      {delt && (
        <div style={{ position: 'sticky', top: 70, maxHeight: 'calc(100vh - 86px)', overflowY: 'auto', background: 'var(--bg)', border: '.5px solid var(--brd)', borderRadius: 12, padding: 16 }}>
          <SagDetalje key={valgtId} sagId={valgtId} embedded onClose={() => sætParam('sag', '')} onChanged={() => fetchSager({ stille: true })} onOpenSag={id => sætParam('sag', id)} />
        </div>
      )}
      </div>
      {showModal && <OpretSagModal onClose={() => setShowModal(false)} onSaved={() => { setShowModal(false); fetchSager(); toast('✓ Sag oprettet!') }} toast={toast} />}
    </div>
  )
}

function OpretSagModal({ onClose, onSaved, toast }) {
  const [form, setForm] = useState({ adresse: '', dato: '', tidspunkt: '09:00', tidspunkt_slut: '11:00', type: 'ejendom', freelancer_id: '', kunde_id: '', maks_billeder: 20, noter: '', maegler_sagsnummer: '' })
  const [kunder, setKunder] = useState([])
  const [freelancere, setFreelancere] = useState([])
  const [bbr, setBbr] = useState(null)
  const [bbrLoading, setBbrLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [kmInfo, setKmInfo] = useState(null)
  const [startadresse, setStartadresse] = useState('')
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }))

  useEffect(() => {
    supabase.from('kunder').select('id, navn').order('navn').then(({ data }) => setKunder(data || []))
    supabase.from('freelancere').select('id, navn').eq('aktiv', true).then(({ data }) => setFreelancere(data || []))
    supabase.auth.getUser().then(async ({ data: { user } }) => {
      if (user) {
        const { data } = await supabase.from('profiles').select('startadresse').eq('id', user.id).single()
        if (data?.startadresse) setStartadresse(data.startadresse)
      }
    })
  }, [])

  async function lookupBBRogKm(adresse) {
    if (adresse.length < 6) return
    setBbrLoading(true)
    try {
      const r1 = await fetch(`https://api.dataforsyningen.dk/adresser?q=${encodeURIComponent(adresse)}&per_side=1&struktur=mini`)
      const d1 = await r1.json()
      if (d1 && d1.length > 0) {
        const adresseId = d1[0].id
        const adgAdrId = d1[0].adgangsadresseid
        const r2 = await fetch(`https://services.datafordeler.dk/BBR/BBRPublic/1/rest/enhed?AdresseIdentificerer=${adresseId}&MedDybde=true&token=${BBR_TOKEN}`)
        const d2 = await r2.json()
        let boligareal = null
        if (d2 && d2.length > 0) boligareal = d2[0].enh020EnhedensAreal || d2[0].enh021ArealTilBeboelse || null
        const r3 = await fetch(`https://services.datafordeler.dk/BBR/BBRPublic/1/rest/bygning?AdresseIdentificerer=${adgAdrId}&MedDybde=true&token=${BBR_TOKEN}`)
        const d3 = await r3.json()
        let grundareal = null, etager = null
        if (d3 && d3.length > 0) { grundareal = d3[0].byg041BebyggetAreal || null; etager = d3[0].byg054AntalEtager || null }
        setBbr({ adresseId, adgAdrId, boligareal, grundareal, etager })
      }
    } catch (e) { console.error('BBR fejl:', e) }
    // Km uafhængigt af BBR-opslaget, så det virker selvom adresseopslaget ovenfor fejler
    if (startadresse) {
      const km = await beregnKm(startadresse, adresse)
      if (km) setKmInfo({ km, tur_retur: Math.round(km * 2 * 10) / 10 })
    }
    setBbrLoading(false)
  }

  async function handleSave() {
    if (!form.adresse || !form.dato) { toast('Udfyld adresse og dato', 'error'); return }
    setSaving(true)
    let km = kmInfo?.km || null
    if (!km && startadresse && form.adresse) {
      km = await beregnKm(startadresse, form.adresse)
    }
    const { error } = await supabase.from('sager').insert([{
      adresse: form.adresse,
      dato: form.dato,
      tidspunkt: form.tidspunkt || null,
      tidspunkt_slut: form.tidspunkt_slut || null,
      type: form.type,
      freelancer_id: form.freelancer_id || null,
      kunde_id: form.kunde_id || null,
      maks_billeder: form.maks_billeder,
      noter: form.noter || null,
      status: 'ny',
      bbr_data: bbr || null,
      km_distance: km,
      maegler_sagsnummer: form.maegler_sagsnummer || null,
    }])
    if (error) { toast('Fejl: ' + error.message, 'error'); setSaving(false); return }
    setSaving(false); onSaved()
  }

  return (
    <div className="modal-bg" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <div className="modal-title">Opret ny sag<button className="modal-close" onClick={onClose}>✕</button></div>
        <div className="form-group">
          <label>Adresse *</label>
          <input value={form.adresse} onChange={e => set('adresse', e.target.value)}
            onBlur={e => lookupBBRogKm(e.target.value)}
            placeholder="f.eks. Lyngvigvej 12, 2750 Ballerup" autoFocus />
          {bbrLoading && <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 4 }}>⏳ Henter data...</div>}
          {bbr && !bbrLoading && (
            <div style={{ fontSize: 12, color: 'var(--grn)', marginTop: 4 }}>
              ✓ Adresse fundet{bbr.boligareal ? ` · ${bbr.boligareal} m²` : ''}
              {kmInfo && <span> · <b>{kmInfo.km} km</b> fra din adresse ({kmInfo.tur_retur} km tur/retur)</span>}
            </div>
          )}
          {!startadresse && (
            <div style={{ fontSize: 11, color: 'var(--gold)', marginTop: 4 }}>⚠ Sæt din startadresse under Indstillinger for automatisk km-beregning</div>
          )}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <div className="form-group"><label>Kunde (valgfrit)</label>
            <select value={form.kunde_id} onChange={e => set('kunde_id', e.target.value)}>
              <option value="">— Vælg kunde —</option>
              {kunder.map(k => <option key={k.id} value={k.id}>{k.navn}</option>)}
            </select>
          </div>
          <div className="form-group"><label>Mindworking sagsnummer</label>
            <input value={form.maegler_sagsnummer} onChange={e => set('maegler_sagsnummer', e.target.value)} placeholder="f.eks. N2601420000799" />
          </div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <div className="form-group"><label>Dato *</label><input type="date" value={form.dato} onChange={e => set('dato', e.target.value)} /></div>
          <div></div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <div className="form-group"><label>Fra</label><input type="time" value={form.tidspunkt} onChange={e => {
            const fra = e.target.value
            set('tidspunkt', fra)
            if (fra) {
              const [h, m] = fra.split(':').map(Number)
              const total = h * 60 + m + 90
              const tilH = String(Math.floor(total / 60) % 24).padStart(2, '0')
              const tilM = String(total % 60).padStart(2, '0')
              set('tidspunkt_slut', `${tilH}:${tilM}`)
            }
          }} /></div>
          <div className="form-group"><label>Til</label><input type="time" value={form.tidspunkt_slut} onChange={e => set('tidspunkt_slut', e.target.value)} /></div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <div className="form-group"><label>Type</label>
            <select value={form.type} onChange={e => set('type', e.target.value)}>
              {TYPES.map(t => <option key={t} value={t}>{t.charAt(0).toUpperCase() + t.slice(1)}</option>)}
            </select>
          </div>
          <div className="form-group"><label>Maks billeder</label><input type="number" value={form.maks_billeder} onChange={e => set('maks_billeder', parseInt(e.target.value))} /></div>
        </div>
        <div className="form-group"><label>Freelancer (valgfrit)</label>
          <select value={form.freelancer_id} onChange={e => set('freelancer_id', e.target.value)}>
            <option value="">— Ingen freelancer —</option>
            {freelancere.map(f => <option key={f.id} value={f.id}>{f.navn}</option>)}
          </select>
        </div>
        <div className="form-group"><label>Noter</label><textarea rows={3} value={form.noter} onChange={e => set('noter', e.target.value)} placeholder="Sagsbeskrivelse..." /></div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button className="btn btn-outline btn-sm" onClick={onClose}>Annuller</button>
          <button className="btn btn-green btn-sm" onClick={handleSave} disabled={saving}>{saving ? 'Opretter...' : 'Opret sag'}</button>
        </div>
      </div>
    </div>
  )
}
