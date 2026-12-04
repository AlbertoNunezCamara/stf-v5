// Muebles de interior y props de exterior, montados con piezas del kit.
// Cada función recibe un marco local: origen en el suelo, +z local = frente del objeto.

import { Estilo, Pieza } from "./piezas";
import { Obra, nuevoGrupo } from "./rejilla";
import { Azar } from "../core/mates";

/** Marco local: posición, altura del suelo y giro. Las alturas (ly) son de la base de cada pieza. */
export class Local {
  readonly c: number; readonly s: number;
  /** Todas las piezas puestas con este marco forman un objeto: se rompen juntas. */
  readonly grupo = nuevoGrupo();
  constructor(readonly o: Obra, readonly x: number, readonly y: number, readonly z: number, readonly yaw = 0) {
    this.c = Math.cos(yaw); this.s = Math.sin(yaw);
  }
  px(lx: number, lz: number) { return this.x + lx * this.c + lz * this.s; }
  pz(lx: number, lz: number) { return this.z - lx * this.s + lz * this.c; }
  /** Caja con base en ly. */
  caja(estilo: Estilo, lx: number, ly: number, lz: number, sx: number, sy: number, sz: number, extra: Partial<Pieza> = {}, yaw = 0) {
    return this.o.caja(estilo, this.px(lx, lz), this.y + ly + sy / 2, this.pz(lx, lz), sx, sy, sz, this.yaw + yaw, { grupo: this.grupo, ...extra });
  }
  cil(estilo: Estilo, lx: number, ly: number, lz: number, d: number, h: number, extra: Partial<Pieza> = {}) {
    return this.o.add({ grupo: this.grupo, forma: "cilindro", estilo, x: this.px(lx, lz), y: this.y + ly, z: this.pz(lx, lz), sx: d, sy: h, sz: d, yaw: this.yaw, ...extra });
  }
  cono(estilo: Estilo, lx: number, ly: number, lz: number, d: number, h: number, extra: Partial<Pieza> = {}) {
    return this.o.add({ grupo: this.grupo, forma: "cono", estilo, x: this.px(lx, lz), y: this.y + ly, z: this.pz(lx, lz), sx: d, sy: h, sz: d, yaw: this.yaw, ...extra });
  }
  prisma(estilo: Estilo, lx: number, ly: number, lz: number, ancho: number, alto: number, largo: number, extra: Partial<Pieza> = {}, yaw = 0) {
    return this.o.add({ grupo: this.grupo, forma: "prisma", estilo, x: this.px(lx, lz), y: this.y + ly, z: this.pz(lx, lz), sx: ancho, sy: alto, sz: largo, yaw: this.yaw + yaw, ...extra });
  }
  /** Viga recta entre dos puntos locales (sección g × g). Solo visual salvo que se pida. */
  viga(estilo: Estilo, a: number[], bb: number[], g: number, extra: Partial<Pieza> = {}) {
    const ax = this.px(a[0], a[2]), az = this.pz(a[0], a[2]), bx = this.px(bb[0], bb[2]), bz = this.pz(bb[0], bb[2]);
    const dx = bx - ax, dy = bb[1] - a[1], dz = bz - az;
    const hd = Math.hypot(dx, dz), L = Math.hypot(hd, dy);
    return this.o.add({ grupo: this.grupo,
      forma: "caja", estilo, x: (ax + bx) / 2, y: this.y + (a[1] + bb[1]) / 2, z: (az + bz) / 2, sx: g, sy: g, sz: L,
      yaw: hd > 1e-4 ? Math.atan2(dx, dz) : this.yaw, pitch: -Math.atan2(dy, hd), solido: false, ...extra,
    });
  }
  /** Cilindro tumbado a lo largo de x local (ruedas, tuberías, troncos). Solo visual. */
  cilX(estilo: Estilo, lx: number, ly: number, lz: number, d: number, largo: number, extra: Partial<Pieza> = {}) {
    return this.o.add({ grupo: this.grupo, forma: "cilindro", estilo, x: this.px(lx - largo / 2, lz), y: this.y + ly, z: this.pz(lx - largo / 2, lz), sx: d, sy: largo, sz: d, yaw: this.yaw + Math.PI / 2, pitch: Math.PI / 2, solido: false, ...extra });
  }
  /** Cilindro tumbado a lo largo de z local. Solo visual. */
  cilZ(estilo: Estilo, lx: number, ly: number, lz: number, d: number, largo: number, extra: Partial<Pieza> = {}) {
    return this.o.add({ grupo: this.grupo, forma: "cilindro", estilo, x: this.px(lx, lz - largo / 2), y: this.y + ly, z: this.pz(lx, lz - largo / 2), sx: d, sy: largo, sz: d, yaw: this.yaw, pitch: Math.PI / 2, solido: false, ...extra });
  }
}

