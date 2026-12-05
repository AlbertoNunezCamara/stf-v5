// Bots (sección 10 del documento de diseño): stats 0–100 y constantes del cerebro. Todo ajustable aquí.

export interface Stats {
  aim: number;          // puntería
  build: number;        // construcción
  edit: number;         // edición (Hito 5)
  decisiones: number;   // toma de decisiones: reacción y rapidez al pensar
  rotacion: number;     // rotación / posicionamiento
  consistencia: number; // cuántos errores comete (más = menos errores)
}

/** Personalidad según la agresividad (no es una stat). */
export type Personalidad = "wkey" | "fragger" | "equilibrado" | "rotador" | "pasivo";

export const PERSONALIDADES: Record<Personalidad, {
  nombre: string;
  distPelea: number;      // m: a menos de esto busca pelea
  investigar: number;     // probabilidad de ir hacia lo que oye
  margenRotacion: number; // s de más (o de menos) con que rota
  persigue: number;       // m que persigue a un rival que se le escapa
  terceros: number;       // probabilidad de meterse en una pelea ajena (third party)
  riesgo: number;         // puntos de torneo que suma (o resta) a lo que cree que vale una pelea
}> = {
  wkey: { nombre: "W-key", distPelea: 70, investigar: 0.8, margenRotacion: -6, persigue: 60, terceros: 0.9, riesgo: 1.5 },
  fragger: { nombre: "Fragger", distPelea: 52, investigar: 0.55, margenRotacion: 0, persigue: 40, terceros: 0.7, riesgo: 0.8 },
  equilibrado: { nombre: "Equilibrado", distPelea: 38, investigar: 0.3, margenRotacion: 8, persigue: 25, terceros: 0.4, riesgo: 0 },
  rotador: { nombre: "Rotador", distPelea: 28, investigar: 0.15, margenRotacion: 20, persigue: 14, terceros: 0.25, riesgo: -0.6 },
  pasivo: { nombre: "Pasivo / surge", distPelea: 20, investigar: 0.05, margenRotacion: 25, persigue: 8, terceros: 0.1, riesgo: -1.2 },
};

/** disciplina (0–100): cuánto hace caso a las órdenes del coach (sección 11). */
export interface DatosBot { nombre: string; stats: Stats; personalidad: Personalidad; disciplina: number; camiseta: number; pantalon: number; pelo: number; }

const s = (aim: number, build: number, edit: number, decisiones: number, rotacion: number, consistencia: number): Stats =>
  ({ aim, build, edit, decisiones, rotacion, consistencia });

