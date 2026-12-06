// Cierre del día para gerencia (Luzana): un resumen macro por WhatsApp, todos los días a CIERRE_HORA.
// Sale de la copia del Pool (POOL_ACTUAL.json): lo cobrado hoy por tipo de aviso, pedidos nuevos,
// pendientes de pago, pagos para verificar y cómo viene mañana. Sin detalles de clientes.
import { readFileSync, writeFileSync } from 'node:fs'
import { poolCompleto, estados } from './pool.js'
import { texto as fechaTexto } from './fechas.js'
import { movimientosGnb } from './gnb.js'

const HORA = process.env.CIERRE_HORA || '18:30'
const DESTINOS = (process.env.CIERRE_DESTINOS || process.env.ALERTAS_DESTINOS || '').split(',').map((s) => s.replace(/\D/g, '')).filter(Boolean)
const DATA = './data/cierre.json'
let sockActual = null, iniciado = false

const hoyPY = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Asuncion' }).format(new Date()) // aaaa-mm-dd
const horaPY = () => new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Asuncion', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date())
const gs = (n) => 'Gs. ' + Math.round(n).toLocaleString('es-PY')
const isoAFecha = (iso) => new Date(iso + 'T00:00:00Z')

// Fecha en que se cobró un aviso (aaaa-mm-dd), sacada del campo "pago" del Pool, que viene en varios formatos
export function fechaPago(a, anio) {
  const p = a.pago
  if (!p) return null
  if (typeof p === 'object' && /^\d{4}-\d{2}-\d{2}/.test(p.fecha || '')) return p.fecha.slice(0, 10)
  const s = typeof p === 'string' ? p : JSON.stringify(p)
  const comp = [...s.matchAll(/\d{6,}(20\d{2})(\d{2})(\d{2})\b/g)].map((m) => `${m[1]}-${m[2]}-${m[3]}`) // los comprobantes terminan en aaaammdd
  if (comp.length) return comp.sort().at(-1)
  const dm = [...s.matchAll(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?\b/g)].map((m) => `${m[3] || anio}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`)
  return dm.length ? dm.sort().at(-1) : null
}

const grupo = (t = '') => {
  t = String(t).toLowerCase()
  if (/marca|licencia|autor/.test(t)) return 'Marcas'
  if (/asamblea/.test(t)) return 'Asambleas'
  if (/sociedad|constituc|estatut/.test(t)) return 'Sociedades y estatutos'
  return 'Otros avisos'
}

