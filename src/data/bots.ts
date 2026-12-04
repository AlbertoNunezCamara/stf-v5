// Bots (sección 10 del documento de diseño): stats 0–100 y constantes del cerebro. Todo ajustable aquí.

export interface Stats {
  aim: number;          // puntería
  build: number;        // construcción
  edit: number;         // edición (Hito 5)
  decisiones: number;   // toma de decisiones: reacción y rapidez al pensar
  rotacion: number;     // rotación / posicionamiento
  consistencia: number; // cuántos errores comete (más = menos errores)
}

export interface DatosBot { nombre: string; stats: Stats; camiseta: number; pantalon: number; pelo: number; }

const s = (aim: number, build: number, edit: number, decisiones: number, rotacion: number, consistencia: number): Stats =>
  ({ aim, build, edit, decisiones, rotacion, consistencia });

/** Los 19 rivales del modo jugador (nombres inventados). */
export const BOTS: DatosBot[] = [
  { nombre: "Halcón", stats: s(82, 78, 70, 80, 75, 78), camiseta: 0xc0392b, pantalon: 0x2c2c34, pelo: 0x1d1611 },
  { nombre: "Niebla", stats: s(70, 85, 80, 72, 68, 70), camiseta: 0x7f8c8d, pantalon: 0x34495e, pelo: 0xd8c08a },
  { nombre: "Ruso", stats: s(88, 60, 55, 70, 60, 65), camiseta: 0x8e44ad, pantalon: 0x22252b, pelo: 0x3a2618 },
  { nombre: "Tifón", stats: s(65, 70, 62, 66, 80, 72), camiseta: 0x16a085, pantalon: 0x30343a, pelo: 0x111111 },
  { nombre: "Kaiser", stats: s(75, 72, 68, 85, 82, 84), camiseta: 0x2c3e50, pantalon: 0x1b1f24, pelo: 0x6b4a2e },
  { nombre: "Pixel", stats: s(58, 66, 60, 55, 50, 52), camiseta: 0xf39c12, pantalon: 0x3b3f46, pelo: 0x2b1a10 },
  { nombre: "Brasa", stats: s(72, 64, 58, 60, 55, 58), camiseta: 0xd35400, pantalon: 0x26282c, pelo: 0xa0401c },
  { nombre: "Coral", stats: s(62, 58, 52, 64, 70, 66), camiseta: 0xe56b8a, pantalon: 0x3a3a48, pelo: 0x2a1a12 },
  { nombre: "Zarpa", stats: s(78, 55, 50, 62, 58, 54), camiseta: 0x27ae60, pantalon: 0x2a2e26, pelo: 0x1a1a1a },
  { nombre: "Ámbar", stats: s(55, 62, 58, 58, 66, 60), camiseta: 0xe0a526, pantalon: 0x4a3a2a, pelo: 0xc89a5a },
  { nombre: "Gárgola", stats: s(68, 80, 74, 68, 62, 64), camiseta: 0x5d6d7e, pantalon: 0x1f2328, pelo: 0x222222 },
  { nombre: "Mistral", stats: s(60, 52, 48, 70, 78, 74), camiseta: 0x5dade2, pantalon: 0x2e3540, pelo: 0x4a3020 },
  { nombre: "Vértigo", stats: s(74, 68, 64, 58, 52, 50), camiseta: 0x9b59b6, pantalon: 0x25222c, pelo: 0x0f0f0f },
  { nombre: "Cuervo", stats: s(66, 60, 56, 74, 72, 76), camiseta: 0x1c1c1c, pantalon: 0x2b2b2b, pelo: 0x0b0b0b },
  { nombre: "Lince", stats: s(80, 62, 58, 66, 60, 62), camiseta: 0xb9770e, pantalon: 0x33302a, pelo: 0x8a6a40 },
  { nombre: "Sable", stats: s(52, 48, 44, 52, 56, 48), camiseta: 0xa93226, pantalon: 0x3a3030, pelo: 0x332211 },
  { nombre: "Nébula", stats: s(64, 74, 70, 62, 64, 60), camiseta: 0x6c3483, pantalon: 0x22202a, pelo: 0xd5d5d5 },
  { nombre: "Rayo", stats: s(70, 58, 52, 54, 48, 46), camiseta: 0xf1c40f, pantalon: 0x2c2c2c, pelo: 0x3a2618 },
  { nombre: "Escarcha", stats: s(58, 66, 60, 68, 74, 70), camiseta: 0xaed6f1, pantalon: 0x2f3b4a, pelo: 0xe8e0d0 },
];

/** Percepción: solo saben lo que ven u oyen. */
export const PERCEPCION = {
  distanciaVista: 120,     // m
  campoVista: 2.6,         // rad (≈ 150°): fuera de ese cono no ven salvo muy cerca
  cerca: 7,                // m: a esta distancia se nota a alguien aunque esté detrás
  periodo: 0.2,            // s entre comprobaciones de vista
  memoria: 5,              // s que recuerdan dónde vieron u oyeron a alguien
  // radios de oído (m)
  disparo: 90,
  construir: 45,
  pico: 30,
  pasosSprint: 20,
  pasos: 10,
};

/** Combate y movimiento (los valores van de stat 0 a stat 100). */
export const COMBATE = {
  reaccion: [0.75, 0.18] as [number, number],          // s desde que ve a alguien hasta que dispara (decisiones)
  giro: [3.5, 11] as [number, number],                 // rad/s al apuntar (aim)
  error: [0.075, 0.014] as [number, number],           // rad de error de apuntado (aim)
  fallo: [0.25, 0.03] as [number, number],             // probabilidad de un error grande cada vez que corrige (consistencia)
  distEscopeta: 11,
  distPelea: 45,                                       // m: más lejos no busca pelea (salvo si le disparan)                                    // m: más cerca, saca la escopeta
  construirCada: [1.4, 0.3] as [number, number],       // s entre piezas al defenderse (build)
  pensar: [0.35, 0.12] as [number, number],            // s entre decisiones (decisiones)
};

export const lerpStat = (r: [number, number], stat: number) => r[0] + (r[1] - r[0]) * Math.max(0, Math.min(100, stat)) / 100;
