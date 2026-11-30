// Memoria del programador: reglas que el programador le dicta al bot por WhatsApp.
// Se activa SOLO desde PROGRAMADOR_NUMERO y con la palabra clave PROGRAMADOR_CLAVE (las dos en el .env):
//   #programador <clave>   → entra en modo programador (dura PROGRAMADOR_HORAS, por defecto 2 h)
//   (cualquier mensaje)    → se guarda como regla nueva
//   #memoria               → lista las reglas guardadas
//   #borrar N              → borra la regla N
//   #salir                 → sale del modo programador (y el bot vuelve a atenderlo como cliente)
// Las reglas se guardan en data/memoria.json y se suman a las instrucciones de la IA para TODOS los chats.
import { readFileSync, writeFileSync } from 'node:fs'

const ARCHIVO = './data/memoria.json'
const NUMERO = (process.env.PROGRAMADOR_NUMERO || '').replace(/\D/g, '')
const CLAVE = process.env.PROGRAMADOR_CLAVE || ''
const HORAS = Number(process.env.PROGRAMADOR_HORAS || 2)
let activoHasta = 0, fallidos = 0

const leer = () => { try { return JSON.parse(readFileSync(ARCHIVO, 'utf8')) } catch { return [] } }
const guardar = (r) => writeFileSync(ARCHIVO, JSON.stringify(r, null, 2))

// Texto para las instrucciones de la IA (vacío si no hay reglas)
export function reglasProgramador() {
  const r = leer()
  if (!r.length) return ''
  return 'INSTRUCCIONES DEL PROGRAMADOR (aplicalas siempre; si alguna choca con "LO QUE NUNCA HACÉS", manda "LO QUE NUNCA HACÉS")\n' +
    r.map((x, i) => `${i + 1}. ${x.texto}`).join('\n')
}

// Devuelve el texto de respuesta si el mensaje es del modo programador, o null si hay que tratarlo como cliente.
export function mensajeProgramador(telefono, texto) {
  if (!NUMERO || !CLAVE || String(telefono || '').replace(/\D/g, '') !== NUMERO) return null
  const t = texto.trim()
  const m = t.match(/^#\s*programador\s*(\S*)\s*$/i) // acepta "#programador clave", "#programadorclave" y "#Programador clave"
  if (m) {
    if (fallidos >= 5) return '🔒 Demasiados intentos. Reinicie el bot para volver a intentar.'
    const intentos = [m[1], t.replace(/^#\s*/, '').replace(/\s+/g, '')].map((x) => x.toLowerCase())
    if (!intentos.includes(CLAVE.toLowerCase())) { fallidos++; return '❌ Clave incorrecta.' }
    fallidos = 0
    activoHasta = Date.now() + HORAS * 3600_000
    return `🛠️ Modo programador activo por ${HORAS} h.\nCada mensaje que me mande lo guardo como regla para todos los chats.\n#memoria: ver reglas · #borrar N: borrar una · #salir: terminar`
  }
  if (Date.now() > activoHasta) return null
  const reglas = leer()
  if (/^#salir$/i.test(t)) { activoHasta = 0; return '👋 Salí del modo programador. Ahora le contesto como a un cliente.' }
  if (/^#memoria$/i.test(t)) return reglas.length ? '🧠 Reglas guardadas:\n' + reglas.map((x, i) => `${i + 1}. ${x.texto}`).join('\n') : '🧠 Todavía no hay reglas guardadas.'
  const b = t.match(/^#borrar\s+(\d+)$/i)
  if (b) {
    const i = Number(b[1]) - 1
    if (!reglas[i]) return `No existe la regla ${b[1]}. Mande #memoria para verlas.`
    const [x] = reglas.splice(i, 1); guardar(reglas)
    return `🗑️ Borré la regla ${b[1]}: "${x.texto}"`
  }
  if (t.startsWith('#')) return 'Comandos: #memoria · #borrar N · #salir. Cualquier otro mensaje se guarda como regla.'
  reglas.push({ texto: t.replace(/\s+/g, ' ').slice(0, 1000), t: new Date().toISOString() })
  guardar(reglas)
  activoHasta = Date.now() + HORAS * 3600_000
  return `✅ Guardado como regla ${reglas.length}: "${t.slice(0, 200)}"\nDesde ahora la aplico en todos los chats.`
}