/** Los 19 rivales del modo jugador (nombres inventados). */
export const BOTS: DatosBot[] = [
  { nombre: "Halcón", stats: s(82, 78, 70, 80, 75, 78), disciplina: 72, personalidad: "fragger", camiseta: 0xc0392b, pantalon: 0x2c2c34, pelo: 0x1d1611 },
  { nombre: "Niebla", stats: s(70, 85, 80, 72, 68, 70), disciplina: 80, personalidad: "equilibrado", camiseta: 0x7f8c8d, pantalon: 0x34495e, pelo: 0xd8c08a },
  { nombre: "Ruso", stats: s(88, 60, 55, 70, 60, 65), disciplina: 45, personalidad: "wkey", camiseta: 0x8e44ad, pantalon: 0x22252b, pelo: 0x3a2618 },
  { nombre: "Tifón", stats: s(65, 70, 62, 66, 80, 72), disciplina: 78, personalidad: "rotador", camiseta: 0x16a085, pantalon: 0x30343a, pelo: 0x111111 },
  { nombre: "Kaiser", stats: s(75, 72, 68, 85, 82, 84), disciplina: 88, personalidad: "equilibrado", camiseta: 0x2c3e50, pantalon: 0x1b1f24, pelo: 0x6b4a2e },
  { nombre: "Pixel", stats: s(58, 66, 60, 55, 50, 52), disciplina: 60, personalidad: "pasivo", camiseta: 0xf39c12, pantalon: 0x3b3f46, pelo: 0x2b1a10 },
  { nombre: "Brasa", stats: s(72, 64, 58, 60, 55, 58), disciplina: 40, personalidad: "wkey", camiseta: 0xd35400, pantalon: 0x26282c, pelo: 0xa0401c },
  { nombre: "Coral", stats: s(62, 58, 52, 64, 70, 66), disciplina: 74, personalidad: "rotador", camiseta: 0xe56b8a, pantalon: 0x3a3a48, pelo: 0x2a1a12 },
  { nombre: "Zarpa", stats: s(78, 55, 50, 62, 58, 54), disciplina: 55, personalidad: "fragger", camiseta: 0x27ae60, pantalon: 0x2a2e26, pelo: 0x1a1a1a },
  { nombre: "Ámbar", stats: s(55, 62, 58, 58, 66, 60), disciplina: 70, personalidad: "pasivo", camiseta: 0xe0a526, pantalon: 0x4a3a2a, pelo: 0xc89a5a },
  { nombre: "Gárgola", stats: s(68, 80, 74, 68, 62, 64), disciplina: 62, personalidad: "fragger", camiseta: 0x5d6d7e, pantalon: 0x1f2328, pelo: 0x222222 },
  { nombre: "Mistral", stats: s(60, 52, 48, 70, 78, 74), disciplina: 84, personalidad: "rotador", camiseta: 0x5dade2, pantalon: 0x2e3540, pelo: 0x4a3020 },
  { nombre: "Vértigo", stats: s(74, 68, 64, 58, 52, 50), disciplina: 42, personalidad: "wkey", camiseta: 0x9b59b6, pantalon: 0x25222c, pelo: 0x0f0f0f },
  { nombre: "Cuervo", stats: s(66, 60, 56, 74, 72, 76), disciplina: 82, personalidad: "equilibrado", camiseta: 0x1c1c1c, pantalon: 0x2b2b2b, pelo: 0x0b0b0b },
  { nombre: "Lince", stats: s(80, 62, 58, 66, 60, 62), disciplina: 58, personalidad: "fragger", camiseta: 0xb9770e, pantalon: 0x33302a, pelo: 0x8a6a40 },
  { nombre: "Sable", stats: s(52, 48, 44, 52, 56, 48), disciplina: 66, personalidad: "pasivo", camiseta: 0xa93226, pantalon: 0x3a3030, pelo: 0x332211 },
  { nombre: "Nébula", stats: s(64, 74, 70, 62, 64, 60), disciplina: 76, personalidad: "equilibrado", camiseta: 0x6c3483, pantalon: 0x22202a, pelo: 0xd5d5d5 },
  { nombre: "Rayo", stats: s(70, 58, 52, 54, 48, 46), disciplina: 38, personalidad: "wkey", camiseta: 0xf1c40f, pantalon: 0x2c2c2c, pelo: 0x3a2618 },
  { nombre: "Escarcha", stats: s(58, 66, 60, 68, 74, 70), disciplina: 80, personalidad: "rotador", camiseta: 0xaed6f1, pantalon: 0x2f3b4a, pelo: 0xe8e0d0 },
];

/** El jugador del modo coach (el que entrenas). */
export const JUGADOR_COACH: DatosBot = { nombre: "Vega", stats: s(76, 74, 70, 74, 76, 74), disciplina: 75, personalidad: "equilibrado", camiseta: 0x2e86de, pantalon: 0x22303f, pelo: 0x2a1a10 };
/** Tú en la simulación rápida del modo jugador (un nivel parecido al que suponen los bots). */
export const JUGADOR_SIMULADO: DatosBot = { nombre: "Tú", stats: s(68, 68, 64, 68, 68, 68), disciplina: 100, personalidad: "equilibrado", camiseta: 0x3d6fd6, pantalon: 0x2a2f3a, pelo: 0x2b1a10 };

/** Percepción: solo saben lo que ven u oyen. */
export const PERCEPCION = {
  distanciaVista: 150,     // m
  campoVista: 2.6,         // rad (≈ 150°): fuera de ese cono no ven salvo muy cerca
  cerca: 1.5,              // m: solo se nota a alguien detrás si casi le toca (lo demás, por el oído)
  periodo: [0.3, 0.07] as [number, number], // s entre comprobaciones de vista (decisiones)
  memoria: 5,              // s que recuerdan dónde vieron u oyeron a alguien
  // radios de oído (m)
  disparo: 90,
  construir: 45,
  pico: 30,
  pasosSprint: 20,
  pasos: 10,
  cofre: 22,               // m: se oye un cofre que se abre
  curar: 16,               // m: se oye a alguien curándose o recargando (es el momento de empujarle)
  girarse: 25,             // m: a un ruido de alguien a menos de esto se gira a mirar (pasos, pico, cofre, obra)
};

/** Looteo: lo que ven y recuerdan del botín (todos eligen igual de bien qué les conviene). */
export const LOOTEO = {
  vista: 38,               // m: botín que ven si no hay nada en medio
  oirCofre: 9,             // m: un cofre cerrado se oye (zumbido) aunque haya paredes
  olvido: [0.14, 0.03] as [number, number], // probabilidad de no quedarse con algo que ha visto de lejos (consistencia)
  deCamino: 10,            // m: a menos de esto coge lo que le sirva aunque no estuviera en su plan
  deCaminoValioso: 16,     // m: lo mismo con armas que le faltan o curaciones buenas
  mats: [150, 500] as [number, number], // objetivo de materiales (según lo que dé su spot)
  explorar: 14,            // m: tamaño de las zonas del spot que marca como ya miradas
};

