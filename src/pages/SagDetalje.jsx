import { useState, useEffect, useRef } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useToast, ToastContainer } from '../hooks/useToast'
import BilledeGalleri from './BilledeGalleri'
import SagMails from '../components/SagMails'
import { gemKmForSag } from '../lib/km'
import { hentMaeglere, gemMaegler, tilfoejMaeglerHvisNy, normEmail } from '../lib/maeglere'
import { venterPaaSelger, skalKontaktes, markerSelgerKontaktet } from '../lib/selger'
import { useUnderSager, ForaelderBanner, UnderSagerKort, UnderSagModal } from '../components/UnderSag'

const TYPES = ['ejendom', 'portræt', 'bryllup', 'event', 'mode', 'produkt']
// Kan bruges som egen side (/sager/:id) eller indlejret i højre halvdel af Sager-listen
// (sagId + embedded). onChanged kaldes når sagen er ændret, så listen kan opdatere sig.
export default function SagDetalje({ sagId, embedded = false, onClose, onChanged, onOpenSag }) {
  const params = useParams()
  const id = sagId || params.id
  const navigate = useNavigate()
  const [sag, setSag] = useState(null)
  const [fakturerer, setFakturerer] = useState(false)
  const [kunde, setKunde] = useState(null)
  const [freelancer, setFreelancer] = useState(null)
  const [freelancere, setFreelancere] = useState([])
  const [kunder, setKunder] = useState([])
  const [noter, setNoter] = useState('')
  const [mwNummer, setMwNummer] = useState('')
  const [mwData, setMwData] = useState(null)
  const [mwLoading, setMwLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [showBookModal, setShowBookModal] = useState(false)
  const [editing, setEditing] = useState(false)
  const [editForm, setEditForm] = useState({})
  const [maeglere, setMaeglere] = useState([]) // kundens mæglere
  const [nyMaegler, setNyMaegler] = useState(null) // formular til ny mægler, null = lukket
  const [visUnderSagModal, setVisUnderSagModal] = useState(false)
  const { toasts, toast } = useToast()
  const { foraelder, under, klar: underSagerKlar, hentIgen: hentUnderSager } = useUnderSager(sag)
  // Åbn en anden sag (hovedsag/under-sag): i delt visning skiftes højre halvdel, ellers ny side
  const åbnSag = sid => onOpenSag ? onOpenSag(sid) : navigate(`/sager/${sid}`)

  useEffect(() => {
    fetchSag(); fetchFreelancere(); fetchKunder()
  }, [id])

  async function fetchSag() {
    const { data } = await supabase.from('sager').select('*').eq('id', id).single()
    if (!data) return
    setSag(data); setNoter(data.noter || ''); setMwNummer(data.maegler_sagsnummer || '')
    setEditForm({ adresse: data.adresse || '', dato: data.dato || '', tidspunkt: data.tidspunkt ? String(data.tidspunkt).slice(0,5) : '', tidspunkt_slut: data.tidspunkt_slut ? String(data.tidspunkt_slut).slice(0,5) : '', type: data.type || 'ejendom', maks_billeder: data.maks_billeder || 20, kunde_id: data.kunde_id || '', freelancer_id: data.freelancer_id || '' })
    if (data.kunde_id) { const { data: k } = await supabase.from('kunder').select('*').eq('id', data.kunde_id).single(); setKunde(k); hentMaeglere(data.kunde_id).then(setMaeglere) } else { setKunde(null); setMaeglere([]) }
    if (data.freelancer_id) { const { data: f } = await supabase.from('freelancere').select('*').eq('id', data.freelancer_id).single(); setFreelancer(f) }
  }
  async function fetchFreelancere() { const { data } = await supabase.from('freelancere').select('id, navn, email').eq('aktiv', true); setFreelancere(data || []) }
  async function fetchKunder() { const { data } = await supabase.from('kunder').select('id, navn').order('navn'); setKunder(data || []) }

  async function bookFreelancerOgSendMail(fId) {
    const fl = freelancere.find(f => f.id === fId)
    await supabase.from('sager').update({ freelancer_id: fId }).eq('id', id)
    onChanged?.()
    setFreelancer(fl); setSag(s => ({ ...s, freelancer_id: fId })); setShowBookModal(false)
    if (fl?.email) {
      await fetch('/api/send-notification', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'freelancer_booking',
          mægler: {
            email: fl.email, navn: fl.navn, adresse: sag.adresse,
            dato: sag.dato ? new Date(sag.dato + 'T12:00:00').toLocaleDateString('da-DK', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : '—',
            tidspunkt: sag.tidspunkt ? String(sag.tidspunkt).slice(0, 5) : '—',
            type: sag.type, noter: sag.noter
          }
        })
      }).catch(() => {})
    }
    toast(`✓ ${fl?.navn} booket – mail sendt!`)
  }

  async function leverSag() {
    const tilNavn = sag.maegler_navn || kunde?.navn, tilEmail = sag.maegler_email || kunde?.email
    if (!confirm(tilEmail ? `Marker sagen som leveret og send gallerilink til ${tilNavn || 'mægler'} (${tilEmail})?` : 'Marker sagen som leveret? (Der er ingen email på sagen, så der sendes ingen mail.)')) return
    const token = crypto.randomUUID()
    const udloeber = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()
    const galleriLink = `${window.location.origin}/levering/${token}`
    await supabase.from('sager').update({ status: 'leveret', levering_token: token, levering_udloeber: udloeber }).eq('id', id)
    onChanged?.()
    setSag(s => ({ ...s, status: 'leveret', levering_token: token }))
    const { count } = await supabase.from('uploads').select('*', { count: 'exact', head: true }).eq('sag_id', id)
    const modtager = sag.maegler_email || kunde?.email
    const navn = sag.maegler_navn || kunde?.navn
    if (modtager) {
      await fetch('/api/send-notification', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'levering',
          mægler: {
            email: modtager, navn, adresse: sag.adresse,
            dato: sag.dato ? new Date(sag.dato + 'T12:00:00').toLocaleDateString('da-DK') : '—',
            antal_billeder: count || 0,
            galleri_link: galleriLink
          }
        })
      }).catch(() => {})
      toast(`✓ Sag leveret – gallerilink sendt til mægler!`)
    } else {
      toast('✓ Sag markeret som leveret')
    }
  }

  // Godkendelseslink: deler billederne FØR levering, uden mail og uden at ændre status.
  // Bruger sin egen token (preview_token), så linket ikke bliver til leveringslinket.
  async function lavGodkendelsesLink() {
    let token = sag.preview_token
    let udloeber = sag.preview_udloeber
    const udloebet = udloeber && new Date(udloeber) < new Date()
    if (!token || udloebet) {
      token = crypto.randomUUID()
      udloeber = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString()
      const { error } = await supabase.from('sager').update({ preview_token: token, preview_udloeber: udloeber }).eq('id', id)
      if (error) { toast('Kunne ikke lave link: ' + error.message); return }
      setSag(s => ({ ...s, preview_token: token, preview_udloeber: udloeber }))
    }
    const link = `${window.location.origin}/godkend/${token}`
    try { await navigator.clipboard.writeText(link); toast('✓ Godkendelseslink kopieret') }
    catch { window.prompt('Kopiér linket:', link) }
  }

  async function markerFaktureret() {
    if (!confirm(sag.faktureret ? 'Marker sagen som IKKE faktureret?' : 'Marker sagen som faktureret?')) return
    setFakturerer(true)
    const nyVærdi = !sag.faktureret
    await supabase.from('sager').update({
      faktureret: nyVærdi,
      faktureret_dato: nyVærdi ? new Date().toISOString() : null
    }).eq('id', id)
    setSag(s => ({ ...s, faktureret: nyVærdi, faktureret_dato: nyVærdi ? new Date().toISOString() : null }))
    setFakturerer(false)
    toast(nyVærdi ? '✓ Sag markeret som faktureret' : '✓ Fakturering fjernet')
  }

  async function saveEdit() {
    setSaving(true)
    await supabase.from('sager').update({ adresse: editForm.adresse, dato: editForm.dato || null, tidspunkt: editForm.tidspunkt || null, tidspunkt_slut: editForm.tidspunkt_slut || null, type: editForm.type, maks_billeder: editForm.maks_billeder, kunde_id: editForm.kunde_id || null, freelancer_id: editForm.freelancer_id || null }).eq('id', id)
    onChanged?.()
    // Ny adresse → ny km til kørselsrapporten
    if (editForm.adresse !== sag.adresse) await gemKmForSag(id, editForm.adresse)
    setSaving(false); setEditing(false); fetchSag(); toast('✓ Sag opdateret')
  }
  async function toggleSelgerKontaktet() {
    try {
      const selger_kontaktet_at = await markerSelgerKontaktet(id, !sag.selger_kontaktet_at)
      setSag(s => ({ ...s, selger_kontaktet_at }))
      onChanged?.()
      toast(selger_kontaktet_at ? '✓ Sælger markeret som kontaktet' : 'Sat tilbage på kontaktlisten')
    } catch (e) { toast('Kunne ikke gemme: ' + e.message, 'error') }
  }
  async function saveNoter() { setSaving(true); await supabase.from('sager').update({ noter }).eq('id', id); setSaving(false); onChanged?.(); toast('✓ Noter gemt') }
  async function saveMwNummer() { await supabase.from('sager').update({ maegler_sagsnummer: mwNummer }).eq('id', id); setSag(s => ({ ...s, maegler_sagsnummer: mwNummer })); onChanged?.(); toast('✓ Gemt') }

  async function hentMwSag() {
    if (!mwNummer) return
    setMwLoading(true)
    try {
      const r = await fetch('/api/mindworking', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'get_case', caseNo: mwNummer })
      })
      const result = await r.json()
      if (result.success && result.case) {
        setMwData(result.case)
        toast('✓ Sagsdata hentet fra Mindworking!')
      } else {
        toast('Fejl: ' + (result.error || 'Sag ikke fundet'), 'error')
      }
    } catch (e) {
      toast('Fejl: ' + e.message, 'error')
    }
    setMwLoading(false)
  }
  // Sæt mægleren på sagen – leveringsmailen går til sag.maegler_email
  async function vaelgMaegler(m) {
    const ændring = { maegler_navn: m.navn, maegler_email: m.email || null }
    if (!sag.maegler_firma && kunde?.navn) ændring.maegler_firma = kunde.navn
    const { error } = await supabase.from('sager').update(ændring).eq('id', id)
    if (error) { toast('Kunne ikke skifte mægler: ' + error.message, 'error'); return }
    setSag(s => ({ ...s, ...ændring })); onChanged?.()
    toast(`✓ Mægler: ${m.navn}`)
  }
  async function opretOgVaelgMaegler() {
    if (!nyMaegler.navn?.trim()) { toast('Skriv mæglerens navn', 'error'); return }
    const mail = normEmail(nyMaegler.email)
    const findes = mail && maeglere.find(m => m.email === mail)
    let m = findes
    if (!findes) {
      const { data, error } = await gemMaegler(sag.kunde_id, nyMaegler)
      if (error) { toast('Kunne ikke gemme mægler: ' + error.message, 'error'); return }
      m = data
      setMaeglere(ms => [...ms, data].sort((a, b) => a.navn.localeCompare(b.navn)))
    }
    setNyMaegler(null)
    await vaelgMaegler(m)
  }
  async function gemSagensMaeglerPaaKunde() {
    await tilfoejMaeglerHvisNy(sag.kunde_id, { navn: sag.maegler_navn, email: sag.maegler_email })
    setMaeglere(await hentMaeglere(sag.kunde_id))
    toast('✓ Gemt i kundeprofilen')
  }
  async function updateStatus(status) { await supabase.from('sager').update({ status }).eq('id', id); setSag(s => ({ ...s, status })); onChanged?.(); toast('✓ Status opdateret') }
  async function sletSag() { if (!confirm('Slet sagen permanent?')) return; await supabase.from('sager').delete().eq('id', id); onChanged?.(); if (embedded) onClose?.(); else navigate('/sager') }
  async function underSagOprettet(ny) {
    setVisUnderSagModal(false)
    hentUnderSager(); onChanged?.()
    const fl = ny.freelancer_id && freelancere.find(f => f.id === ny.freelancer_id)
    if (fl?.email) {
      await fetch('/api/send-notification', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'freelancer_booking',
          mægler: {
            email: fl.email, navn: fl.navn, adresse: ny.adresse,
            dato: new Date(ny.dato + 'T12:00:00').toLocaleDateString('da-DK', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
            tidspunkt: ny.tidspunkt ? String(ny.tidspunkt).slice(0, 5) : '—',
            type: ny.type, noter: ny.noter
          }
        })
      }).catch(() => {})
    }
    toast(`✓ Under-sag booket ${new Date(ny.dato + 'T12:00:00').toLocaleDateString('da-DK')}${fl ? ` – mail sendt til ${fl.navn}` : ''}`)
  }
  async function bookFreelancer(fId) { await bookFreelancerOgSendMail(fId) }
  async function fjernFreelancer() { await supabase.from('sager').update({ freelancer_id: null }).eq('id', id); setFreelancer(null); setSag(s => ({ ...s, freelancer_id: null })); onChanged?.(); toast('Fjernet') }

  if (!sag) return <div style={{ padding: 32, textAlign: 'center', color: 'var(--muted)' }}>Indlæser...</div>

  const statusLabel = s => ({ ny: 'Ny', aktiv: 'Aktiv', afventer: 'Afventer', afsluttet: 'Afsluttet', leveret: 'Leveret' }[s] || 'Ny')
  const badgeClass = s => ({ aktiv: 'active', afventer: 'pending', leveret: 'leveret', ny: 'new', afsluttet: 'done' }[s] || 'new')
  const initials = n => n?.split(' ').map(x => x[0]).join('').slice(0, 2).toUpperCase() || '?'
  const set = (k, v) => setEditForm(f => ({ ...f, [k]: v }))
  const fileIcon = t => t === 'raw' ? '📷' : t === 'billede' ? '🖼' : '📄'

  return (
    <div>
      <ToastContainer toasts={toasts} />
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
        {embedded
          ? <div className="back-link" style={{ margin: 0 }} onClick={onClose}>✕ Luk sag</div>
          : <div className="back-link" style={{ margin: 0 }} onClick={() => navigate('/sager')}>← Tilbage til sager</div>}
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn btn-outline btn-sm" onClick={() => setEditing(!editing)}>{editing ? 'Annuller' : '✏ Rediger sag'}</button>
          <button className="btn btn-red btn-sm" onClick={sletSag}>🗑 Slet</button>
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20 }}>
        <div className="page-title" style={{ margin: 0 }}>{sag.adresse}</div>
        <span className={`badge badge-${badgeClass(sag.status)}`}>{statusLabel(sag.status)}</span>
        {sag.mindworking_uploadet_at && (
          <span className="badge" style={{ background: '#f0fdf4', color: '#2e7d4f', border: '1px solid #2e7d4f' }}
            title={`${sag.mindworking_uploadet_antal || ''} billeder uploadet ${new Date(sag.mindworking_uploadet_at).toLocaleString('da-DK')}`}>
            ✓ Uploadet til Mindworking {new Date(sag.mindworking_uploadet_at).toLocaleDateString('da-DK')}
          </span>
        )}
      </div>

      <ForaelderBanner foraelder={foraelder} onOpenSag={åbnSag} />

      {/* Booking hvor VANIA skal kontakte sælger, og der er endnu ikke sat dato */}
      {venterPaaSelger(sag) && (
        <div className="card" style={{ marginBottom: 16, background: skalKontaktes(sag) ? '#fdf3e1' : '#f4f6f8', border: `1px solid ${skalKontaktes(sag) ? '#e5a243' : 'var(--brd)'}` }}>
          <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 4 }}>
            📞 Ingen dato – {skalKontaktes(sag) ? 'kontakt sælger' : 'sælger kontaktet, afventer svar'}
          </div>
          <div style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 10 }}>
            Mægleren har valgt at VANIA kontakter sælger for at aftale tid.
            {sag.selger_kontaktet_at && <> Markeret kontaktet {new Date(sag.selger_kontaktet_at).toLocaleString('da-DK', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}.</>}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <div style={{ fontSize: 14, marginRight: 6 }}>👤 <b>{sag.selger_navn || 'Intet navn'}</b></div>
            {sag.selger_telefon
              ? <a href={`tel:${sag.selger_telefon.replace(/\s/g, '')}`} className="btn btn-primary btn-sm" style={{ textDecoration: 'none' }}>📞 {sag.selger_telefon}</a>
              : <span style={{ fontSize: 12, color: 'var(--muted)' }}>Intet telefonnummer</span>}
            <button className="btn btn-green btn-sm" onClick={() => setEditing(true)}>📅 Sæt dato</button>
            <button className="btn btn-outline btn-sm" onClick={toggleSelgerKontaktet}>{sag.selger_kontaktet_at ? '↺ Sæt på kontaktlisten igen' : '✓ Sælger kontaktet'}</button>
          </div>
        </div>
      )}

      {editing && (
        <div className="card" style={{ marginBottom: 16, border: '2px solid var(--pr)' }}>
          <div className="section-hd">Rediger sag</div>
          <div className="form-group"><label>Adresse</label><input value={editForm.adresse} onChange={e => set('adresse', e.target.value)} /></div>
          <div className="form-group"><label>Kunde</label><select value={editForm.kunde_id} onChange={e => set('kunde_id', e.target.value)}><option value="">— Ingen —</option>{kunder.map(k => <option key={k.id} value={k.id}>{k.navn}</option>)}</select></div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div className="form-group"><label>Dato</label><input type="date" value={editForm.dato} onChange={e => set('dato', e.target.value)} /></div>
            <div className="form-group"><label>Fra</label><input type="time" value={editForm.tidspunkt} onChange={e => set('tidspunkt', e.target.value)} /></div>
            <div className="form-group"><label>Til</label><input type="time" value={editForm.tidspunkt_slut || ''} onChange={e => set('tidspunkt_slut', e.target.value)} /></div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div className="form-group"><label>Type</label><select value={editForm.type} onChange={e => set('type', e.target.value)}>{TYPES.map(t => <option key={t} value={t}>{t.charAt(0).toUpperCase() + t.slice(1)}</option>)}</select></div>
            <div className="form-group"><label>Maks billeder</label><input type="number" value={editForm.maks_billeder} onChange={e => set('maks_billeder', parseInt(e.target.value))} /></div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-green" onClick={saveEdit} disabled={saving}>{saving ? 'Gemmer...' : '✓ Gem'}</button>
            <button className="btn btn-outline" onClick={() => setEditing(false)}>Annuller</button>
          </div>
        </div>
      )}

      <div className="grid2">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="card">
            <div className="section-hd">Sagsdetaljer</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 12 }}>
              {[
                { lbl: 'Dato', val: sag.dato ? new Date(sag.dato + 'T12:00:00').toLocaleDateString('da-DK') : '—' },
                { lbl: 'Tidspunkt', val: sag.tidspunkt ? `${String(sag.tidspunkt).slice(0,5)}${sag.tidspunkt_slut ? ` – ${String(sag.tidspunkt_slut).slice(0,5)}` : ''}` : '—' },
                { lbl: 'Type', val: sag.type || '—' },
                { lbl: 'Maks billeder', val: sag.maks_billeder || 20 },
                ...(sag.kontakt_selger && sag.dato && (sag.selger_navn || sag.selger_telefon)
                  ? [{ lbl: 'Sælger', val: [sag.selger_navn, sag.selger_telefon].filter(Boolean).join(' · ') }] : []),
              ].map((r, i) => (
                <div key={i}>
                  <div style={{ fontSize: 11, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '.05em', marginBottom: 2 }}>{r.lbl}</div>
                  <div style={{ fontWeight: 500, textTransform: 'capitalize' }}>{r.val}</div>
                </div>
              ))}
            </div>

            {/* Pakke & tillæg fra booking */}
            {(sag.pakke || (sag.tillaeg && sag.tillaeg.length > 0)) && (
              <div style={{ borderTop: '.5px solid var(--brd)', paddingTop: 10, marginTop: 2, marginBottom: 10 }}>
                {sag.pakke && (
                  <div style={{ marginBottom: 6 }}>
                    <div style={{ fontSize: 11, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '.05em', marginBottom: 2 }}>Pakke</div>
                    <div style={{ fontWeight: 500 }}>📦 {sag.pakke}</div>
                  </div>
                )}
                {sag.tillaeg && sag.tillaeg.length > 0 && (
                  <div>
                    <div style={{ fontSize: 11, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '.05em', marginBottom: 4 }}>Tillæg</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {sag.tillaeg.map((t, i) => (
                        <span key={i} style={{ background: 'var(--bg)', border: '.5px solid var(--brd)', borderRadius: 20, padding: '2px 10px', fontSize: 12 }}>➕ {t}</span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            <button className="btn btn-outline btn-sm" onClick={() => window.open(`https://maps.google.com?q=${encodeURIComponent(sag.adresse)}`)}>📍 Google Maps</button>
          </div>

          {kunde && (
            <div className="card">
              <div className="section-hd">Kundeinfo</div>
              <div style={{ marginBottom: 6 }}><div style={{ fontSize: 11, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '.05em', marginBottom: 2 }}>Navn</div><div style={{ fontWeight: 600 }}>{kunde.navn}</div></div>
              <div style={{ marginBottom: 6 }}><div style={{ fontSize: 11, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '.05em', marginBottom: 2 }}>Telefon</div><div>{kunde.telefon || '—'}</div></div>
              <div style={{ marginBottom: 10 }}><div style={{ fontSize: 11, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '.05em', marginBottom: 2 }}>Email</div><div style={{ color: 'var(--pr)' }}>{kunde.email || '—'}</div></div>
              <button className="btn btn-outline btn-sm" onClick={() => navigate(`/kunder/${kunde.id}`)}>Se kundeprofil →</button>
            </div>
          )}

          {(kunde || sag.maegler_navn || sag.maegler_email) && (() => {
            const valgt = maeglere.find(m => m.email && m.email === normEmail(sag.maegler_email))
            const ukendt = kunde && sag.maegler_email && !valgt
            const L = { fontSize: 11, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '.05em', marginBottom: 2 }
            return (
              <div className="card">
                <div className="section-hd">Mægler</div>
                {kunde && (
                  <div className="form-group" style={{ marginBottom: 10 }}>
                    <label>Billedlinks sendes til</label>
                    <select value={nyMaegler ? '__ny' : (valgt?.id || '')} onChange={e => {
                      const v = e.target.value
                      if (v === '__ny') { setNyMaegler({ navn: '', email: '', telefon: '' }); return }
                      setNyMaegler(null)
                      const m = maeglere.find(x => x.id === v)
                      if (m) vaelgMaegler(m)
                    }}>
                      <option value="" disabled>{sag.maegler_email ? `${sag.maegler_navn || sag.maegler_email} (ikke på kundens liste)` : '— Vælg mægler —'}</option>
                      {maeglere.map(m => <option key={m.id} value={m.id}>{m.navn}{m.email ? ` · ${m.email}` : ' · ingen email'}</option>)}
                      <option value="__ny">+ Ny mægler…</option>
                    </select>
                  </div>
                )}
                {nyMaegler && (
                  <div style={{ background: 'var(--bg)', borderRadius: 8, padding: 12, marginBottom: 10 }}>
                    <div className="form-group" style={{ marginBottom: 8 }}><label>Navn *</label><input autoFocus value={nyMaegler.navn} onChange={e => setNyMaegler(f => ({ ...f, navn: e.target.value }))} /></div>
                    <div className="form-group" style={{ marginBottom: 8 }}><label>Email</label><input type="email" value={nyMaegler.email} onChange={e => setNyMaegler(f => ({ ...f, email: e.target.value }))} /></div>
                    <div className="form-group" style={{ marginBottom: 8 }}><label>Telefon</label><input value={nyMaegler.telefon} onChange={e => setNyMaegler(f => ({ ...f, telefon: e.target.value }))} /></div>
                    <div style={{ fontSize: 11, color: 'var(--muted)', marginBottom: 8 }}>Gemmes også i kundeprofilen hos {kunde?.navn}.</div>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button className="btn btn-green btn-sm" onClick={opretOgVaelgMaegler}>Gem og vælg</button>
                      <button className="btn btn-outline btn-sm" onClick={() => setNyMaegler(null)}>Annuller</button>
                    </div>
                  </div>
                )}
                <div style={{ marginBottom: 6 }}><div style={L}>Navn</div><div style={{ fontWeight: 600 }}>{sag.maegler_navn || '—'}</div></div>
                {!kunde && <div style={{ marginBottom: 6 }}><div style={L}>Firma</div><div>{sag.maegler_firma || '—'}</div></div>}
                <div style={{ marginBottom: valgt?.telefon || ukendt ? 6 : 0 }}><div style={L}>Email</div><div style={{ color: 'var(--pr)' }}>{sag.maegler_email || (kunde?.email ? `${kunde.email} (kundens email)` : '—')}</div></div>
                {valgt?.telefon && <div><div style={L}>Telefon</div><div>{valgt.telefon}</div></div>}
                {ukendt && !nyMaegler && (
                  <button className="btn btn-outline btn-sm" style={{ marginTop: 6 }} onClick={gemSagensMaeglerPaaKunde}>+ Gem {sag.maegler_navn || 'mægleren'} i kundeprofilen</button>
                )}
              </div>
            )
          })()}

          <div className="card">
            <div className="section-hd">Opdater status</div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
              {['ny','aktiv','afventer','afsluttet'].map(s => (
                <button key={s} onClick={() => updateStatus(s)} className={`btn btn-sm ${sag.status === s ? 'btn-primary' : 'btn-outline'}`}>{statusLabel(s)}</button>
              ))}
            </div>
            {sag.status !== 'leveret' && sag.status !== 'afsluttet' && (
              <div style={{ marginBottom: 8 }}>
                <button onClick={lavGodkendelsesLink} className="btn btn-sm btn-outline" style={{ width: '100%', justifyContent: 'center' }}>
                  🔗 Kopiér link til godkendelse (ingen mail)
                </button>
                {sag.preview_token && (
                  <a href={`${window.location.origin}/godkend/${sag.preview_token}`} target="_blank" rel="noreferrer"
                    style={{ display: 'block', textAlign: 'center', fontSize: 11, marginTop: 4, color: '#6b7280' }}>
                    Åbn godkendelseslinket{sag.preview_udloeber ? ` · gælder til ${new Date(sag.preview_udloeber).toLocaleDateString('da-DK')}` : ''}
                  </a>
                )}
              </div>
            )}
            {sag.status !== 'leveret' && sag.status !== 'afsluttet' ? (
              <button onClick={leverSag} className="btn btn-sm" style={{ background: '#2e7d4f', color: '#fff', width: '100%', justifyContent: 'center' }}>
                📸 Marker som leveret – send mail til mægler
              </button>
            ) : (
              <div>
                <div className="ok-box" style={{ marginBottom: 8 }}>✓ Sag leveret – mægler er notificeret</div>
                {sag.levering_token && (
                  <a href={`${window.location.origin}/levering/${sag.levering_token}`} target="_blank" rel="noreferrer"
                    className="btn btn-sm btn-outline" style={{ width: '100%', justifyContent: 'center', display: 'flex' }}>
                    🔗 Se galleri som mægler ser det
                  </a>
                )}
              </div>
            )}
            <div style={{ marginTop: 8 }}>
              <button onClick={markerFaktureret} disabled={fakturerer} className="btn btn-sm" style={{
                width: '100%', justifyContent: 'center',
                background: sag.faktureret ? '#f0fdf4' : '#fff',
                color: sag.faktureret ? '#2e7d4f' : '#3A4A5A',
                border: sag.faktureret ? '1.5px solid #2e7d4f' : '1.5px solid #e5e7eb'
              }}>
                {fakturerer ? '⏳' : sag.faktureret ? '✅ Faktureret' : '🧾 Marker som faktureret'}
                {sag.faktureret && sag.faktureret_dato && (
                  <span style={{ fontSize: 10, marginLeft: 6, opacity: 0.7 }}>
                    {new Date(sag.faktureret_dato).toLocaleDateString('da-DK')}
                  </span>
                )}
              </button>
            </div>
          </div>

          <div className="card">
            <div className="section-hd">Mindworking</div>
            <div className="form-group" style={{ marginBottom: 10 }}>
              <label>Mindworking sagsnummer</label>
              <div style={{ display: 'flex', gap: 8 }}>
                <input value={mwNummer} onChange={e => setMwNummer(e.target.value)} placeholder="f.eks. N2601420000799" style={{ flex: 1 }} />
                <button className="btn btn-primary btn-sm" onClick={saveMwNummer}>Gem</button>
              </div>
            </div>
            {mwNummer && (
              <button className="btn btn-outline btn-sm" style={{ marginBottom: 10, width: '100%', justifyContent: 'center' }} onClick={hentMwSag} disabled={mwLoading}>
                {mwLoading ? '⏳ Henter...' : '🔍 Hent sagsoplysninger fra Mindworking'}
              </button>
            )}
            {mwData && (
              <div style={{ background: 'var(--bg)', borderRadius: 8, padding: 14, marginBottom: 10, fontSize: 13 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase', marginBottom: 8 }}>Sagsdata fra Mindworking</div>
                {mwData.address && <div style={{ marginBottom: 4 }}>📍 <span style={{ color: 'var(--muted)' }}>Adresse:</span> <b>{mwData.address}{mwData.zipCode ? `, ${mwData.zipCode}` : ''}{mwData.city ? ` ${mwData.city}` : ''}</b></div>}
                {mwData.price && <div style={{ marginBottom: 4 }}>💰 <span style={{ color: 'var(--muted)' }}>Pris:</span> <b>{Number(mwData.price).toLocaleString('da-DK')} kr</b></div>}
                {mwData.rooms && <div style={{ marginBottom: 4 }}>🚪 <span style={{ color: 'var(--muted)' }}>Værelser:</span> <b>{mwData.rooms}</b></div>}
                {mwData.size && <div style={{ marginBottom: 4 }}>📐 <span style={{ color: 'var(--muted)' }}>Størrelse:</span> <b>{mwData.size} m²</b></div>}
                {(mwData.ownerName || mwData.sellerName) && (
                  <div style={{ marginTop: 8, paddingTop: 8, borderTop: '.5px solid var(--brd)' }}>
                    <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase', marginBottom: 6 }}>Sælger</div>
                    {(mwData.ownerName || mwData.sellerName) && <div style={{ marginBottom: 4 }}>👤 <b>{mwData.ownerName || mwData.sellerName}</b></div>}
                    {(mwData.ownerEmail || mwData.sellerEmail) && <div style={{ marginBottom: 4 }}>✉ <a href={`mailto:${mwData.ownerEmail || mwData.sellerEmail}`} style={{ color: 'var(--pr)' }}>{mwData.ownerEmail || mwData.sellerEmail}</a></div>}
                    {(mwData.ownerPhone || mwData.sellerPhone) && <div style={{ marginBottom: 4 }}>📞 {mwData.ownerPhone || mwData.sellerPhone}</div>}
                  </div>
                )}
                {mwData.liebhaveri !== undefined && <div style={{ marginTop: 4 }}>⭐ <span style={{ color: 'var(--muted)' }}>Liebhaveri:</span> {mwData.liebhaveri ? 'Ja' : 'Nej'}</div>}
                {mwData.media?.items?.length > 0 && <div style={{ marginTop: 4 }}>🖼 <span style={{ color: 'var(--muted)' }}>Billeder i Mindworking:</span> <b>{mwData.media.items.length}</b></div>}
              </div>
            )}
            {mwNummer ? <div className="ok-box" style={{ marginBottom: 10 }}>✓ Sagsnummer gemt</div> : <div className="warn-box" style={{ marginBottom: 10 }}>⏳ Indtast sagsnummer fra Mindworking</div>}
            <button className="btn btn-sm" style={{ background: mwNummer ? 'var(--pr)' : '#8fa8bc', color: '#fff', opacity: mwNummer ? 1 : 0.6, cursor: mwNummer ? 'pointer' : 'not-allowed' }} disabled={!mwNummer}>⚡ Send til Mindworking</button>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {!sag.parent_sag_id && (
            <UnderSagerKort under={under} klar={underSagerKlar} onOpenSag={åbnSag} onNy={() => setVisUnderSagModal(true)} />
          )}

          <div className="card">
            <div className="section-hd">Tilknyttet freelancer</div>
            {freelancer ? (
              <>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 12px', background: 'var(--bg)', borderRadius: 8, marginBottom: 10 }}>
                  <div style={{ width: 40, height: 40, borderRadius: '50%', background: 'var(--pr)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, flexShrink: 0 }}>{initials(freelancer.navn)}</div>
                  <div style={{ flex: 1 }}><div style={{ fontWeight: 600 }}>{freelancer.navn}</div><div style={{ fontSize: 12, color: 'var(--muted)' }}>{freelancer.email}</div></div>
                  <span className="badge badge-active">Booket</span>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button className="btn btn-outline btn-sm" onClick={() => setShowBookModal(true)}>Skift</button>
                  <button className="btn btn-red btn-sm" onClick={fjernFreelancer}>Fjern</button>
                </div>
              </>
            ) : (
              <><div style={{ color: 'var(--muted)', fontSize: 13, marginBottom: 10 }}>Ingen freelancer booket</div><button className="btn btn-primary btn-sm" onClick={() => setShowBookModal(true)}>+ Book freelancer</button></>
            )}
          </div>

          <div className="card">
            <div className="section-hd">Noter</div>
            <textarea value={noter} onChange={e => setNoter(e.target.value)} style={{ width: '100%', minHeight: 80, padding: 10, border: '1px solid var(--brd)', borderRadius: 8, fontSize: 13, fontFamily: 'inherit', resize: 'vertical' }} placeholder="Skriv noter til sagen..." />
            <button className="btn btn-primary btn-sm" style={{ marginTop: 8 }} onClick={saveNoter} disabled={saving}>{saving ? 'Gemmer...' : 'Gem noter'}</button>
          </div>

          <SagMails sag={sag} toast={toast} />

          <div className="card">
            <div className="section-hd">Filer & billeder</div>
            <BilledeGalleri
              sagId={id}
              sagAdresse={sag?.adresse}
              mwNummer={sag?.maegler_sagsnummer}
              mwEndpoint={kunde?.mindworking_endpoint}
              mwTokenUrl={kunde?.mindworking_token_url}
              mwSecret={kunde?.mindworking_secret}
              mwShopNo={kunde?.mindworking_shopno}
              toast={toast}
              onMwUploadet={mwData => setSag(s => ({ ...s, ...mwData }))}
            />
          </div>

          {sag.bbr_data && (sag.bbr_data.boligareal || sag.bbr_data.grundareal || sag.bbr_data.etager) && (
            <div className="card">
              <div className="section-hd">Ejendomsdata (BBR)</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 8 }}>
                {[
                  { icon: '📐', val: sag.bbr_data.boligareal ? `${sag.bbr_data.boligareal} m²` : '—', lbl: 'Boligareal' },
                  { icon: '🌿', val: sag.bbr_data.grundareal ? `${sag.bbr_data.grundareal} m²` : '—', lbl: 'Grundareal' },
                  { icon: '🏠', val: sag.bbr_data.etager ? `${sag.bbr_data.etager} etager` : '—', lbl: 'Etager' },
                ].map((b, i) => (
                  <div key={i} style={{ textAlign: 'center', background: 'var(--bg)', borderRadius: 8, padding: 10, border: '.5px solid var(--brd)' }}>
                    <div style={{ fontSize: 18 }}>{b.icon}</div>
                    <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--pr)', marginTop: 3 }}>{b.val}</div>
                    <div style={{ fontSize: 10, color: 'var(--muted)', marginTop: 2 }}>{b.lbl}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {visUnderSagModal && (
        <UnderSagModal sag={sag} freelancere={freelancere} toast={toast} onClose={() => setVisUnderSagModal(false)} onOprettet={underSagOprettet} />
      )}

      {showBookModal && (
        <div className="modal-bg" onClick={e => e.target === e.currentTarget && setShowBookModal(false)}>
          <div className="modal">
            <div className="modal-title">Book freelancer<button className="modal-close" onClick={() => setShowBookModal(false)}>✕</button></div>
            {freelancere.length === 0
              ? <div className="empty-state"><div className="empty-icon">📷</div>Ingen freelancere</div>
              : freelancere.map(f => (
                <div key={f.id} onClick={() => bookFreelancer(f.id)}
                  style={{ display: 'flex', alignItems: 'center', gap: 12, padding: 14, border: '.5px solid var(--brd)', borderRadius: 10, marginBottom: 8, cursor: 'pointer' }}
                  onMouseEnter={e => e.currentTarget.style.borderColor = 'var(--pr)'}
                  onMouseLeave={e => e.currentTarget.style.borderColor = 'var(--brd)'}>
                  <div style={{ width: 40, height: 40, borderRadius: '50%', background: 'var(--pr)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700 }}>{initials(f.navn)}</div>
                  <div style={{ flex: 1 }}><div style={{ fontWeight: 600 }}>{f.navn}</div><div style={{ fontSize: 12, color: 'var(--muted)' }}>{f.email}</div></div>
                  <div style={{ color: 'var(--pr)', fontWeight: 600 }}>Book →</div>
                </div>
              ))
            }
          </div>
        </div>
      )}
    </div>
  )
}
