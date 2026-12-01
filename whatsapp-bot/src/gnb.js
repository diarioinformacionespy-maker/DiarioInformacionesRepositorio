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
    const m = t.match(new RegExp(e + '\\s*:\\s*(.+?)(?=\\s+(?:N° Comprobante|Nro\\. de Comprobante|Referencia|Fecha y [Hh]ora|Enviado por|Entidad Pagadora|N° Cuenta Pagador|Importe|Cuenta [Cc]r[eé]dito|Cuenta D[eé]bito|Denominaci[oó]n cr[eé]dito|Comentario|Nombre del Ordenante|Nombre del Destinatario|Moneda|Tipo|Concepto)\\s*:|\\s+Seguinos|\\s+©|$)'))
    if (m) return m[1].trim()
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

// desde / hasta: aaaa-mm-dd (incluidos), hora de Asunción
export async function creditosGnb(desde, hasta = desde) {
  const q = `from:bancognb.com.py after:${sumarDias(desde, -1).replaceAll('-', '/')} before:${sumarDias(hasta, 2).replaceAll('-', '/')}`
  const out = []
  let pageToken = ''
  do {
    const lista = await gmail(`messages?q=${encodeURIComponent(q)}&maxResults=100${pageToken ? '&pageToken=' + pageToken : ''}`)
    for (const { id } of lista.messages || []) {
      const m = await gmail(`messages/${id}?format=full`)
      const asunto = m.payload.headers?.find((h) => h.name === 'Subject')?.value || ''
      if (/enviad|d[eé]bito|pago de servicio/i.test(asunto)) continue // salidas
      if (!/recibid|SPI|cr[eé]dito|dep[oó]sito/i.test(asunto)) continue
      const t = cuerpo(m.payload)
      const imp = campo(t, ['Importe', 'Monto'])
      const importe = Number(imp.replace(/[^\d]/g, '')) || 0
      if (!importe) continue
      const respaldo = new Date(Number(m.internalDate)).toLocaleDateString('en-CA', { timeZone: 'America/Asuncion' })
      const { fecha, hora } = fechaIso(campo(t, ['Fecha y hora', 'Fecha y Hora']), respaldo)
      if (fecha < desde || fecha > hasta) continue
      out.push({
        fecha, hora, importe,
        remitente: campo(t, ['Enviado por', 'Nombre del Ordenante']).replace(/\s+/g, ' '),
        banco: campo(t, ['Entidad Pagadora']) || (/TERCEROS/i.test(asunto) ? 'GNB (entre cuentas)' : ''),
        comentario: campo(t, ['Comentario', 'Concepto']),
        comprobante: campo(t, ['N° Comprobante', 'Nro\\. de Comprobante']),
      })
    }
    pageToken = lista.nextPageToken || ''
  } while (pageToken)
  out.sort((a, b) => (a.fecha + a.hora).localeCompare(b.fecha + b.hora))
  return { desde, hasta, cantidad: out.length, total: out.reduce((s, c) => s + c.importe, 0), creditos: out }
}
