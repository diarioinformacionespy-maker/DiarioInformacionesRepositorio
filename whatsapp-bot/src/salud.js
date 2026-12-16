// Salud del bot, para controlarlo desde WhatsApp sin entrar al servidor.
// - "#estado" (desde un número de gerencia o el del programador): cómo está el bot ahora.
// - Si estuvo sin conexión más de 5 minutos, al volver le avisa al programador cuánto duró la caída.
// - Opcional (SALUD_BUEN_DIA=1): un "buen día" diario al programador a SALUD_HORA con el resumen de ayer.
import { readFileSync, writeFileSync } from 'node:fs'
import { poolCompleto } from './pool.js'

const ARCHIVO = './data/salud.json'
const PROGRAMADOR = (process.env.PROGRAMADOR_NUMERO || '').replace(/\D/g, '')
const HORA = process.env.SALUD_HORA || '07:00'
const inicioProceso = Date.now()
let s = {}
try { s = JSON.parse(readFileSync(ARCHIVO, 'utf8')) } catch {}
s.caidoDesde ||= Date.now() // arrancar también cuenta como "sin conexión" hasta que conecte
const guardar = () => { try { writeFileSync(ARCHIVO, JSON.stringify(s)) } catch {} }
guardar()

const hoyPY = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Asuncion' }).format(new Date())
const horaPY = (t = Date.now()) => new Date(t).toLocaleTimeString('es-PY', { timeZone: 'America/Asuncion', hour: '2-digit', minute: '2-digit', hour12: false })
const fechaHora = (t) => new Date(t).toLocaleString('es-PY', { timeZone: 'America/Asuncion', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
const dur = (ms) => { const m = Math.round(ms / 60000); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min` }
function dia() { const d = hoyPY(); if (s.dia !== d) { s.ayer = s.dia ? { dia: s.dia, msgs: s.msgs || 0, resp: s.resp || 0, errores: s.errores || 0, caidas: s.caidas || 0 } : s.ayer; s.dia = d; s.msgs = 0; s.resp = 0; s.errores = 0; s.caidas = 0 } }

export function mensajeRecibido() { dia(); s.msgs++; s.ultimoMsg = Date.now(); guardar() }
export function respuestaEnviada() { dia(); s.resp++; s.ultimaResp = Date.now(); guardar() }
export function errorIA(texto) { dia(); s.errores++; s.ultimoError = { t: Date.now(), texto: String(texto).slice(0, 120) }; guardar() }
export function desconectado(codigo) { if (!s.caidoDesde) s.caidoDesde = Date.now(); s.ultimoCodigo = codigo; guardar() }

export async function conectado(sock) {
  dia()
  const caida = s.caidoDesde ? Date.now() - s.caidoDesde : 0
  if (caida > 5 * 60_000) {
    s.caidas++
    if (PROGRAMADOR) await sock.sendMessage(`${PROGRAMADOR}@s.whatsapp.net`, {
      text: `⚠️ *Bot de WhatsApp:* estuve sin conexión desde las ${fechaHora(s.caidoDesde)} hasta las ${horaPY()} (${dur(caida)}). Ya estoy funcionando de nuevo.`,
    }).catch(() => {})
  }
  s.caidoDesde = 0
  s.conectadoDesde = Date.now()
  guardar()
}

export function estadoTexto() {
  dia()
  const pool = poolCompleto()
  const L = ['🤖 *Estado del bot*', '',
    `✅ Conectado desde las ${s.conectadoDesde ? fechaHora(s.conectadoDesde) : '?'} (programa iniciado hace ${dur(Date.now() - inicioProceso)})`,
    `💬 Hoy: ${s.msgs} mensajes recibidos · ${s.resp} respondidos${s.errores ? ` · ⚠️ ${s.errores} errores de la IA` : ''}`,
    `🕐 Último mensaje: ${s.ultimoMsg ? fechaHora(s.ultimoMsg) : '—'} · última respuesta: ${s.ultimaResp ? fechaHora(s.ultimaResp) : '—'}`]
  if (s.caidas) L.push(`🔌 Caídas de conexión hoy: ${s.caidas}`)
  if (s.ultimoError && Date.now() - s.ultimoError.t < 86400_000) L.push(`❗ Último error: ${fechaHora(s.ultimoError.t)} — ${s.ultimoError.texto}`)
  L.push(`📅 Copia del Pool: ${pool?.actualizado ? fechaHora(new Date(pool.actualizado).getTime()) : 'no leída'}`)
  return L.join('\n')
}

// "buen día" diario al programador
let sockActual = null, iniciado = false
export function iniciarSalud(sock) {
  sockActual = sock
  if (iniciado || !PROGRAMADOR || process.env.SALUD_BUEN_DIA !== '1') return // apagado salvo SALUD_BUEN_DIA=1
  iniciado = true
  setInterval(async () => {
    const hoy = hoyPY()
    if (horaPY() < HORA || s.buenDia === hoy || !sockActual) return
    s.buenDia = hoy; dia(); guardar()
    const a = s.ayer && s.ayer.dia !== hoy ? s.ayer : null
    const texto = `☀️ *Bot funcionando.*${a ? ` Ayer: ${a.msgs} mensajes, ${a.resp} respondidos${a.errores ? `, ${a.errores} errores de la IA` : ''}${a.caidas ? `, ${a.caidas} caídas de conexión` : ''}.` : ''}\nPara ver el estado en cualquier momento, escríbame *#estado*.`
    await sockActual.sendMessage(`${PROGRAMADOR}@s.whatsapp.net`, { text: texto }).catch(() => {})
  }, 60_000)
}