export function armarCierre(pool, hoy = hoyPY(), gnb = null) {
  if (!pool) pool = { avisos: {}, dias: {}, sinCopia: true }
  const anio = hoy.slice(0, 4)
  const avisos = Object.values(pool.avisos || {}).filter((a) => a.estado !== 'liberada')
  const pagados = avisos.filter((a) => (a.estado === 'confirmada' || /pagad/.test(a.estado || '')) && !a.estudio && fechaPago(a, anio) === hoy)
  const porGrupo = {}
  for (const a of pagados) { const g = (porGrupo[grupo(a.tipo)] ||= { n: 0, gs: 0 }); g.n++; g.gs += Number(a.total) || 0 }
  const total = pagados.reduce((t, a) => t + (Number(a.total) || 0), 0)
  const nuevos = avisos.filter((a) => String(a.recibido || a.creado || '').slice(0, 10) === hoy).length
  const pend = avisos.filter((a) => ['sin_pago', 'presupuestado'].includes(a.estado))
  const pendGs = pend.reduce((t, a) => t + (Number(a.total) || 0), 0)
  const hace7 = new Date(Date.now() - 7 * 86400_000).toISOString()
  const verificar = avisos.filter((a) => a.estado === 'pago_informado').length +
    Object.values(pool.dias ? pool.pagos_sin_asignar || {} : {}).filter((p) => !p.asignado && String(p.fecha || '') >= hace7.slice(0, 10)).length
  const manana = new Date(isoAFecha(hoy).getTime() + 86400_000).toISOString().slice(0, 10)
  const est = estados(pool)[manana]
  const salenManana = avisos.filter((a) => (a.fechas || []).includes(manana)).length
  const ESTADO = { cerrado: '🔒 edición cerrada', lleno: '🔴 lleno', casi: '🟠 casi lleno', abierto: '🟢 abierto' }
  const copia = pool.actualizado ? new Date(pool.actualizado).toLocaleTimeString('es-PY', { timeZone: 'America/Asuncion', hour: '2-digit', minute: '2-digit' }) : '?'

  // Resumen corto para gerencia: solo cifras. El detalle se pide al bot ("detalle de hoy").
  const L = [`📊 *Cierre del ${fechaTexto(isoAFecha(hoy))}*`, '']
  if (gnb) {
    L.push(`🏦 *GNB:* entró *${gs(gnb.entradas.total)}* (${gnb.entradas.cantidad}) · salió *${gs(gnb.salidas.total)}* (${gnb.salidas.cantidad})`)
  } else L.push('🏦 GNB: no pude leer los movimientos de hoy.')
  const fresca = !pool.sinCopia && String(new Date(pool.actualizado || 0).toLocaleDateString('en-CA', { timeZone: 'America/Asuncion' })) === hoy
  if (fresca) {
    L.push(`💰 Pagados en el Pool: ${pagados.length} ${pagados.length === 1 ? 'aviso' : 'avisos'} · ${gs(total)}`)
    L.push(`⏳ Sin pagar: ${pend.length}${pendGs ? ' (' + gs(pendGs) + ')' : ''} · 💳 A verificar: ${verificar}`)
    L.push(`📨 Pedidos nuevos: ${nuevos} · 📅 Mañana: ${ESTADO[est] || '—'}, salen ${salenManana}`)
  }
  L.push('', 'Para el detalle, escríbame "detalle de hoy".')
  return L.join('\n')
}

export function iniciarCierre(sock) {
  sockActual = sock
  if (iniciado) return
  iniciado = true
  if (!DESTINOS.length || process.env.CIERRE_ACTIVO === '0') return // CIERRE_ACTIVO=0 apaga el cierre del día
  setInterval(async () => {
    try {
      const hoy = hoyPY()
      if (horaPY() < HORA) return
      let enviado = ''
      try { enviado = JSON.parse(readFileSync(DATA, 'utf8')).dia } catch {}
      if (enviado === hoy) return
      const pool = poolCompleto()
      if (!sockActual) return
      let gnb = null
      try { gnb = await movimientosGnb(hoy, hoy) } catch (e) { console.error('📊 Cierre (GNB):', e.message) }
      const texto = armarCierre(pool, hoy, gnb)
      writeFileSync(DATA, JSON.stringify({ dia: hoy, texto }))
      for (const n of DESTINOS) await sockActual.sendMessage(`${n}@s.whatsapp.net`, { text: texto })
      console.log(`📊 cierre del día enviado a ${DESTINOS.join(', ')}`)
    } catch (e) { console.error('📊 Cierre:', e.message) }
  }, 60_000)
}

// Detalle ordenado de los movimientos de GNB de un día (lo pide gerencia con "detalle de hoy").
const nombre = (t) => String(t || '').toLowerCase().replace(/\s+/g, ' ').trim().replace(/(^|\s)\S/g, (c) => c.toUpperCase()).slice(0, 38) || '(sin nombre)'
export function armarDetalle(gnb, dia) {
  const L = [`📋 *Detalle GNB · ${fechaTexto(isoAFecha(dia))}*`, '']
  const bloque = (titulo, lista, quien, nota) => {
    L.push(`${titulo} (${lista.cantidad})`)
    if (!lista.cantidad) { L.push('Ninguna.', ''); return }
    for (const x of lista.detalle) {
      L.push(`${x.hora || '--:--'} · *${gs(x.importe)}* · ${nombre(x[quien])}`)
      const n = String(x[nota] || '').trim()
      if (n && n !== 'NN' && n.length > 2) L.push(`        _${n.slice(0, 60)}_`)
    }
    L.push('')
  }
  bloque(`⬇️ *Entradas: ${gs(gnb.entradas.total)}*`, gnb.entradas, 'de', 'comentario')
  bloque(`⬆️ *Salidas: ${gs(gnb.salidas.total)}*`, gnb.salidas, 'a', 'concepto')
  while (L.at(-1) === '') L.pop()
  return L.join('\n')
}