const NS = { solido: false } as const;
export const COLORES_COCHE = [0xb8312f, 0x2f5f9e, 0xe8e6e0, 0x2b2d30, 0x6f8f4a, 0xd9a83a, 0x8a8f96, 0x4a2f6b];
export const COLORES_TELA = [0x8a4b3c, 0x3f5f7a, 0x6b7a4a, 0x9a8a6a, 0x5a4a6a, 0xa86a3a];

// ------------------------------------------------------------------ interior

export function cama(l: Local, doble = true, color = 0x5a6f8a) {
  const w = doble ? 1.6 : 1.0;
  l.caja("madera", 0, 0, 1.1, w + 0.1, 0.4, 2.1);
  l.caja("tela", 0, 0.4, 1.12, w, 0.2, 2.0, { color: 0xf2f0ea });
  l.caja("tela", 0, 0.6, 1.45, w + 0.02, 0.06, 1.3, { ...NS, color });
  l.caja("tela", 0, 0.6, 0.35, w * 0.8, 0.14, 0.4, { ...NS, color: 0xffffff });
  l.caja("madera", 0, 0, 0.05, w + 0.1, 1.1, 0.1);
}

export function sofa(l: Local, color = 0x6b5a4a, largo = 2.1) {
  l.caja("tela", 0, 0, 0.45, largo, 0.45, 0.9, { color });
  l.caja("tela", 0, 0.45, 0.1, largo, 0.45, 0.2, { color });
  l.caja("tela", -largo / 2 + 0.1, 0.45, 0.45, 0.2, 0.2, 0.9, { ...NS, color });
  l.caja("tela", largo / 2 - 0.1, 0.45, 0.45, 0.2, 0.2, 0.9, { ...NS, color });
}

export function mesa(l: Local, ancho = 1.5, fondo = 0.9, sillas = 4, estilo: Estilo = "madera") {
  l.caja(estilo, 0, 0.72, 0, ancho, 0.05, fondo);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) l.caja(estilo, sx * (ancho / 2 - 0.08), 0, sz * (fondo / 2 - 0.08), 0.07, 0.72, 0.07, NS);
  const pos = [[-ancho / 4, fondo / 2 + 0.35, 0], [ancho / 4, fondo / 2 + 0.35, 0], [-ancho / 4, -fondo / 2 - 0.35, Math.PI], [ancho / 4, -fondo / 2 - 0.35, Math.PI]];
  for (let k = 0; k < Math.min(sillas, 4); k++) silla(new Local(l.o, l.px(pos[k][0], pos[k][1]), l.y, l.pz(pos[k][0], pos[k][1]), l.yaw + pos[k][2]), estilo);
}

export function silla(l: Local, estilo: Estilo = "madera") {
  l.caja(estilo, 0, 0.44, 0, 0.45, 0.05, 0.45, NS);
  l.caja(estilo, 0, 0.49, 0.2, 0.45, 0.5, 0.05, NS);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) l.caja(estilo, sx * 0.19, 0, sz * 0.19, 0.04, 0.44, 0.04, NS);
  l.caja("invisible", 0, 0, 0, 0.45, 0.9, 0.45);
}

export function tele(l: Local) {
  l.caja("madera", 0, 0, 0.25, 1.8, 0.5, 0.45);
  l.caja("pintura", 0, 0.5, 0.2, 1.3, 0.75, 0.06, { ...NS, color: 0x15171a });
}

export function cocina(l: Local, largo = 3) {
  l.caja("maderaPintada", 0, 0, 0.3, largo, 0.88, 0.6, { color: 0xd9d4c8 });
  l.caja("hormigon", 0, 0.88, 0.3, largo + 0.04, 0.05, 0.64, { ...NS, color: 0x5a5856 });
  l.caja("maderaPintada", 0, 1.5, 0.18, largo, 0.7, 0.35, { ...NS, color: 0xd9d4c8 });
  l.caja("metal", largo / 2 + 0.42, 0, 0.35, 0.75, 1.85, 0.7, { color: 0xf0f0f0 });
}

