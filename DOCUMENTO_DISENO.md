# STF V5 — Documento de diseño

Simulador de esports de battle royale con construcción. Proyecto nuevo desde cero (no reutiliza STF V1–V4).
Este documento es la referencia del proyecto: cada decisión tomada se apunta aquí y cada hito se marca al terminar.

- **Estado actual:** Hitos 1 a 7 terminados (mundo, ciclo de partida, construcción, bots básicos, bots avanzados con dúos y surge, modo coach con HUD, torneo y simulación rápida, y menú del prototipo). Prototipo completo.
- **Última actualización:** 2026-12-05

---

## 1. Visión

- Partidas de **20 jugadores**, en **solos** o **dúos**, en un mapa pequeño y fijo hecho a mano.
- Tres formas de jugar:
  - **Modo jugador:** juegas tú en tercera persona contra 19 bots (20 jugadores).
  - **Modo coach:** ves la partida en 3D como espectador y das órdenes a tu jugador o dúo; el tiempo se puede acelerar.
  - **Simulación rápida:** los torneos se simulan sin gráficos y solo se muestran los resultados.
- **Prioridad número uno:** bots realistas que jueguen como profesionales (construyen, editan, rotan, gestionan el surge) y que cometan errores según su nivel. El juego tiene que ser difícil.
- Estilo visual medianamente realista, con piezas prediseñadas reutilizables (como un kit de modo creativo) a partir de las que se montan edificios y spots.
- Mapa, nombres, armas y aspecto **propios**: mecánicas del género, sin copiar contenido de ningún juego concreto.

---

## 2. Tecnología

| Parte | Elección | Motivo |
|---|---|---|
| Lenguaje | TypeScript | Tipado: el proyecto será grande |
| 3D | Three.js (WebGL2) | Ligero, y se puede probar y depurar en el navegador |
| Empaquetado | Vite (desarrollo) y Electron o Tauri (ejecutable de PC, al final) | |
| Colisiones | Propias: rejilla de construcción + volúmenes simples | Más rápido y predecible que un motor de física general |
| Audio | Web Audio API, con sonido posicional | |
| Guardado | `localStorage` | Decisión del usuario |

### Arquitectura

```
src/
  sim/        Núcleo de la partida, SIN gráficos: reglas, jugadores, armas, construcción, tormenta, surge, bots
  ai/         Cerebro de los bots (percepción, decisiones, combate, construcción)
  render/     Dibujo 3D: lee el estado de sim/ y lo pinta (nunca lo modifica)
  game/       Modo jugador: entrada de teclado y ratón, cámara en 3.ª persona
  coach/      Modo coach: cámaras, órdenes, velocidad x1/x2/x4
  hud/        Interfaz durante la partida
  world/      Kit de piezas prediseñadas, texturas, montaje del mapa
  data/       Armas, curaciones, rarezas, puntuaciones, stats: TODO en datos, fácil de ampliar
  menu/       Menú del prototipo
  audio/
```

- **Simulación con paso fijo** (60 ticks por segundo) y semilla aleatoria: la misma semilla da la misma partida.
- El **modo espectador** y la **simulación rápida** usan el mismo núcleo `sim/` (la rápida lo ejecuta en un Worker sin dibujar). Las partidas simuladas siguen exactamente las mismas reglas que las que se ven.
- **Rendimiento:** instanciado de piezas repetidas, LOD (menos detalle a distancia), descarte de lo que no se ve, rejilla espacial para colisiones y visión de los bots.

---

## 3. Formato de partida

- 20 jugadores. Solos: 20 equipos de 1. Dúos: 10 equipos de 2.
- Duración: **unos 5 minutos reales**. El reloj que se muestra va **×5** (5 min reales = 25 min "de juego"). Los jugadores se mueven a velocidad normal; la tormenta está diseñada para cerrar en 5 minutos reales.
- **Reaparición:** solo en dúos, mediante reboot van (sección 9).
- **Inicio:** autobús con ruta distinta cada partida y salto en paracaídas realista (caída libre, apertura y planeo).

### Puntuación

| Puesto | Solos | Dúos |
|---|---|---|
| 1 | 40 | 28 |
| 2 | 32 | 20 |
| 3 | 28 | 16 |
| 4 | 24 | 12 |
| 5 | 21 | 8 |
| 6 | 18 | 4 |
| 7 | 15 | 0 |
| 8 | 12 | 0 |
| 9 | 10 | — |
| 10 | 8 | — |
| 11 | 5 | — |
| 12 | 5 | — |
| 13–20 | 0 | — |

En dúos, los puestos 9 y 10 dan 0 puntos.
| **Eliminación** | **+2** | **+2** |

Las tablas se pueden cambiar desde el menú.

---

## 4. Tormenta

- Se cierra por fases, con **daño creciente** fase a fase. Cada fase tiene: espera (tormenta parada) → cierre (tormenta moviéndose).
- **6 fases** (decidido el 2026-12-04, con la isla de unos 404 m y ~75 s para cruzarla corriendo). El primer círculo está dentro de la isla y cada círculo nuevo cae al azar dentro del anterior.

| Fase | Espera (s) | Cierre (s) | Diámetro al acabar el cierre | Daño (vida/s) | Límite de surge |
|---|---|---|---|---|---|
| 1 | 35 | 25 | 260 m | 1 | 20 |
| 2 | 25 | 25 | 170 m | 2 | 18 |
| 3 | 20 | 20 | 100 m | 3 | 15 |
| 4 | 20 | 20 | 50 m | 5 | 12 |
| 5 | 15 | 20 | 20 m | 8 | 9 |
| 6 | 10 | 20 | 0 m | 10 | 6 |

Total ≈ 4 min 15 s reales. Antes de la fase 1 la tormenta cubre fuera de un círculo de 1000 m (toda la isla y la ruta del dirigible a salvo) mientras dura el autobús y la caída. Los límites de surge son los mismos en solos y dúos (cuentan jugadores, no equipos).

---

## 5. Surge

Cada fase tiene un **límite de jugadores vivos** (L). Si hay más vivos que el límite, los que menos daño han hecho reciben daño periódico.

### Estados

- **Sin surge:** vivos ≤ límite que aplica.
- **WARNING:** la tormenta está parada y los vivos superan el límite de la fase que va a cerrarse a continuación.
- **ACTIVO:** se aplica daño a los `vivos − L` jugadores con menos daño hecho: **25 de daño cada 5 segundos** a cada uno de los que van por debajo (primero al escudo y luego a la vida, como un disparo).

### Reglas (con L₍k₎ el límite de la fase k)

1. **Durante el cierre de la fase k:** si vivos > L₍k₎ → ACTIVO con L₍k₎.
2. **Al terminar el cierre de la fase k** (empieza la espera de la fase k+1):
   - Si sigue habiendo vivos > L₍k₎, el surge **se queda ACTIVO con L₍k₎** (no salta al límite siguiente).
   - En cuanto los vivos bajan a L₍k₎ o menos (muere alguien), se pasa a **WARNING con L₍k+1₎**, si vivos > L₍k+1₎.
3. **Al empezar el cierre de la fase k+1:** ACTIVO con L₍k+1₎ si vivos > L₍k+1₎.

### Ejemplo (fase que cierra: límite 14; la siguiente: límite 12)

| Momento | Vivos | Estado |
|---|---|---|
| Cierre de la fase con límite 14 | 15 | ACTIVO 14 → 1 jugador recibe daño |
| Termina el cierre | 15 | Sigue **ACTIVO 14** (1 jugador recibe daño) |
| a) Muere alguien durante la espera | 14 | **WARNING 12** (2 por encima) |
| b) Nadie muere y empieza el siguiente cierre | 15 | **ACTIVO 12** → 3 jugadores reciben daño |
| (desde a) Empieza el siguiente cierre | 14 | **ACTIVO 12** → 2 jugadores reciben daño |

### Above / below (en el HUD, para tu jugador o equipo)

- Se ordena a los vivos por daño hecho. Los primeros L están a salvo; el resto, en peligro.
- **Above X:** estás a salvo. X = tu daño − daño del mejor jugador en peligro (tu margen).
- **Below X:** estás en peligro. X = daño del último jugador a salvo − tu daño (lo que te falta para salvarte).
- El daño que cuenta es el que se hace a jugadores rivales (no a construcciones).
- **Todos los jugadores empiezan la partida con −30 de daño de surge** (es decir, «30 below»). El daño que hacen se suma a partir de ahí.

