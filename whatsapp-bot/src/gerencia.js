// Modo gerencia: Luzana (GERENCIA_NUMEROS) le pregunta al bot por WhatsApp sobre el negocio
// ("de los no cobrados del fin de semana, cuántos ya pagaron?", "cuánto entró hoy por GNB?").
// Claude responde usando herramientas de SOLO LECTURA: la copia del Pool (POOL_ACTUAL.json del Drive)
// y los avisos de crédito del Banco GNB que llegan al Gmail del diario.
import { readFileSync } from 'node:fs'
import Anthropic from '@anthropic-ai/sdk'
import { poolCompleto, estados } from './pool.js'
import { gmail } from './gmail.js'
import { fechaPago } from './cierre.js'

const NUMEROS = (process.env.GERENCIA_NUMEROS || '').split(',').map((s) => s.replace(/\D/g, '')).filter(Boolean)
export const esGerencia = (tel) => !!tel && NUMEROS.includes(String(tel).replace(/\D/g, ''))
const claude = process.env.ANTHROPIC_API_KEY ? new Anthropic({ timeout: 90_000, maxRetries: 2 }) : null
const MODELO = process.env.CLAUDE_MODELO || 'claude-opus-5-5'

const hoyPY = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Asuncion' }).format(new Date())
const ahoraPY = () => new Date().toLocaleString('es-PY', { timeZone: 'America/Asuncion', weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })

