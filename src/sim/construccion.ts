// Construcción y edición de los jugadores (sección 8 del documento de diseño). Sin gráficos.
// Las piezas van en la rejilla global: muros en los bordes de las celdas, suelos, rampas y conos dentro.
// Cada pieza da formas visuales (las dibuja el render) y sólidos (cajas y rampas para las colisiones).

import { MundoColision, TipoCol } from "./colision";
import { REJILLA as R, TipoPieza, MATERIAL_PIEZA, VIDA_INICIAL, CAIDA } from "../data/construccion";
import { IdMaterial } from "../data/objetos";

export type Eje = "x" | "z";

/** Hueco de la rejilla. muro: borde (eje x: z = j·5 entre x = i·5 e i·5+5; eje z: x = i·5) · resto: celda (i, j). dir: hacia dónde sube la rampa (0 +z, 1 +x, 2 −z, 3 −x). */
export interface Hueco { tipo: TipoPieza; i: number; j: number; k: number; eje: Eje; dir: number; }

/** Edición de una pieza. muro: casillas quitadas (bit f·3+c, f = fila desde arriba, c = columna) · suelo: cuartos quitados (bit qx + 2·qz) ·
 * cono: esquinas levantadas (mismo índice) · rampa: recorrido de cuartos (vacío = entera hacia dir). */
export type Edicion = number | number[];

export type Primitiva =
  | { t: "caja"; x0: number; y0: number; z0: number; x1: number; y1: number; z1: number }
  | { t: "rampa"; cx: number; cz: number; hx: number; hz: number; yaw: number; yBajo: number; yAlto: number }
  /** Muro: polígonos en (u, v) del plano del muro (u a lo largo, v hacia arriba), con grosor. */
  | { t: "muro"; eje: Eje; x: number; z: number; y: number; poligonos: number[][][] }
  /** Cono: alturas de las esquinas (índice qx + 2·qz) y del centro sobre la base. */
  | { t: "cono"; x0: number; z0: number; y: number; esquinas: number[]; centro: number };

export interface PiezaC {
  id: number;
  hueco: Hueco;
  material: IdMaterial;
  vidaMax: number;
  progreso: number;     // 0..1 (construyéndose)
  dano: number;
  dueno: number;
  edicion: Edicion;
  cols: number[];
  cae: number;          // >= 0: cuenta atrás para caerse (sin apoyo)
  version: number;
}

export const vidaPieza = (p: PiezaC) => p.vidaMax * (VIDA_INICIAL + (1 - VIDA_INICIAL) * p.progreso) - p.dano;
export const claveHueco = (h: Hueco) => h.tipo === "muro" ? `m:${h.eje}:${h.i}:${h.j}:${h.k}` : `${h.tipo}:${h.i}:${h.j}:${h.k}`;
export const baseY = (k: number) => R.y0 + k * R.piso;

// ------------------------------------------------------------------ ediciones válidas del muro

const filas = (s: string) => parseInt(s.replace(/ /g, "").split("").reverse().join(""), 2);   // "fila0 fila1 fila2" → bits
/** Las ediciones de muro de la tabla (casillas quitadas, de arriba abajo e izquierda a derecha). */
export const EDICIONES_MURO: Record<number, string> = {
  [filas("000 010 000")]: "Ventana", [filas("000 100 000")]: "Ventana izquierda", [filas("000 001 000")]: "Ventana derecha",
  [filas("000 101 000")]: "Doble ventana",
  [filas("000 010 010")]: "Puerta", [filas("000 100 100")]: "Puerta izquierda", [filas("000 001 001")]: "Puerta derecha",
  [filas("000 101 001")]: "Puerta derecha y ventana izquierda", [filas("000 101 100")]: "Puerta izquierda y ventana derecha",
  [filas("111 000 000")]: "Media pared", [filas("111 010 010")]: "Media pared con puerta",
  [filas("111 100 100")]: "Media pared con puerta izquierda", [filas("111 001 001")]: "Media pared con puerta derecha",
  [filas("111 111 000")]: "Pared baja", [filas("111 111 001")]: "Pared baja pequeña izquierda", [filas("111 111 100")]: "Pared baja pequeña derecha",
  [filas("011 011 011")]: "Pared lateral izquierda", [filas("110 110 110")]: "Pared lateral derecha",
  [filas("111 011 011")]: "Pared lateral pequeña izquierda", [filas("111 110 110")]: "Pared lateral pequeña derecha",
  [filas("000 010 111")]: "Arco", [filas("000 011 011")]: "Medio arco (pata izquierda)", [filas("000 110 110")]: "Medio arco (pata derecha)",
  [filas("011 001 000")]: "Triángulo", [filas("110 100 000")]: "Triángulo", [filas("000 001 011")]: "Triángulo", [filas("000 100 110")]: "Triángulo",
};

