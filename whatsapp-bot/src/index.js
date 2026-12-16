import 'dotenv/config'
import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
  Browsers,
} from '@whiskeysockets/baileys'
import pino from 'pino'
import qrcode from 'qrcode-terminal'
import { rmSync } from 'node:fs'
import { manejarMensaje, registrarEnviado } from './handler.js'

const AUTH_DIR = process.env.AUTH_DIR || './auth'
const PAIRING_NUMBER = (process.env.PAIRING_NUMBER || '').replace(/\D/g, '')
import { crearEtiquetas } from './etiquetas.js'
import { iniciarPool } from './pool.js'
import { iniciarAlertas } from './alertas.js'
import { iniciarCierre } from './cierre.js'
import { conectado as saludConectado, desconectado as saludDesconectado, iniciarSalud } from './salud.js'
const logger = pino({ level: process.env.LOG_LEVEL || 'warn' })

let reintentos = 0

// Vigilante: si la conexión con WhatsApp queda caída o colgada más de 4 minutos (pasó una noche entera
// después de varios errores 503), el proceso se reinicia solo con PM2 y vuelve a conectar desde cero.
let conectado = false, desde = Date.now()
setInterval(() => {
  if (!conectado && Date.now() - desde > 4 * 60_000) {
    console.error('⏱️  Sin conexión con WhatsApp hace más de 4 minutos: reinicio el bot.')
    process.exit(1)
  }
}, 30_000)

async function iniciar() {
  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR)
  const { version } = await fetchLatestBaileysVersion()

  const sock = makeWASocket({
    version,
    auth: state,
    logger,
    browser: Browsers.ubuntu('Chrome'),
    markOnlineOnConnect: false, // así el celular sigue recibiendo notificaciones
    syncFullHistory: false,
  })

  sock.ev.on('creds.update', saveCreds)

  // Vincular con código de 8 dígitos en lugar de QR (si se configuró PAIRING_NUMBER)
  if (PAIRING_NUMBER && !sock.authState.creds.registered) {
    setTimeout(async () => {
      try {
        const code = await sock.requestPairingCode(PAIRING_NUMBER)
        console.log(`\n🔑 Código de vinculación: ${code}`)
        console.log('   En el celular: WhatsApp Business → Dispositivos vinculados → Vincular con número de teléfono\n')
      } catch (e) {
        console.error('No se pudo pedir el código de vinculación:', e.message)
      }
    }, 3000)
  }

  sock.ev.on('connection.update', ({ connection, lastDisconnect, qr }) => {
    if (qr && !PAIRING_NUMBER) {
      console.log('\n📱 Escaneá este QR desde WhatsApp Business → Dispositivos vinculados:\n')
      qrcode.generate(qr, { small: true })
    }

    if (connection === 'open') {
      reintentos = 0
      conectado = true
      console.log(`✅ Conectado como ${sock.user?.id}`)
      setTimeout(() => crearEtiquetas(sock), 10000) // cuando terminó de sincronizar
      iniciarPool()
      iniciarAlertas(sock)
      iniciarCierre(sock)
      iniciarSalud(sock)
      saludConectado(sock).catch(() => {})
    }

    if (connection === 'close') {
      saludDesconectado(lastDisconnect?.error?.output?.statusCode)
      if (conectado) desde = Date.now()
      conectado = false
      const code = lastDisconnect?.error?.output?.statusCode
      if (code === DisconnectReason.loggedOut) {
        console.error('❌ Sesión cerrada desde el celular. Borro la sesión; reiniciá para vincular de nuevo.')
        rmSync(AUTH_DIR, { recursive: true, force: true })
        process.exit(1)
      }
      const espera = Math.min(60_000, 2_000 * 2 ** reintentos++)
      console.warn(`⚠️  Conexión cerrada (código ${code}). Reintento en ${espera / 1000}s...`)
      setTimeout(iniciar, espera)
    }
  })

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    // 'notify' = mensaje nuevo. 'append' = mensajes que llegaron mientras el bot estaba desconectado:
    // se atienden solo los de las últimas 2 horas (los más viejos son historial y no se contestan).
    const lista = type === 'notify' ? messages
      : type === 'append' ? messages.filter((m) => !m.key?.fromMe && Date.now() / 1000 - Number(m.messageTimestamp || 0) < 2 * 3600)
      : []
    for (const msg of lista) {
      try {
        await manejarMensaje(sock, msg)
      } catch (e) {
        logger.error(e, 'Error manejando mensaje')
      }
    }
  })

  // Envoltorio para que el handler sepa qué mensajes mandó el bot (y no los confunda con un humano)
  const sendOriginal = sock.sendMessage.bind(sock)
  sock.sendMessage = async (...args) => {
    const res = await sendOriginal(...args)
    if (res?.key?.id) registrarEnviado(res.key.id)
    return res
  }
}

process.on('unhandledRejection', (e) => logger.error(e, 'unhandledRejection'))
iniciar()
