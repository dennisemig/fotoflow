// Lille "ding" når der kommer en ny mail. Lyden laves i browseren (Web Audio),
// så der er ingen lydfil. Kan slås fra på Mails-siden (huskes i browseren).

const KEY = 'fotoflow_mail_lyd'
let ctx = null

export function lydSlaaetTil() {
  try { return localStorage.getItem(KEY) !== '0' } catch { return true }
}

export function saetLyd(til) {
  try { localStorage.setItem(KEY, til ? '1' : '0') } catch {}
  if (til) ding()
}

function hentCtx() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext
    if (!AC) return null
    ctx = new AC()
  }
  return ctx
}

// Browsere tillader først lyd efter et klik/tastetryk på siden – lås op ved første
if (typeof window !== 'undefined') {
  const lås = () => {
    const c = hentCtx()
    if (c && c.state === 'suspended') c.resume().catch(() => {})
    window.removeEventListener('pointerdown', lås)
    window.removeEventListener('keydown', lås)
  }
  window.addEventListener('pointerdown', lås)
  window.addEventListener('keydown', lås)
}

// To bløde toner (som en dørklokke), ca. et halvt sekund
export function ding() {
  const c = hentCtx()
  if (!c) return
  if (c.state === 'suspended') c.resume().catch(() => {})
  const nu = c.currentTime
  ;[[1318.5, 0], [987.8, 0.13]].forEach(([frek, start]) => {
    const osc = c.createOscillator()
    const gain = c.createGain()
    osc.type = 'sine'
    osc.frequency.value = frek
    gain.gain.setValueAtTime(0, nu + start)
    gain.gain.linearRampToValueAtTime(0.18, nu + start + 0.01)
    gain.gain.exponentialRampToValueAtTime(0.001, nu + start + 0.6)
    osc.connect(gain).connect(c.destination)
    osc.start(nu + start)
    osc.stop(nu + start + 0.65)
  })
}