const bit = (f: number, c: number) => 1 << (f * 3 + c);
const adyacentes = (a: number, b: number) => Math.abs((a & 1) - (b & 1)) + Math.abs((a >> 1) - (b >> 1)) === 1;
/** Dirección de subida al ir del cuarto a al b (vecinos). */
const dirEntre = (a: number, b: number) => { const dx = (b & 1) - (a & 1), dz = (b >> 1) - (a >> 1); return dz > 0 ? 0 : dx > 0 ? 1 : dz < 0 ? 2 : 3; };

/** Comprueba una edición. Devuelve el mensaje de error o null si vale. */
export function validarEdicion(tipo: TipoPieza, e: Edicion): string | null {
  if (tipo === "muro") return (e as number) === 0 || EDICIONES_MURO[e as number] ? null : "Esa edición no existe";
  if (tipo === "suelo") return (e as number) === 15 ? "No puedes quitar todo el suelo" : null;
  if (tipo === "cono") return (e as number) === 15 ? "No puedes levantar todas las esquinas" : null;
  const c = e as number[];
  const aviso = "Arrastra por las casillas en el sentido en que debe subir";
  if (c.length === 0) return null;
  if (c.length < 2) return aviso;
  const seguido = c.every((q, i) => i === 0 || adyacentes(c[i - 1], q));
  if (c.length === 4) {
    if (seguido) return null;
    const dx = (c[3] & 1) - (c[0] & 1), dz = (c[3] >> 1) - (c[0] >> 1);
    return dx === 0 && dz === 0 ? aviso : null;
  }
  return seguido ? null : aviso;
}

// ------------------------------------------------------------------ formas

const W = R.lado, H = R.piso;

/** Rectángulos (u0, v0, u1, v1) de las casillas que quedan de un muro, juntando las de una fila. */
function casillasMuro(quitadas: number): number[][] {
  const w = W / 3, h = H / 3, rects: number[][] = [];
  for (let f = 0; f < 3; f++) {
    let c0 = -1;
    for (let c = 0; c <= 3; c++) {
      const queda = c < 3 && !(quitadas & bit(f, c));
      if (queda && c0 < 0) c0 = c;
      if (!queda && c0 >= 0) { rects.push([c0 * w, H - (f + 1) * h, c * w, H - f * h]); c0 = -1; }
    }
  }
  return rects;
}

const rectPoli = (r: number[]) => [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]];

/** Arco de elipse (centro, radios, ángulos) como lista de puntos. */
function arco(cx: number, cy: number, rx: number, ry: number, a0: number, a1: number, n = 14): number[][] {
  const p: number[][] = [];
  for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * (i / n); p.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]); }
  return p;
}

/** Polígonos visuales del muro: los arcos salen curvos y los triángulos con el corte en diagonal. */
function poligonosMuro(quitadas: number): number[][][] {
  const w = W / 3, h = H / 3;
  const nombre = EDICIONES_MURO[quitadas];
  if (nombre === "Arco") return [[[0, h], [0, H], [W, H], [W, h], ...arco(W / 2, h, W / 2, h, 0, Math.PI)]];
  if (quitadas === filas("000 011 011")) return [[[0, 0], [w, 0], ...arco(W, 0, W - w, 2 * h, Math.PI, Math.PI / 2), [W, H], [0, H]]];
  if (quitadas === filas("000 110 110")) return [[[W - w, 0], [W, 0], [W, H], [0, H], ...arco(0, 0, W - w, 2 * h, Math.PI / 2, 0)]];
  if (nombre === "Triángulo") {
    if (quitadas === filas("011 001 000")) return [[[0, 0], [W, 0], [0, H]]];
    if (quitadas === filas("110 100 000")) return [[[0, 0], [W, 0], [W, H]]];
    if (quitadas === filas("000 001 011")) return [[[0, 0], [W, H], [0, H]]];
    return [[[W, 0], [W, H], [0, H]]];
  }
  return casillasMuro(quitadas).map(rectPoli);
}

