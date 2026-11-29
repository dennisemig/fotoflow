import { supabase } from './supabase'
import { markerSelgerKontaktet } from './selger'
import { datoTekst } from './ledighed'

// Standardtekst til sælger. datoer = forslag fra hentLedigeDatoer (src/lib/ledighed.js).
// Dennis kan rette teksten i dialogen før den sendes.
export function standardSelgerSms(sag, datoer = []) {
  const fornavn = String(sag?.selger_navn || '').trim().split(/\s+/)[0]
  const adresse = String(sag?.adresse || '').split(',')[0].trim() || 'din bolig'
  const maegler = sag?.maegler_firma ? ` for ${sag.maegler_firma}` : ''
  const forslag = datoer.length
    ? `Jeg kan tilbyde:\n${datoer.map(d => '- ' + datoTekst(d)).join('\n')}\n\nPasser en af dem? Ellers skriv gerne hvornår det passer dig.`
    : 'Hvornår passer det dig? Skriv gerne et par datoer og tidspunkter, så finder vi en tid.'
  return `Hej${fornavn ? ' ' + fornavn : ''}

Jeg er fotograf hos Vania og skal fotografere ${adresse}${maegler}. ${forslag}

Mvh Dennis Emig, Vania
+45 4245 5471`
}

// Tegn der kan sendes som almindelig SMS (GSM 03.38). Andre tegn (fx emoji) gør SMS'en til unicode, hvor der er færre tegn pr. SMS.
const GSM = '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà'
const GSM_EXT = '^{}\\[~]|€'

// Antal tegn og hvor mange SMS'er (og dermed betaling) teksten bliver til
export function smsLaengde(tekst) {
  const chars = [...String(tekst || '')]
  const gsm = chars.every(c => GSM.includes(c) || GSM_EXT.includes(c))
  const laengde = gsm ? chars.reduce((n, c) => n + (GSM_EXT.includes(c) ? 2 : 1), 0) : chars.length
  const [en, flere] = gsm ? [160, 153] : [70, 67]
  const antal = laengde === 0 ? 0 : laengde <= en ? 1 : Math.ceil(laengde / flere)
  return { laengde, antal, unicode: !gsm }
}

export async function sendSms(til, tekst) {
  const { data: { session } } = await supabase.auth.getSession()
  const r = await fetch('/api/sms', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {})
    },
    body: JSON.stringify({ til, tekst })
  })
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw Object.assign(new Error(d.error || `Fejl ${r.status}`), { ikkeOpsat: d.ikkeOpsat })
  return d
}

// Sender SMS'en og markerer sælger som kontaktet. Returnerer selger_kontaktet_at.
export async function sendSmsTilSelger(sag, tekst) {
  await sendSms(sag.selger_telefon, tekst)
  return markerSelgerKontaktet(sag.id, true)
}