export function estanteria(l: Local, ancho = 1.8, alto = 2, azar?: Azar) {
  l.caja("madera", 0, 0, 0.2, ancho, alto, 0.06 + 0.34, NS);
  l.caja("invisible", 0, 0, 0.2, ancho, alto, 0.4);
  if (azar) for (let f = 0; f < 4; f++) {
    let x = -ancho / 2 + 0.1;
    while (x < ancho / 2 - 0.2) {
      const w = azar.rango(0.05, 0.12);
      l.caja("pintura", x + w / 2, 0.08 + f * alto / 4.2, 0.24, w, azar.rango(0.22, 0.3), 0.26, { ...NS, color: azar.elegir(COLORES_TELA) });
      x += w + 0.01;
    }
  }
}

export function armario(l: Local) { l.caja("madera", 0, 0, 0.3, 1.2, 2.1, 0.6, { color: 0xc8b090 }); }

export function alfombra(l: Local, ancho: number, fondo: number, color: number) {
  l.caja("tela", 0, 0.005, 0, ancho, 0.02, fondo, { ...NS, color });
}

export function mostrador(l: Local, largo = 3) {
  l.caja("maderaPintada", 0, 0, 0.35, largo, 1.0, 0.7, { color: 0x7a5a3c });
  l.caja("hormigon", 0, 1.0, 0.35, largo + 0.06, 0.05, 0.76, { ...NS, color: 0x3a3836 });
  l.caja("pintura", largo / 2 - 0.5, 1.05, 0.35, 0.45, 0.25, 0.35, { ...NS, color: 0x2a2c30 });
}

/** Góndola de supermercado (doble cara), a lo largo de x local. */
export function gondola(l: Local, largo: number, azar: Azar) {
  l.caja("metal", 0, 0, 0, largo, 1.6, 0.9, { color: 0xdedede });
  for (const lado of [-1, 1])
    for (let f = 0; f < 3; f++) {
      let x = -largo / 2 + 0.1;
      while (x < largo / 2 - 0.3) {
        const w = azar.rango(0.2, 0.45);
        l.caja("pintura", x + w / 2, 0.15 + f * 0.5, lado * 0.47, w - 0.03, 0.3, 0.08, { ...NS, color: azar.elegir([0xc83a2e, 0x2e6ac8, 0xe8c23a, 0x3aa84a, 0xe86a2a, 0xf0f0f0]) });
        x += w;
      }
    }
}

export function nevera(l: Local) {
  l.caja("metal", 0, 0, 0.4, 1.4, 2.0, 0.8, { color: 0xeeeeee });
  l.caja("cristal", 0, 0.15, 0.82, 1.3, 1.7, 0.04, NS);
}

export function escritorio(l: Local, azar: Azar) {
  l.caja("madera", 0, 0.73, 0.4, 1.5, 0.05, 0.75, { color: 0xd8c8a8 });
  l.caja("metal", -0.65, 0, 0.4, 0.06, 0.73, 0.7, NS); l.caja("metal", 0.65, 0, 0.4, 0.06, 0.73, 0.7, NS);
  l.caja("invisible", 0, 0, 0.4, 1.5, 0.78, 0.75);
  l.caja("pintura", 0, 0.78, 0.2, 0.6, 0.4, 0.05, { ...NS, color: 0x1a1c20 });
  if (azar.prob(0.7)) silla(new Local(l.o, l.px(0, 1.15), l.y, l.pz(0, 1.15), l.yaw), "metal");
}

export function archivador(l: Local) { l.caja("metal", 0, 0, 0.3, 0.5, 1.3, 0.6, { color: 0x8a8e94 }); }

// ------------------------------------------------------------------ almacén / industria

export function pale(l: Local, carga: "cajas" | "sacos" | "nada" = "cajas", azar?: Azar) {
  l.caja("madera", 0, 0, 0, 1.2, 0.14, 1.0);
  if (carga === "cajas") {
    const alto = azar ? azar.entero(1, 3) : 2;
    for (let k = 0; k < alto; k++) l.caja("tablas", 0, 0.14 + k * 0.5, 0, 1.15, 0.5, 0.95, { color: 0xd8c0a0 });
  } else if (carga === "sacos") l.caja("tela", 0, 0.14, 0, 1.1, 0.6, 0.9, { color: 0xd8cca8 });
}

