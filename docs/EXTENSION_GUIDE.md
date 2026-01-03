Guía rápida: Extensión de navegador (opcional)

- Objetivo: permitir que, si un usuario instala la extensión, la página detecte la reproducción local sin ejecutar el agente.
- Enfoque: usar Native Messaging para comunicar la extensión con un helper nativo que use playerctl/MPRIS.

Pasos:
1. Implementa el helper nativo (similar al `agent.js`) que lea metadata y la exponga por stdio JSON.
2. Extensión: background script abrirá puerto Native Messaging y pedirá metadata periódicamente.
3. La extensión puede inyectar la metadata en la página o exponerla en `window` para que `index.html` la consuma.

Notas:
- Publicar extensión requiere empaquetar y documentar native host manifest para cada navegador/OS.
- Es más trabajo que el agente pero da UX más integrado.
