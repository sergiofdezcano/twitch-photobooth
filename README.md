# Hazme una foto · overlay para OBS

Recompensa de Twitch **“Hazme una foto”** hecha con **una sola browser source**:

1. **Streamer.bot** solo avisa del canje (WebSocket, sin acciones).
2. La página pide a **OBS** (WebSocket v5, `GetSourceScreenshot`) una captura de la fuente de cámara, con el recorte que quieras.
3. Animación en pantalla: tarjeta con avatar, visor en directo, cuenta atrás, flash, sonido de obturador sintetizado y polaroid revelándose.
4. Publica en **Discord** (webhook) un embed con la foto, el avatar y el nombre de quien la pidió, su mensaje y la hora.

No guarda archivos en disco. La foto final es un JPEG generado en memoria.

## Instalación en OBS

OBS 32/33 usa Chromium 142+, que **bloquea que una web pública (https://…github.io) conecte con `ws://127.0.0.1`** (*Local Network Access*). Por eso OBS no apunta directamente a GitHub Pages: carga un **cargador local** de 30 líneas que descarga el código desde GitHub y lo ejecuta con origen local. Así las actualizaciones siguen llegando con un `git push` y no hace falta tocar nada en el PC.

1. Copia `loader/foto.html` a una carpeta del PC.
2. Copia `loader/config.example.js` en esa misma carpeta como **`config.js`** y rellena los puertos, las contraseñas y el webhook. **Ese archivo no se sube nunca a GitHub.**
3. En OBS, añade una browser source con la URL `file:///C:/ruta/foto.html`, de **1920×1080**. Desmarca **“Apagar la fuente cuando no esté visible”** y colócala en una escena que esté siempre presente (p. ej. `Global`).

Para probar, usa `file:///C:/ruta/foto.html?test=1&dry=1&debug=1`.

Cualquier parámetro se puede poner en `config.js`, en la query o en el `#` (prioridad: `#` > query > `config.js`).

### Parámetros

| Parámetro | Por defecto | Qué hace |
|---|---|---|
| `obsHost` / `obsPort` / `obsPass` | `127.0.0.1` / `4455` / — | WebSocket de OBS |
| `sbHost` / `sbPort` / `sbPass` | `127.0.0.1` / `8080` / — | WebSocket de Streamer.bot |
| `webhook` | — | Webhook de Discord (URL-encoded, **en el `#`**) |
| `source` | `CameraStack` | Fuente o escena de OBS que se fotografía |
| `crop` | `0,0,0,0` | Recorte izq,arriba,der,abajo en píxeles de la fuente |
| `reward` | `Hazme una foto` | Título(s) o ID(s) de recompensa separados por `\|` |
| `countdown` | `3` | Segundos de cuenta atrás |
| `hold` | `6` | Segundos que se queda la polaroid en pantalla |
| `volume` | `0.6` | Volumen de pitidos/obturador (0 = mudo) |
| `preview` / `previewFps` | `1` / `10` | Visor en directo dentro de la polaroid |
| `quality` | `0.92` | Calidad JPEG enviada a Discord |
| `channel` | — | Canal para el pie/enlace del embed |
| `title` | `📸 ¡Foto del directo!` | Título del embed |
| `refundAction` | — | Acción de Streamer.bot a ejecutar si algo falla (devolver puntos) |
| `dry=1` | | No envía a Discord |
| `test=1` | | Lanza una foto de prueba al cargar |
| `debug=1` | | Panel de estado y log |

Desde la consola de la browser source (Interactuar → F12, o depuración remota) también se puede lanzar `fotoTest('nombre')`.

### Requisitos

- OBS 28+ con WebSocket activado (Herramientas → Ajustes del servidor WebSocket).
- Streamer.bot con el WebSocket Server activado (Servers/Clients → WebSocket Server).
- Avatares: `api.ivr.fi` y `decapi.me` (públicos, sin clave). Si fallan se muestra la inicial.