export function cajon(l: Local, lado = 1.2, color = 0xc8a878) { l.caja("tablas", 0, 0, 0, lado, lado, lado, { color }); }

export function barril(l: Local, color = 0x3a6a9a, estilo: Estilo = "pintura") { l.cil(estilo, 0, 0, 0, 0.6, 0.9, { color }); }

export function estanteriaIndustrial(l: Local, largo: number, alturas: number, azar: Azar) {
  const nivel = 2;
  for (let k = 0; k <= Math.round(largo / 2.7); k++) {
    const x = -largo / 2 + k * (largo / Math.round(largo / 2.7));
    l.caja("pintura", x, 0, 0, 0.1, alturas * nivel + 0.2, 1.1, { ...NS, color: 0x2a5aa0 });
  }
  for (let n = 0; n < alturas; n++) {
    const y = 0.15 + n * nivel;
    l.caja("pintura", 0, y, 0, largo, 0.1, 1.1, { ...NS, color: 0xe07a20 });
    for (let x = -largo / 2 + 0.8; x < largo / 2 - 0.6; x += 1.35)
      if (azar.prob(0.75)) pale(new Local(l.o, l.px(x, 0), l.y + y + 0.1, l.pz(x, 0), l.yaw), azar.prob(0.7) ? "cajas" : "sacos", azar);
  }
  l.caja("invisible", 0, 0, 0, largo, alturas * nivel + 0.2, 1.1);
}

export function carretilla(l: Local) {
  l.caja("pintura", 0, 0.25, 0, 1.1, 1.0, 1.6, { color: 0xe8b020 });
  l.caja("metal", 0, 1.25, -0.2, 1.0, 0.08, 1.0, { ...NS, color: 0x2a2a2a });
  for (const sx of [-0.45, 0.45]) l.caja("metal", sx, 1.25, -0.6, 0.08, 1.0, 0.08, NS);
  l.caja("metal", 0, 0, 1.0, 0.8, 1.8, 0.1, { ...NS, color: 0x2a2a2a });
  l.caja("metal", 0, 0.1, 1.5, 0.8, 0.05, 1.0, { ...NS, color: 0x2a2a2a });
  for (const sx of [-0.55, 0.55]) for (const sz of [-0.5, 0.5]) l.cilX("metal", sx, 0, sz, 0.5, 0.2, { color: 0x1a1a1a });
}

// ------------------------------------------------------------------ exterior

export function farola(l: Local) {
  l.cil("metal", 0, 0, 0, 0.14, 5.2, { color: 0x2f3236 });
  l.caja("metal", 0, 5.1, 0.45, 0.08, 0.08, 0.9, { ...NS, color: 0x2f3236 });
  l.caja("pintura", 0, 4.9, 0.85, 0.35, 0.22, 0.5, { ...NS, color: 0xfff4d8 });
  l.o.luz(l.px(0, 0.85), l.y + 4.8, l.pz(0, 0.85));
}

export function banco(l: Local) {
  l.caja("madera", 0, 0.42, 0, 1.8, 0.06, 0.45);
  l.caja("madera", 0, 0.5, -0.22, 1.8, 0.4, 0.05, NS);
  for (const sx of [-0.75, 0.75]) l.caja("metal", sx, 0, 0, 0.06, 0.42, 0.45, { ...NS, color: 0x2f3236 });
}

export function papelera(l: Local) { l.cil("metal", 0, 0, 0, 0.45, 0.8, { color: 0x3c5a3c }); }
export function hidrante(l: Local) { l.cil("pintura", 0, 0, 0, 0.25, 0.75, { color: 0xc8302a }); }

export function contenedorBasura(l: Local, color = 0x2f6a3a) {
  l.caja("pintura", 0, 0, 0, 1.8, 1.25, 1.0, { color });
  l.caja("pintura", 0, 1.25, -0.05, 1.82, 0.08, 1.05, { ...NS, color: 0x2a2a2a });
}

