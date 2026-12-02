// Créditos (plata que ENTRÓ) a la cuenta GNB del diario, leídos de los avisos del banco en el Gmail.
// Formatos conocidos:
//   "Transferencia SPI" (noreply@bancognb.com.py): Fecha y hora 30/11/26 09:04 · Enviado por · Entidad Pagadora · Importe PYG 170000 · Comentario
//   "TRANSFERENCIA RECIBIDA DE CTA DE TERCEROS" (transferencias@bancognb.com.py): Fecha y Hora 27/11/2026 16:57:07 · Nombre del Ordenante · Importe 150.000 · Concepto
// Se excluyen las "Transferencias Enviadas" (son salidas, no entradas).
import { gmail } from './gmail.js'

const ENT = { aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', Aacute: 'Á', Eacute: 'É', Oacute: 'Ó', nbsp: ' ', copy: '' }
const sinHtml = (h) => h.replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&(\w+);/g, (m, e) => ENT[e] ?? ' ').replace(/Ã­/g, 'í').replace(/\s+/g, ' ')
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
const campo = (t, etiquetas) => {
  for (const e of etiquetas) {
    const m = t.match(new RegExp(e + '\\s*:\\s*(.+?)(?=\\s+(?:N° Comprobante|Nro\\. de Comprobante|Referencia|Fecha y [Hh]ora|Enviado por|Entidad Pagadora|N° Cuenta Pagador|Importe|Cuenta [Cc]r[eé]dito|Cuenta D[eé]bito|Denominaci[oó]n cr[eé]dito|Comentario|Nombre del Ordenante|Nombre del Destinatario|Moneda|Tipo|Concepto|Ordenante|Cuenta|Entidad Beneficiaria|Cliente Beneficiario|N° Cuenta Beneficiario)\\s*:|\\s+Seguinos|\\s+La acreditaci|\\s+©|$)'))
    if (m) {
      // si el campo viene vacío, la expresión se "come" el pie del correo: se corta ahí
      const v = m[1].split(/\s*(?:Seguinos en|021 417 6000|www\.bancognb|La direcci[oó]n de correo|©)/)[0].trim()
      return /^(N° )?Comprobante:?$/i.test(v) ? '' : v
    }
  }
  return ''
}
const fechaIso = (s, respaldo) => {
  const m = String(s).match(/(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:\s+(\d{1,2}:\d{2}))?/)
  if (!m) return { fecha: respaldo, hora: '' }
  const anio = m[3].length === 2 ? '20' + m[3] : m[3]
  return { fecha: `${anio}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`, hora: m[4] || '' }
}
const sumarDias = (iso, n) => new Date(new Date(iso + 'T00:00:00Z').getTime() + n * 86400_000).toISOString().slice(0, 10)

// desde / hasta: aaaa-mm-dd (incluidos), hora de Asunción.
// Devuelve lo que ENTRÓ (créditos) y lo que SALIÓ (transferencias enviadas) de la cuenta GNB, con totales.
export async function movimientosGnb(desde, hasta = desde) {
  const q = `from:bancognb.com.py after:${sumarDias(desde, -1).replaceAll('-', '/')} before:${sumarDias(hasta, 2).replaceAll('-', '/')}`
  const entradas = [], salidas = []
  let pageToken = ''
  do {
    const lista = await gmail(`messages?q=${encodeURIComponent(q)}&maxResults=100${pageToken ? '&pageToken=' + pageToken : ''}`)
    for (const { id } of lista.messages || []) {
      const m = await gmail(`messages/${id}?format=full`)
      const asunto = m.payload.headers?.find((h) => h.name === 'Subject')?.value || ''
      const sale = /enviad|d[eé]bito/i.test(asunto)
      if (!sale && !/recibid|SPI|cr[eé]dito|dep[oó]sito/i.test(asunto)) continue
      const t = cuerpo(m.payload)
      const importe = Number(campo(t, ['Importe', 'Monto']).replace(/[^\d]/g, '')) || 0
      if (!importe) continue
      const respaldo = new Date(Number(m.internalDate)).toLocaleDateString('en-CA', { timeZone: 'America/Asuncion' })
      const { fecha, hora } = fechaIso(campo(t, ['Fecha y hora', 'Fecha y Hora']), respaldo)
      if (fecha < desde || fecha > hasta) continue
      const comprobante = campo(t, ['N° Comprobante', 'Nro\\. de Comprobante'])
      if (sale) {
        salidas.push({ fecha, hora, importe, a: campo(t, ['Cliente Beneficiario']).replace(/\s+/g, ' '),
          banco: campo(t, ['Entidad Beneficiaria']).replace(/\s+/g, ' '), concepto: campo(t, ['Concepto']), comprobante })
      } else {
        entradas.push({ fecha, hora, importe, de: campo(t, ['Enviado por', 'Nombre del Ordenante']).replace(/\s+/g, ' '),
          banco: campo(t, ['Entidad Pagadora']) || (/TERCEROS/i.test(asunto) ? 'GNB (entre cuentas)' : ''),
          comentario: campo(t, ['Comentario', 'Concepto']), comprobante })
      }
    }
    pageToken = lista.nextPageToken || ''
  } while (pageToken)
  const ord = (a, b) => (a.fecha + a.hora).localeCompare(b.fecha + b.hora)
  const resumen = (l) => ({ cantidad: l.length, total: l.reduce((s, c) => s + c.importe, 0), detalle: l.sort(ord) })
  const e = resumen(entradas), sa = resumen(salidas)
  return { desde, hasta, entradas: e, salidas: sa, neto: e.total - sa.total }
}

// Compatibilidad: solo lo que entró
export async function creditosGnb(desde, hasta = desde) {
  const r = await movimientosGnb(desde, hasta)
  return { desde, hasta, cantidad: r.entradas.cantidad, total: r.entradas.total, creditos: r.entradas.detalle }
}