### Pulsos de daño (propuesta, ajustable en `data/`)

- Un pulso cada 5 s reales mientras esté ACTIVO.
- El daño del pulso sube con la fase.

---

## 6. Mapa

- **440 × 440 m** (isla de unos 404 × 404 m). Mapa: [`docs/mapa_v2.png`](docs/mapa_v2.png). Se genera con [`tools/generar_mapa.py`](tools/generar_mapa.py), que también produce el mapa de alturas `docs/mapa_altura.png` (16 bits, 1 px = 1 m) que servirá de base para el terreno 3D del juego.
- **Rejilla de construcción común a todo el mapa:** celdas de 5 × 5 m y pisos de 4 m (alturas 1, 5, 9, 13… m). Todos los muros, suelos, escaleras y tejados de los edificios caen en ella, igual que lo que construyan los jugadores. Código: `src/world/rejilla.ts`.
- **Spots:** mesetas cuadradas con el centro en un vértice de la rejilla y el suelo a una altura de nivel. Las carreteras entran perpendiculares por el centro de un lado; dentro de los spots grandes las calles son piezas (asfalto, aceras con bordillo, líneas pintadas, farolas, coches aparcados).
- **Edificios** (`src/world/edificios.ts`): muros con las formas de edición 3×3 (ventana, puerta, escaparate, portón, arco…), escaleras de una celda con peldaños y losa inclinada que suben un piso, hueco con barandilla en la planta de arriba, tejados a dos aguas (edificios de 2 celdas de fondo) o azoteas con pretil, y muebles en cada planta.
- Relieve: Sierra Norte, Picos de Altamira (punto más alto, ~60 m), Sierra del Oeste, Cerro del Pino y Cerro Rojo (desierto), mesetas escalonadas. Agua: Río Encina (nace en el Lago Alto), Río Claro (cruza el desierto en cañón), Arroyo del Pino y estanque del Oasis.
- Siempre el mismo mapa, hecho a mano. Dos biomas: **zona templada** (hierba, bosque, río, colinas) y **desierto** (arena, mesetas, cañón). Isla rodeada de mar.
- **5 spots grandes** y varios pequeños. Todos los nombres son inventados:

| Spot | Tipo | Bioma |
|---|---|---|
| **Puerto Salitre** | Malecón, grúas, mercante amarrado, embarcaderos, naves, lonja y patio de contenedores | Templado (costa) |
| **Villa Encina** | Plaza con fuente, anillo de calles, ayuntamiento con torre, tiendas, bar, bloques y casas con jardín | Templado |
| **Hacienda Altamira** | Casa grande en U con patio, piscina, viñedos y muro de piedra, en lo alto de una colina | Templado |
| **Fundición Roja** | Nave de fundición con chimeneas, silos, torre de carga, vía con vagones, oficinas y depósitos | Frontera templado/desierto |
| **Oasis Cobre** | Casas de adobe alrededor de la plaza del estanque, palmeras, mercado y depósito de agua | Desierto |
| Gasolinera Ruta 9 | Gasolinera | Desierto |
| Granja Molinos | Granja, establo y silo | Templado |
| Antena del Cerro | Estación de radio en lo alto de un cerro | Templado |
| Motel Espejismo | Motel de carretera | Desierto |
| Aserradero | Aserradero en el bosque | Templado |
| Casas del Arroyo | Casas con jardín junto al río | Templado |
| Mina Vieja | Entrada de mina y barracones | Desierto |

- Todo se puede romper y da materiales, salvo lo que debe ser indestructible (terreno, suelo de calles, rocas grandes).
- **Kit de piezas:** primero se diseña cada pieza (muro de ladrillo, ventana, puerta, escalera, tejado, valla, coche abandonado, árbol, roca, mueble…) con su textura. Después se montan las casas y los spots con esas piezas.
- **Texturas:** mezcla de texturas generadas por código y texturas CC0 descargadas (ambientCG, Poly Haven), lo que quede mejor en cada caso. Se pide permiso antes de cada descarga.

---

## 7. Armas, botín y curaciones

Todo está definido en datos (`src/data/`): añadir un arma o una curación nueva es añadir una entrada.

### Rarezas
Común · Especial · Super especial · Épica · Legendaria (gris, verde, azul, morado, naranja).

### Armas del MVP
| Arma | Comportamiento |
|---|---|
| **Escopeta** | Varios perdigones por disparo; cada perdigón es un proyectil |
| **Fusil de asalto** | Disparo automático; dispersión en el primer disparo |

- Proyectiles visibles (balas que se ven salir), sin caída.
- Daño, cadencia y cargador mejoran con la rareza.

### Números de daño
Salen desde el punto del impacto, igual que cuando juegas:
- **Blanco:** cuerpo
- **Amarillo:** cabeza
- **Azul:** daño al escudo

En modo coach se ven los de tu jugador.

### Botín
- Cofres, botín en el suelo, munición (ligera para el fusil, de escopeta) y materiales.

### Curaciones
| Objeto | Efecto |
|---|---|
| Vendas | +15 de vida, hasta 75 |
| Botiquín | Vida al 100 |
| Escudo pequeño | +25 de escudo, hasta 50 |
| Escudo grande | +50 de escudo |

Tiempos de uso y tamaños de pila: en datos, ajustables.

### Inventario
- 5 casillas en horizontal, con munición y cantidad en cada arma o consumible.
- Materiales y munición aparte.
- Al abrir el inventario: reordenar, y soltar armas, munición y materiales.

---

## 8. Construcción y edición

- Piezas: **muro, suelo, rampa y cono/tejado**. Tres materiales (madera, piedra, metal) con distinta vida y distinta velocidad de construcción. **Máximo 500 por material.**
- **Turbo build** activado por defecto.
- Rejilla de construcción fija en todo el mapa.

### Cómo se edita
- **Entrar:** tecla de editar mirando a tu pieza.
- **Marcar:** clic en las casillas, o arrastrar con el botón pulsado.
- **Confirmar:** volver a pulsar la tecla de editar. Con la opción «editar al soltar», también al soltar el clic.
- **Dejarla entera:** tecla de recargar.
- **Salir cambiando:** si cambias de arma o de pieza mientras editas, se aplica lo marcado (si es una edición válida) y sales.
- **Solo las tuyas:** solo se pueden editar piezas propias o del equipo, nunca las de los edificios del mapa.

### Pared (3×3): se marcan las casillas que se quitan
Solo valen estas 25 formas; cualquier otra combinación da «Esa edición no existe». ■ = queda pared, □ = hueco. Cada forma va de arriba abajo.

| Edición | Arriba | Medio | Abajo |
|---|---|---|---|
| Ventana (centro) | ■■■ | ■□■ | ■■■ |
| Ventana izquierda / derecha | ■■■ | □■■ / ■■□ | ■■■ |
| Doble ventana | ■■■ | □■□ | ■■■ |
| Puerta (centro) | ■■■ | ■□■ | ■□■ |
| Puerta izquierda / derecha | ■■■ | □■■ / ■■□ | □■■ / ■■□ |
| Puerta derecha + ventana izquierda | ■■■ | □■□ | ■■□ |
| Puerta izquierda + ventana derecha | ■■■ | □■□ | □■■ |
| Media pared | □□□ | ■■■ | ■■■ |
| Media pared con puerta (centro) | □□□ | ■□■ | ■□■ |
| Media pared con puerta izquierda / derecha | □□□ | □■■ / ■■□ | □■■ / ■■□ |
| Pared baja | □□□ | □□□ | ■■■ |
| Pared baja pequeña (izquierda / derecha) | □□□ | □□□ | ■■□ / □■■ |
| Pared lateral (izquierda / derecha) | ■□□ / □□■ | ■□□ / □□■ | ■□□ / □□■ |
| Pared lateral pequeña (izquierda / derecha) | □□□ | ■□□ / □□■ | ■□□ / □□■ |
| Arco | ■■■ | ■□■ | □□□ |
| Medio arco, pata izquierda / derecha | ■■■ | ■□□ / □□■ | ■□□ / □□■ |
| Triángulo (4 giros) | ■□□ | ■■□ | ■■■ |

