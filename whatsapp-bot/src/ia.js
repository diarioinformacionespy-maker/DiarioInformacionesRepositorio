// Conexión con la IA.
// - Respuestas: Claude (si hay ANTHROPIC_API_KEY en el .env); si Claude falla, se intenta con Gemini como respaldo.
// - Notas de voz: Gemini (la API de Claude no recibe audio).
import { readFileSync } from 'node:fs'
import Anthropic from '@anthropic-ai/sdk'
import { contextoFechas } from './fechas.js'
import { reglasProgramador } from './memoria.js'

const CONOCIMIENTO = readFileSync(new URL('../conocimiento.md', import.meta.url), 'utf8')
const GEMINI_KEY = process.env.GEMINI_API_KEY || ''
const CLAUDE_MODELO = process.env.CLAUDE_MODELO || 'claude-opus-5-5'
const CLAUDE_ESFUERZO = process.env.CLAUDE_ESFUERZO || 'low' // chat corto: con "low" alcanza
const claude = process.env.ANTHROPIC_API_KEY ? new Anthropic({ timeout: 60_000, maxRetries: 2 }) : null
// Modelos a probar en orden: si uno está saturado (503) o sin cuota (429), se pasa al siguiente.
const GEMINI_MODELOS = (process.env.GEMINI_MODELOS || 'gemini-3.1-flash-lite,gemini-2.5-flash,gemini-flash-lite-latest,gemini-flash-latest')
  .split(',').map((s) => s.trim()).filter(Boolean)

export const MARCA_DERIVAR = '[DERIVAR]'
export const MARCA_EJEMPLAR = '[BUSCAR_EJEMPLAR: '
export const MARCA_ASAMBLEA = '[VERIFICAR_ASAMBLEA: '
export const MARCA_UBICACION = '[UBICACION]'
export const MARCA_DIA = '[VER_DIA: '

// Instrucciones de atención: instrucciones.md (se edita ese archivo, no el código).
// Información del diario: conocimiento.md. Los datos bancarios van aparte, en datos_privados.md
// (solo en el servidor, fuera del repositorio), y reemplazan la línea {{DATOS_BANCARIOS}}.
const leerTexto = (f) => { try { return readFileSync(new URL('../' + f, import.meta.url), 'utf8').replace(/\s+$/, '') } catch { return '' } }
function instruccionesFijas() {
  const instr = leerTexto('instrucciones.md')
  const banco = leerTexto('datos_privados.md') || '  - (Los datos de la cuenta se los enviamos por correo con el presupuesto.)'
  const con = CONOCIMIENTO.replace('{{DATOS_BANCARIOS}}', banco)
  const reglas = reglasProgramador()
  return `${instr}\n\nINFORMACIÓN DEL DIARIO\n${con}${reglas ? '\n\n' + reglas : ''}`
}

// Lo que cambia en cada mensaje va aparte, para que lo fijo quede en la caché de Claude.
function instruccionesVariables(nombre) {
  return `CLIENTE
Nombre de WhatsApp del cliente: ${nombre ? '"' + nombre + '"' : '(no tiene nombre)'}

FECHAS
${contextoFechas()}`
}
const instrucciones = (nombre) => instruccionesFijas() + '\n\n' + instruccionesVariables(nombre)

// historial: [{ rol: 'cliente' | 'diario', texto }]
const esperar = (ms) => new Promise((r) => setTimeout(r, ms))

