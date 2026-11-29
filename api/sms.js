// SMS: sender en SMS via GatewayAPI (gatewayapi.com, dansk udbyder).
// Kræver login som administrator (samme tjek som mail-ruten).
// Opsætning i Vercel (Settings → Environment Variables):
//   GATEWAYAPI_TOKEN  API-token fra GatewayAPI (Settings → API Keys → "Token")
//   SMS_AFSENDER      afsender, fx "Vania" (højst 11 tegn) eller 4542455471.
//                     Med et navn kan modtageren ikke svare på SMS'en.
//   SMS_API_URL       valgfri, standard https://gatewayapi.com/rest/mtsms
//                     (konti på gatewayapi.eu bruger https://gatewayapi.eu/rest/mtsms)
import { kraevAdminLogin } from './_lib/mail-login.js'

const TOKEN = process.env.GATEWAYAPI_TOKEN
const AFSENDER = (process.env.SMS_AFSENDER || 'Vania').slice(0, 15)
const API_URL = process.env.SMS_API_URL || 'https://gatewayapi.com/rest/mtsms'

// "42 45 54 71", "+45 4245 5471", "004542455471" → 4542455471
export function normTelefon(t) {
  let n = String(t || '').replace(/[^\d+]/g, '')
  if (n.startsWith('+')) n = n.slice(1)
  else if (n.startsWith('00')) n = n.slice(2)
  if (/^\d{8}$/.test(n)) n = '45' + n
  return /^\d{10,15}$/.test(n) ? n : null
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Kun POST' })
  const user = await kraevAdminLogin(req, res)
  if (!user) return

  if (!TOKEN) return res.status(503).json({ error: 'SMS er ikke sat op endnu (GATEWAYAPI_TOKEN mangler i Vercel)', ikkeOpsat: true })

  const { til, tekst } = req.body || {}
  const msisdn = normTelefon(til)
  const besked = String(tekst || '').trim()
  if (!msisdn) return res.status(400).json({ error: `Ugyldigt telefonnummer: ${til || '(tomt)'}` })
  if (!besked) return res.status(400).json({ error: 'SMS-teksten er tom' })
  if (besked.length > 918) return res.status(400).json({ error: 'SMS-teksten er for lang (højst 918 tegn)' })

  try {
    const r = await fetch(API_URL, {
      method: 'POST',
      headers: { Authorization: `Token ${TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ sender: AFSENDER, message: besked, recipients: [{ msisdn: Number(msisdn) }] })
    })
    const d = await r.json().catch(() => ({}))
    if (!r.ok) {
      console.error('GatewayAPI fejl', r.status, d)
      return res.status(502).json({ error: `SMS-udbyderen afviste beskeden: ${d.message || d.code || r.status}` })
    }
    return res.status(200).json({ ok: true, id: d.ids?.[0] ?? null, til: msisdn })
  } catch (e) {
    console.error('SMS fejl:', e)
    return res.status(502).json({ error: 'Kunne ikke nå SMS-udbyderen: ' + e.message })
  }
}