export function coche(l: Local, color: number, tipo: "turismo" | "furgoneta" | "pickup" = "turismo") {
  const rueda = (sx: number, sz: number) => l.cilX("metal", sx, 0.36, sz, 0.66, 0.24, { color: 0x1c1c1c });
  if (tipo === "furgoneta") {
    l.caja("pintura", 0, 0.35, 0, 2.0, 2.0, 4.8, { color });
    l.caja("cristal", 0, 1.45, 2.41, 1.8, 0.7, 0.04, NS);
    for (const sx of [-0.8, 0.8]) for (const sz of [-1.6, 1.6]) rueda(sx < 0 ? -0.93 : 0.93, sz);
    return;
  }
  const largo = tipo === "pickup" ? 5.0 : 4.3;
  l.caja("pintura", 0, 0.3, 0, 1.85, 0.72, largo, { color });
  if (tipo === "pickup") {
    l.caja("pintura", 0, 1.02, 0.7, 1.7, 0.75, 1.9, { color });
    l.caja("cristal", 0, 1.1, 1.66, 1.6, 0.6, 0.04, NS);
    l.caja("pintura", 0, 1.02, -1.6, 1.85, 0.35, 1.8, { ...NS, color });
  } else {
    l.caja("pintura", 0, 1.02, -0.2, 1.65, 0.62, 2.2, { color });
    l.caja("cristal", 0, 1.06, 0.92, 1.55, 0.52, 0.04, NS);
    l.caja("cristal", 0, 1.06, -1.32, 1.55, 0.5, 0.04, NS);
    l.caja("cristal", 0, 1.06, -0.2, 1.68, 0.48, 2.0, NS);
  }
  for (const sx of [-0.83, 0.83]) for (const sz of [-largo / 2 + 0.8, largo / 2 - 0.8]) rueda(sx, sz);
  l.caja("pintura", 0, 0.55, largo / 2 + 0.01, 1.6, 0.12, 0.04, { ...NS, color: 0xfff2c0 });
}

export function contenedor(l: Local, color: number, apilado = 0) {
  l.caja("contenedor", 0, apilado * 2.6, 0, 2.44, 2.59, 6.06, { color });
}

export function valla(o: Obra, x0: number, z0: number, x1: number, z1: number, y: number, estilo: "madera" | "metal" | "piedra" = "madera", alto = 1.1) {
  const dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz);
  if (L < 0.1) return;
  const yaw = Math.atan2(dx, dz);
  const l = new Local(o, (x0 + x1) / 2, y, (z0 + z1) / 2, yaw);
  if (estilo === "piedra") { l.caja("piedra", 0, 0, 0, 0.45, alto, L + 0.45); return; }
  l.caja("invisible", 0, 0, 0, 0.12, alto, L);
  const color = estilo === "madera" ? 0xe8e2d4 : 0x6a6e74;
  const est: Estilo = estilo === "madera" ? "maderaPintada" : "metal";
  const n = Math.max(1, Math.round(L / 2));
  for (let k = 0; k <= n; k++) l.caja(est, 0, 0, -L / 2 + (k / n) * L, 0.1, alto, 0.1, { ...NS, color });
  if (estilo === "madera") for (const h of [0.35, 0.8]) l.caja(est, 0, h, 0, 0.05, 0.12, L, { ...NS, color });
  else l.caja("metal", 0, 0.05, 0, 0.03, alto - 0.1, L, { ...NS, color: 0x9aa0a6 });
}

export function seto(o: Obra, x0: number, z0: number, x1: number, z1: number, y: number, alto = 1.3) {
  o.bloque("seto", Math.min(x0, x1) - 0.4, y, Math.min(z0, z1) - 0.4, Math.max(x0, x1) + 0.4, y + alto, Math.max(z0, z1) + 0.4);
}

export function maceta(l: Local, verde = true) {
  l.caja("hormigon", 0, 0, 0, 0.8, 0.55, 0.8, { color: 0xb87a52 });
  if (verde) l.caja("seto", 0, 0.55, 0, 0.7, 0.5, 0.7, NS);
}

export function sombrilla(l: Local, color: number) {
  l.cil("metal", 0, 0, 0, 0.06, 2.3, { ...NS, color: 0xdddddd });
  l.cono("tela", 0, 2.0, 0, 2.6, 0.55, { ...NS, color });
  l.cil("metal", 0, 0, 0, 0.9, 0.72, { color: 0xeeeeee });
}

