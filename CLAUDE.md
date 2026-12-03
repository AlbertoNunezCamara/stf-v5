# STF V5

Simulador de esports battle royale (20 jugadores, solos/dúos), TypeScript + Three.js, por hitos.

- Fuente de verdad del diseño y del progreso: `DOCUMENTO_DISENO.md`. Leerlo antes de trabajar; marcar los hitos y apuntar cada decisión nueva en su "Registro de decisiones".
- Todo el texto del juego y la comunicación con el usuario, en español.
- Mapa, nombres, armas y estilo propios: no copiar contenido de ningún juego existente.

## Comandos
- `npm run dev`: servidor de desarrollo (http://localhost:5173)
- `npm run check`: comprobación de tipos
- `npm run mapa`: regenera los datos del mapa (`public/mapa/`) y la imagen `docs/mapa_v2.png` desde `tools/generar_mapa.py`

## Estructura
- `src/sim/` y `src/world/`: lógica sin gráficos (la usará también la simulación rápida de torneos). No importar `three` aquí.
- `src/render/`: dibujo con Three.js · `src/game/`: entrada, cámaras y bucle · `src/hud/`: interfaz