- El arco y el medio arco salen curvos; el triángulo sale con el corte en diagonal, no a cuadros.
- Los otros tres giros del triángulo se marcan igual, quitando las 3 casillas de otra esquina.

### Suelo (2×2): se marcan las casillas que se quitan
Vale cualquier combinación menos quitar las 4.
- Quitar 1: queda ¾ de suelo, con esa esquina redondeada.
- Quitar 2 de un lado: medio suelo.
- Quitar 2 en diagonal: queda un puente (las otras dos en diagonal).
- Quitar 3: queda un cuarto de suelo.

### Rampa (2×2): se arrastra por las casillas en el sentido en que debe subir
- **2 casillas seguidas:** media rampa (solo esas dos casillas; las otras quedan vacías).
- **3 casillas en recorrido:** rampa en L; la casilla de la esquina es un rellano plano.
- **Las 4 en recorrido seguido:** rampa en U, con dos rellanos en las esquinas.
- **Las 4 de otra forma** (en dos trazos o saltando en diagonal): rampa entera girada hacia donde se arrastró. Así se cambia el sentido sin recolocarla.
- **Una sola casilla, o un arrastre sin sentido claro:** no vale, y avisa de que hay que arrastrar en el sentido en que debe subir.

### Cono / tejado (2×2): se marcan las esquinas que suben
Sin editar es una pirámide de 2 m. Cada esquina marcada sube hasta 4 m (un piso).
- 1 esquina: cuarto de pirámide, con una arista que baja desde esa esquina.
- 2 esquinas de un lado: plano inclinado igual que una rampa (misma altura e inclinación).
- 2 esquinas en diagonal: dos esquinas altas con un valle entre ellas (media pirámide invertida).
- 3 esquinas: cuarto de pirámide invertida, con un valle hacia la esquina baja.
- Las 4: no vale («No puedes levantar todas las esquinas»).

---

## 9. Dúos: reboot

- Al morir, el jugador suelta su **tarjeta**.
- El compañero la recoge y la usa en una **reboot van**, que queda ocupada unos segundos.
- El jugador reaparece con **100 de madera, 2 escudos pequeños y un fusil de asalto común**.
- Las reboot vans **no se desactivan** en ninguna fase.

---

## 10. Jugadores y bots

### Stats (0–100, fáciles de añadir o cambiar en `data/`)
- **Aim** (puntería)
- **Build** (construcción)
- **Edit** (edición)
- **Toma de decisiones**
- **Rotación / posicionamiento**
- **Consistencia** (cuántos errores comete)

### Personalidad: según la agresividad
La agresividad no es una stat: define la personalidad.

| Personalidad | Agresividad |
|---|---|
| W-key | Muy alta: busca peleas siempre |
| Fragger | Alta: pelea mucho en mitad de partida |
| Equilibrado | Media |
| Rotador | Baja: prioriza la posición |
| Pasivo / jugador de surge | Muy baja: evita peleas, hace el daño justo para el surge |

### Valores que cambian con el tiempo
- **Conocimiento de spot:** cuánto domina cada jugador cada spot. Sube cuanto más cae allí y afecta al loteo, la ruta y las peleas en ese spot.
- **Compenetración del dúo:** propia de cada pareja. Sube cuanto más juegan juntos y afecta a la coordinación.

### Cerebro (objetivo: nivel pro)
- **Percepción:** solo saben lo que ven u oyen (pasos, disparos, construcciones). No hacen trampas.
- **Decisiones:** caída, loteo, rotación según la tormenta y el surge, cuándo pelear y cuándo evitarlo, terceros (third party), curarse.
- **Combate:** apuntado con error humano según Aim y Consistencia, gestión de cobertura y recarga.
- **Construcción:** defensa al recibir daño, rampas para ganar altura, cajas, piece control, ediciones para disparar (peek).
- **Dúos:** se cubren, rotan juntos, comparten objetivo, hacen reboot. La calidad depende de la compenetración.
- **Errores:** según el nivel: fallar ediciones, malas rotaciones, quedarse sin materiales, sobreextenderse.

---

## 11. Modo coach

- **Cámaras:** libre, seguir a un jugador, vista aérea con minimapa, cámara automática que salta a la acción.
- **Velocidades:** x1, x2, x4.
- **Órdenes:**
  - Zona de aterrizaje
  - Agresivo / pasivo
  - Rotar pronto / tarde
  - Ir por kills / jugar a posición
  - Reagruparse con el compañero
  - Priorizar evitar el surge

  Curarse y lotear lo hace el jugador solo. Habrá más órdenes en el futuro.
- El jugador **puede no obedecer**, según su personalidad y disciplina.
- Más adelante: los jugadores contratan al usuario como coach (sin sistema de fichajes).

---

## 12. Modo jugador

- Tercera persona por encima del hombro.
- **Controles configurables en el juego**, incluidos la rueda del ratón (arriba, clic central, abajo) y los botones laterales.

---

## 13. HUD de la partida

| Posición | Elemento | Contenido |
|---|---|---|
| Arriba izquierda | Info equipo | Vida y escudo, nombre y kills del compañero |
| Arriba centro | Avisos | Cambio de fase de tormenta; surge WARNING / ACTIVO |
| Arriba derecha | Minimapa | |
| Bajo el minimapa | Info de partida | Jugadores vivos, kills, tiempo de tormenta |
| Debajo | SURGE | Si está en WARNING o ACTIVO: above X o below X |
| Abajo derecha | Inventario | 5 casillas en horizontal con munición y cantidades; materiales |
| Abajo centro | Aviso de eliminación | |
| Abajo centro | PTS | Puntos del equipo en el torneo: acumulados, y se suman en directo durante la partida |
| Abajo izquierda | Vida y escudo | |

Sin repeticiones por ahora.

---

## 14. Sonido y datos

- **Muchos sonidos:** disparos (distintos por arma y con distancia), impactos, pasos por superficie, construir, editar, romper, materiales, cofres, curaciones, tormenta, autobús, paracaídas, avisos de surge y eliminaciones.
- **Estadísticas por partida y acumuladas por jugador:** kills, daño, puesto, puntos, daño de surge recibido, materiales usados… Se guardan en `localStorage`.

---

## 15. Pendientes por decidir

- [x] **Fases de tormenta** y **límites de surge**: ver secciones 4 y 5.
- [ ] Daño y frecuencia de los pulsos de surge (propuesta en la sección 5).
- [ ] Vida de cada material y de cada pieza; velocidad de construcción.
- [ ] Números de daño y cadencia por rareza de cada arma.

---

## 16. Hitos

Cada hito es jugable y se prueba antes de pasar al siguiente.

### Hito 1: Mundo y movimiento
- [x] Proyecto base (Vite + TypeScript + Three.js) y bucle de simulación con paso fijo
- [x] Kit de piezas prediseñadas con texturas
- [x] Terreno con relieve, dos biomas, río, mar
- [x] Los 5 spots grandes y los pequeños montados con el kit
- [x] Movimiento en 3.ª persona (andar, correr, saltar, agacharse) y colisiones
- [x] Cámara de jugador y cámara libre
- [x] Fases de tormenta decididas (sección 4)

**Cómo arrancarlo:** `npm install` (solo la primera vez) y `npm run dev`; abrir http://localhost:5173.
Si se cambia el mapa: `npm run mapa` regenera `public/mapa/` y `docs/mapa_v2.png`.

**Valores del Hito 1** (en `src/data/fisica.ts`): correr 5,4 m/s · sprint 6,9 m/s · agachado 2,7 m/s · salto ≈ 1,25 m ·
escalón máximo 0,55 m · pendiente máxima ≈ 49° · altura de piso 4 m · escaleras de 5,2 m de largo.

### Hito 2: Ciclo de partida
- [x] Transporte con ruta aleatoria (un dirigible propio), salto, caída libre con picado y paracaídas
- [x] Cofres, botín en el suelo, munición, materiales
- [x] Escopeta y fusil (5 rarezas), proyectiles visibles, números de daño
- [x] Curaciones, vida y escudo, inventario
- [x] Tormenta por fases (muro visible, daño por segundo, aviso de fase y distancia a la zona segura; surge pendiente de los bots)
- [x] Destrucción del entorno y recogida de materiales
- [x] Sonidos básicos