export function fuente(l: Local, d = 6) {
  l.cil("piedra", 0, 0, 0, d, 0.7);
  l.cil("agua", 0, 0.68, 0, d - 0.5, 0.04, NS);
  l.cil("piedra", 0, 0.7, 0, 0.7, 1.4);
  l.cil("piedra", 0, 2.0, 0, 2.0, 0.25);
  l.cil("agua", 0, 2.24, 0, 1.7, 0.03, NS);
  l.cil("piedra", 0, 2.25, 0, 0.3, 0.7);
}

export function paradaBus(l: Local) {
  l.caja("metal", 0, 2.4, 0, 3.6, 0.1, 1.6, { ...NS, color: 0x3a3d42 });
  l.caja("cristal", 0, 0.1, -0.75, 3.4, 2.3, 0.06);
  for (const sx of [-1.75, 1.75]) l.caja("metal", sx, 0, -0.75, 0.08, 2.4, 0.08, { ...NS, color: 0x3a3d42 });
  banco(new Local(l.o, l.px(0, -0.35), l.y, l.pz(0, -0.35), l.yaw));
}

export function arbolMaceta(o: Obra, x: number, z: number, y: number, tipo = 1, esc = 0.8) {
  o.caja("piedra", x, y + 0.2, z, 1.6, 0.4, 1.6, 0, { color: 0x9a948a });
  o.arbol(x, z, tipo, esc);
}

// ------------------------------------------------------------------ grandes estructuras

export function silo(l: Local, d: number, h: number, estilo: Estilo = "metal", color = 0xd8dade) {
  l.cil(estilo, 0, 0, 0, d, h, { color });
  l.cono(estilo, 0, h, 0, d + 0.2, d * 0.35, { color });
  for (let y = 0; y < h; y += 0.6) l.caja("metal", 0, y, d / 2 + 0.25, 0.5, 0.04, 0.04, { ...NS, color: 0x555555 });
  for (const sx of [-0.25, 0.25]) l.caja("metal", sx, 0, d / 2 + 0.25, 0.05, h, 0.05, { ...NS, color: 0x555555 });
}

export function chimenea(l: Local, d: number, h: number) {
  l.cil("ladrilloRojo", 0, 0, 0, d, h);
  l.cil("hormigon", 0, h - 1.2, 0, d + 0.4, 1.2, NS);
  for (let y = 4; y < h - 2; y += 6) l.cil("hormigon", 0, y, 0, d + 0.12, 0.3, NS);
}

export function deposito(l: Local, d: number, largo: number, color = 0xe0e0e0) {
  l.cilX("metal", 0, 0.6 + d / 2, 0, d, largo, { color });
  for (const sx of [-largo / 3, largo / 3]) l.caja("hormigon", sx, 0, 0, 0.6, 0.6 + d / 2, d * 0.8);
  l.caja("invisible", 0, 0, 0, largo, d + 0.6, d);
}

/** Vía de tren a lo largo de z local. */
export function via(l: Local, largo: number) {
  for (const sx of [-0.72, 0.72]) l.caja("metal", sx, 0.12, 0, 0.08, 0.12, largo, { ...NS, color: 0x5a5048 });
  for (let z = -largo / 2 + 0.3; z < largo / 2; z += 0.75) l.caja("madera", 0, 0, z, 2.4, 0.12, 0.22, { ...NS, color: 0x6a5240 });
}

export function vagon(l: Local, color = 0x7a3a2a, tipo: "caja" | "tolva" = "caja") {
  for (const sz of [-3, 3]) {
    l.caja("metal", 0, 0.25, sz, 1.6, 0.4, 2.0, { ...NS, color: 0x2a2a2a });
    for (const sx of [-0.72, 0.72]) for (const dz of [-0.6, 0.6]) l.cilX("metal", sx, 0.26, sz + dz, 0.6, 0.12, { color: 0x1a1a1a });
  }
  if (tipo === "caja") l.caja("oxido", 0, 0.75, 0, 2.6, 2.6, 9.5, { color });
  else {
    l.caja("oxido", 0, 0.75, 0, 2.6, 2.0, 9.0, { color });
    l.caja("piedra", 0, 2.6, 0, 2.3, 0.3, 8.6, { ...NS, color: 0x2a2624 });
  }
}

