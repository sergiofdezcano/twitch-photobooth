// Copia este archivo como config.js junto a foto.html y rellena los valores.
// config.js NO se sube a GitHub: contiene contraseñas y el webhook.
window.FOTO_CONFIG = {
  obsPort: 4455,           // Herramientas → Ajustes del servidor WebSocket
  obsPass: '',
  sbPort: 8080,            // Streamer.bot → Servers/Clients → WebSocket Server
  sbPass: '',
  webhook: '',             // https://discord.com/api/webhooks/...
  source: 'CameraStack',   // fuente o escena que se fotografía
  crop: '0,0,0,0',         // izq,arriba,der,abajo (px de la fuente)
  reward: 'Hazme una foto',// título o ID; varios separados por |
  channel: '',             // para el enlace del embed
  // countdown: 3, hold: 6, volume: 0.6, previewFps: 10, refundAction: '',
};
