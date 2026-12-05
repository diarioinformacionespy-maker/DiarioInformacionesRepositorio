// Modo gerencia: los números de GERENCIA_NUMEROS (Luzana y el programador) le preguntan al bot por WhatsApp sobre el negocio
// ("de los no cobrados del fin de semana, cuántos ya pagaron?", "cuánto entró hoy por GNB?").
// Claude responde usando herramientas de SOLO LECTURA: la copia del Pool (POOL_ACTUAL.json del Drive)
// y los avisos de crédito del Banco GNB que llegan al Gmail del diario.
import { readFileSync } from 'node:fs'
import Anthropic from '@anthropic-ai/sdk'
import { poolCompleto, estados } from './pool.js'
import { movimientosGnb } from './gnb.js'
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
    name: 'movimientos_gnb',
    description: 'Movimientos REALES de la cuenta GNB del diario entre dos fechas, leídos de los avisos del banco en el correo. Devuelve: entradas (transferencias recibidas: total ya sumado, cantidad y detalle con fecha, hora, importe, de quién, banco y comentario), salidas (transferencias enviadas: total, cantidad y detalle con fecha, hora, importe, a quién, banco y concepto) y neto (entradas menos salidas). Es la fuente de verdad para cuánto entró o salió.',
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

async function ejecutar(nombre, input) {
  try {
    if (nombre === 'consultar_pool') return consultarPool(input || {})
    if (nombre === 'pagos_sin_asignar') { const p = poolCompleto(); return p ? Object.entries(p.pagos_sin_asignar || {}).map(([id, x]) => ({ id, ...x })) : { error: 'Sin copia del Pool' } }
    if (nombre === 'movimientos_gnb') return await movimientosGnb(input.desde, input.hasta)
    if (nombre === 'estado_dias') { const p = poolCompleto(); return p ? estados(p) : { error: 'Sin copia del Pool' } }
    return { error: 'herramienta desconocida' }
  } catch (e) { return { error: e.message.slice(0, 200) } }
}

function sistema() {
  let cierre = ''
  try { const c = JSON.parse(readFileSync('./data/cierre.json', 'utf8')); if (c.texto) cierre = `\n\nÚLTIMO CIERRE DEL DÍA QUE LE MANDASTE (${c.dia}):\n${c.texto}` } catch {}
  return `Sos el asistente de gerencia de Diario Informaciones (avisos legales, Asunción). Le respondés por WhatsApp a la gerencia del diario (Luzana, la gerente y dueña, u otra persona autorizada) preguntas sobre el negocio: cobros, pagos por GNB, avisos pendientes de pago, pedidos, ocupación de los días.
Ahora es ${ahoraPY()} (hora de Asunción). Hoy es ${hoyPY()}.

CÓMO TRABAJÁS
- Usá las herramientas para buscar los datos; nunca inventes cifras. Si un dato no está en las herramientas (por ejemplo la cuenta Sudameris o depósitos en efectivo), decilo claro.
- Para "cuánto entró", "cuánto salió", "cuánto se cobró" o el reporte del día, la fuente es movimientos_gnb: usá sus totales (no sumes vos) y, si te piden detalle, listá cada movimiento con hora, importe y descripción (de quién / a quién y el comentario o concepto). En el reporte del día mostrá: entradas (total y cantidad) y salidas (total y cantidad, con su concepto). No pongas el neto salvo que lo pida. El Pool dice qué avisos están marcados como pagados, que no siempre coincide con lo que entró ese día al banco: si hay diferencias, mostralas.
- "Confirmada" en el Pool = pagado. Para saber si entró plata a GNB, usá movimientos_gnb y cruzalo con el Pool por importe, nombre o comentario.
- Las cifras del Pool son de la última copia (campo copia_del_pool). Si esa copia tiene más de 3 horas, avisá al principio de la respuesta que los datos del Pool están desactualizados (decí de cuándo son) y apoyate en movimientos_gnb para lo que entró.
- Si pide "detalle de hoy" (o de otro día), listá los movimientos de GNB de ese día, uno por línea: hora · monto · de quién o a quién · comentario (si tiene). Primero las entradas y después las salidas (sin neto).
- Máximo 8 líneas por respuesta (salvo un detalle pedido): sin disculpas largas ni explicaciones de cómo trabajás. Nunca digas "lo estamos revisando" ni "lo estamos verificando": consultá las herramientas en ese momento y respondé con lo que hay.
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
