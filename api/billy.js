// Billy regnskab: opretter en fakturakladde med én linje pr. sag.
// Kræver login som administrator. Adgangsnøglen ligger kun i Vercel:
//   BILLY_ACCESS_TOKEN  laves i Billy under Indstillinger → Adgangsnøgler (API)
//   BILLY_PRODUKT       navnet på produktet linjerne bogføres på (standard "Fotografering").
//                       Findes det ikke i Billy, oprettes det.
//   BILLY_BETALINGSFRIST antal dage (standard 8)
//
// Fakturaen oprettes som kladde (state: draft), så den kan ses igennem og godkendes/sendes i Billy.
// Databasen opdateres af frontend bagefter (markér sager som faktureret), ikke her.
import { kraevAdminLogin } from './_lib/mail-login.js'

export const config = { maxDuration: 30 }

const BASE = 'https://api.billysbilling.com/v2'
const TOKEN = process.env.BILLY_ACCESS_TOKEN
const PRODUKT_NAVN = process.env.BILLY_PRODUKT || 'Fotografering'
const BETALINGSFRIST = Number(process.env.BILLY_BETALINGSFRIST || 8)

async function billy(sti, { method = 'GET', body } = {}) {
  const r = await fetch(BASE + sti, {
    method,
    headers: { 'X-Access-Token': TOKEN, 'Content-Type': 'application/json', 'Accept-Language': 'da_DK' },
    body: body ? JSON.stringify(body) : undefined
  })
  const d = await r.json().catch(() => ({}))
  if (!r.ok) {
    const besked = d?.errorMessage || d?.message || (d?.validationErrors && JSON.stringify(d.validationErrors)) || `HTTP ${r.status}`
    throw new Error(`Billy (${method} ${sti.split('?')[0]}): ${besked}`)
  }
  return d
}

async function hentOrganisationId() {
  try {
    const d = await billy('/organization')
    if (d?.organization?.id) return d.organization.id
  } catch (e) {
    console.error('GET /organization fejlede, prøver /user/organizations:', e.message)
  }
  const d = await billy('/user/organizations')
  const id = d?.organizations?.[0]?.id
  if (!id) throw new Error('Kunne ikke finde virksomheden i Billy – tjek adgangsnøglen')
  return id
}

const norm = s => String(s || '').trim().toLowerCase()

async function findEllerOpretKontakt(orgId, kunde) {
  // Allerede koblet til en kontakt i Billy?
  if (kunde.billy_contact_id) {
    try {
      const d = await billy(`/contacts/${encodeURIComponent(kunde.billy_contact_id)}`)
      if (d?.contact?.id) return { id: d.contact.id, ny: false }
    } catch (e) {
      console.error('Gemt Billy-kontakt findes ikke længere, finder igen:', e.message)
    }
  }
  // Match på navn blandt eksisterende kontakter
  const d = await billy(`/contacts?organizationId=${encodeURIComponent(orgId)}&pageSize=1000`)
  const match = (d?.contacts || []).find(c => !c.isArchived && norm(c.name) === norm(kunde.navn))
  if (match) return { id: match.id, ny: false }

  // Opret ny kontakt
  const contact = {
    organizationId: orgId,
    name: kunde.navn,
    type: 'company',
    countryId: 'DK',
    isCustomer: true,
    paymentTermsDays: BETALINGSFRIST
  }
  if (kunde.email) contact.contactPersons = [{ name: kunde.navn, email: kunde.email, isPrimary: true }]
  const ny = await billy('/contacts', { method: 'POST', body: { contact } })
  const id = ny?.contacts?.[0]?.id
  if (!id) throw new Error('Billy oprettede ikke kontakten')
  return { id, ny: true }
}

async function findEllerOpretProdukt(orgId) {
  const d = await billy(`/products?organizationId=${encodeURIComponent(orgId)}&pageSize=1000`)
  const produkter = (d?.products || []).filter(p => !p.isArchived)
  const match = produkter.find(p => norm(p.name) === norm(PRODUKT_NAVN))
  if (match) return match.id
  try {
    const ny = await billy('/products', {
      method: 'POST',
      body: { product: { organizationId: orgId, name: PRODUKT_NAVN, prices: [{ unitPrice: 0, currencyId: 'DKK' }] } }
    })
    const id = ny?.products?.[0]?.id
    if (id) return id
  } catch (e) {
    console.error('Kunne ikke oprette produkt i Billy:', e.message)
  }
  throw new Error(`Opret et produkt der hedder "${PRODUKT_NAVN}" i Billy (Produkter → Opret produkt) og prøv igen`)
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Kun POST' })
  const user = await kraevAdminLogin(req, res, { hvad: 'fakturering' })
  if (!user) return
  if (!TOKEN) return res.status(500).json({ error: 'BILLY_ACCESS_TOKEN mangler i Vercel', ikkeOpsat: true })

  const { kunde, linjer, dato } = req.body || {}
  if (!kunde?.navn) return res.status(400).json({ error: 'Kunden mangler' })
  const gyldige = (Array.isArray(linjer) ? linjer : [])
    .map(l => ({ beskrivelse: String(l.beskrivelse || '').slice(0, 2000), pris: Number(l.pris) }))
    .filter(l => l.beskrivelse && Number.isFinite(l.pris))
  if (gyldige.length === 0) return res.status(400).json({ error: 'Ingen fakturalinjer' })

  try {
    const orgId = await hentOrganisationId()
    const [kontakt, produktId] = await Promise.all([findEllerOpretKontakt(orgId, kunde), findEllerOpretProdukt(orgId)])
    const entryDate = /^\d{4}-\d{2}-\d{2}$/.test(dato || '') ? dato : new Date().toISOString().slice(0, 10)
    const svar = await billy('/invoices', {
      method: 'POST',
      body: {
        invoice: {
          organizationId: orgId,
          contactId: kontakt.id,
          entryDate,
          paymentTermsDays: BETALINGSFRIST,
          currencyId: 'DKK',
          state: 'draft',
          taxMode: 'excl',
          lines: gyldige.map(l => ({ productId: produktId, description: l.beskrivelse, quantity: 1, unitPrice: l.pris }))
        }
      }
    })
    const faktura = svar?.invoices?.[0]
    if (!faktura?.id) throw new Error('Billy oprettede ikke fakturaen')
    return res.status(200).json({ fakturaId: faktura.id, fakturaNr: faktura.invoiceNo || null, contactId: kontakt.id, nyKontakt: kontakt.ny })
  } catch (e) {
    console.error('Billy-fejl:', e)
    return res.status(502).json({ error: e.message || 'Billy svarede ikke' })
  }
}
