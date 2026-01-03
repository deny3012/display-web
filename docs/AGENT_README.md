Agent local (Opción 1)

Descripción
- Agent simple que lee metadata vía playerctl y expone `/now` en `http://localhost:41000/now`.
- Opcionalmente puede push al servidor mediante `AGENT_PUSH_URL`.

Cómo usar
1. Instala dependencias: `npm install` (en la carpeta `agent` ejecuta `npm i express node-fetch cors` si es necesario)
2. Ejecuta: `node agent.js` o crea la unidad systemd en `~/.config/systemd/user/display-web-agent.service` y edítala.

Variables de entorno
- AGENT_PORT: puerto (por defecto 41000)
- AGENT_PUSH_URL: URL template para push (por ejemplo `https://yourserver.com/client/:id/now`)
- AGENT_PUSH_INTERVAL: ms entre pushes
- AGENT_CLIENT_ID: id del cliente (si no se setea, se genera uno)
- AGENT_PUSH_TOKEN: token para autenticar el push (x-share-token)

Notas de seguridad
- Limita CORS del agente si lo vas a usar solo desde orígenes de confianza.
- Si usas PUSH_URL, usa HTTPS y un token.