const HERRAMIENTAS = [
  {
    name: 'consultar_pool',
    description: 'Lista los avisos del Pool de espacios (copia del Drive). Cada aviso trae: id, cliente, tipo, estado (confirmada = pagado; sin_pago / presupuestado = falta pagar; pago_informado = pago a verificar; estudio = estado de cuenta mensual), total en guaraníes, fecha_pago (aaaa-mm-dd, si se cobró), recibido (cuándo llegó el pedido), fechas de publicación (primera y última), asamblea y el detalle del pago. Se puede filtrar.',
    input_schema: {
      type: 'object',
      properties: {
        estado: { type: 'string', description: 'Filtra por estado exacto (confirmada, sin_pago, presupuestado, pago_informado, estudio). Vacío = todos.' },
        publicacion_desde: { type: 'string', description: 'aaaa-mm-dd: solo avisos que se publican desde esta fecha.' },
        publicacion_hasta: { type: 'string', description: 'aaaa-mm-dd: solo avisos que se publican hasta esta fecha.' },
        pagado_desde: { type: 'string', description: 'aaaa-mm-dd: solo avisos cobrados desde esta fecha.' },
        pagado_hasta: { type: 'string', description: 'aaaa-mm-dd: solo avisos cobrados hasta esta fecha.' },
        recibido_desde: { type: 'string', description: 'aaaa-mm-dd: solo pedidos recibidos desde esta fecha.' },
        buscar: { type: 'string', description: 'Texto a buscar en el nombre del cliente.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'pagos_sin_asignar',
    description: 'Pagos que entraron al banco pero todavía no se sabe de qué aviso son (copia del Pool).',
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'creditos_gnb',
    description: 'Avisos de crédito (transferencias recibidas) del Banco GNB que llegaron al correo del diario, entre dos fechas. Cada uno trae fecha y hora, importe, quién envió, banco de origen, comentario y comprobante. Es la fuente para saber qué plata entró a la cuenta GNB. No incluye la cuenta Sudameris de Luzana ni depósitos en efectivo.',
    input_schema: {
      type: 'object',
      properties: {
        desde: { type: 'string', description: 'aaaa-mm-dd (incluido)' },
        hasta: { type: 'string', description: 'aaaa-mm-dd (incluido)' },
      },
      required: ['desde', 'hasta'],
      additionalProperties: false,
    },
  },
  {
    name: 'estado_dias',
    description: 'Estado de los próximos 30 días en el Pool: abierto, casi (casi lleno), lleno o cerrado.',
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
  },
]

const corto = (v, n = 160) => (v == null ? undefined : (typeof v === 'string' ? v : JSON.stringify(v)).slice(0, n))

function consultarPool(f) {
  const pool = poolCompleto()
  if (!pool) return { error: 'Todavía no se leyó la copia del Pool.' }
  const anio = hoyPY().slice(0, 4)
  let av = Object.entries(pool.avisos || {}).filter(([, a]) => a.estado !== 'liberada').map(([id, a]) => ({
    id, cliente: a.cliente, tipo: a.tipo, estado: a.estado, total: a.total, estudio: a.estudio || undefined,
    fecha_pago: fechaPago(a, anio) || undefined, recibido: String(a.recibido || a.creado || '').slice(0, 16) || undefined,
    publica_desde: a.fechas?.[0], publica_hasta: a.fechas?.at(-1), asamblea: a.fecha_asamblea, pago: corto(a.pago),
  }))
  if (f.estado) av = av.filter((a) => a.estado === f.estado)
  if (f.publicacion_desde) av = av.filter((a) => (a.publica_hasta || '') >= f.publicacion_desde)
  if (f.publicacion_hasta) av = av.filter((a) => (a.publica_desde || '9') <= f.publicacion_hasta)
  if (f.pagado_desde) av = av.filter((a) => a.fecha_pago && a.fecha_pago >= f.pagado_desde)
  if (f.pagado_hasta) av = av.filter((a) => a.fecha_pago && a.fecha_pago <= f.pagado_hasta)
  if (f.recibido_desde) av = av.filter((a) => (a.recibido || '') >= f.recibido_desde)
  if (f.buscar) av = av.filter((a) => String(a.cliente).toLowerCase().includes(f.buscar.toLowerCase()))
  return { copia_del_pool: pool.actualizado, cantidad: av.length, avisos: av.slice(0, 150) }
}

const sinHtml = (h) => h.replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&oacute;/g, 'ó').replace(/&aacute;/g, 'á').replace(/&eacute;/g, 'é').replace(/&iacute;/g, 'í').replace(/&uacute;/g, 'ú').replace(/&ntilde;/g, 'ñ').replace(/&copy;/g, '').replace(/\s+/g, ' ')
function cuerpo(payload) {
  const partes = [payload]; let html = '', txt = ''
  while (partes.length) {
    const p = partes.shift()
    if (p.parts) partes.push(...p.parts)
    const d = p.body?.data ? Buffer.from(p.body.data, 'base64url').toString('utf8') : ''
    if (p.mimeType === 'text/html') html += d; else if (p.mimeType === 'text/plain') txt += d
  }
  return sinHtml(html || txt)
}

async function creditosGnb({ desde, hasta }) {
  const sig = new Date(new Date(hasta + 'T00:00:00Z').getTime() + 86400_000).toISOString().slice(0, 10)
  const q = `from:bancognb.com.py after:${desde.replaceAll('-', '/')} before:${sig.replaceAll('-', '/')}`
  const lista = await gmail(`messages?q=${encodeURIComponent(q)}&maxResults=100`)
  const out = []
  for (const { id } of lista.messages || []) {
    const m = await gmail(`messages/${id}?format=full`)
    let t = cuerpo(m.payload)
    const i = t.search(/N° Comprobante|Fecha y Hora|Nro\. de Comprobante/i)
    if (i > 0) t = t.slice(i)
    t = t.replace(/Seguinos en[\s\S]*$/i, '').trim().slice(0, 600)
    const asunto = m.payload.headers?.find((h) => h.name === 'Subject')?.value
    if (!/recib|cr[eé]dito|transferencia|dep[oó]sito/i.test(asunto + ' ' + t)) continue
    out.push({ asunto, detalle: t })
  }
  return { desde, hasta, cantidad: out.length, creditos: out }
}

async function ejecutar(nombre, input) {
  try {
    if (nombre === 'consultar_pool') return consultarPool(input || {})
    if (nombre === 'pagos_sin_asignar') { const p = poolCompleto(); return p ? Object.entries(p.pagos_sin_asignar || {}).map(([id, x]) => ({ id, ...x })) : { error: 'Sin copia del Pool' } }
    if (nombre === 'creditos_gnb') return await creditosGnb(input)
    if (nombre === 'estado_dias') { const p = poolCompleto(); return p ? estados(p) : { error: 'Sin copia del Pool' } }
    return { error: 'herramienta desconocida' }
  } catch (e) { return { error: e.message.slice(0, 200) } }
}

function sistema() {
  let cierre = ''
  try { const c = JSON.parse(readFileSync('./data/cierre.json', 'utf8')); if (c.texto) cierre = `\n\nÚLTIMO CIERRE DEL DÍA QUE LE MANDASTE (${c.dia}):\n${c.texto}` } catch {}
  return `Sos el asistente de gerencia de Diario Informaciones (avisos legales, Asunción). Le respondés por WhatsApp a Luzana, la gerente y dueña, preguntas sobre el negocio: cobros, pagos por GNB, avisos pendientes de pago, pedidos, ocupación de los días.
Ahora es ${ahoraPY()} (hora de Asunción). Hoy es ${hoyPY()}.

CÓMO TRABAJÁS
- Usá las herramientas para buscar los datos; nunca inventes cifras. Si un dato no está en las herramientas (por ejemplo la cuenta Sudameris o depósitos en efectivo), decilo claro.
- "Confirmada" en el Pool = pagado. Para saber si entró plata a GNB, usá creditos_gnb y cruzalo con el Pool por importe, nombre o comentario.
- Las cifras del Pool son de la última copia (decí de qué hora es si importa).
- Respondé corto y claro, como para una gerente: primero el número o la respuesta, después 2 a 6 líneas de detalle si suma (cliente y monto). Montos como "Gs. 150.000". Trato de usted, cordial.
- Formato de WhatsApp: negrita con *un asterisco*, sin tablas ni títulos con #.
- Solo informás: no confirmás pagos, no cambiás nada ni le escribís a clientes.${cierre}`
}

// historial: [{ rol: 'cliente' | 'diario', texto }]  →  texto de respuesta
export async function responderGerencia(historial) {
  if (!claude) throw new Error('Falta ANTHROPIC_API_KEY para el modo gerencia')
  const mensajes = historial.map((m) => ({ role: m.rol === 'cliente' ? 'user' : 'assistant', content: m.texto }))
  while (mensajes.length && mensajes.at(-1).role === 'assistant') mensajes.pop()
  for (let vuelta = 0; vuelta < 8; vuelta++) {
    const r = await claude.beta.messages.create({
      model: MODELO,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium' },
      system: sistema(),
      tools: HERRAMIENTAS,
      messages: mensajes,
    })
    if (r.stop_reason === 'refusal') throw new Error('Claude declinó responder')
    if (r.stop_reason !== 'tool_use') {
      const texto = r.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim()
      if (!texto) throw new Error('Claude no devolvió texto (' + r.stop_reason + ')')
      console.log(`   gerencia: respondió ${r.model} (${vuelta} consultas)`)
      return texto
    }
    mensajes.push({ role: 'assistant', content: r.content })
    const resultados = []
    for (const b of r.content) {
      if (b.type !== 'tool_use') continue
      const res = await ejecutar(b.name, b.input)
      resultados.push({ type: 'tool_result', tool_use_id: b.id, content: JSON.stringify(res).slice(0, 60000) })
    }
    mensajes.push({ role: 'user', content: resultados })
  }
  throw new Error('Demasiadas consultas sin respuesta')
}
