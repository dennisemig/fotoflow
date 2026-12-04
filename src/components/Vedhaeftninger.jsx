import { useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'

// Filer til en mail. Filer fra computer/telefon lægges med det samme i Supabase Storage
// (bucket "sager", mappen mail-vedhaeftninger/), fordi Vercel højst tager imod 4,5 MB
// i et kald. Ved afsendelse henter serveren filerne derfra og sletter de midlertidige.
// Sagens egne billeder vedhæftes direkte fra deres plads og slettes aldrig.
export const MAX_VEDHAEFT_MB = 20
const BUCKET = 'sager'
const MAPPE = 'mail-vedhaeftninger'

export const fmtStr = b => b == null ? '' : b >= 1048576 ? `${(b / 1048576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(b / 1024))} kB`
const erBillede = navn => /\.(jpe?g|png|gif|webp|heic)$/i.test(navn || '')

// Det serveren skal bruge ved afsendelse
export const tilAfsendelse = liste => liste.filter(v => v.status === 'klar').map(v => v.kilde === 'mail'
  ? { mappe: v.mappe, uid: v.uid, part: v.part, filnavn: v.filnavn }
  : { sti: v.sti, filnavn: v.filnavn, type: v.type || undefined })

// Den oprindelige mails vedhæftninger, når en mail videresendes
export const fraMail = (mail, vedhaeftninger = []) => vedhaeftninger.map(v => ({
  id: `mail-${mail.uid}-${v.part}`, filnavn: v.filnavn, stoerrelse: Math.round((v.stoerrelse || 0) * 0.74),
  kilde: 'mail', mappe: mail.mappe, uid: mail.uid, part: v.part, status: 'klar'
}))

// Fjerner midlertidige uploads (fx når mailen annulleres)
export async function rydOp(liste) {
  const stier = liste.filter(v => v.kilde === 'upload' && v.sti).map(v => v.sti)
  if (stier.length) await supabase.storage.from(BUCKET).remove(stier).catch(() => {})
}

/**
 * value/onChange: liste af { id, filnavn, sti, stoerrelse, type, kilde: 'upload'|'sag', status: 'uploader'|'klar'|'fejl' }
 * sagIds: sager hvis billeder kan vælges ("Fra sagen")
 */
export default function Vedhaeftninger({ value, onChange, sagIds = [], disabled }) {
  const input = useRef(null)
  const listeRef = useRef(value)
  listeRef.current = value
  const [træk, setTræk] = useState(false)
  const [visSag, setVisSag] = useState(false)

  const opdater = fn => { const ny = fn(listeRef.current); listeRef.current = ny; onChange(ny) }

  async function tilføjFiler(filer) {
    const nye = Array.from(filer || []).map(f => ({
      id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      fil: f, filnavn: f.name, stoerrelse: f.size, type: f.type, kilde: 'upload', status: 'uploader'
    }))
    if (!nye.length) return
    opdater(l => [...l, ...nye])
    if (input.current) input.current.value = ''
    for (const v of nye) {
      const rent = v.filnavn.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9._-]/g, '_')
      const sti = `${MAPPE}/${new Date().toISOString().slice(0, 10)}/${v.id}_${rent}`
      const { error } = await supabase.storage.from(BUCKET).upload(sti, v.fil, { contentType: v.type || undefined, upsert: false })
      opdater(l => l.map(x => x.id === v.id ? { ...x, fil: undefined, sti: error ? null : sti, status: error ? 'fejl' : 'klar', fejl: error?.message } : x))
    }
  }

  function fjern(v) {
    opdater(l => l.filter(x => x.id !== v.id))
    if (v.kilde === 'upload' && v.sti) supabase.storage.from(BUCKET).remove([v.sti]).catch(() => {})
  }

  function vælgFraSag(valgte) {
    opdater(l => {
      const har = new Set(l.map(x => x.sti).filter(Boolean))
      return [...l, ...valgte.filter(u => !har.has(u.dropbox_path)).map(u => ({
        id: `sag-${u.id}`, filnavn: u.filnavn, sti: u.dropbox_path, stoerrelse: null, kilde: 'sag', status: 'klar'
      }))]
    })
    setVisSag(false)
  }

  const kendt = value.reduce((s, v) => s + (v.stoerrelse || 0), 0)
  const forStor = kendt > MAX_VEDHAEFT_MB * 1048576

  return (
    <div
      onDragOver={e => { e.preventDefault(); if (!disabled) setTræk(true) }}
      onDragLeave={() => setTræk(false)}
      onDrop={e => { e.preventDefault(); setTræk(false); if (!disabled) tilføjFiler(e.dataTransfer.files) }}
      style={{ marginTop: 8, padding: træk ? 10 : 0, border: træk ? '2px dashed var(--pr)' : '2px dashed transparent', borderRadius: 8 }}>
      <input ref={input} type="file" multiple hidden onChange={e => tilføjFiler(e.target.files)} />
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
        <button type="button" className="btn btn-outline btn-sm" onClick={() => input.current?.click()} disabled={disabled}>📎 Vedhæft filer</button>
        {sagIds.length > 0 && <button type="button" className="btn btn-outline btn-sm" onClick={() => setVisSag(v => !v)} disabled={disabled}>📷 Fra sagen</button>}
        {træk && <span style={{ fontSize: 12, color: 'var(--pr)' }}>Slip filerne her</span>}
        {!træk && value.length === 0 && <span style={{ fontSize: 11, color: 'var(--muted)' }}>eller træk filer herind</span>}
      </div>

      {visSag && <SagBilleder sagIds={sagIds} valgt={new Set(value.map(v => v.sti))} onVælg={vælgFraSag} onLuk={() => setVisSag(false)} />}

      {value.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
          {value.map(v => (
            <div key={v.id} title={v.fejl || v.filnavn}
              style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '4px 8px', borderRadius: 6, fontSize: 12, maxWidth: '100%',
                border: `1px solid ${v.status === 'fejl' ? 'var(--red, #c0392b)' : 'var(--brd)'}`, background: 'var(--bg)' }}>
              <span>{v.status === 'uploader' ? '⏳' : v.status === 'fejl' ? '⚠' : erBillede(v.filnavn) ? '🖼' : '📄'}</span>
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 220 }}>{v.filnavn}</span>
              <span style={{ color: 'var(--muted)' }}>{v.status === 'uploader' ? 'uploader...' : v.status === 'fejl' ? 'fejl' : fmtStr(v.stoerrelse)}</span>
              <button type="button" onClick={() => fjern(v)} disabled={disabled}
                style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'var(--muted)', padding: 0, fontSize: 13 }} aria-label="Fjern">✕</button>
            </div>
          ))}
        </div>
      )}
      {value.some(v => v.status === 'fejl') && <div style={{ fontSize: 11, color: 'var(--red, #c0392b)', marginTop: 4 }}>En eller flere filer kunne ikke uploades. Fjern dem og prøv igen.</div>}
      {forStor && <div style={{ fontSize: 11, color: 'var(--red, #c0392b)', marginTop: 4 }}>Filerne fylder {fmtStr(kendt)}. Højst {MAX_VEDHAEFT_MB} MB i alt, ellers afviser mange modtagere mailen.</div>}
    </div>
  )
}