export function gruaPortuaria(l: Local, color = 0xe0a020) {
  const H = 16;
  for (const sx of [-3, 3]) for (const sz of [-3, 3]) l.caja("pintura", sx, 0, sz, 0.6, H, 0.6, { color });
  for (const sx of [-3, 3]) l.caja("pintura", sx, H - 1, 0, 0.6, 1, 6.6, { color });
  for (const sz of [-3, 3]) l.caja("pintura", 0, H - 1, sz, 6.6, 1, 0.6, { color });
  for (const sx of [-3, 3]) l.viga("pintura", [sx, 0.5, -3], [sx, H - 1, 3], 0.3, { color });
  l.caja("pintura", 0, H, 4, 1.4, 1.2, 30, { color });
  l.caja("pintura", 0, H + 1.2, -2, 3.2, 2.6, 3, { color: 0xeeeeee });
  l.caja("cristal", 0, H + 1.6, -0.48, 2.8, 1.4, 0.05, NS);
  l.caja("metal", 0, H - 6, 14, 0.06, 6, 0.06, { ...NS, color: 0x222222 });
  l.caja("pintura", 0, H - 6.6, 14, 2.4, 0.6, 1.2, { ...NS, color: 0x333333 });
}

export function gruaTorre(l: Local, H = 26, color = 0xe0c020) {
  l.caja("hormigon", 0, 0, 0, 3, 0.8, 3);
  l.caja("pintura", 0, 0.8, 0, 1.6, H, 1.6, { color });
  l.caja("pintura", 0, H + 0.8, 0, 2.0, 2.0, 2.0, { color: 0xeeeeee });
  l.caja("pintura", 0, H + 2.8, 8, 1.0, 1.0, 24, { ...NS, color });
  l.caja("hormigon", 0, H + 1.8, -6, 2.0, 1.6, 2.4, NS);
  l.caja("metal", 0, H - 6, 16, 0.05, 8.8, 0.05, { ...NS, color: 0x222222 });
}

export function barca(l: Local, color = 0xe8e4dc) {
  l.caja("pintura", 0, -0.4, 0, 2.2, 0.9, 5.0, { color });
  l.caja("pintura", 0, -0.4, 2.9, 1.4, 0.9, 0.9, { ...NS, color });
  l.caja("madera", 0, 0.42, 0, 1.9, 0.06, 4.6, NS);
  l.caja("pintura", 0, 0.48, -0.8, 1.6, 1.2, 1.6, { ...NS, color: 0xffffff });
  l.caja("cristal", 0, 1.0, 0.02, 1.5, 0.5, 0.04, NS);
}

export function muelle(o: Obra, x0: number, z0: number, x1: number, z1: number, y: number) {
  o.bloque("tablas", x0, y - 0.25, z0, x1, y, z1, { color: 0xb09070 });
  for (let x = x0 + 0.4; x < x1; x += 2.5)
    for (let z = z0 + 0.4; z < z1; z += 2.5)
      if (x < x0 + 1 || x > x1 - 1.2 || z < z0 + 1 || z > z1 - 1.2) o.add({ forma: "cilindro", estilo: "tronco", x, y: y - 6, z, sx: 0.4, sy: 6.3, sz: 0.4, yaw: 0, solido: false });
}

export function molino(l: Local) {
  const H = 11;
  for (const sx of [-1.2, 1.2]) for (const sz of [-1.2, 1.2]) l.viga("metal", [sx, 0, sz], [sx * 0.3, H, sz * 0.3], 0.14, { color: 0x6a6e74 });
  for (let y = 2; y < H; y += 3) {
    const k = 1.2 - (y / H) * 0.84;
    l.caja("metal", 0, y, k, 2 * k, 0.08, 0.08, { ...NS, color: 0x6a6e74 });
    l.caja("metal", 0, y, -k, 2 * k, 0.08, 0.08, { ...NS, color: 0x6a6e74 });
    l.caja("metal", k, y, 0, 0.08, 0.08, 2 * k, { ...NS, color: 0x6a6e74 });
    l.caja("metal", -k, y, 0, 0.08, 0.08, 2 * k, { ...NS, color: 0x6a6e74 });
  }
  l.caja("invisible", 0, 0, 0, 2.6, H, 2.6);
  l.caja("metal", 0, H - 0.2, -0.2, 0.5, 0.5, 1.6, { ...NS, color: 0x8a5a3a });
  const hub = [0, H, 0.7];
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    l.viga("pintura", hub, [Math.cos(a) * 2.4, H + Math.sin(a) * 2.4, 0.75], 0.08, { color: 0xe8e4dc, sx: 0.5 });
  }
  l.caja("pintura", 0, H - 0.1, -1.8, 0.05, 1.2, 1.6, { ...NS, color: 0xc84a3a });
}