/** Altura de la superficie de un cono en (u, v) de su celda: 4 triángulos del centro a cada lado. */
function alturaCono(esquinas: number[], centro: number, u: number, v: number): number {
  const du = u - W / 2, dv = v - W / 2;
  // lado del triángulo: sus dos esquinas (índice qx + 2·qz)
  const [qa, qb] = Math.abs(dv) >= Math.abs(du) ? (dv < 0 ? [0, 1] : [2, 3]) : (du < 0 ? [0, 2] : [1, 3]);
  const P = (q: number) => [(q & 1) * W, (q >> 1) * W];
  const [ax, az] = P(qa), [bx, bz] = P(qb), cx = W / 2, cz = W / 2;
  const det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
  const la = ((bz - cz) * (u - cx) + (cx - bx) * (v - cz)) / det;
  const lb = ((cz - az) * (u - cx) + (ax - cx) * (v - cz)) / det;
  return la * esquinas[qa] + lb * esquinas[qb] + (1 - la - lb) * centro;
}

/** Formas visuales y sólidos de una pieza. */
export function formasPieza(h: Hueco, e: Edicion): { visual: Primitiva[]; solidos: Primitiva[] } {
  const y = baseY(h.k), x0 = h.i * W, z0 = h.j * W, g = R.grosor;
  const visual: Primitiva[] = [], solidos: Primitiva[] = [];
  if (h.tipo === "muro") {
    const q = e as number;
    visual.push({ t: "muro", eje: h.eje, x: x0, z: z0, y, poligonos: poligonosMuro(q) });
    for (const r of casillasMuro(q)) {
      if (h.eje === "x") solidos.push({ t: "caja", x0: x0 + r[0], x1: x0 + r[2], y0: y + r[1], y1: y + r[3], z0: z0 - g / 2, z1: z0 + g / 2 });
      else solidos.push({ t: "caja", x0: x0 - g / 2, x1: x0 + g / 2, y0: y + r[1], y1: y + r[3], z0: z0 + r[0], z1: z0 + r[2] });
    }
  } else if (h.tipo === "suelo") {
    const quitados = e as number, m = W / 2;
    // cuartos que quedan, juntando los de una misma fila
    for (let qz = 0; qz < 2; qz++) {
      const a = !(quitados & (1 << (2 * qz))), b = !(quitados & (1 << (1 + 2 * qz)));
      const caja = (u0: number, u1: number): Primitiva => ({ t: "caja", x0: x0 + u0, x1: x0 + u1, y0: y - R.losa, y1: y, z0: z0 + qz * m, z1: z0 + (qz + 1) * m });
      if (a && b) visual.push(caja(0, W)); else if (a) visual.push(caja(0, m)); else if (b) visual.push(caja(m, W));
    }
    solidos.push(...visual);
  } else if (h.tipo === "rampa") {
    const camino = e as number[], m = W / 2;
    const rect = (q: number) => ({ x0: x0 + (q & 1) * m, z0: z0 + (q >> 1) * m });
    const rampa = (cx: number, cz: number, ancho: number, largo: number, dir: number, yb: number, ya: number): Primitiva =>
      ({ t: "rampa", cx, cz, hx: ancho / 2, hz: largo / 2, yaw: dir * Math.PI / 2, yBajo: yb, yAlto: ya });
    const tramo = (q: number, dir: number, yb: number, ya: number) => { const r = rect(q); return rampa(r.x0 + m / 2, r.z0 + m / 2, m, m, dir, yb, ya); };
    const rellano = (q: number, yy: number): Primitiva => { const r = rect(q); return { t: "caja", x0: r.x0, x1: r.x0 + m, z0: r.z0, z1: r.z0 + m, y0: yy - R.losa, y1: yy }; };
    let dir = h.dir;
    const seguido = camino.every((q, i) => i === 0 || adyacentes(camino[i - 1], q));
    if (camino.length === 4 && !seguido) {
      // rampa entera girada hacia donde se arrastró
      const dx = (camino[3] & 1) - (camino[0] & 1), dz = (camino[3] >> 1) - (camino[0] >> 1);
      dir = Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 1 : 3) : (dz > 0 ? 0 : 2);
    }
    if (camino.length === 0 || (camino.length === 4 && !seguido)) visual.push(rampa(x0 + m, z0 + m, W, W, dir, y, y + H));
    else if (camino.length === 2) {
      const a = rect(camino[0]), b = rect(camino[1]);
      visual.push(rampa((a.x0 + b.x0) / 2 + m / 2, (a.z0 + b.z0) / 2 + m / 2, m, W, dirEntre(camino[0], camino[1]), y, y + H));
    } else if (camino.length === 3) {
      visual.push(tramo(camino[0], dirEntre(camino[0], camino[1]), y, y + H / 2), rellano(camino[1], y + H / 2), tramo(camino[2], dirEntre(camino[1], camino[2]), y + H / 2, y + H));
    } else {
      visual.push(tramo(camino[0], dirEntre(camino[0], camino[1]), y, y + H / 2), rellano(camino[1], y + H / 2), rellano(camino[2], y + H / 2),
        tramo(camino[3], dirEntre(camino[2], camino[3]), y + H / 2, y + H));
    }
    solidos.push(...visual);
  } else {
    const subidas = e as number;
    const esquinas = [0, 1, 2, 3].map((q) => (subidas & (1 << q) ? H : 0));
    const n = esquinas.filter((v) => v > 0).length;
    const diagonal = n === 2 && (subidas === 0b1001 || subidas === 0b0110);
    const centro = n === 0 ? H / 2 : diagonal ? 0 : H / 2;
    visual.push({ t: "cono", x0, z0, y, esquinas, centro });
    // sólidos: si es un plano inclinado, una rampa; si no, columnas (8 × 8) hasta la superficie del cono,
    // así no se puede atravesar y se puede subir por las caras suaves
    const lados: Record<number, number> = { 0b0011: 2, 0b1100: 0, 0b0101: 3, 0b1010: 1 };
    if (n === 2 && lados[subidas] !== undefined) solidos.push({ t: "rampa", cx: x0 + W / 2, cz: z0 + W / 2, hx: W / 2, hz: W / 2, yaw: lados[subidas] * Math.PI / 2, yBajo: y, yAlto: y + H });
    else {
      const N = 8, d = W / N;
      for (let a = 0; a < N; a++) for (let b = 0; b < N; b++) {
        const alto = Math.max(0.3, alturaCono(esquinas, centro, (a + 0.5) * d, (b + 0.5) * d));
        solidos.push({ t: "caja", x0: x0 + a * d, x1: x0 + (a + 1) * d, z0: z0 + b * d, z1: z0 + (b + 1) * d, y0: y - 0.05, y1: y + alto });
      }
    }
  }
  return { visual, solidos };
}