### Hito 3: Construcción y edición
- [x] Muro, suelo, rampa y cono en rejilla, 3 materiales, turbo build
- [x] Edición completa según la sección 8, con su validación
- [x] Vida de las piezas, destrucción, piezas sin apoyo que se caen

### Hito 4: Bots básicos
- [x] Percepción (vista y oído)
- [x] Caída, loteo, rotación con la tormenta
- [x] Combate con apuntado humano según stats
- [x] Construcción defensiva y rampas

### Hito 5: Bots avanzados
- [x] Peleas de construcción, piece control, ediciones para disparar
- [x] Personalidades y errores según nivel
- [x] Gestión del surge
- [x] Dúos coordinados, reboot, compenetración, conocimiento de spot

### Hito 6: Modo coach y HUD
- [x] Cámaras de espectador, velocidades x1, x2, x4
- [x] Órdenes y obediencia
- [x] HUD completo (sección 13) y sistema de surge (sección 5)
- [x] Puntuación en directo, reboot van, estadísticas
- [x] Simulación rápida sin gráficos

### Hito 7: Menú del prototipo
- [x] Elegir modo (coach o jugador) y formato (solos o dúos)
- [x] 20 jugadores predeterminados, editables (nombre y stats)
- [x] Editar la tabla de puntuación
- [x] Controles configurables
- [x] Guardado en `localStorage`

---

## 17. Registro de decisiones