export function antena(l: Local, H = 34) {
  const tramos = 6, b0 = 3.2, b1 = 0.8;
  const ancho = (y: number) => b0 + (b1 - b0) * (y / H);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) l.viga("metal", [sx * b0 / 2, 0, sz * b0 / 2], [sx * b1 / 2, H, sz * b1 / 2], 0.18, { color: 0xc8ccd0 });
  for (let t = 0; t < tramos; t++) {
    const y0 = (t / tramos) * H, y1 = ((t + 1) / tramos) * H, a0 = ancho(y0) / 2, a1 = ancho(y1) / 2;
    for (const s of [-1, 1]) {
      l.viga("pintura", [-a0, y0, s * a0], [a1, y1, s * a1], 0.08, { color: t % 2 ? 0xd83a2a : 0xf0f0f0 });
      l.viga("pintura", [s * a0, y0, -a0], [s * a1, y1, a1], 0.08, { color: t % 2 ? 0xd83a2a : 0xf0f0f0 });
    }
  }
  l.caja("invisible", 0, 0, 0, b0, 6, b0);
  l.cil("metal", 0, H, 0, 0.12, 6, { ...NS, color: 0xc8ccd0 });
  l.cil("pintura", 0, H + 6, 0, 0.35, 0.35, { ...NS, color: 0xff3a2a });
  for (const [dx, dz, y] of [[0.5, 0, H - 4], [-0.5, 0, H - 7], [0, 0.5, H - 10]]) l.cilX("metal", dx, y, dz, 1.1, 0.3, { color: 0xeeeeee });
}

export function castillete(l: Local) {
  const H = 14;
  for (const sx of [-1.6, 1.6]) for (const sz of [-1.6, 1.6]) l.viga("madera", [sx, 0, sz], [sx * 0.6, H, sz * 0.6], 0.35, { color: 0x6a4a30 });
  for (let y = 3; y < H; y += 3.5) {
    const k = 1.6 - (y / H);
    l.caja("madera", 0, y, k, 2 * k, 0.25, 0.25, { ...NS, color: 0x6a4a30 });
    l.caja("madera", 0, y, -k, 2 * k, 0.25, 0.25, { ...NS, color: 0x6a4a30 });
  }
  l.viga("madera", [0, 0, 7], [0, H - 1, 1], 0.35, { color: 0x6a4a30 });
  l.cilX("metal", 0, H - 0.4, 0, 2.6, 0.3, { color: 0x3a3a3a });
  l.caja("invisible", 0, 0, 0, 3.4, H, 3.4);
}

export function vagoneta(l: Local, carga = true) {
  l.caja("oxido", 0, 0.35, 0, 1.2, 0.8, 1.8);
  if (carga) l.caja("piedra", 0, 1.1, 0, 1.0, 0.2, 1.6, { ...NS, color: 0x8a5a3a });
  for (const sx of [-0.5, 0.5]) for (const sz of [-0.55, 0.55]) l.cilX("metal", sx, 0.2, sz, 0.4, 0.1, { color: 0x1a1a1a });
}

export function monton(l: Local, d: number, h: number, color: number) { l.cono("piedra", 0, -0.2, 0, d, h + 0.2, { color }); }

export function pilaTroncos(l: Local, largo = 6, filas = 3) {
  for (let f = 0; f < filas; f++)
    for (let k = 0; k < filas - f + 1; k++) l.cilZ("tronco", -((filas - f) * 0.55) / 2 + k * 0.55, 0.05 + f * 0.48, 0, 0.55, largo);
  l.caja("invisible", 0, 0, 0, (filas + 1) * 0.55, filas * 0.48 + 0.1, largo);
}

export function paca(l: Local) { l.caja("paja", 0, 0, 0, 1.2, 0.9, 2.0); }