/** Caja que ocupa la pieza entera (sin editar): para saber qué piezas se tocan. */
export function cajaHueco(h: Hueco): number[] {
  const y = baseY(h.k), x0 = h.i * W, z0 = h.j * W, g = R.grosor / 2;
  if (h.tipo === "muro") return h.eje === "x" ? [x0, y, z0 - g, x0 + W, y + H, z0 + g] : [x0 - g, y, z0, x0 + g, y + H, z0 + W];
  if (h.tipo === "suelo") return [x0, y - R.losa, z0, x0 + W, y, z0 + W];
  return [x0, y, z0, x0 + W, y + (h.tipo === "cono" ? H / 2 : H), z0 + W];
}

/** Dos piezas se apoyan si se tocan compartiendo al menos un borde (no solo una esquina). */
function tocan(a: number[], b: number[], t = 0.2): boolean {
  let largo = false;
  for (let e = 0; e < 3; e++) {
    const solape = Math.min(a[e + 3], b[e + 3]) - Math.max(a[e], b[e]);
    if (solape < -t) return false;
    if (solape > 1) largo = true;
  }
  return largo;
}

// ------------------------------------------------------------------ el sistema

let siguienteId = 1;

export class Construccion {
  piezas = new Map<number, PiezaC>();
  private porHueco = new Map<string, number>();
  /** Sube con cada cambio de piezas (el render rehace lo que haga falta). */
  version = 0;
  /** Piezas rotas o caídas desde la última consulta (para efectos y sonido). */
  rotas: { x: number; y: number; z: number; material: IdMaterial }[] = [];

  constructor(private col: MundoColision) {}

  /** Id de la pieza construida a la que pertenece un colisionador (o −1). */
  static idDeColisionador(pieza: number): number { return pieza <= -10 ? -10 - pieza : -1; }

  ocupado(h: Hueco): boolean { return this.porHueco.has(claveHueco(h)); }