// "detalle de hoy", "detalle de ayer", "detalle del 28/11" → aaaa-mm-dd (o null si no es un pedido de detalle)
export function diaDeDetalle(texto, hoy = hoyPY()) {
  const t = String(texto).toLowerCase()
  if (!/detalle|movimientos|entradas y salidas/.test(t)) return null
  const base = isoAFecha(hoy).getTime()
  if (/anteayer/.test(t)) return new Date(base - 2 * 86400_000).toISOString().slice(0, 10)
  if (/ayer/.test(t)) return new Date(base - 86400_000).toISOString().slice(0, 10)
  const m = t.match(/(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/)
  if (m) return `${m[3] ? (m[3].length === 2 ? '20' + m[3] : m[3]) : hoy.slice(0, 4)}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  return hoy
}

// ---------- "cuántos avisos hay hoy / el lunes / corriendo" (gerencia) ----------
const DSEM = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado']
const sinTilde = (t) => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

// Devuelve aaaa-mm-dd si el mensaje pregunta por los avisos de un día; si no, null.
export function diaDeAvisos(texto, hoy = hoyPY()) {
  const t = sinTilde(texto)
  if (!/aviso|publicacion|corriendo|vigente|salen|sale /.test(t)) return null
  if (/pagad|cobr|gnb|entro|salio|detalle/.test(t)) return null // eso es plata, no avisos
  const base = isoAFecha(hoy)
  const mas = (n) => new Date(base.getTime() + n * 86400_000).toISOString().slice(0, 10)
  if (/pasado manana/.test(t)) return mas(2)
  if (/manana/.test(t)) return mas(1)
  const m = t.match(/(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/)
  if (m) return `${m[3] ? (m[3].length === 2 ? '20' + m[3] : m[3]) : hoy.slice(0, 4)}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  for (let i = 0; i < 7; i++) if (new RegExp('\\b' + DSEM[i] + '\\b').test(t)) return mas((i - base.getUTCDay() + 7) % 7)
  return hoy
}

const TIPO = (t = '') => { t = String(t).toLowerCase(); return /marca|licencia|autor/.test(t) ? 'marcas' : /asamblea/.test(t) ? 'asambleas' : /sociedad|constituc|estatut/.test(t) ? 'sociedades/estatutos' : 'otros' }
export function armarAvisosDia(pool, dia) {
  if (!pool) return 'Todavía no tengo la copia del Pool. Pruebe de nuevo en unos minutos.'
  const av = Object.values(pool.avisos || {}).filter((a) => a.estado !== 'liberada' && (a.fechas || []).includes(dia))
  const nuevos = av.filter((a) => a.fechas[0] === dia), curso = av.length - nuevos.length
  const porTipo = {}
  for (const a of av) porTipo[TIPO(a.tipo)] = (porTipo[TIPO(a.tipo)] || 0) + 1
  const sinPago = av.filter((a) => ['sin_pago', 'presupuestado', 'pago_informado'].includes(a.estado)).length
  const est = estados(pool)[dia]
  const ESTADO = { cerrado: '🔒 edición cerrada', lleno: '🔴 lleno', casi: '🟠 casi lleno', abierto: '🟢 abierto' }
  const copia = pool.actualizado ? new Date(pool.actualizado).toLocaleString('es-PY', { timeZone: 'America/Asuncion', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '?'
  const L = [`📰 *Avisos del ${fechaTexto(isoAFecha(dia))}*`, '', `*${av.length} avisos* en total`, `   · Empiezan ese día: ${nuevos.length}`, `   · Siguen corriendo: ${curso}`]
  const tipos = Object.entries(porTipo).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${v} ${k}`).join(' · ')
  if (tipos) L.push(`   · ${tipos}`)
  if (sinPago) L.push(`⚠️ ${sinPago} todavía sin pago confirmado`)
  if (est) L.push(`Estado del día: ${ESTADO[est] || est}`)
  L.push('', `_Pool actualizado: ${copia}_`)
  return L.join('\n')
}
