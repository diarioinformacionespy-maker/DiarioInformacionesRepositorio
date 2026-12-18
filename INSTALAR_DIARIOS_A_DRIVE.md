# Instalar "Diarios a Drive" (para Eddy)

Este programita copia solo, cada 10 minutos, los PDF de los diarios que la oficina manda a Nelson (nelpa90@gmail.com) a la carpeta **DIARIOS PUBLICADOS** de Drive, ordenados por mes y con nombre prolijo (`DIARIO 2026-12-18 Viernes.pdf`).

1. Entrá a https://script.google.com con la cuenta del diario (la misma que envía los diarios a Nelson).
2. Tocá **Nuevo proyecto**.
3. Arriba, cambiá el nombre "Proyecto sin título" por **Diarios a Drive**.
4. Borrá todo lo que aparece en el editor y pegá el contenido completo del archivo `.claude/skills/diario-informaciones/scripts/diarios_a_drive.gs`.
5. Tocá el ícono de **Guardar** (disquete).
6. Arriba, en el selector de funciones, elegí **instalarDisparador** y tocá **Ejecutar**.
7. Aparece "Se necesita autorización": tocá **Revisar permisos** y elegí la cuenta del diario.
   - Va a decir **"Google no verificó esta app"**. Es normal: la app la hicimos nosotros. Tocá **Configuración avanzada** y después **Ir a Diarios a Drive (no seguro)**.
   - Tocá **Permitir** (necesita leer el Gmail enviado y escribir en Drive).
8. Esperá a que diga "Ejecución completada". Ya quedó programado cada 10 minutos.

## Cómo comprobar que funciona

- En el mismo editor elegí **copiarDiariosADrive** y tocá **Ejecutar**. Después abrí la carpeta DIARIOS PUBLICADOS en Drive: deben aparecer las subcarpetas `AAAA-MM` con los PDF de los últimos 3 días.
- A la izquierda tocá **Ejecuciones**: cada 10 minutos debe aparecer una línea "Completado". Si alguna dice "Error", abrila y mandanos el texto.
- Para ver si ya está el diario de hoy: elegí **verificarDiarioDeHoy**, tocá Ejecutar y mirá el registro (dice SÍ está o FALTA).

Notas: si Hugo o Claudio vuelven a mandar la misma edición corregida, el archivo viejo no se borra: queda en `DIARIOS PUBLICADOS/_reemplazados`.