  /** Pieza que ocupa ese hueco (si hay). */
  piezaEn(h: Hueco): PiezaC | undefined { const id = this.porHueco.get(claveHueco(h)); return id === undefined ? undefined : this.piezas.get(id); }

  /** Hueco que corresponde a lo que el jugador apunta. */
  objetivo(tipo: TipoPieza, x: number, y: number, z: number, yaw: number, pitch: number): Hueco {
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const pi = Math.floor(x / W), pj = Math.floor(z / W);
    // los muros suben de nivel si eso deja como mucho 1,2 m de hueco debajo (en cuestas no quedan medio enterrados);
    // suelos, rampas y conos se quedan al nivel de los pies para poder subirse a ellos
    const kBase = Math.floor((y - R.y0 + (tipo === "muro" ? 1.2 : 0.6)) / H);
    const ejeX = Math.abs(fx) > Math.abs(fz);
    const sx = fx > 0 ? 1 : -1, sz = fz > 0 ? 1 : -1;
    const delante = ejeX ? [pi + sx, pj] : [pi, pj + sz];
    const dir = ejeX ? (fx > 0 ? 1 : 3) : (fz > 0 ? 0 : 2);
    if (tipo === "muro") {
      const k = kBase + (pitch > 0.75 ? 1 : 0);
      return ejeX ? { tipo, i: fx > 0 ? pi + 1 : pi, j: pj, k, eje: "z", dir } : { tipo, i: pi, j: fz > 0 ? pj + 1 : pj, k, eje: "x", dir };
    }
    if (tipo === "suelo") {
      if (pitch < -0.55) return { tipo, i: pi, j: pj, k: kBase, eje: "x", dir };
      if (pitch > 0.6) return { tipo, i: pi, j: pj, k: kBase + 1, eje: "x", dir };
      return { tipo, i: delante[0], j: delante[1], k: kBase, eje: "x", dir };
    }
    if (tipo === "rampa") {
      // si el jugador está en la mitad trasera de su celda, la rampa va en su celda; si no, en la de delante
      const u = ejeX ? x / W - pi : z / W - pj;
      const propia = (ejeX ? sx : sz) > 0 ? u < 0.5 : u > 0.5;
      const [i, j] = propia || pitch < -0.8 ? [pi, pj] : delante;
      return { tipo, i, j, k: kBase, eje: "x", dir };
    }
    if (pitch > 0.2) return { tipo, i: pi, j: pj, k: kBase + 1, eje: "x", dir };
    return { tipo, i: delante[0], j: delante[1], k: kBase, eje: "x", dir };
  }

  /** Apoyada en el suelo o en algo del mapa. */
  private enSuelo(h: Hueco): boolean {
    const c = cajaHueco(h), y = c[1];
    const ptos = [[(c[0] + c[3]) / 2, (c[2] + c[5]) / 2], [c[0] + 0.2, c[2] + 0.2], [c[3] - 0.2, c[2] + 0.2], [c[0] + 0.2, c[5] - 0.2], [c[3] - 0.2, c[5] - 0.2]];
    return ptos.some(([x, z]) => this.col.terreno.altura(x, z) >= y - 1.3 || this.col.superficie(x, z, y + 0.4, true) >= y - 1.3);
  }

  /** Se puede colocar: hueco libre y con apoyo (suelo, mapa u otra pieza). */
  puedeColocar(h: Hueco): boolean {
    if (this.ocupado(h)) return false;
    if (this.enSuelo(h)) return true;
    const c = cajaHueco(h);
    for (const p of this.piezas.values()) if (p.cae < 0 && tocan(c, cajaHueco(p.hueco))) return true;
    return false;
  }

  colocar(h: Hueco, material: IdMaterial, dueno: number): PiezaC | null {
    if (!this.puedeColocar(h)) return null;
    const p: PiezaC = {
      id: siguienteId++, hueco: { ...h }, material, vidaMax: MATERIAL_PIEZA[material].vida, progreso: 0, dano: 0, dueno,
      edicion: h.tipo === "rampa" ? [] : 0, cols: [], cae: -1, version: 0,
    };
    this.piezas.set(p.id, p);
    this.porHueco.set(claveHueco(h), p.id);
    this.ponerSolidos(p);
    this.version++;
    return p;
  }

