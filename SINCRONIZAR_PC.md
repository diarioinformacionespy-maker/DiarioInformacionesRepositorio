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

## 3. Agregar al principio de la tarea programada de la pasada de correo
Pegar estas líneas al comienzo del texto de la tarea:

```
0) Antes de todo: en la carpeta del repositorio correr `git pull origin main` para traer las reglas nuevas. Si falla, seguir con lo que hay y avisar a Eddy.
0b) Escribir en el Pool config/latido_pc el campo ultima con la hora actual ISO (-03:00). Repetirlo cada 5 min mientras la PC esté prendida.
```

## 4. Limpiar tareas viejas
- En Cowork → Tareas programadas: dejar UNA sola tarea de pasada de correo. Borrar las repetidas o viejas (si hay dos, pueden mandar dos respuestas al mismo cliente).

## 5. Cuando la PC aprenda una regla nueva
- Claude la escribe en `.claude/skills/diario-informaciones/SKILL.md`, y en GitHub Desktop: Commit to main → Push origin. La nube la toma en su próxima pasada.