async function llamarGemini(modelo, cuerpo) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent`
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': GEMINI_KEY },
    body: cuerpo,
    signal: AbortSignal.timeout(Number(process.env.IA_TIMEOUT_MS || 20_000)),
  })
  if (res.ok) { console.log(`   IA: respondió ${modelo}`); return res.json() }
  const err = new Error(`Gemini (${modelo}) respondió ${res.status}: ${(await res.text()).slice(0, 200)}`)
  err.reintentable = [429, 500, 503, 504].includes(res.status) || res.status === 404
  throw err
}

// Prueba los modelos en orden (hasta 2 vueltas, con una pausa entre vueltas).
async function llamarConRespaldo(cuerpo) {
  let ultimoError
  for (let vuelta = 0; vuelta < 2; vuelta++) {
    if (vuelta) await esperar(4000)
    for (const modelo of GEMINI_MODELOS) {
      try { return await llamarGemini(modelo, cuerpo) } catch (err) {
        let e = err
        if (e.name === 'TimeoutError' || e.name === 'AbortError' || !(e instanceof Error) || e.reintentable === undefined) {
          // tiempo agotado o error de red: se prueba el siguiente modelo
          e = Object.assign(new Error(`Gemini (${modelo}) no respondió: ${err.name || ''} ${err.message || ''}`.trim()), { reintentable: true })
        }
        ultimoError = e
        console.error('   ' + e.message.split('\n')[0])
        if (!e.reintentable) throw e
      }
    }
  }
  throw ultimoError
}

// Transcribe una nota de voz de WhatsApp. Devuelve el texto, o null si no se entiende.
export async function transcribirAudio(buffer, mimetype) {
  if (!GEMINI_KEY) throw new Error('Falta GEMINI_API_KEY en el .env')
  const cuerpo = JSON.stringify({
    contents: [{
      role: 'user',
      parts: [
        { inline_data: { mime_type: String(mimetype || 'audio/ogg').split(';')[0].trim(), data: buffer.toString('base64') } },
        { text: 'Transcribí textualmente esta nota de voz de WhatsApp (español de Paraguay; puede tener palabras en guaraní). Devolvé SOLO la transcripción, sin comillas ni comentarios. Si no se entiende nada o no hay voz, devolvé exactamente: [INAUDIBLE]' },
      ],
    }],
    generationConfig: { temperature: 0, maxOutputTokens: 2048 },
  })
  const json = await llamarConRespaldo(cuerpo)
  const t = json.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('').trim()
  if (!t || t.includes('[INAUDIBLE]')) return null
  return t
}

async function responderClaude(historial, nombre) {
  const mensajes = historial.map((m) => ({ role: m.rol === 'cliente' ? 'user' : 'assistant', content: m.texto }))
  while (mensajes.length && mensajes.at(-1).role === 'assistant') mensajes.pop() // la conversación tiene que terminar en el cliente
  const r = await claude.beta.messages.create({
    model: CLAUDE_MODELO,
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default', // si el modelo declina por seguridad, la API reintenta sola con otro modelo
    output_config: { effort: CLAUDE_ESFUERZO },
    system: [
      { type: 'text', text: instruccionesFijas(), cache_control: { type: 'ephemeral' } },
      { type: 'text', text: instruccionesVariables(nombre) },
    ],
    messages: mensajes,
  })
  if (r.stop_reason === 'refusal') throw new Error('Claude declinó responder (' + (r.stop_details?.category || 'sin categoría') + ')')
  const texto = r.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim()
  if (!texto) throw new Error('Claude no devolvió texto (stop_reason ' + r.stop_reason + ')')
  const u = r.usage || {}
  console.log(`   IA: respondió ${r.model} (entrada ${u.input_tokens}, caché ${u.cache_read_input_tokens || 0}, salida ${u.output_tokens})`)
  return texto
}

async function responderGemini(historial, nombre) {
  if (!GEMINI_KEY) throw new Error('Falta GEMINI_API_KEY en el .env')
  const cuerpo = JSON.stringify({
    systemInstruction: { parts: [{ text: instrucciones(nombre) }] },
    contents: historial.map((m) => ({ role: m.rol === 'cliente' ? 'user' : 'model', parts: [{ text: m.texto }] })),
    generationConfig: { temperature: 0.4, maxOutputTokens: 1024 },
  })
  const json = await llamarConRespaldo(cuerpo)
  const texto = json.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('').trim()
  if (!texto) throw new Error('Gemini no devolvió texto: ' + JSON.stringify(json).slice(0, 300))
  return texto
}

export async function responderIA(historial, nombre = '') {
  let texto
  if (claude) {
    try { texto = await responderClaude(historial, nombre) } catch (e) {
      const detalle = e instanceof Anthropic.APIError ? `${e.status} ${e.message}` : e.message
      console.error('   Claude:', String(detalle).slice(0, 200))
      if (!GEMINI_KEY) throw e
      console.error('   → se intenta con Gemini')
      texto = await responderGemini(historial, nombre)
    }
  } else {
    texto = await responderGemini(historial, nombre)
  }
  const derivar = texto.includes(MARCA_DERIVAR)
  const ubicacion = texto.includes(MARCA_UBICACION)
  const buscar = texto.match(/\[BUSCAR_EJEMPLAR:\s*([^\]]+)\]/)?.[1]?.trim() || null
  const dia = texto.match(/\[VER_DIA:\s*(\d{4}-\d{2}-\d{2})\s*\]/)?.[1] || null
  const asamblea = texto.match(/\[VERIFICAR_ASAMBLEA:\s*(\d{4}-\d{2}-\d{2})\s*\]/)?.[1] || null
  const limpio = texto
    .replaceAll(MARCA_DERIVAR, '')
    .replaceAll(MARCA_UBICACION, '')
    .replace(/\[BUSCAR_EJEMPLAR:[^\]]*\]/g, '')
    .replace(/\[VERIFICAR_ASAMBLEA:[^\]]*\]/g, '')
    .replace(/\[VER_DIA:[^\]]*\]/g, '')
    .replace(/\*\*(.+?)\*\*/g, '*$1*') // **negrita** (Markdown) → *negrita* (WhatsApp)
    .replace(/[*_]+(\S+@\S+\.\w+|https?:\/\/\S+?)[*_]+/g, '$1') // correos y enlaces sin negrita (si no, el enlace se rompe)
    .replace(/^#{1,6}\s*/gm, '') // sin títulos con #
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return { texto: limpio, derivar, buscar, asamblea, ubicacion, dia }
}
