/**
 * Diario Informaciones - Copia automática de los diarios PDF terminados a Drive.
 * Versión 1 (18/12/2026, pedido de Eddy).
 *
 * La oficina (Hugo o Claudio) envía desde la cuenta del diario, a nelpa90@gmail.com
 * (Nelson Páez, para la web), los PDF de cada edición. Este script, cada 10 minutos,
 * copia esos PDF a la carpeta "DIARIOS PUBLICADOS" de Drive:
 *   DIARIOS PUBLICADOS / AAAA-MM / DIARIO AAAA-MM-DD Díasemana.pdf
 * De ahí leen los diarios la IA (nube y PC) para enviarlos a los clientes, sin tocar
 * los correos enviados a Nelson.
 *
 * Reglas:
 *  - La fecha se saca del nombre del adjunto (dd-mm-aaaa, d-m-aaaa, con guiones o puntos,
 *    con o sin sufijo "-1"). El día de la semana se calcula desde la fecha.
 *  - Si ya existe el archivo y el correo es más nuevo que el guardado, se reemplaza: el viejo
 *    se renombra "… (reemplazado AAAA-MM-DD).pdf" y se mueve a DIARIOS PUBLICADOS/_reemplazados.
 *    Nunca se manda nada a la papelera.
 *  - Cada archivo guarda en su descripción "msg:<id> fecha:<ISO>" (id del correo y fecha del correo).
 *  - Los ids de mensajes ya procesados se recuerdan en las propiedades del script.
 *
 * INSTALAR: ver INSTALAR_DIARIOS_A_DRIVE.md (pegar este código, ejecutar "instalarDisparador").
 */

var CARPETA_DIARIOS_ID = '1p3zmz4yHkKA9BaVBUvHP4kQ4dEdlkGCU';   // DIARIOS PUBLICADOS
var DESTINATARIO = 'nelpa90@gmail.com';
var BUSQUEDA = 'in:sent to:' + DESTINATARIO + ' has:attachment filename:pdf newer_than:3d';
var SUB_REEMPLAZADOS = '_reemplazados';
var TZ = 'America/Asuncion';
var DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
var MAX_PROCESADOS = 1500;                                       // ids de mensajes recordados
var PROP_PROCESADOS = 'diarios_procesados';

/** Función principal: la corre el disparador cada 10 minutos. */
function copiarDiariosADrive() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return;
  try {
    var raiz = DriveApp.getFolderById(CARPETA_DIARIOS_ID);
    var procesados = leerProcesados_();
    var hilos = GmailApp.search(BUSQUEDA, 0, 50);
    var copiados = 0, reemplazados = 0, salteados = 0;

    hilos.forEach(function (hilo) {
      hilo.getMessages().forEach(function (msj) {
        var id = msj.getId();
        if (procesados[id]) return;
        // Solo mensajes enviados a Nelson (un hilo puede tener otros destinatarios)
        if ((msj.getTo() + ',' + msj.getCc()).toLowerCase().indexOf(DESTINATARIO) < 0) return;

        var fechaCorreo = msj.getDate();
        var todosBien = true;
        msj.getAttachments().forEach(function (a) {
          if (!/\.pdf$/i.test(a.getName())) return;
          var fecha = fechaDeNombre_(a.getName());
          if (!fecha) {
            Logger.log('Sin fecha reconocible, se ignora: ' + a.getName());
            return;
          }
          try {
            var r = guardarDiario_(raiz, a, fecha, id, fechaCorreo);
            if (r === 'nuevo') copiados++;
            else if (r === 'reemplazado') reemplazados++;
            else salteados++;
          } catch (e) {
            todosBien = false;                                   // se reintenta en la próxima corrida
            Logger.log('Error con ' + a.getName() + ': ' + e);
          }
        });
        if (todosBien) procesados[id] = 1;
      });
    });

    guardarProcesados_(procesados);
    Logger.log('Diarios: nuevos ' + copiados + ', reemplazados ' + reemplazados + ', salteados ' + salteados);
  } finally {
    lock.releaseLock();
  }
}