| Fecha | Decisión |
|---|---|
| 2026-12-03 | Proyecto nuevo desde cero en STF - V5; tecnología TypeScript + Three.js |
| 2026-12-03 | Desarrollo por hitos jugables |
| 2026-12-03 | Formato, puntuación, surge, reboot, edición, HUD y stats definidos (este documento) |
| 2026-12-03 | Fases de tormenta: se deciden al terminar el Hito 1 |
| 2026-12-03 | Surge: todos empiezan con −30 de daño |
| 2026-12-03 | Mapa: más realista (costa irregular, más ríos y montañas) |
| 2026-12-03 | Mapa aprobado (imagen del usuario). Picos de Altamira con macizo propio al NE (73 m); mar obligatorio en todo el borde |
| 2026-12-03 | Simulación a 60 ticks/s; un piso de edificio = 4 m (igual que la construcción) |
| 2026-12-03 | Texturas generadas por código de momento; las CC0 descargadas, más adelante y con permiso |
| 2026-12-03 | Mapa reducido a 440 × 440 m. Rejilla global de 5 × 5 × 4 m que respetan todos los muros, suelos y escaleras; spots en mesetas cuadradas alineadas con ella |
| 2026-12-03 | Pueblos con calles, aceras, plazas, parcelas y props, tomando como referencia la imagen del mapa que pasó el usuario; escaleras con peldaños reales |
| 2026-12-03 | Ríos con muy poca pendiente (≈1,5 %, del nacimiento al mar), valle tallado y orilla garantizada a ambos lados; puentes donde los cruza una carretera. Las mesetas de los spots cubren siempre su cuadrado completo (salvo el agua del puerto) |
| 2026-12-03 | Aspecto visual (Three.js): posprocesado (oclusión ambiental a media resolución, bloom suave, corrección de color), sol más cálido, terreno con variación de tono, agua turquesa con cáusticas. Sin matas de hierba (lo pidió el usuario). Pinos, árboles, arbustos verdes y rocas grises con modelos glTF del *Stylized Nature MegaKit* (Quaternius, CC0) en `public/modelos/naturaleza/`, con detalle por distancia (modelo completo a menos de ~40 m). Packs originales en `assets_fuente/`; el *Medieval Village MegaKit* queda para los edificios |
| 2026-12-04 | Fachadas de yeso, ladrillo y piedra vestidas con piezas del *Medieval Village MegaKit* (Quaternius, CC0) en `public/modelos/pueblo/`: la colisión sigue siendo la de la rejilla (muro invisible) y encima va el modelo escalado a 5 × 4 m (pieza central con hueco de 3,33 m y relleno a los lados). En esas fachadas los huecos se simplifican a ventana o puerta, que son las formas del kit. Nueva forma de pieza `modelo` (solo decorado). Visor de modelos para desarrollo en `/visor.html` |
| 2026-12-04 | Casas vestidas: tejado a dos aguas de teja curva, piñones de entramado y chimeneas del kit medieval (la colisión siguen siendo las rampas de la rejilla, invisibles); esquinas de madera oscura o piedra. Árboles lejanos (a más de ~50 m) con versión simple de tronco y copa en capas. Proyecto en git (sin `assets_fuente/`, que guarda los packs originales) |
| 2026-12-04 | Montañas más escarpadas: crestas afiladas y barrancos con ruido "ridged" según la altura, estratos de roca en escalones de 3 m en las partes altas y peñascos grandes (rocas del kit escaladas, rojizas en el desierto) en las laderas empinadas. Árboles con modelo completo hasta ~110 m |
| 2026-12-04 | Las mesetas de spot que caen hacia la costa llevan un talud natural (pendiente ~37°, esquinas redondeadas y borde irregular) en vez de un corte vertical; los peñascos se apoyan en el punto más bajo de su huella; el fondo del mar fuera del mapa sigue el borde (sin línea recta en el agua) |
| 2026-12-04 | 20 jugadores por partida (solos: 20 equipos; dúos: 10). Tormenta de 6 fases (tabla de la sección 4) y límites de surge 20, 18, 15, 12, 9, 6 |
| 2026-12-04 | Tormenta implementada: lógica en `src/sim/tormenta.ts` (sin gráficos) con los datos de `src/data/tormenta.ts`. El daño se aplica una vez por segundo y quita vida directamente (no escudo). El reloj mostrado va ×5. De momento el jugador empieza en Villa Encina y **R** reinicia la partida, hasta que llegue el autobús |
| 2026-12-04 | Surge: 25 de daño cada 5 s a cada jugador que va por debajo con el surge ACTIVO (gasta escudo y luego vida). Implementado en `src/sim/surge.ts`; se verá en partida cuando haya bots |
| 2026-12-04 | Transporte inicial: dirigible de diseño propio que cruza la isla en línea recta a 110 m y 20 m/s (25 s de ruta) por una ruta distinta cada partida; se salta con Espacio y al final de la ruta saltan todos. Caída libre a 20 m/s (32 m/s en picado), paracaídas que se abre con Espacio o solo a 30 m del suelo y baja a 4,5 m/s. La tormenta empieza 12 s después de acabar la ruta |
| 2026-12-04 | Tormenta y salto: se marca en el suelo un anillo blanco con la próxima zona; la tormenta hace su primer daño tras 1 s fuera y solo quita vida; el surge quita escudo y luego vida. Dirigible a 150 m; caída libre 18 m/s (17 m/s horizontal), planeo 15 m/s horizontal y 4 m/s de descenso: con el paracaídas abierto todo el rato se llega a cualquier punto de la isla (margen calculado ≥ 34 m) |
| 2026-12-04 | Tormenta: anillo de la próxima zona más fino (0,24 m); diámetro inicial 600 m (cubre la isla, el primer cierre ya no es tan rápido); los relojes del HUD van en tiempo real |
| 2026-12-04 | Rarezas con los nombres de las imágenes del usuario: Común, Especial, Super especial, Épica, Legendaria. Imágenes de armas, curas, munición y materiales en `public/img/objetos/`. Curación nueva: Salpicón saludable (+20 de vida y lo que sobre, escudo; 1 s; pila 4) |
| 2026-12-04 | Botín e inventario: cofres bajo techo en los spots (4 o 7 por spot, sin armas comunes) y objetos en el suelo con su munición; E recoge o abre, la munición y los materiales se recogen solos; pico (F) + 5 casillas (1-5 o rueda), Tab abre el inventario (clic en dos casillas para cambiarlas, clic derecho suelta). Recargar pasa a R y reiniciar a P |
| 2026-12-04 | Armas: escopeta (10 perdigones, cabeza ×1,8) y fusil automático (cabeza ×1,5, primer disparo preciso), proyectiles visibles sin caída; los perdigones de un disparo se suman en un número (blanco cuerpo, amarillo cabeza, azul escudo). Hasta que haya bots, cada spot tiene una diana de práctica (100 de vida + 50 de escudo, reaparece a los 4 s) |
| 2026-12-04 | Destrucción: cada muro se rompe entero con su fachada (madera 150, piedra 300, metal 450 de vida); el pico hace 50 y da 4-8 de material; las balas también rompen. Árboles y rocas dan material pero aún no se rompen. Al reiniciar se reconstruye todo. Sonidos básicos sintetizados con Web Audio |
| 2026-12-04 | Armas, pico, curas, munición y materiales con modelos 3D propios (low-poly, una geometría por objeto): en el suelo flotan girando con un halo del color de la rareza (las armas, además, con un haz de luz) y se ven en la mano del personaje (pose de apuntar con armas, golpe animado con el pico). La munición se ve solo en las casillas de las armas. Las construcciones dañadas muestran su vida (barra y número) al estar a menos de 9 m; el pico quita 50, el fusil su daño y la escopeta la mitad (×0,5) |
| 2026-12-04 | Objetos con la imagen exacta: `tools/recortar_objetos.py` quita el fondo de las imágenes y guarda recortes PNG (`public/img/objetos/recorte/`); en el suelo y en la mano se ven como esa imagen con grosor (6 capas), las armas enderezadas con el eje largo de la imagen. El pico muestra "+n" con el icono del material. Árboles, cactus y rocas se rompen (150 y 300 de vida) y dan material; los muebles y props, escaleras y tejados se rompen enteros (no quedan restos atravesables). Apuntar con clic derecho: zoom (fusil 50°, escopeta 62°), cámara más cerca, sin sprint y menos dispersión (fusil ×0,35 y primer disparo preciso, escopeta ×0,8); el fusil acumula dispersión al disparar seguido. Miras: aro (pico), cruz que se abre con la dispersión (fusil), círculo del tamaño del cono (escopeta), punto (curas) |
| 2026-12-04 | Objetos del suelo como en STF V4: la imagen recortada como sprite que siempre mira a la cámara y flota (±8 cm, fase al azar), anillo en el suelo (color de la rareza en armas, blanco en el resto) y, en las armas, un haz de luz de 3,2 m aditivo al 28 % que el bloom hace brillar. En la mano se mantiene la imagen con grosor |
| 2026-12-04 | Las balas salen sobre la línea de la mira (desde el punto de esa línea a la altura del jugador), así que van justo al centro de la mira. Los sprites, haces, anillos, balas y objetos en la mano no entran en la oclusión ambiental (quitaba un cuadrado oscuro alrededor de cada objeto) |
| 2026-12-04 | Rarezas de las curaciones: vendaje común; mini escudo y botiquín especial; salpicón saludable y escudo grande super especial (color de casilla y anillo en el suelo). Fuera el nombre del objeto en la mano bajo los materiales |
| 2026-12-04 | En la mano, modelos 3D propios (`src/render/modelosMano.ts`) basados en las imágenes: fusil negro con asa y cargador curvo (común, especial, super especial) y fusil color arena con raíl y culata plegable (épico; legendario más dorado); escopeta de corredera con madera (común a super especial) y escopeta táctica con guardamanos de nervios y culata esqueleto (épica; legendaria con cuerpo dorado). Una franja del color de la rareza en el cajón. Curaciones: rollo de venda, maletín botiquín, frasco con corcho (mini escudo), tarro con tapa (escudo grande) y pack de 4 latas (salpicón). En el suelo siguen los sprites |
| 2026-12-04 | Construcción (Hito 3): Q muro, Z suelo, C rampa, V cono; clic coloca (mantenido = turbo build, una pieza cada 0,06 s como mínimo); clic derecho cambia de material mientras se construye (si no quedan 10 del elegido pasa a otro). Coste 10 por pieza y máximo 500 de cada material. Vida y tiempo hasta completarse: madera 150 / 4 s, piedra 300 / 9 s, metal 500 / 15 s; al colocarla empieza con el 10 % y sube mientras se construye. Rejilla de 5 × 4 m, la del mapa. Los muros suben de nivel si dejan como mucho 1,2 m de hueco debajo (en cuestas no quedan medio enterrados); suelos, rampas y conos van al nivel de los pies. Una pieza necesita suelo, el mapa u otra pieza con la que comparta un borde (tocarse por una esquina no vale); al romper una, las que se quedan sin apoyo caen en cadena. G entra a editar la pieza propia apuntada (solo las tuyas o de tu equipo) y G confirma; clic marca casillas (arrastrar marca varias; en rampas se arrastra en el sentido en que sube), R la deja entera. Ediciones de muro con validación (puertas, ventanas, arcos curvos, medios arcos, triángulos diagonales…), suelo (no se puede quitar entero), cono (esquinas levantadas, no todas) y rampa (media, en L, en U, girada). Para dejar Ctrl a agacharse, la cámara libre pasa a F8 |
| 2026-12-04 | Al apuntar a una construcción propia a menos de 8 m, la pieza se ilumina y sale encima el botón "G Editar" (así se sabe cuál se va a editar). Al editar un cono o una rampa la pieza se ve transparente y la rejilla de 4 casillas queda en el suelo de su celda; la rejilla se ve siempre (no la tapan la pieza ni el terreno). Huecos para ver a través: la madera tiene rendijas entre tablas (muchas, de unos 15 cm); la piedra, alguna junta abierta entre bloques (pocas, de unos 12 cm); el metal, ninguna. Los huecos son solo visuales: las balas no pasan por ellos |
| 2026-12-04 | Conos editados sólidos: su colisión son 8 × 8 columnas hasta la superficie del cono (con dos esquinas de un lado sigue siendo una rampa). La rampa se queda con la orientación de su última edición: al reeditarla o dejarla entera (R) parte de esa dirección |
| 2026-12-04 | Bots básicos (Hito 4, `src/ai/bot.ts`): el modo jugador son 20 jugadores, tú y 19 bots con nombres y stats propios (`src/data/bots.ts`). Cada bot produce lo mismo que el teclado y el ratón (un Mando y órdenes) y usa las mismas reglas que el humano. **Percepción:** ven hasta 120 m en un cono de unos 150° (o a menos de 7 m aunque estén detrás) si hay línea de visión al pecho o a la cabeza; oyen disparos (90 m), construcciones (45 m), pico (30 m) y pasos (20 m corriendo, 10 m andando) con la posición aproximada, y saben de dónde les llega el daño; lo recuerdan 5 s. **Caída:** eligen un spot cerca de la ruta (más peso los grandes y menos cuantos más van ya a ese spot), saltan cuando el destino está a tiro y aterrizan en un sitio abierto a la altura de un cofre. **Loteo:** cofres y objetos útiles cercanos (arma de un tipo que no tienen o de más rareza, curas, munición y materiales); rompen techos y suelos con el pico para llegar a otro piso, pican lo que les tapa el paso y rodean si se atascan. **Farmeo** de árboles y rocas con menos de 150 materiales. **Rotación:** van a la zona siguiente con más margen cuanto mejor rotan. **Combate:** solo buscan pelea a menos de 45 m o si les disparan; escopeta a menos de 11 m y fusil más lejos; tiempo de reacción (0,75–0,18 s según toma de decisiones), giro (3,5–11 rad/s) y error de apuntado (0,075–0,014 rad) según Aim, con fallos grandes según Consistencia; adelantan el movimiento del rival, se mueven de lado y saltan. **Construcción:** muro y rampa hacia quien les dispara y rampas para subir hacia un rival más alto. **Curación** cuando no hay peligro en 2,5 s. Al eliminar a alguien suelta todo lo que lleva; aviso de eliminaciones abajo en el centro, jugadores vivos y tus eliminaciones bajo la tormenta, y puesto final o victoria. Quitadas las dianas de práctica. Una partida de prueba duró 3:40 (con el surge y las personalidades del Hito 5 debería alargarse) |
| 2026-12-04 | Bots avanzados (Hito 5). **Personalidad** (`PERSONALIDADES` en `src/data/bots.ts`): distancia a la que buscan pelea (W-key 70 m … pasivo 18 m), probabilidad de investigar ruidos y de meterse en peleas ajenas (third party), margen con que rotan y cuánto persiguen; hasta que cierra la primera zona pelean a la mitad de distancia e investigan menos. **Errores según la consistencia** (`ERRORES`): rotar tarde en esa partida, editar mal (otra forma o el doble de lento), sobreextenderse (persiguen el doble y no se retiran) y no guardar materiales (los consistentes guardan 60 para pelear). Con menos de 50 de vida y escudo los que saben se retiran: caja y curarse, o huir hacia la zona. **Peleas de construcción**: caja (muro hacia el rival, lados, detrás y cono de tejado) al recibir daño, una pieza cada 0,08–0,32 s según Build; dentro de la caja abren una puerta en el muro hacia el rival (0,16–0,7 s según Edit), se asoman 1–2 s y la cierran (antes si les dan); piece control: disparan a la pieza del rival que tapa la línea y, cuando cae, ponen la suya en ese hueco; rampas hacia el rival más alto con algún muro delante. **Surge**: funciona en la partida con las reglas de la sección 5 (25 cada 5 s; todos empiezan 30 below) y el HUD muestra AVISO / SURGE ACTIVO con tu above / below; los bots que van below buscan pelea más lejos e investigan más. **Dúos** (F2 cambia solos/dúos y reinicia; tú vas con el primer bot): sin fuego amigo, caen en el mismo spot (en cofres distintos; con compañero humano, saltan cuando saltas y te siguen), rotan al mismo punto, se reagrupan si se alejan (60 m − compenetración × 0,4), se avisan de con quién pelean y quién les dispara (más a menudo cuanto más compenetrados) y hacen reboot: al morir con el compañero vivo cae una tarjeta (dura 90 s, se recoge pasando por encima), una furgoneta junto a cada spot, 4 s a su lado (tú: mantener E), reaparece planeando 45 m encima con 100 de madera, 2 escudos pequeños y fusil común con 60 balas medianas. El puesto es por equipo y, si te eliminan, la cámara sigue a tu compañero. **Conocimiento de spot y compenetración** se guardan en el navegador (`src/game/progreso.ts`): empiezan algo al azar pero fijos por jugador o pareja y suben al acabar cada partida (+6 el spot donde cayó, +4 la pareja); el conocimiento hace que elijan más ese spot, caigan más cerca del cofre, loteen más lejos y salgan antes de los atascos. Con el ritmo de bajas actual el surge rara vez llega a activarse sin forzarlo (los límites de la sección 5 son para lobbies que aguantan más). |
| 2026-12-04 | **Pelear o posicionarse según lo que más puntos da** (`valorPelea` en `src/ai/bot.ts`, constantes en `src/data/torneo.ts`). Ante cada rival el bot calcula en puntos de torneo: probabilidad de ganar (diferencia de nivel —aim, build, edit y decisiones, la reputación que todos conocen; al humano se le supone 68—, vida y escudo, altura, compañeros cerca y si el rival ya está peleando con otro: third party) × lo que da la kill (2 puntos, más el puesto que se sube si deja a su equipo fuera) − probabilidad de perder × los puntos de puesto que perdería al morir ahora (según el puesto que espera sacar por su nivel frente a la media del lobby). Lo que se pierde al morir pesa más cuanto más importante es el torneo: **Copa abierta** (se arriesga y se buscan kills), **Clasificatoria** (por defecto: hay que entrar en el corte) y **Final cerrada** (a full posición); F4 cambia el tipo y empieza otra partida, y el HUD muestra el torneo y tus puntos de la partida. Los **mejores del lobby** (más de 6 puntos de nivel sobre la media) valoran más las kills, así que siguen yendo agresivos aunque el torneo importe; la personalidad suma o resta a la valoración, menos cuanto más importa el torneo. Si pelear no compensa: no buscan pelea (aunque se crucen con alguien, salvo que les ataque), dejan el botín que un rival tiene más cerca, no investigan ruidos y, si les disparan de lejos y no van justos de zona, ponen un muro y se van. Si va por debajo en el surge activo o está en el último círculo, morir le cuesta poco (moriría igual) y pelea. Jugando a posición rotan antes (hasta 20 s más en una final), buscan un sitio alto en su lado de la zona y lejos de los rivales que conocen, y se quedan agachados vigilando. En las simulaciones (solos): copa abierta, 3 vivos al llegar a la fase 4 y 16 de las 19 muertes por eliminación; final, 11 vivos en la fase 4, con muertes repartidas entre eliminaciones, surge y tormenta. |
| 2026-12-04 | **Controles editables** (adelanto del Hito 7): botón "⚙ Controles" (visible con el juego en pausa) o **F10** abren un panel con todas las acciones por grupos (movimiento, combate e inventario, construcción, partida y pruebas). Cada acción tiene tecla principal y secundaria: clic en una y se pulsa la nueva tecla, cualquier botón del ratón (también los laterales) o la rueda; **Supr** la quita y **Esc** cancela. Si la tecla ya era de otra acción, se intercambian (saltar/subir y agacharse/bajar pueden compartir tecla). También la sensibilidad del ratón (×0,4 a ×2,5) y "Restablecer todo". Se guarda en el navegador (`stf5_controles`, `stf5_sensibilidad`). La ayuda de abajo, los avisos ("Pulsa E…") y las etiquetas del HUD (casillas, pico, piezas de construcción, botón Editar) muestran siempre las teclas asignadas. Con el panel abierto el juego no recibe teclas, y se cierra al volver a hacer clic en el juego. |
| 2026-12-04 | **Hito 6: modo coach, HUD, torneo y simulación rápida.** **Núcleo sin gráficos** (`src/sim/simulacion.ts`): todo lo de la partida (mundo, botín, construcciones, balas, tormenta, surge, reboot, competidores y cerebros) sale de `game/partida.ts`; la partida con gráficos lo dibuja y pone delante al humano o al coach, y la simulación rápida usa el mismo código. **Modo coach** (F6 alterna con el modo jugador y empieza otro torneo): entrenas a **Vega** (jugador propio, `JUGADOR_COACH`), que es un bot más. Cámaras (F7): seguir jugador (ratón para girar), vista aérea, cámara libre (WASD) y automática (va a la pelea más reciente y se queda al menos 4 s); ← → cambian de jugador; X cambia la velocidad x1 / x2 / x4. **Órdenes** (O, se guardan en `stf5_ordenes`): zona de aterrizaje (clic en el mapa del panel; clic derecho la quita), actitud normal / agresiva / pasiva, rotar pronto / tarde, prioridad kills / posición, reagruparse (dúos) y priorizar evitar el surge; van a tu jugador y a su compañero y cambian su valoración de las peleas, la distancia de pelea, el margen de rotación (+25 / −20 s), lo que tardan en reagruparse (14 m) y el spot de caída. **Obediencia** (`src/sim/ordenes.ts`): cada jugador tiene disciplina (0–100, nueva en `DatosBot`); la probabilidad de cumplir cada orden es 0,2 + 0,8 × disciplina − lo que choca con su personalidad (p. ej. pasivo a un W-key −0,4) − despiste por poca consistencia; se decide al dar la orden y cada 30 s, y el panel muestra «obedece / ignora» con el porcentaje. **HUD (sección 13)**: arriba a la izquierda el equipo (vida, escudo, kills y estado; en el coach, el seguido resaltado), arriba en el centro los avisos de fase y de surge, arriba a la derecha el **minimapa** (relieve, zona actual y siguiente, ruta del dirigible, tu equipo; en el coach, todos; M lo agranda) y debajo la información de partida con el surge (above / below del que se mira), abajo a la izquierda vida y escudo, abajo en el centro las eliminaciones y los **PTS en directo** (acumulados del torneo + los de la partida en curso y el puesto provisional), abajo a la derecha el inventario (en el coach, el del jugador seguido). Datos de depuración ocultos por defecto (F3). **Torneo** de 6 partidas (`src/sim/clasificacion.ts`, guardado en `stf5_torneo`: se sigue tras recargar): P pasa a la siguiente partida, L abre la clasificación por equipos (puntos por partida, victorias, eliminaciones), la tabla de la partida (puesto, eliminaciones, daño, daño de surge, materiales, puntos) y las **estadísticas acumuladas** por jugador (`stf5_estadisticas`). Cambiar solos/dúos, el tipo de torneo o el modo empieza un torneo nuevo. **Simulación rápida**: desde la clasificación, «Simular las N partidas que quedan» (o un torneo entero) las juega sin gráficos en Workers (hasta 4 a la vez, con barra de progreso); en el modo jugador, a ti te sustituye un bot de nivel 68 («Tú»), y en el coach, Vega con tus órdenes. Cinco partidas tardan menos de 20 s. Cada partida (jugada o simulada) suma a las estadísticas y al progreso de spots y compenetración. |
| 2026-12-04 | **HUD más limpio** (fuera la información que no hace falta en partida). Bajo el minimapa, solo tres datos con icono: reloj de la tormenta (blanco en espera, morado mientras se cierra; desaparece cuando se ha cerrado del todo), jugadores vivos y eliminaciones; y la línea del surge solo cuando hay aviso o está activo (límite y ▲ above / ▼ below). Quitados del HUD el texto de fase, la distancia y el rumbo a la zona, el daño por segundo, el tiempo de partida y el nombre del torneo: el camino a la zona segura se ve como una línea discontinua en el minimapa cuando se está fuera, y el torneo, en el aviso al empezar la partida y en la clasificación. PTS compacto (puntos, +lo de esta partida, puesto en el torneo). Equipo con un icono para las eliminaciones. Barra del coach reducida a jugador, cámara y velocidad. La lista larga de controles ya no se ve en pantalla: al pausar sale solo lo esencial y el resto está en el panel de controles (F10). En ventanas estrechas (menos de 1100 px) la vida y los PTS suben por encima del inventario para no pisarse. |
| 2026-12-05 | **Hito 7: menú del prototipo.** Se abre al arrancar y con **F1** o el botón "☰ Menú" (la partida se pausa mientras está abierto). Pestañas: **Jugar** (modo jugador o coach, solos o dúos, tipo de torneo, número de partidas, tu nombre o el jugador que entrenas; en dúos su pareja es el de al lado), **Jugadores** (los 20 predeterminados, con nombre y stats editables; los nombres no se repiten), **Puntuación** (puntos por puesto en solos y dúos y puntos por eliminación) y **Datos guardados** (borrar estadísticas, progreso o todo, y volver a la configuración por defecto). Los cambios son un borrador hasta pulsar "Empezar torneo nuevo" (se avisa si hay cambios sin aplicar); "Continuar" vuelve al torneo en curso. La configuración se guarda en `stf5_config` (`src/data/config.ts`, sin gráficos). Cada torneo guarda la tabla de puntos con la que empezó, y la simulación rápida en Workers usa la misma tabla. Al recargar, el torneo guardado solo se recupera si coincide con la configuración (modo, formato, tipo y partidas). |
| 2026-12-05 | **Mucho más botín y bots mucho más listos.** **Botín** (`BOTIN` en `src/sim/botin.ts`): 11 cofres por spot pequeño y 20 por grande (casi todos dentro de los edificios, alguno entre las casas, separados al menos 4 m), 16 / 30 objetos en el suelo por spot, y fuera de los spots 26 cofres al aire libre y 110 objetos sueltos por toda la isla: unos 200 cofres y 450 objetos por partida (antes 52 y 115). Un objeto suelto es un arma con su munición al lado (36 %), una curación (26 %), munición (20 %) o 30 de material (18 %). Los cofres se dibujan con mallas instanciadas y los objetos solo a menos de 85 m. **Cerebro de los bots** (`src/ai/bot.ts`): miran más lejos (150 m) y más a menudo cuanto mejores son sus decisiones; eligen rival priorizando al que les dispara, al que está tocado y al que está recargando, curándose o peleando con otro. **Pelear o no:** a un rival a la vista y a tiro (fusil hasta 95 m, escopeta hasta 16 m) se le dispara salvo que no compense nada (en los torneos importantes hace falta que compense más de lejos); siempre si él ya les apunta, si está tocado u ocupado, y en el final (penúltimo círculo o 4 equipos) contra cualquiera cerca; la vida del rival cuenta en lo que vale la pelea solo si se le ve. Si la zona aprieta, pelean moviéndose hacia ella (corren mirando al rival). **Disparo:** apuntan con la mira con el fusil a más de 9 m; de lejos (más de 38 m) tiros sueltos agachados para que cada bala vaya recta, a media distancia ráfagas (2 a 6 balas según la puntería), cerca a fuego seguido; adelantan el movimiento del rival (también en el aire) mejor cuanto más puntería; con la escopeta vacía sacan el fusil en vez de recargar y los buenos tras el escopetazo pasan al fusil; recargan sin ver al rival, a cubierto o con el cargador vacío. Se acercan a quien está tocado u ocupado. **Construcción:** reaccionan a los disparos con muro, rampa o caja con un retraso según la stat; antes de curarse con rivales cerca se hacen una caja; farmean hasta 150 de material en la primera mitad. **Loteo:** van a por lo que más les sirve por metro (arma que falta o mejor, escudos si les falta escudo, munición si les falta, materiales) y cambian de objetivo solo si aparece algo bastante mejor; cuanto más avanza la tormenta, menos se desvían. **Quietos:** ya no giran sobre sí mismos: vigilan hacia el último rival conocido o hacia fuera de la zona, barriendo a los lados, con el arma en la mano y recargando. Medido con 4 partidas sin gráficos (final cerrada, solos): de ~8 a ~18 eliminaciones de 19 por partida, de ~10 muertos por surge a ninguno, el triple de daño, y el tiempo que un bot ve a un rival sin pelear baja del ~70 % al ~20 % (casi siempre sin arma aún o loteando lejos). |
| 2026-12-05 | **Bots: caminos, decisiones firmes y peleas más listas** (medido con un banco de pruebas sin gráficos). **Caminos** (`src/ai/camino.ts`): búsqueda A* en una rejilla de un tercio de baldosa (1,67 m; las puertas y las escaleras caen en el centro de una celda) con la altura de cada nodo: recorre pisos, sube escaleras y rampas, se baja de tejados y pisos, salta vallas y pretiles bajos, evita laderas más empinadas de lo que se sube andando y el agua honda, y comprueba que se cabe a la altura de salida y de llegada. Se va recto si se puede; con caché mientras el mundo no cambie (`MundoColision.version`), un máximo de 3 búsquedas por tick entre todos y memoria de destinos inalcanzables. Si siguiendo un camino no avanza, marca esa celda como bloqueada y busca otro. El botín al que no se llega se descarta. **Decisiones firmes:** al empezar a rotar se compromete hasta llegar (solo coge lo que pilla de camino y vuelve a la rotación): antes cambiaban de idea cada 0,3 s entre lotear y rotar y corrían en círculos. **Salto** a ≈1,45 m (`impulsoSalto` 8,4) para poder saltar los pretiles de los tejados (1,33 m): antes quien caía en un tejado plano no podía bajar. **Pelea:** al perder de vista al rival, empujan solo si conviene (rival tocado u ocupado, agresivos, por debajo en el surge); si no, aguantan el ángulo agachados apuntando a donde estaba y luego se acercan con cuidado, siempre apuntando. Solo huyen corriendo si el rival está lejos o pueden hacerse una caja; si no, siguen peleando (y rematan si el rival también está tocado) o ponen muros mientras se van. No disparan si hay una pared en la línea de tiro. Error de apuntado de 0,06 a 0,008 rad según la puntería. Resultado (3 partidas, final cerrada): tiempo atascado del 28 % al ~5 %, muertes huyendo de 21 a 8, acierto con fusil del 17 % al 28 % (de lejos del 3 % al 15 %), y la simulación rápida tarda lo mismo que antes (~16 s por partida). |
| 2026-12-05 | **Los bots siguen un plan.** En vez de elegir cada pocas décimas lo que más les apetece (y cambiar de idea a mitad de camino), cada bot tiene una **ruta en la cabeza** (`plan` en `CerebroBot`): una ruta de botín ordenada (lo que más le sirve por metro desde donde va a estar, contando con lo que ya habrá cogido; tiene que caber en el tiempo que le queda antes de rotar), farmear si va corto y le da tiempo, y su sitio en la zona. Sigue el plan paso a paso y **solo lo rehace cuando pasa algo**: zona nueva, hay que rotar ya, se acaba el plan, sale de una pelea o de curarse, ve algo que le cambia la partida (un arma que le falta) o **un paso deja de valer** (cofre abierto, objeto que ya no está, inalcanzable, o un rival más cerca de ese botín). **Según lo bueno que sea (decisiones):** los mejores tienen en cuenta más opciones (45 % → 100 %), planean más pasos (2–5), buscan enseguida una alternativa cuando un paso se tuerce y rehacen al salir de una pelea; los peores se fijan en menos cosas y siguen con lo que les quedaba. Reboot, compañero lejos y ruidos que quiera investigar pasan por delante del plan. Además: coger y abrir mira la distancia en horizontal y la altura por separado (antes daban vueltas alrededor de objetos sin llegar a cogerlos), se acercan al botín sin esprintar y, si llevan 5 s al lado sin poder cogerlo, lo dan por imposible. Medido (3 finales): ventanas de 3 s dando vueltas 503 → 339 (loteando 192 → 70), cambios de destino 1536 → 1156. |
| 2026-12-05 | **Todos los jugadores lotean igual de bien.** Elegir el botín y gestionar el inventario ya no depende del nivel del jugador (el nivel solo cambia lo rápido que reaccionan cuando el plan se tuerce): todos tienen en cuenta todas las opciones y planean hasta 5 pasos de botín. **Inventario** (`cambioInventario` en `src/ai/bot.ts`, lo usan los bots al decidir y la simulación al coger): una arma de cada tipo y la de más rareza; cada curación vale por unidad y hasta lo que de verdad sirve (escudo grande 5,5 ×2, botiquín 5 ×2, salpicón 3 ×4, mini escudo 2,5 ×4, vendaje 1 ×5); con el inventario lleno se cambia la curación que menos vale por una que valga claramente más (la otra se queda en el suelo), y un arma que le falta siempre entra en lugar de la peor curación. Un arma sin munición para ella vale menos. **Usar curaciones** sin desperdiciarlas: minis hasta 50 de escudo, el escudo grande con 50 o menos, salpicón, botiquín con poca vida, vendajes hasta 75. Medido (4 clasificatorias, a los 45 s): vida en curaciones que llevan 6–20 → 26–65, casillas vacías 2,5 → 2,0, con las dos armas 64–87 % → 73–91 %. |
| 2026-12-05 | **Looteo de jugador real y reacción de cerca** (respuestas del usuario a las preguntas sobre cómo juegan los pros). **Lo que saben del botín** (`LOOTEO` en `src/data/bots.ts`): ya no lo ven todo; ven los objetos y cofres en su campo de visión sin nada en medio (38 m), oyen los cofres a 9 m aunque haya paredes y recuerdan lo que han visto (de lejos se les pasa algo: 14 % a los irregulares, 3 % a los constantes). Al llegar a su spot saben dónde están los cofres según lo que lo conozcan (con 100 de conocimiento, todos). **Coger:** lo que les sirve a menos de 10 m lo cogen al pasar aunque no estuviera en su plan (16 m si es un arma que les falta o una buena curación); una curación con hueco libre se coge siempre. Al cambiar curaciones cuentan las de su clase que saben que hay cerca (dos botiquines separados pesan más que 15 vendas) y no vuelven a por lo que acaban de dejar. **Su spot:** el que se lo sabe cae justo al lado del cofre que mejor empieza su ruta, lotea más rápido y se va cuando ya está servido (dos armas con munición, tres curaciones y sus materiales); el que no lo conoce cae donde sea y va a mirar las partes del spot que no ha visto. **Materiales:** objetivo según lo que da su spot (150–500); el que lo conoce pica lo más rentable (rocas y paredes de piedra o metal), el que no, lo que tiene a mano. **Spot con gente:** en el aire, si cae más gente de la que aguanta (según lo agresivo que sea y si le compensa pelear), se va planeando a otro spot cercano; en el suelo, sin arma y con un rival cerca va primero a por un arma, lotea la parte lejos de los rivales y se va a otro spot si hay demasiados o su ruta ya no da para nada. **Reacción:** solo ven en su campo de visión (detrás, solo lo que oyen); se giran a mirar pasos, picos, cofres y obras a menos de 25 m; reacción de 0,5 s (malos) a 0,15 s (pros). A menos de 15 m: si el rival no le ha visto, dispara primero si le compensa y, si no, se aparta sin hacer ruido; si le está mirando o disparando, planta cara; sin arma, huye. Con poca vida y el rival con más, suelta un tiro para igualar antes de cubrirse a curarse. Medido (3 clasificatorias): curas cerca con hueco libre que se quedaban en el suelo ~300 → ~60, inventario lleno a los 60 s 3 → 15 de 31 vivos; viendo a un rival armado a menos de 15 m sin reaccionar 176 → 9 muestras; en las finales, las partidas duran 180–240 s. |
| 2026-12-05 | **Peleas más listas (paso intermedio).** Sin ver al rival apuntan a donde irá (con lo que se movía al verle); en los respiros se curan (lo rápido siempre, lo largo en su caja) salvo que sea el momento de empujar; curarse y recargar se oyen a 16 y 12 m y quien lo oye empuja; recuerdan 30 s a los rivales que han visto u oído y los terceros cerca restan en la valoración de una pelea; tras pelear, caja y a curarse sin esperar; recargan lo gastado mientras van a lo suyo; la altura cuenta (±0,5) al valorar una pelea; con el rival encajado o escondido cerca, los que construyen bien toman altura con rampas (y muro delante) y desde arriba no se bajan; con el fusil tiran la rampa en la que está subido el rival. Medido (8 finales): pelear sin ver al rival 1368 → 1097 s, pelear desde arriba 204 → 361 s, heridos sin curarse teniendo curas 1107 → 917 s; muertes por un tercero sin cambios (31 → 32). |
| 2026-12-05 | **Bots que se comprometen y nivel con curva (cerebro de decisiones rehecho).** El problema era que cada pocas décimas volvían a decidir desde cero, con tiradas al azar nuevas (retirarse, evitar, avisos del compañero, tirar la rampa) y umbrales que bailaban con cualquier cambio: entraban y salían de la pelea, de curarse o de lotear sin parar. Ahora (`pensar` en `src/ai/bot.ts`) **deciden y se comprometen**: pelear, curarse, apartarse o seguir con lo suyo tienen una condición para entrar y otra más exigente para salir, y los motivos para cambiar de idea tienen que durar un momento (`COMBATE.decidir`, de 1,4 s a 0,3 s según decisiones). **Sin dados en cada vistazo**: lo que se equivoca un jugador al valorar una pelea es un sesgo fijo con cada rival (`COMBATE.sesgo`, grande en los que deciden mal y casi nulo en los buenos); retirarse, evitar, los avisos del compañero (compenetración ≥ 30) y tirar la rampa del rival son deterministas según sus stats. **En la pelea** no se cambia de rival por un instante (solo si otro le está dando, 0,4 s); se deja solo si de verdad no compensa durante un rato y puede irse sin regalar la espalda; quien decide no pelear con alguien no le da más vueltas en unos segundos salvo que se le eche encima; si apartarse no funciona y le siguen dando, se planta. Al perder de vista al rival decide una vez qué hace (empujar, curarse, aguantar el ángulo o ir a buscarle) y lo mantiene hasta que pasa algo; por un parpadeo de visión no se para. Al recibir daño construyen una vez por tanda, pasado su tiempo de reacción (`reaccionObra`): caja los que construyen bien (salvo rematando), muro o rampa los demás. **Curándose** terminan salvo que les den, tengan a alguien a menos de 25 m o apriete la zona. **Looteando** pasan de un paso al siguiente sin quedarse mirando alrededor y no se giran una y otra vez por el mismo ruido. **Nivel**: `lerpStat` ya no es una recta sino una curva de 30 a 95 (un 77 está al 88 % del máximo y un 55 al 56 %), con rangos más amplios en puntería, giro, reacción, construcción y edición; los fallos por consistencia y edición también van con curva, y apuntar a la cabeza usa una curva de élite (`lerpElite`: con 90 de puntería, más del doble que con 55). Medido (24 finales en solitario con las mismas semillas, antes → ahora): idas y vueltas de decisión en menos de 2 s 10284 → 4928, cambios de idea 29531 → 18370, cambios de modo 9881 → 6972; media 72+: 1,17 → 1,39 kills por partida, puesto medio 9,3 → 8,5, top 5 29 → 39; media < 62: 0,80 → 0,71 kills; duelos con 14+ puntos de diferencia de nivel: el mejor gana el 71 % → 78 %; precisión con fusil de los de 75+ de puntería 29–37 % → 35–43 %. |