// Liste over sagens billeder og filer (ikke RAW) med afkrydsning
function SagBilleder({ sagIds, valgt, onVælg, onLuk }) {
  const [filer, setFiler] = useState(null)
  const [thumbs, setThumbs] = useState({})
  const [markeret, setMarkeret] = useState(new Set())

  useEffect(() => {
    supabase.from('uploads').select('id, sag_id, filnavn, dropbox_path, type, bruger_tag').in('sag_id', sagIds).neq('type', 'raw').order('filnavn')
      .then(async ({ data }) => {
        const liste = (data || []).filter(u => u.dropbox_path && !valgt.has(u.dropbox_path))
        setFiler(liste)
        const billeder = liste.filter(u => erBillede(u.filnavn))
        if (billeder.length) {
          const { data: urls } = await supabase.storage.from(BUCKET).createSignedUrls(billeder.map(u => u.dropbox_path), 3600)
          const t = {}
          ;(urls || []).forEach((r, i) => { if (r.signedUrl) t[billeder[i].id] = r.signedUrl })
          setThumbs(t)
        }
      })
  }, [sagIds.join(',')])

  const skift = id => setMarkeret(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })

  return (
    <div style={{ marginTop: 8, padding: 10, border: '1px solid var(--brd)', borderRadius: 8, background: 'var(--surf)' }}>
      {!filer && <div style={{ fontSize: 12, color: 'var(--muted)' }}>Henter sagens filer...</div>}
      {filer && !filer.length && <div style={{ fontSize: 12, color: 'var(--muted)' }}>Sagen har ingen billeder eller filer endnu.</div>}
      {filer?.length > 0 && (
        <>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6, fontSize: 12 }}>
            <span style={{ color: 'var(--muted)' }}>Vælg filer fra sagen. Store billeder i fuld opløsning fylder meget.</span>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => setMarkeret(markeret.size === filer.length ? new Set() : new Set(filer.map(f => f.id)))}>
              {markeret.size === filer.length ? 'Fravælg alle' : 'Vælg alle'}
            </button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(90px, 1fr))', gap: 6, maxHeight: 260, overflow: 'auto' }}>
            {filer.map(f => (
              <div key={f.id} onClick={() => skift(f.id)} title={f.filnavn}
                style={{ cursor: 'pointer', borderRadius: 6, overflow: 'hidden', border: markeret.has(f.id) ? '2px solid var(--pr)' : '2px solid transparent', background: 'var(--bg)', position: 'relative' }}>
                {thumbs[f.id]
                  ? <img src={thumbs[f.id]} alt="" loading="lazy" style={{ width: '100%', height: 64, objectFit: 'cover', display: 'block' }} />
                  : <div style={{ height: 64, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22 }}>📄</div>}
                <div style={{ fontSize: 10, padding: '2px 4px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.bruger_tag || f.filnavn}</div>
                {markeret.has(f.id) && <div style={{ position: 'absolute', top: 3, right: 3, background: 'var(--pr)', color: '#fff', borderRadius: 10, width: 18, height: 18, fontSize: 11, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>✓</div>}
              </div>
            ))}
          </div>
        </>
      )}
      <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
        <button type="button" className="btn btn-primary btn-sm" disabled={!markeret.size} onClick={() => onVælg(filer.filter(f => markeret.has(f.id)))}>Vedhæft {markeret.size || ''}</button>
        <button type="button" className="btn btn-outline btn-sm" onClick={onLuk}>Luk</button>
      </div>
    </div>
  )
}