/** Combate y movimiento (cada rango va de la stat más baja a la más alta, con la curva de lerpStat). */
export const COMBATE = {
  reaccion: [0.55, 0.12] as [number, number],          // s desde que ve a alguien hasta que dispara (decisiones)
  giro: [3, 14] as [number, number],                   // rad/s al apuntar (aim)
  error: [0.07, 0.004] as [number, number],           // rad de error de apuntado (aim)
  fallo: [0.25, 0.02] as [number, number],             // probabilidad de un error grande cada vez que corrige (consistencia)
  cabeza: [0.08, 0.6] as [number, number],             // probabilidad de apuntar a la cabeza en cada corrección (aim, curva de élite)
  distEscopeta: 11,                                    // m: más cerca, saca la escopeta
  distPelea: 45,                                       // m: más lejos no busca pelea (salvo si le disparan)
  alcanceFusil: 95,                                    // m: a un rival a la vista más cerca que esto se le dispara con fusil
  alcanceEscopeta: 16,                                 // m: lo mismo con escopeta
  tiroSuelto: 38,                                      // m: más lejos, el fusil va a tiros sueltos (el primero va recto)
  rafaga: [2, 6] as [number, number],                  // balas por ráfaga a media distancia (aim)
  pausaRafaga: [0.45, 0.28] as [number, number],       // s entre ráfagas (aim)
  cambioArma: 55,                                      // aim a partir del cual tras el escopetazo saca el fusil
  construirCada: [1.4, 0.3] as [number, number],       // s entre piezas al defenderse (build)
  pensar: [0.4, 0.1] as [number, number],              // s entre decisiones (decisiones)
  decidir: [1.4, 0.3] as [number, number],             // s que tiene que durar un motivo para cambiar de idea (decisiones)
  sesgo: [1.6, 0.1] as [number, number],               // cuánto se equivoca al valorar una pelea (decisiones), siempre igual con el mismo rival
  reaccionObra: [0.7, 0.08] as [number, number],       // s desde que le dan hasta que construye (construcción)
};

/**
 * Valor según una stat (r[0] con la stat muy baja, r[1] con la stat muy alta), con curva: por debajo de 30 es lo peor,
 * de 95 para arriba lo mejor, y entre medias los buenos se acercan mucho antes a lo mejor que con una recta (un 77 está
 * al 88 % del máximo y un 55 al 56 %): la distancia entre los de mucha media y los de media baja es mucho mayor.
 * Con los rangos de puntería, con 88 se falla menos de la mitad que con 75, y con 75 menos de la mitad que con 60.
 */
export const lerpStat = (r: [number, number], stat: number) => {
  const t = Math.max(0, Math.min(1, (stat - 30) / 65));
  return r[0] + (r[1] - r[0]) * (1 - Math.pow(1 - t, 1.7));
};
/**
 * Curva de élite: casi nada hasta la media y mucho en lo más alto (lo que distingue a los mejores de verdad, como
 * buscar la cabeza en cada tiro): con 90 de puntería se apunta a la cabeza más del doble que con 55.
 */
export const lerpElite = (r: [number, number], stat: number) => {
  const t = Math.max(0, Math.min(1, (stat - 30) / 65));
  return r[0] + (r[1] - r[0]) * Math.pow(t, 1.5);
};
/** Interpolación lineal de 0 a 100 (para lo que no es una stat, como la importancia del torneo). */
export const lerpLineal = (r: [number, number], x: number) => r[0] + (r[1] - r[0]) * Math.max(0, Math.min(100, x)) / 100;

/** Reboot (sección 9): tarjeta, furgoneta y con qué se reaparece. */
export const REBOOT = {
  duracionTarjeta: 90,   // s que la tarjeta sigue en el suelo
  uso: 4,                // s en la furgoneta
  radio: 1.6,            // m desde la carrocería para usarla
  alturaReaparicion: 45, // m sobre la furgoneta (baja en paracaídas)
};

/** Errores según el nivel: la probabilidad base se multiplica por (100 − consistencia) / 100. */
export const ERRORES = {
  edicion: 0.4,          // editar mal (otra forma o tarde)
  rotacionTardia: 0.5,   // por partida: rotar tarde
  sobreextender: 0.6,    // seguir peleando con poca vida o perseguir de más
  reservaMateriales: 60, // los buenos guardan estos materiales para defenderse; los malos no
};

/** Peleas de construcción (de stat 0 a 100). */
export const OBRA_BOT = {
  intervalo: [0.4, 0.06] as [number, number],    // s entre piezas al hacer una caja o rampear
  tiempoEdicion: [0.8, 0.12] as [number, number],// s para editar
  asomarse: [1.1, 2.2] as [number, number],      // s con la edición abierta para disparar
};
