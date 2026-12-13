# Hazme una foto · overlay para OBS

Recompensa de Twitch **“Hazme una foto”** hecha con **una sola browser source**:

1. **Streamer.bot** solo avisa del canje (WebSocket, sin acciones).
2. La página pide a **OBS** (WebSocket v5, `GetSourceScreenshot`) una captura de la fuente de cámara, con el recorte que quieras.
3. Animación en pantalla: tarjeta con avatar, visor en directo, cuenta atrás, flash, sonido de obturador sintetizado y polaroid revelándose.
4. Publica en **Discord** (webhook) un embed con la foto, el avatar y el nombre de quien la pidió, su mensaje y la hora.

No guarda archivos en disco. La foto final es un JPEG generado en memoria.

## URL para la browser source

```
https://sergiofdezcano.github.io/twitch-photobooth/?obsPort=4460&source=CameraStack&crop=630,0,630,0&channel=serg4cano#obsPass=XXX&sbPass=XXX&webhook=https%3A%2F%2Fdiscord.com%2Fapi%2Fwebhooks%2F...
```

**Los secretos van siempre detrás del `#`.** El fragmento no se envía a ningún servidor: solo existe dentro de OBS. El repositorio no contiene ninguna credencial.

Browser source: **1920×1080**, desmarcar **“Apagar la fuente cuando no esté visible”** y colocarla en una escena que esté siempre presente (p. ej. `Global`).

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