/** Guarda un PDF en AAAA-MM con nombre normalizado. Devuelve 'nuevo', 'reemplazado' o 'salteado'. */
function guardarDiario_(raiz, adjunto, fecha, idMsj, fechaCorreo) {
  var aaaa = fecha.y, mm = pad_(fecha.m), dd = pad_(fecha.d);
  var iso = aaaa + '-' + mm + '-' + dd;
  var diaSemana = DIAS[new Date(Date.UTC(fecha.y, fecha.m - 1, fecha.d, 12)).getUTCDay()];
  var nombre = 'DIARIO ' + iso + ' ' + diaSemana + '.pdf';
  var carpetaMes = carpeta_(raiz, aaaa + '-' + mm);
  var desc = 'msg:' + idMsj + ' fecha:' + fechaCorreo.toISOString();

  var existentes = carpetaMes.getFilesByName(nombre);
  if (existentes.hasNext()) {
    var viejo = existentes.next();
    var fechaViejo = fechaDeDescripcion_(viejo.getDescription());
    // Si no sabemos la fecha del guardado (archivo cargado a mano), no se pisa.
    if (!fechaViejo || fechaCorreo.getTime() <= fechaViejo.getTime()) return 'salteado';
    var hoy = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
    var aparte = carpeta_(raiz, SUB_REEMPLAZADOS);
    viejo.setName('DIARIO ' + iso + ' ' + diaSemana + ' (reemplazado ' + hoy + ').pdf');
    viejo.moveTo(aparte);
    crear_(carpetaMes, adjunto, nombre, desc);
    return 'reemplazado';
  }
  crear_(carpetaMes, adjunto, nombre, desc);
  return 'nuevo';
}

function crear_(carpeta, adjunto, nombre, desc) {
  var blob = adjunto.copyBlob().setName(nombre);
  carpeta.createFile(blob).setDescription(desc);
}

/** Saca {d, m, y} de un nombre como "DIARIO Lunes 23-11-2026-1.pdf" o "DIARIO 5.12.2026.pdf". */
function fechaDeNombre_(nombre) {
  var m = /(?:^|[^\d])(\d{1,2})[-.](\d{1,2})[-.](\d{4})(?!\d)/.exec(nombre);
  if (!m) return null;
  var d = parseInt(m[1], 10), mes = parseInt(m[2], 10), y = parseInt(m[3], 10);
  if (mes < 1 || mes > 12 || d < 1 || d > 31 || y < 2020 || y > 2100) return null;
  var chk = new Date(Date.UTC(y, mes - 1, d, 12));              // descarta 31-02 y similares
  if (chk.getUTCMonth() !== mes - 1) return null;
  return { d: d, m: mes, y: y };
}

function fechaDeDescripcion_(desc) {
  var m = /fecha:(\S+)/.exec(desc || '');
  if (!m) return null;
  var f = new Date(m[1]);
  return isNaN(f.getTime()) ? null : f;
}

function pad_(n) { return (n < 10 ? '0' : '') + n; }

function carpeta_(padre, nombre) {
  var it = padre.getFoldersByName(nombre);
  return it.hasNext() ? it.next() : padre.createFolder(nombre);
}

/** Ids de mensajes ya procesados (propiedades del script). */
function leerProcesados_() {
  var p = PropertiesService.getScriptProperties().getProperty(PROP_PROCESADOS);
  var arr = p ? JSON.parse(p) : [], o = {};
  arr.forEach(function (x) { o[x] = 1; });
  return o;
}
function guardarProcesados_(o) {
  var arr = Object.keys(o);
  if (arr.length > MAX_PROCESADOS) arr = arr.slice(arr.length - MAX_PROCESADOS);
  PropertiesService.getScriptProperties().setProperty(PROP_PROCESADOS, JSON.stringify(arr));
}

/** Se ejecuta UNA vez: crea el disparador cada 10 minutos (sin duplicados) y hace una primera copia. */
function instalarDisparador() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'copiarDiariosADrive') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('copiarDiariosADrive').timeBased().everyMinutes(10).create();
  copiarDiariosADrive();
}

/** true si ya está el diario de HOY (hora de Asunción) en la carpeta. */
function verificarDiarioDeHoy() {
  var ahora = new Date();
  var iso = Utilities.formatDate(ahora, TZ, 'yyyy-MM-dd');
  var carpetaMes = carpeta_(DriveApp.getFolderById(CARPETA_DIARIOS_ID), iso.substring(0, 7));
  var it = carpetaMes.getFiles();
  while (it.hasNext()) {
    if (it.next().getName().indexOf('DIARIO ' + iso + ' ') === 0) {
      Logger.log('Diario de hoy (' + iso + '): SÍ está');
      return true;
    }
  }
  Logger.log('Diario de hoy (' + iso + '): FALTA');
  return false;
}
