# PC de Hugo: leer el skill desde GitHub (una sola vez, ~15 min)

Objetivo: que la PC use exactamente las mismas reglas que la nube, sin subir ZIPs.

## 1. Bajar el repositorio (una sola vez)
1. Instalar **GitHub Desktop** (desktop.github.com) e iniciar sesión con la cuenta de GitHub del diario.
2. File → Clone repository → `diarioinformacionespy-maker/DiarioInformacionesRepositorio`.
3. Carpeta sugerida: `C:\DiarioInformaciones\DiarioInformacionesRepositorio`.
4. Arriba, en "Current branch", elegir **main**.

## 2. Que Claude trabaje en esa carpeta
- En Claude (Cowork / Claude Code) abrir o elegir como carpeta de trabajo `C:\DiarioInformaciones\DiarioInformacionesRepositorio`.
- Ahí Claude lee solo `CLAUDE.md`, el skill (`.claude/skills/diario-informaciones/`) y los agentes (`.claude/agents/`).

## 3. Agregar al principio de la tarea programada de la pasada de correo (la PC es el GENERADOR de respaldo)
La tarea de la PC queda SIEMPRE activa, 24 h. Pegar estas líneas al comienzo del texto de la tarea:

```
0) En la carpeta del repositorio correr `git pull origin main` para traer las reglas nuevas (si falla, seguir y avisar a Eddy).
1) Leer en el Pool config/latido_nube. Si la hora actual es ANTERIOR a su campo `proxima` + 15 minutos, la nube está viva: TERMINAR la pasada sin leer correos de clientes, sin enviar y sin dejar borradores.
2) Si ya pasaron más de 15 minutos de `proxima` (o el documento no existe), la nube se cayó: escribir config/latido_pc.ultima con la hora actual ISO (-03:00) y hacer la pasada completa (responder, Label_12, registrar en envios_auto con quien "PC"). Repetir el latido en cada pasada mientras la nube siga caída.
```

Frecuencia de la tarea de la PC: cada 5 a 10 minutos, todos los días, 24 h (si la nube está viva, la pasada termina en segundos).

## 4. Limpiar tareas viejas
- En Cowork → Tareas programadas: dejar UNA sola tarea de pasada de correo (la de arriba, siempre activa). Borrar las repetidas o viejas: dos tareas en la PC sí pueden mandar dos respuestas al mismo cliente.

## 5. Cuando la PC aprenda una regla nueva
- Claude la escribe en `.claude/skills/diario-informaciones/SKILL.md`, y en GitHub Desktop: Commit to main → Push origin. La nube la toma en su próxima pasada.
