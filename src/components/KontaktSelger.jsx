import { useState } from 'react'
import { standardSelgerSms, smsLaengde, sendSmsTilSelger } from '../lib/sms'
import { markerSelgerKontaktet } from '../lib/selger'

// Dialog der åbnes når man trykker "Kontakt sælger". Viser SMS-teksten, som kan rettes,
// og sender den. Man kan også markere som kontaktet uden SMS (fx hvis man har ringet).
// onDone(selger_kontaktet_at, { sms }) kaldes når sælger er markeret som kontaktet.
export default function KontaktSelger({ sag, onClose, onDone }) {
  const [tekst, setTekst] = useState(() => standardSelgerSms(sag))
  const [sender, setSender] = useState(false)
  const [fejl, setFejl] = useState('')
  const { laengde, antal, unicode } = smsLaengde(tekst)
  const harTelefon = !!sag?.selger_telefon

  async function send() {
    setSender(true); setFejl('')
    try {
      const at = await sendSmsTilSelger(sag, tekst)
      onDone?.(at, { sms: true })
    } catch (e) {
      setFejl(e.message)
      setSender(false)
    }
  }

  async function udenSms() {
    setSender(true); setFejl('')
    try {
      const at = await markerSelgerKontaktet(sag.id, true)
      onDone?.(at, { sms: false })
    } catch (e) {
      setFejl('Kunne ikke gemme: ' + e.message)
      setSender(false)
    }
  }

  return (
    <div className="modal-bg" onClick={e => e.target === e.currentTarget && !sender && onClose?.()}>
      <div className="modal">
        <div className="modal-title">💬 Kontakt sælger<button className="modal-close" onClick={onClose} disabled={sender}>✕</button></div>
        <div style={{ fontSize: 13, marginBottom: 10 }}>
          👤 <b>{sag?.selger_navn || 'Intet navn'}</b>
          {harTelefon ? <> · {sag.selger_telefon}</> : <span style={{ color: 'var(--muted)' }}> · intet telefonnummer</span>}
          <div style={{ color: 'var(--muted)', fontSize: 12, marginTop: 2 }}>{sag?.adresse}</div>
        </div>
        {harTelefon ? (
          <>
            <textarea value={tekst} onChange={e => setTekst(e.target.value)} rows={9} disabled={sender}
              style={{ width: '100%', padding: '9px 11px', borderRadius: 8, border: '1px solid var(--brd)', fontSize: 14, fontFamily: 'inherit', lineHeight: 1.45, resize: 'vertical', boxSizing: 'border-box' }} />
            <div style={{ fontSize: 11, color: antal > 2 ? '#b45309' : 'var(--muted)', margin: '4px 0 12px', display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <span>{laengde} tegn · {antal} SMS{antal === 1 ? '' : "'er"}{unicode ? ' (specialtegn som emoji gør den dyrere)' : ''}</span>
              <button type="button" onClick={() => setTekst(standardSelgerSms(sag))} disabled={sender}
                style={{ background: 'none', border: 'none', color: 'var(--muted)', fontSize: 11, cursor: 'pointer', textDecoration: 'underline', padding: 0 }}>Nulstil tekst</button>
            </div>
          </>
        ) : (
          <div style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 12 }}>Der er ikke noget telefonnummer på sælger, så der kan ikke sendes SMS.</div>
        )}
        {fejl && <div style={{ background: '#fdecec', color: '#b42318', borderRadius: 8, padding: '8px 10px', fontSize: 13, marginBottom: 12 }}>{fejl}</div>}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          <button className="btn btn-outline btn-sm" onClick={udenSms} disabled={sender}>✓ Markér kontaktet uden SMS</button>
          {harTelefon && (
            <button className="btn btn-primary btn-sm" onClick={send} disabled={sender || !tekst.trim()}>
              {sender ? 'Sender…' : '💬 Send SMS'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