  private ponerSolidos(p: PiezaC) {
    for (const k of p.cols) this.col.quitar(k);
    p.cols = [];
    const marca = -10 - p.id;
    for (const s of formasPieza(p.hueco, p.edicion).solidos) {
      if (s.t === "caja") {
        p.cols.push(this.col.agregarColisionador({ tipo: TipoCol.Caja, cx: (s.x0 + s.x1) / 2, cz: (s.z0 + s.z1) / 2, c: 1, s: 0,
          hx: (s.x1 - s.x0) / 2, hz: (s.z1 - s.z0) / 2, y0: s.y0, y1: s.y1, grosor: 0, pieza: marca }));
      } else if (s.t === "rampa") {
        p.cols.push(this.col.agregarColisionador({ tipo: TipoCol.Rampa, cx: s.cx, cz: s.cz, c: Math.cos(s.yaw), s: Math.sin(s.yaw),
          hx: s.hx, hz: s.hz, y0: s.yBajo, y1: s.yAlto, grosor: R.losa, pieza: marca }));
      }
    }
  }

  /** Aplica una edición si es válida. Devuelve el error o null. */
  editar(id: number, e: Edicion): string | null {
    const p = this.piezas.get(id);
    if (!p) return "Esa pieza ya no existe";
    const err = validarEdicion(p.hueco.tipo, e);
    if (err) return err;
    p.edicion = Array.isArray(e) ? [...e] : e;
    if (p.hueco.tipo === "rampa") {
      // la rampa se queda con la orientación de la edición: al reeditarla (o dejarla entera) parte de ahí
      const c = e as number[];
      const seguido = c.every((q, i) => i === 0 || adyacentes(c[i - 1], q));
      if (c.length === 4 && !seguido) {
        const dx = (c[3] & 1) - (c[0] & 1), dz = (c[3] >> 1) - (c[0] >> 1);
        p.hueco = { ...p.hueco, dir: Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 1 : 3) : (dz > 0 ? 0 : 2) };
        p.edicion = [];
      } else if (c.length >= 2) p.hueco = { ...p.hueco, dir: dirEntre(c[c.length - 2], c[c.length - 1]) };
    }
    p.version++;
    this.ponerSolidos(p);
    this.version++;
    return null;
  }

  /** Daña una pieza. Devuelve la vida que le queda (0 = rota). */
  danar(id: number, cantidad: number): number {
    const p = this.piezas.get(id);
    if (!p) return 0;
    p.dano += cantidad;
    const v = vidaPieza(p);
    if (v <= 0) { this.romper(p); this.comprobarApoyo(); return 0; }
    return v;
  }

  private romper(p: PiezaC) {
    for (const k of p.cols) this.col.quitar(k);
    this.piezas.delete(p.id);
    this.porHueco.delete(claveHueco(p.hueco));
    const c = cajaHueco(p.hueco);
    this.rotas.push({ x: (c[0] + c[3]) / 2, y: (c[1] + c[4]) / 2, z: (c[2] + c[5]) / 2, material: p.material });
    this.version++;
  }

  /** Marca para caer las piezas que ya no están unidas al suelo (directa o indirectamente). */
  comprobarApoyo() {
    const lista = [...this.piezas.values()];
    const cajas = lista.map((p) => cajaHueco(p.hueco));
    const apoyada = lista.map((p) => this.enSuelo(p.hueco));
    const cola = lista.map((_, i) => i).filter((i) => apoyada[i]);
    while (cola.length) {
      const i = cola.pop()!;
      for (let j = 0; j < lista.length; j++) if (!apoyada[j] && tocan(cajas[i], cajas[j])) { apoyada[j] = true; cola.push(j); }
    }
    lista.forEach((p, i) => { if (!apoyada[i] && p.cae < 0) p.cae = CAIDA * (1 + Math.random() * 3); });
  }

  paso(dt: number) {
    for (const p of [...this.piezas.values()]) {
      if (p.cae >= 0) {
        p.cae -= dt;
        if (p.cae < 0) { this.romper(p); this.comprobarApoyo(); }
        continue;
      }
      if (p.progreso < 1) p.progreso = Math.min(1, p.progreso + dt / MATERIAL_PIEZA[p.material].tiempo);
    }
  }

  /** Quita todo (nueva partida). */
  vaciar() {
    for (const p of this.piezas.values()) for (const k of p.cols) this.col.quitar(k);
    this.piezas.clear();
    this.porHueco.clear();
    this.rotas.length = 0;
    this.version++;
  }
}
