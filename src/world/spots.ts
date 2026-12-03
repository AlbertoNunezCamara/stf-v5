// Montaje de los spots: pueblos sobre la rejilla con calles, aceras, plazas, parcelas, edificios y props.
// Cada spot es una meseta cuadrada (ver tools/generar_mapa.py) cuyo centro cae en un vértice de la rejilla.
// Coordenadas de trabajo: (u, v) = celda relativa al centro del spot; u hacia el este, v hacia el sur.

import { Azar, distPolilinea } from "../core/mates";
import { DatosMapa, Spot } from "./datosMapa";
import { Estilo, Pieza } from "./piezas";
import { Obra, TILE, PISO, Lado, DIR, MURO } from "./rejilla";
import { edificio, Plano, Interior, FormaMuro } from "./edificios";
import * as M from "./mobiliario";
import { Local } from "./mobiliario";

type Rect = [number, number, number, number];   // u0, v0, u1, v1 (u1, v1 excluidos)

const PALETA_CASA = [0xf2ece0, 0xe8d8b8, 0xd8e2e8, 0xf0dcc8, 0xe0e8d0, 0xf4e8c8];
const PALETA_TEJA = [0xc0583c, 0xa84a34, 0x8a8e96, 0x6a4a3a, 0xb8623e];
const PALETA_BLOQUE = [0xe8c8a0, 0xd0b8a8, 0xc8d0d8, 0xe0d0b0, 0xb8c8b0];
const PALETA_ADOBE = [0xf0dcc0, 0xe8cca8, 0xf2e4cc, 0xdcbc98];
const PALETA_TOLDO = [0xc83a2e, 0x2e6ac8, 0x3a8a4a, 0xe8a82a, 0xf0f0f0];
const PALETA_CONT = [0xb83a2a, 0x2a5a9a, 0x3a7a4a, 0xd89a2a, 0x7a7e86, 0xe0e0d8, 0x8a3a6a];

class Pueblo {
  readonly ci: number; readonly cj: number; readonly n: number; readonly y: number;
  private calles = new Map<string, number>();   // celda → nº de tramos declarados que la cubren
  private tramos: Rect[] = [];
  private usado = new Set<string>();
  private lote = new Map<string, number>();
  private nLotes = 0;

  constructor(readonly o: Obra, readonly s: Spot, readonly az: Azar, readonly datos: DatosMapa) {
    this.ci = Math.round(s.x / TILE); this.cj = Math.round(s.z / TILE);
    this.n = Math.round(s.mitad / TILE); this.y = s.nivel;
  }

  X(u: number) { return (this.ci + u) * TILE; }
  Z(v: number) { return (this.cj + v) * TILE; }
  cx(u: number) { return this.X(u) + TILE / 2; }
  cz(v: number) { return this.Z(v) + TILE / 2; }
  dentro(u: number, v: number) { return u >= -this.n && u < this.n && v >= -this.n && v < this.n; }
  k(u: number, v: number) { return u + "," + v; }
  esCalle(u: number, v: number) { return this.calles.has(this.k(u, v)); }
  libre(u: number, v: number) { return this.dentro(u, v) && !this.esCalle(u, v) && !this.usado.has(this.k(u, v)); }
  marcar(r: Rect, id = -1) { for (let u = r[0]; u < r[2]; u++) for (let v = r[1]; v < r[3]; v++) { this.usado.add(this.k(u, v)); if (id >= 0) this.lote.set(this.k(u, v), id); } }
  rectLibre(r: Rect) { for (let u = r[0]; u < r[2]; u++) for (let v = r[1]; v < r[3]; v++) if (!this.libre(u, v)) return false; return true; }

  /** ¿Hay tierra firme (ni mar ni río) bajo toda la celda? */
  firme(u: number, v: number) {
    const t = this.datos.terreno;
    for (const [a, b] of [[0.5, 0.5], [0.1, 0.1], [0.9, 0.1], [0.1, 0.9], [0.9, 0.9]]) {
      const x = this.X(u) + a * TILE, z = this.Z(v) + b * TILE;
      if (t.altura(x, z) < this.y - 0.6 || t.hayAgua(x, z, 0.05)) return false;
    }
    return true;
  }

  /** Distancia del centro de una celda a la carretera más cercana. */
  distCarretera(u: number, v: number) {
    let d = Infinity;
    for (const c of this.datos.json.carreteras) d = Math.min(d, distPolilinea(this.cx(u), this.cz(v), c.puntos).d);
    return d;
  }

  // ---------------------------------------------------------------- calles

  calle(u0: number, v0: number, u1: number, v1: number) {
    this.tramos.push([u0, v0, u1, v1]);
    for (let u = u0; u < u1; u++) for (let v = v0; v < v1; v++) {
      const k = this.k(u, v);
      this.calles.set(k, (this.calles.get(k) ?? 0) + 1);
    }
  }

  /** Asfalto (rectángulos fusionados), aceras con bordillo, líneas discontinuas, farolas. */
  asfaltar(conFarolas = true) {
    const o = this.o, y = this.y;
    const hecho = new Set<string>();
    for (let v = -this.n; v < this.n; v++)
      for (let u = -this.n; u < this.n; u++) {
        if (!this.esCalle(u, v) || hecho.has(this.k(u, v))) continue;
        let u1 = u;
        while (this.esCalle(u1 + 1, v) && !hecho.has(this.k(u1 + 1, v)) && u1 + 1 < this.n) u1++;
        let v1 = v;
        const filaOk = (vv: number) => { for (let uu = u; uu <= u1; uu++) if (!this.esCalle(uu, vv) || hecho.has(this.k(uu, vv))) return false; return true; };
        while (v1 + 1 < this.n && filaOk(v1 + 1)) v1++;
        for (let uu = u; uu <= u1; uu++) for (let vv = v; vv <= v1; vv++) hecho.add(this.k(uu, vv));
        o.bloque("asfalto", this.X(u), y - 0.2, this.Z(v), this.X(u1 + 1), y + 0.05, this.Z(v1 + 1), { indestructible: true });
      }
    // aceras
    const A = 1.6, yA = y + 0.2;
    const noCalle = (u: number, v: number) => this.dentro(u, v) && !this.esCalle(u, v);
    for (const key of this.calles.keys()) {
      const [u, v] = key.split(",").map(Number);
      const x0 = this.X(u), z0 = this.Z(v), x1 = x0 + TILE, z1 = z0 + TILE;
      const n = noCalle(u, v - 1), s = noCalle(u, v + 1), w = noCalle(u - 1, v), e = noCalle(u + 1, v);
      if (n) o.bloque("acera", x0, y - 0.1, z0, x1, yA, z0 + A, { indestructible: true });
      if (s) o.bloque("acera", x0, y - 0.1, z1 - A, x1, yA, z1, { indestructible: true });
      if (w) o.bloque("acera", x0, y - 0.1, z0 + (n ? A : 0), x0 + A, yA, z1 - (s ? A : 0), { indestructible: true });
      if (e) o.bloque("acera", x1 - A, y - 0.1, z0 + (n ? A : 0), x1, yA, z1 - (s ? A : 0), { indestructible: true });
      // esquinas interiores
      const esq = (du: number, dv: number, a: boolean, b: boolean) => {
        if (a || b || !noCalle(u + du, v + dv)) return;
        const xa = du < 0 ? x0 : x1 - A, za = dv < 0 ? z0 : z1 - A;
        o.bloque("acera", xa, y - 0.1, za, xa + A, yA, za + A, { indestructible: true });
      };
      esq(-1, -1, n, w); esq(1, -1, n, e); esq(-1, 1, s, w); esq(1, 1, s, e);
    }
    // líneas discontinuas en tramos de dos celdas de ancho
    for (const [u0, v0, u1, v1] of this.tramos) {
      const ancho = Math.min(u1 - u0, v1 - v0), largoX = u1 - u0 > v1 - v0;
      if (ancho !== 2) continue;
      if (largoX) {
        const z = this.Z(v0) + TILE;
        for (let u = u0; u < u1; u++) {
          if ((this.calles.get(this.k(u, v0)) ?? 0) > 1) continue;
          for (const t of [0.8, 3.3]) o.bloque("pintura", this.X(u) + t, y + 0.05, z - 0.08, this.X(u) + t + 1.4, y + 0.07, z + 0.08, { solido: false, color: 0xf4f0e0 });
        }
      } else {
        const x = this.X(u0) + TILE;
        for (let v = v0; v < v1; v++) {
          if ((this.calles.get(this.k(u0, v)) ?? 0) > 1) continue;
          for (const t of [0.8, 3.3]) o.bloque("pintura", x - 0.08, y + 0.05, this.Z(v) + t, x + 0.08, y + 0.07, this.Z(v) + t + 1.4, { solido: false, color: 0xf4f0e0 });
        }
      }
    }
    if (!conFarolas) return;
    // farolas y coches aparcados a lo largo de las aceras
    let k = 0;
    for (const key of this.calles.keys()) {
      const [u, v] = key.split(",").map(Number);
      k++;
      for (const l of ["N", "S", "E", "O"] as Lado[]) {
        const [dx, dz] = DIR[l];
        if (!noCalle(u + dx, v + dz)) continue;
        const bx = this.cx(u) + dx * (TILE / 2 - 0.5), bz = this.cz(v) + dz * (TILE / 2 - 0.5);
        if ((u * 7 + v * 13 + k) % 4 === 0) M.farola(new Local(this.o, bx, y + 0.2, bz, Math.atan2(-dx, -dz)));
        else if (this.az.prob(0.18)) {
          const cxp = this.cx(u) + dx * (TILE / 2 - 2.7), czp = this.cz(v) + dz * (TILE / 2 - 2.7);
          M.coche(new Local(this.o, cxp, y + 0.05, czp, Math.atan2(dz, -dx) + (this.az.prob(0.5) ? Math.PI : 0)), this.az.elegir(M.COLORES_COCHE), this.az.prob(0.2) ? "pickup" : "turismo");
        } else if (this.az.prob(0.12)) {
          const px = this.cx(u) + dx * (TILE / 2 - 0.8) + dz * 1.5, pz = this.cz(v) + dz * (TILE / 2 - 0.8) + dx * 1.5;
          this.az.prob(0.5) ? M.papelera(new Local(this.o, px, y + 0.2, pz)) : M.hidrante(new Local(this.o, px, y + 0.2, pz));
        }
      }
    }
  }

  /** Pavimento de plaza (a la altura de las aceras). */
  plaza(r: Rect, estilo: Estilo = "baldosa", color?: number) {
    this.o.bloque(estilo, this.X(r[0]), this.y - 0.1, this.Z(r[1]), this.X(r[2]), this.y + 0.2, this.Z(r[3]), { indestructible: true, color });
    this.marcar(r);
  }

  // ---------------------------------------------------------------- edificios

  ed(u0: number, v0: number, w: number, d: number, p: Partial<Plano> & { techo: Plano["techo"]; muro: Estilo; pisos: number }, lote = -1) {
    this.marcar([u0, v0, u0 + w, v0 + d], lote);
    // cimentación: si el terreno baja en algún punto de la huella, un zócalo de piedra hasta el suelo
    const t = this.datos.terreno;
    let min = Infinity;
    for (let i = 0; i <= w * 4; i++) for (let j = 0; j <= d * 4; j++) min = Math.min(min, t.altura(this.X(u0) + i * TILE / 4, this.Z(v0) + j * TILE / 4));
    if (min < this.y - 0.35) this.o.bloque("piedra", this.X(u0) - 0.2, min - 0.5, this.Z(v0) - 0.2, this.X(u0 + w) + 0.2, this.y - 0.28, this.Z(v0 + d) + 0.2, { indestructible: true, color: 0x9a948a });
    return edificio(this.o, { puertas: [], ...p, i0: this.ci + u0, j0: this.cj + v0, w, d, y: this.y + 0.04 } as Plano);
  }

  /** Escalera automática para un edificio de w × d celdas cuya fachada principal mira a `frente`. */
  static escalera(w: number, d: number, frente: Lado): Plano["escalera"] {
    if (w >= 3 && d >= 2) return { u: 1, v: frente === "N" ? d - 1 : 0, sube: "E" };
    if (d >= 3 && w >= 2) return { u: frente === "O" ? w - 1 : 0, v: 1, sube: "S" };
    return undefined;
  }

  static puerta(w: number, d: number, frente: Lado, forma: FormaMuro = "puerta") {
    const largo = frente === "N" || frente === "S" ? w : d;
    return { lado: frente, k: Math.floor(largo / 2), forma };
  }

  casa(u0: number, v0: number, w: number, d: number, frente: Lado, lote = -1, pisos = 2) {
    const az = this.az;
    const muro = az.elegir<Estilo>(["maderaPintada", "yeso", "yeso", "ladrillo"]);
    const dos = Math.min(w, d) === 2;
    this.ed(u0, v0, w, d, {
      pisos, muro, colorMuro: muro === "ladrillo" ? undefined : az.elegir(PALETA_CASA), interior: "yeso", colorInterior: az.elegir([0xf2eee6, 0xe8e0d0, 0xdde4e8]),
      techo: dos ? "dosAguas" : "plano", tejado: dos ? "teja" : "hormigon", colorTejado: az.elegir(PALETA_TEJA),
      esquinas: "maderaPintada", colorEsquinas: 0xf4f2ee, suelo: "madera",
      ventanas: az.prob(0.5) ? "ventana" : "ventanaDoble", puertas: [Pueblo.puerta(w, d, frente)],
      escalera: pisos > 1 ? Pueblo.escalera(w, d, frente) : undefined, interiorTipo: "casa", azotea: !dos,
    }, lote);
    // porche: escalón y farol junto a la puerta
    this.porche(u0, v0, w, d, frente);
  }

  private porche(u0: number, v0: number, w: number, d: number, frente: Lado) {
    const p = Pueblo.puerta(w, d, frente);
    const [dx, dz] = DIR[frente];
    let cx: number, cz: number;
    if (frente === "N" || frente === "S") { cx = this.X(u0 + p.k) + TILE / 2; cz = frente === "N" ? this.Z(v0) : this.Z(v0 + d); }
    else { cz = this.Z(v0 + p.k) + TILE / 2; cx = frente === "O" ? this.X(u0) : this.X(u0 + w); }
    const l = new Local(this.o, cx + dx * 0.15, this.y, cz + dz * 0.15, Math.atan2(dx, dz));
    l.caja("hormigon", 0, 0, 0.5, 2.4, 0.22, 1.0, { color: 0xb8b2a8 });
    l.caja("pintura", 1.3, 2.4, 0.2, 0.18, 0.28, 0.18, { solido: false, color: 0xfff0c8 });
  }

  tienda(u0: number, v0: number, w: number, d: number, frente: Lado, lote = -1, pisos = 2, tipo: Interior = "tienda") {
    const az = this.az;
    const muro = az.elegir<Estilo>(["ladrillo", "yeso", "hormigon", "ladrilloRojo"]);
    const largo = frente === "N" || frente === "S" ? w : d;
    const huecos = Array.from({ length: largo }, (_, k) => ({ lado: frente, k, forma: "escaparate" as FormaMuro }));
    this.ed(u0, v0, w, d, {
      pisos, muro, colorMuro: muro === "yeso" || muro === "hormigon" ? az.elegir(PALETA_BLOQUE) : undefined,
      interior: "yeso", techo: "plano", tejado: "hormigon", cornisa: "hormigon", colorCornisa: 0xe8e4dc,
      suelo: "baldosa", ventanas: "ventana", huecos, puertas: [{ lado: frente, k: Math.floor(largo / 2), forma: "puerta" }],
      escalera: pisos > 1 ? Pueblo.escalera(w, d, frente) : undefined, interiorTipo: tipo, interiorAlto: "casa", azotea: true,
    }, lote);
    // toldos sobre los escaparates
    const color = az.elegir(PALETA_TOLDO);
    for (let k = 0; k < largo; k++) {
      if (k === Math.floor(largo / 2)) continue;
      let cx: number, cz: number;
      const [dx, dz] = DIR[frente];
      if (frente === "N" || frente === "S") { cx = this.X(u0 + k) + TILE / 2; cz = frente === "N" ? this.Z(v0) : this.Z(v0 + d); }
      else { cz = this.Z(v0 + k) + TILE / 2; cx = frente === "O" ? this.X(u0) : this.X(u0 + w); }
      // rampa que baja hacia fuera: su lado alto pegado a la fachada
      this.o.add({ forma: "rampa", estilo: "tela", x: cx + dx * 0.9, y: this.y + 2.75, z: cz + dz * 0.9, sx: 4.4, sy: 0.06, sz: 1.5, alto: 0.6, yaw: Math.atan2(-dx, -dz), color, solido: false });
    }
  }

  bloque(u0: number, v0: number, w: number, d: number, frente: Lado, pisos = 3, lote = -1) {
    const az = this.az;
    const muro = az.elegir<Estilo>(["yeso", "ladrillo", "hormigon"]);
    this.ed(u0, v0, w, d, {
      pisos, muro, colorMuro: muro === "ladrillo" ? undefined : az.elegir(PALETA_BLOQUE), interior: "yeso",
      techo: "plano", tejado: "hormigon", cornisa: "hormigon", colorCornisa: 0xf0ece4, esquinas: "hormigon", colorEsquinas: 0xe8e4dc,
      suelo: "baldosa", ventanas: az.prob(0.5) ? "ventanaDoble" : "ventana", puertas: [Pueblo.puerta(w, d, frente)],
      escalera: Pueblo.escalera(w, d, frente), interiorTipo: "casa", azotea: true,
    }, lote);
  }

  nave(u0: number, v0: number, w: number, d: number, frente: Lado, muro: Estilo = "metal", color?: number, pisos = 2) {
    const largo = frente === "N" || frente === "S" ? w : d;
    const puertas = [{ lado: frente, k: Math.floor(largo / 2), forma: "porton" as FormaMuro }];
    if (largo >= 4) puertas.push({ lado: frente, k: 0, forma: "puerta" });
    this.ed(u0, v0, w, d, {
      pisos, muro, colorMuro: color, techo: "plano", tejado: "tejadoMetal", colorTejado: 0xb0b4b8, sinForjados: true,
      suelo: "hormigon", ventanas: "ventanaAlta", ventanasBajo: "lleno", puertas, interiorTipo: "nave", pretil: true,
      esquinas: "hormigon", colorEsquinas: 0x9a968e,
    });
  }

  adobe(u0: number, v0: number, w: number, d: number, frente: Lado, pisos = 1, tipo: Interior = "casa") {
    const az = this.az;
    this.ed(u0, v0, w, d, {
      pisos, muro: "adobe", colorMuro: az.elegir(PALETA_ADOBE), interior: "adobe", colorInterior: 0xf4ead8,
      techo: "plano", tejado: "adobe", colorTejado: 0xe0c8a8, suelo: "baldosa", colorSuelo: 0xd8b088,
      ventanas: "ventana", puertas: [Pueblo.puerta(w, d, frente, az.prob(0.3) ? "arco" : "puerta")],
      escalera: pisos > 1 ? Pueblo.escalera(w, d, frente) : undefined, interiorTipo: tipo, azotea: az.prob(0.4),
      cornisa: "madera", colorCornisa: 0x8a6a4a,
    });
  }

  /** Jardín: vallas o setos en los bordes del lote que no dan al edificio, y algún árbol. */
  jardin(r: Rect, lote: number, tipo: "valla" | "seto" = "valla") {
    const o = this.o, y = this.y;
    const vacias: [number, number][] = [];
    for (let u = r[0]; u < r[2]; u++)
      for (let v = r[1]; v < r[3]; v++) {
        if (this.libre(u, v)) vacias.push([u, v]);
        this.usado.add(this.k(u, v));
        this.lote.set(this.k(u, v), lote);
      }
    for (let u = r[0]; u < r[2]; u++)
      for (let v = r[1]; v < r[3]; v++)
        for (const l of ["N", "S", "E", "O"] as Lado[]) {
          const [dx, dz] = DIR[l];
          if (this.lote.get(this.k(u + dx, v + dz)) === lote) continue;
          const x0 = this.X(u) + (l === "E" ? TILE : 0), z0 = this.Z(v) + (l === "S" ? TILE : 0);
          const x1 = l === "N" || l === "S" ? x0 + TILE : x0, z1 = l === "E" || l === "O" ? z0 + TILE : z0;
          const ix = (l === "N" || l === "S") ? 0.25 : 0, iz = ix ? 0 : 0.25;
          if (tipo === "seto") M.seto(o, x0 + ix, z0 + iz, x1 - ix, z1 - iz, y, 1.2);
          else M.valla(o, x0, z0, x1, z1, y, "madera", 1.0);
        }
    if (!vacias.length) return;
    const cel = this.az.elegir(vacias);
    o.arbol(this.cx(cel[0]) + this.az.rango(-1, 1), this.cz(cel[1]) + this.az.rango(-1, 1), 1, this.az.rango(0.7, 0.95));
    if (vacias.length > 1 && this.az.prob(0.6)) {
      const m = vacias.find((c) => c !== cel)!;
      M.mesa(new Local(o, this.cx(m[0]), y, this.cz(m[1]), 0), 1.2, 0.8, 2, "madera");
      if (this.az.prob(0.5)) M.sombrilla(new Local(o, this.cx(m[0]), y, this.cz(m[1])), this.az.elegir(PALETA_TOLDO));
    }
  }

  nuevoLote() { return this.nLotes++; }

  /** Busca hueco para un rectángulo de w × d celdas, cerca de la posición preferida, lejos de las carreteras. */
  buscar(w: number, d: number, pu: number, pv: number, margenCarretera = 6): Rect | null {
    const cands: [number, number, number][] = [];
    for (let u = -this.n; u + w <= this.n; u++)
      for (let v = -this.n; v + d <= this.n; v++) cands.push([u, v, Math.hypot(u - pu, v - pv)]);
    cands.sort((a, b) => a[2] - b[2]);
    for (const [u, v] of cands) {
      const r: Rect = [u, v, u + w, v + d];
      if (!this.rectLibre(r)) continue;
      let ok = true;
      for (let uu = u; uu < u + w && ok; uu++) for (let vv = v; vv < v + d && ok; vv++)
        if (!this.firme(uu, vv) || this.distCarretera(uu, vv) < margenCarretera) ok = false;
      if (ok) return r;
    }
    return null;
  }
}

// ==================================================================== spots grandes

function villa(p: Pueblo) {
  const { o, az, y } = p;
  // plaza central con fuente, anillo de calles y cuatro salidas
  p.calle(-4, -4, 4, -2); p.calle(-4, 2, 4, 4); p.calle(-4, -2, -2, 2); p.calle(2, -2, 4, 2);
  p.calle(-1, -7, 1, -4); p.calle(-1, 4, 1, 7); p.calle(-7, -1, -4, 1); p.calle(4, -1, 7, 1);
  p.asfaltar();
  p.plaza([-2, -2, 2, 2]);
  M.fuente(new Local(o, p.X(0), y + 0.2, p.Z(0)), 6);
  for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    M.arbolMaceta(o, p.X(0) + a * 6.5, p.Z(0) + b * 6.5, y + 0.2, 1, 0.75);
    M.banco(new Local(o, p.X(0) + a * 4.2, y + 0.2, p.Z(0) + b * 6.5, Math.atan2(-a, 0)));
    M.farola(new Local(o, p.X(0) + a * 9.2, y + 0.2, p.Z(0) + b * 9.2, Math.atan2(-a, -b)));
  }
  M.paradaBus(new Local(o, p.X(-2) + 1.4, y + 0.2, p.Z(1) - 1, -Math.PI / 2));

  // cuatro manzanas en L: (lote del brazo horizontal, esquina, brazo vertical)
  type Q = { su: number; sv: number };
  const cuad: Q[] = [{ su: 1, sv: -1 }, { su: -1, sv: -1 }, { su: -1, sv: 1 }, { su: 1, sv: 1 }];
  cuad.forEach(({ su, sv }, q) => {
    // brazo horizontal: u ∈ [1,4) · v ∈ [4,7) (reflejado)
    const rx = (a: number, b: number): [number, number] => su > 0 ? [a, b] : [-b, -a];
    const ry = (a: number, b: number): [number, number] => sv > 0 ? [a, b] : [-b, -a];
    const [hu0] = rx(1, 4), [hv0] = ry(4, 7);
    const [cu0] = rx(4, 7);
    const [vv0] = ry(1, 4);
    const frenteH: Lado = sv > 0 ? "N" : "S";   // el brazo horizontal da al anillo
    const frenteV: Lado = su > 0 ? "O" : "E";
    const L1 = p.nuevoLote(), L2 = p.nuevoLote(), L3 = p.nuevoLote();
    if (q === 0) {
      // ayuntamiento con torre del reloj
      p.ed(hu0, hv0, 3, 3, {
        pisos: 2, muro: "ladrillo", techo: "plano", cornisa: "piedra", esquinas: "piedra", interior: "yeso", suelo: "baldosa",
        ventanas: "ventanaDoble", puertas: [{ lado: frenteH, k: 1, forma: "arco" }], escalera: Pueblo.escalera(3, 3, frenteH), interiorTipo: "oficina", azotea: false,
      }, L1);
      const tx = p.X(hu0 + 1) + TILE / 2, tz = sv > 0 ? p.Z(hv0 + 2) + 2.5 : p.Z(hv0) + 2.5;
      o.caja("ladrillo", tx, y + 8 + 4, tz, 4, 8, 4);
      o.caja("pintura", tx, y + 14, tz + (sv > 0 ? -2.05 : 2.05), 2, 2, 0.1, 0, { solido: false, color: 0xf8f4ea });
      o.add({ forma: "cono", estilo: "teja", x: tx, y: y + 16, z: tz, sx: 5.4, sy: 3, sz: 5.4, yaw: Math.PI / 4, color: 0x6a4a3a });
    } else if (q === 2) p.bloque(hu0, hv0, 3, 3, frenteH, 3, L1);
    else p.tienda(hu0, sv > 0 ? hv0 : hv0 + 1, 3, 2, frenteH, L1, 2, q === 1 ? "bar" : "tienda");
    if (q !== 0 && q !== 2) p.jardin([hu0, sv > 0 ? hv0 + 2 : hv0, hu0 + 3, sv > 0 ? hv0 + 3 : hv0 + 1], L1, "seto");
    // esquina: casa 2×2 con jardín
    const cu = su > 0 ? cu0 + 1 : cu0, cv = sv > 0 ? hv0 + 1 : hv0;
    p.casa(cu, cv, 2, 2, frenteV, L2, q === 3 ? 1 : 2);
    p.jardin([cu0, hv0, cu0 + 3, hv0 + 3], L2, "valla");
    // brazo vertical: casa 3×2 o tienda
    if (q === 1) p.tienda(su > 0 ? cu0 : cu0, vv0, 3, 2, frenteV, L3, 2);
    else p.casa(cu0, sv > 0 ? vv0 : vv0 + 1, 3, 2, frenteV, L3, 2);
    p.jardin([cu0, vv0, cu0 + 3, vv0 + 3], L3, q % 2 ? "seto" : "valla");
  });
  // árboles fuera del casco
  for (let k = 0; k < 10; k++) {
    const a = az.rango(0, Math.PI * 2), r = p.n * TILE + az.rango(3, 10);
    o.arbol(p.s.x + Math.cos(a) * r, p.s.z + Math.sin(a) * r, 1, az.rango(0.8, 1.1));
  }
}

function puerto(p: Pueblo) {
  const { o, az, y, n } = p;
  // borde del muelle por filas: primera celda de tierra desde el oeste
  const borde: Record<number, number> = {};
  for (let v = -n; v < n; v++) {
    let u = -n;
    while (u < n && !p.firme(u, v)) u++;
    borde[v] = u;
  }
  const bMin = Math.min(...Object.values(borde));
  const uOeste = Math.max(-n + 1, Math.min(borde[-1], borde[0]) + 1);
  p.calle(uOeste, -1, n, 1);
  p.calle(-1, 1, 1, n);
  p.asfaltar();
  // malecón: una franja de hormigón de una celda sobre el agua, a lo largo de toda la costa del spot
  for (let v = -n; v < n; v++) {
    const u = borde[v];
    if (u <= -n || u >= n) continue;
    o.bloque("hormigon", p.X(u - 1), y - 4, p.Z(v), p.X(u), y + 0.2, p.Z(v + 1), { indestructible: true, color: 0xa8a49c });
    o.bloque("hormigon", p.X(u - 1) - 0.1, y + 0.2, p.Z(v), p.X(u - 1) + 0.3, y + 0.5, p.Z(v + 1), { color: 0xd8c040 });
    p.marcar([u - 1, v, u, v + 1]);
    // bolardos
    if (v % 2 === 0) o.add({ forma: "cilindro", estilo: "metal", x: p.X(u - 1) + 0.7, y: y + 0.2, z: p.Z(v) + 2.5, sx: 0.4, sy: 0.6, sz: 0.4, yaw: 0, color: 0x2a2a2a });
  }
  // embarcaderos de madera con barcas, y un mercante amarrado
  for (const v of [-5, 4]) {
    const u = borde[v];
    if (u === undefined || u <= -n + 1) continue;
    const xq = p.X(u - 1);
    M.muelle(o, xq - 16, p.Z(v) + 1, xq, p.Z(v) + 4, y - 0.2);
    M.barca(new Local(o, xq - 9, 0.2, p.Z(v) + 6.4, -Math.PI / 2), az.elegir([0xe8e4dc, 0x2a5a9a, 0xc83a2e]));
    M.barca(new Local(o, xq - 12, 0.2, p.Z(v) - 1.4, -Math.PI / 2), az.elegir([0xe8e4dc, 0x3a8a4a]));
  }
  {
    const v = -1;
    let u = n;
    for (let vv = -4; vv < 4; vv++) u = Math.min(u, borde[vv] ?? n);
    const xb = p.X(u - 1) - 6;
    const b = new Local(o, xb, 0, p.Z(v) + 2.5, 0);
    b.caja("pintura", 0, -2.5, 0, 9, 5.5, 34, { color: 0x2a3a5a });
    b.caja("pintura", 0, 3.0, 0, 9.05, 0.6, 34.05, { solido: false, color: 0xb83a2a });
    b.caja("pintura", 0, 3.0, -13, 8, 6, 6, { color: 0xf0f0f0 });
    b.caja("cristal", 0, 7.2, -9.96, 7, 1.2, 0.05, { solido: false });
    for (let k = 0; k < 6; k++) for (let h = 0; h < 2; h++) M.contenedor(new Local(o, b.px(k % 2 ? 1.3 : -1.3, -4 + Math.floor(k / 2) * 6.5), 3, b.pz(0, -4 + Math.floor(k / 2) * 6.5), 0), az.elegir(PALETA_CONT), h);
  }
  // grúas sobre el malecón
  for (const v of [-7, 1]) {
    const u = borde[v];
    if (u === undefined || u <= -n || u >= n) continue;
    M.gruaPortuaria(new Local(o, p.X(u) - 0.5, y + 0.2, p.Z(v) + 2.5, -Math.PI / 2));
  }
  // naves al norte de la calle, mirando a ella
  // naves al norte de la calle, mirando a ella (de este a oeste, donde quepan sobre tierra firme)
  let colocadas = 0;
  for (let u0 = n - 4 - 3; u0 >= -n && colocadas < 3; u0--) {
    const r: Rect = [u0, -5, u0 + 4, -2];
    if (!p.rectLibre(r)) continue;
    let ok = true;
    for (let u = r[0]; u < r[2] && ok; u++) for (let v = r[1]; v < r[3] && ok; v++) if (!p.firme(u, v)) ok = false;
    if (!ok) continue;
    p.nave(u0, -5, 4, 3, "S", colocadas % 2 ? "oxido" : "metal", colocadas % 2 ? undefined : az.elegir([0xb8c4cc, 0x9ab0c0, 0xd0c8b8]));
    o.bloque("pintura", p.X(u0) + 1, y + 6.6, p.Z(-2) + 0.16, p.X(u0) + 4 * TILE - 1, y + 7.6, p.Z(-2) + 0.22, { solido: false, color: az.elegir([0x2a5a9a, 0xb83a2a, 0x3a7a4a]) });
    colocadas++;
    u0 -= 4;
  }
  // oficina portuaria
  if (p.rectLibre([5, -8, 8, -6])) p.tienda(5, -8, 3, 2, "S", -1, 3, "oficina");
  // lonja junto a la calle y patio de contenedores al sur
  if (p.rectLibre([2, 1, 5, 3])) p.tienda(2, 1, 3, 2, "N", -1, 1, "tienda");
  if (p.rectLibre([5, 1, 8, 3])) p.nave(5, 1, 3, 2, "N", "metal", 0xd0c8b8, 2);
  for (let v = 4; v < n; v += 2)
    for (let u = -n; u < n - 1; u += 2) {
      if (!p.libre(u, v) || !p.libre(u + 1, v) || !p.firme(u, v) || !p.firme(u + 1, v)) continue;
      if (az.prob(0.25)) continue;
      const alto = az.entero(0, 2);
      for (let h = 0; h <= alto; h++) M.contenedor(new Local(o, p.X(u) + 5, y + 0.04, p.cz(v), Math.PI / 2), az.elegir(PALETA_CONT), h);
      p.marcar([u, v, u + 2, v + 1]);
    }
  for (let k = 0; k < 3; k++) {
    const u = -n + 2 + k * 2, v = 3;
    if (p.libre(u, v) && p.firme(u, v)) M.coche(new Local(o, p.cx(u), y + 0.04, p.cz(v), Math.PI / 2), az.elegir(M.COLORES_COCHE), "furgoneta");
  }
  for (let k = 0; k < 8; k++) M.pale(new Local(o, p.X(2) + az.rango(0, 25), y + 0.04, p.Z(-1) - 2.8 - az.rango(0, 1), az.rango(0, 3)), "cajas", az);
  // explanada de hormigón en todo el recinto
  for (let v = -n; v < n; v++)
    for (let u = -n; u < n; u++)
      if (!p.esCalle(u, v) && p.firme(u, v)) o.bloque("hormigon", p.X(u), y - 0.2, p.Z(v), p.X(u + 1), y + 0.03, p.Z(v + 1), { indestructible: true, color: 0xa29e96 });
  void bMin;
}

function hacienda(p: Pueblo) {
  const { o, az, y, n } = p;
  const x0 = p.X(-n), x1 = p.X(n), z0 = p.Z(-n), z1 = p.Z(n);
  // muro perimetral de piedra con portalón al oeste
  M.valla(o, x0, z0, x1, z0, y, "piedra", 2.2);
  M.valla(o, x0, z1, x1, z1, y, "piedra", 2.2);
  M.valla(o, x1, z0, x1, z1, y, "piedra", 2.2);
  M.valla(o, x0, z0, x0, p.Z(-1), y, "piedra", 2.2);
  M.valla(o, x0, p.Z(1), x0, z1, y, "piedra", 2.2);
  for (const z of [p.Z(-1), p.Z(1)]) o.caja("piedra", x0, y + 1.6, z, 1.2, 3.2, 1.2);
  o.caja("madera", x0, y + 3.3, p.Z(0), 0.6, 0.6, 10.6, 0, { solido: false, color: 0x6a4a30 });
  // camino de grava hasta el patio
  o.bloque("acera", x0, y - 0.1, p.Z(-1) + 1, p.X(-3), y + 0.12, p.Z(1) - 1, { color: 0xd8c8a8 });
  for (let u = -n; u < -3; u++) { o.arbol(p.cx(u), p.Z(-1) - 1, 0, 0.75); o.arbol(p.cx(u), p.Z(1) + 1, 0, 0.75); }
  p.marcar([-n, -1, -3, 1]);
  // casa grande en U alrededor de un patio con fuente
  const cas = { muro: "yeso" as Estilo, colorMuro: 0xf4e8d4, techo: "dosAguas" as const, tejado: "teja" as Estilo, colorTejado: 0xb8583a,
    interior: "yeso" as Estilo, suelo: "baldosa" as Estilo, colorSuelo: 0xc88a5a, esquinas: "piedra" as Estilo, cornisa: "madera" as Estilo, colorCornisa: 0x6a4a30, ventanas: "ventanaDoble" as FormaMuro };
  p.ed(-3, -5, 6, 2, { ...cas, pisos: 2, puertas: [{ lado: "S", k: 2, forma: "arco" }, { lado: "S", k: 3, forma: "puerta" }], escalera: { u: 1, v: 0, sube: "E" }, interiorTipo: "casa" });
  p.ed(-3, -2, 2, 4, { ...cas, pisos: 2, puertas: [{ lado: "E", k: 1 }], escalera: { u: 0, v: 1, sube: "S" }, interiorTipo: "casa" });
  p.ed(1, -2, 2, 4, { ...cas, pisos: 1, puertas: [{ lado: "O", k: 1 }, { lado: "E", k: 2, forma: "porton" }], interiorTipo: "taller" });
  p.plaza([-1, -3, 1, 2], "baldosa", 0xd8a878);
  p.plaza([-3, -3, -1, -2], "baldosa", 0xd8a878);
  p.plaza([1, -3, 3, -2], "baldosa", 0xd8a878);
  M.fuente(new Local(o, p.X(0), y + 0.2, p.Z(0)), 4);
  for (const s of [-1, 1]) { M.maceta(new Local(o, p.X(0) + s * 3.6, y + 0.2, p.Z(-2) + 0.8)); M.maceta(new Local(o, p.X(0) + s * 3.6, y + 0.2, p.Z(1) + 1.5)); }
  // piscina elevada al sur
  const px0 = p.X(-1), pz0 = p.Z(2) + 1;
  o.bloque("piedra", px0 - 0.6, y - 0.1, pz0 - 0.6, px0 + 10.6, y + 0.6, pz0 + 5.6, { color: 0xe8e0d0 });
  o.bloque("agua", px0, y + 0.55, pz0, px0 + 10, y + 0.62, pz0 + 5, { solido: false, color: 0x6ac8e8 });
  for (let k = 0; k < 3; k++) M.sombrilla(new Local(o, px0 + 2 + k * 3.2, y, pz0 + 7.4), az.elegir(PALETA_TOLDO));
  p.marcar([-1, 2, 2, 4]);
  // viñedos: hileras de cepas con postes
  for (const r of [[3, -1, 6, 6], [-6, 2, -2, 6], [3, -6, 6, -2]] as Rect[]) {
    for (let z = p.Z(r[1]) + 1.2; z < p.Z(r[3]) - 0.5; z += 2.6) {
      o.bloque("seto", p.X(r[0]) + 0.8, y, z - 0.35, p.X(r[2]) - 0.8, y + 1.15, z + 0.35);
      for (let x = p.X(r[0]) + 0.8; x <= p.X(r[2]) - 0.8; x += 3.4) o.caja("madera", x, y + 0.75, z, 0.1, 1.5, 0.1, 0, { solido: false, color: 0x6a4a30 });
    }
    p.marcar(r);
  }
  // cuadra y carros
  M.paca(new Local(o, p.X(3) + 2, y, p.Z(-1) - 1.5, 0.3));
  M.coche(new Local(o, p.X(-3) - 3, y, p.Z(-1) + 1.5, Math.PI / 2), 0x3a2a1a, "pickup");
}

function fabrica(p: Pueblo) {
  const { o, az, y } = p;
  p.calle(-7, -1, 7, 1); p.calle(-1, -7, 1, -1);
  p.asfaltar(true);
  // patio de hormigón general
  for (const r of [[-7, -7, -1, -1], [1, -7, 7, -1], [-7, 1, 7, 7]] as Rect[])
    o.bloque("hormigon", p.X(r[0]), y - 0.1, p.Z(r[1]), p.X(r[2]), y + 0.04, p.Z(r[3]), { indestructible: true, color: 0x9a968e });
  // silos al noroeste
  for (const [a, b] of [[-5.5, -5.5], [-3, -5.5], [-5.5, -3], [-3, -3]]) M.silo(new Local(o, p.X(0) + a * TILE + 2.5, y, p.Z(0) + b * TILE + 2.5), 4.6, 16);
  o.bloque("metal", p.X(-6), y + 16.5, p.Z(-5) - 0.6, p.X(-2) + 1, y + 17.2, p.Z(-5) + 0.6, { solido: false, color: 0x6a6e74 });
  p.marcar([-7, -7, -1, -1]);
  // nave de fundición con chimeneas
  p.nave(1, -6, 6, 4, "S", "ladrilloRojo", undefined, 3);
  M.chimenea(new Local(o, p.X(2) + 2.5, y, p.Z(-7) + 2.5), 3.2, 34);
  M.chimenea(new Local(o, p.X(5) + 2.5, y, p.Z(-7) + 2.5), 2.6, 26);
  p.marcar([1, -7, 7, -6]);
  // torre de carga con cinta transportadora
  const t = new Local(o, p.X(-4), y, p.Z(4), 0);
  for (const sx of [-2, 2]) for (const sz of [-2, 2]) t.caja("oxido", sx, 0, sz, 0.5, 18, 0.5, { color: 0x9a5a3a });
  t.caja("metal", 0, 18, 0, 5, 4, 5, { color: 0x8a8e94 });
  t.viga("metal", [0, 18, 2.5], [0, 2, 16], 1.4, { color: 0x6a6e74 });
  t.caja("invisible", 0, 0, 0, 4.5, 18, 4.5);
  // vía con vagones tolva y montones de carbón
  M.via(new Local(o, p.X(-2) - 2.5, y + 0.04, p.Z(4)), 30);
  M.vagon(new Local(o, p.X(-2) - 2.5, y + 0.2, p.Z(2) + 2), 0x5a3a2a, "tolva");
  M.vagon(new Local(o, p.X(-2) - 2.5, y + 0.2, p.Z(4) + 3), 0x5a3a2a, "tolva");
  M.monton(new Local(o, p.X(-6) + 2, y, p.Z(6)), 9, 4.5, 0x2a2624);
  M.monton(new Local(o, p.X(1) + 3, y, p.Z(6)), 7, 3.2, 0x8a4a2a);
  p.marcar([-7, 1, 0, 7]);
  // oficinas, almacén y depósitos al sureste
  p.bloque(4, 1, 3, 3, "O", 3);
  p.nave(1, 4, 4, 3, "N", "metal", 0xc8ccd0, 2);
  M.deposito(new Local(o, p.X(5) + 4, y, p.Z(5) + 2.5, Math.PI / 2), 3.4, 8);
  M.deposito(new Local(o, p.X(6) + 3, y, p.Z(5) + 2.5, Math.PI / 2), 3.4, 8, 0xd8c8a0);
  for (let k = 0; k < 6; k++) M.barril(new Local(o, p.X(1) + 0.8 + k * 0.7, y, p.Z(1) + 0.8), az.elegir([0x2a5a9a, 0xb83a2a, 0xe0a020]));
  M.carretilla(new Local(o, p.X(2) + 3, y, p.Z(2) + 1, 0.4));
  M.gruaTorre(new Local(o, p.X(-1) - 2.5, y, p.Z(-7) + 2.5, Math.PI * 0.75), 28);
}

function oasis(p: Pueblo) {
  const { o, az, y, n } = p;
  p.calle(-n, -1, -3, 1); p.calle(3, -1, n, 1);
  p.asfaltar(false);
  // plaza alrededor del estanque (sin tapar el agua)
  for (let u = -3; u < 3; u++)
    for (let v = -3; v < 3; v++) {
      if (!p.firme(u, v)) { p.marcar([u, v, u + 1, v + 1]); continue; }
      p.plaza([u, v, u + 1, v + 1], "baldosa", 0xe0c8a0);
    }
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2, r = 11 + az.rango(-1, 2);
    const x = p.X(0) + Math.cos(a) * r, z = p.Z(0) + Math.sin(a) * r;
    if (!p.datos.terreno.hayAgua(x, z)) o.arbol(x, z, 2, az.rango(0.9, 1.2));
  }
  // puestos del mercado en la plaza
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2 + 0.3, x = p.X(0) + Math.cos(a) * 13.5, z = p.Z(0) + Math.sin(a) * 13.5;
    if (p.datos.terreno.hayAgua(x, z)) continue;
    const l = new Local(o, x, y + 0.2, z, a + Math.PI / 2);
    l.caja("madera", 0, 0, 0, 2.6, 0.9, 1.2);
    for (const sx of [-1.25, 1.25]) l.caja("madera", sx, 0, 0.55, 0.08, 2.3, 0.08, { solido: false });
    l.caja("tela", 0, 2.3, 0.2, 2.9, 0.06, 1.9, { solido: false, color: az.elegir(PALETA_TOLDO) });
    l.caja("pintura", 0, 0.9, 0, 2.2, 0.2, 0.9, { solido: false, color: az.elegir([0xe8a82a, 0xc83a2e, 0x3a8a4a]) });
  }
  // casas de adobe alrededor
  const casas: [number, number, number, number, Lado, number][] = [
    [-6, -7, 3, 2, "S", 2], [-2, -7, 2, 2, "S", 1], [1, -7, 3, 2, "S", 2], [5, -7, 2, 3, "O", 1],
    [-7, -4, 2, 2, "E", 1], [5, -4, 2, 2, "O", 1],
    [-7, 2, 2, 3, "E", 1], [-4, 4, 3, 3, "N", 2], [0, 4, 2, 3, "N", 1], [4, 4, 3, 3, "N", 3],
  ];
  for (const [u, v, w, d, f, pisos] of casas) {
    if (!p.rectLibre([u, v, u + w, v + d])) continue;
    p.adobe(u, v, w, d, f, pisos, pisos === 3 ? "motel" : f === "N" && w === 2 ? "tienda" : "casa");
  }
  // depósito de agua sobre patas
  const dt = new Local(o, p.X(-6), y, p.Z(6));
  for (const sx of [-1.6, 1.6]) for (const sz of [-1.6, 1.6]) dt.caja("madera", sx, 0, sz, 0.3, 10, 0.3, { color: 0x7a5a3a });
  dt.cil("tablas", 0, 10, 0, 5, 3.6, { color: 0xb08860 });
  dt.cono("metal", 0, 13.6, 0, 5.4, 1.4, { solido: false, color: 0x8a8e94 });
  dt.caja("invisible", 0, 0, 0, 3.6, 10, 3.6);
  p.marcar([-7, 5, -5, 7]);
  // embarcadero en el estanque
  const xs = p.X(0) - 2, zs = p.Z(0) + 4;
  if (p.datos.terreno.hayAgua(xs, zs - 3)) M.muelle(o, xs - 1.5, zs - 7, xs + 1.5, zs, y - 0.2);
  for (let k = 0; k < 6; k++) M.maceta(new Local(o, p.X(-3) + az.rango(0, 30), y + 0.2, p.Z(-3) + az.rango(0, 1)), true);
}

// ==================================================================== spots pequeños

function antena(p: Pueblo) {
  const { o, y, n } = p;
  M.antena(new Local(o, p.X(0), y, p.Z(0)), 34);
  p.marcar([-1, -1, 1, 1]);
  const r = p.buscar(2, 2, 1, 1, 0) ?? [1, 1, 3, 3];
  p.ed(r[0], r[1], 2, 2, { pisos: 1, muro: "hormigon", colorMuro: 0xd8d8d0, techo: "plano", interiorTipo: "oficina", ventanas: "ventana", puertas: [{ lado: "O", k: 0 }], azotea: true });
  const x0 = p.X(-n) + 1, x1 = p.X(n) - 1, z0 = p.Z(-n) + 1, z1 = p.Z(n) - 1;
  M.valla(o, x0, z0, x1, z0, y, "metal", 2);
  M.valla(o, x0, z1, x1, z1, y, "metal", 2);
  M.valla(o, x0, z0, x0, z1, y, "metal", 2);
  M.valla(o, x1, z0, x1, (z0 + z1) / 2 - 2, y, "metal", 2);
  M.valla(o, x1, (z0 + z1) / 2 + 2, x1, z1, y, "metal", 2);
  M.deposito(new Local(o, p.X(-2), y, p.Z(1) + 2), 1.6, 3.4, 0xe0e0d8);
  const pl = new Local(o, p.X(-2), y, p.Z(-2), 0.6);
  pl.cil("metal", 0, 0, 0, 0.3, 2.2, { color: 0x8a8e94 });
  pl.cilX("pintura", 0, 3, 0.3, 2.4, 0.2, { color: 0xf0f0f0 });
}

function casas(p: Pueblo) {
  const { o, az } = p;
  const lotes: [number, number, Lado][] = [[-3, -3, "S"], [0, -3, "S"], [-3, 1, "N"], [1, 1, "N"]];
  for (const [pu, pv, f] of lotes) {
    const r = p.buscar(3, 3, pu, pv);
    if (!r) continue;
    const L = p.nuevoLote();
    const fila = f === "S" ? r[1] : r[1] + 1;
    p.casa(r[0], fila, 3, 2, f, L, az.prob(0.6) ? 2 : 1);
    p.jardin(f === "S" ? [r[0], r[1] + 2, r[2], r[3]] : [r[0], r[1], r[2], r[1] + 1], L, "valla");
  }
  M.coche(new Local(o, p.X(0) + 1, p.y, p.Z(0), 0.4), az.elegir(M.COLORES_COCHE), "pickup");
  for (let k = 0; k < 4; k++) M.barril(new Local(o, p.X(-1) + az.rango(0, 4), p.y, p.Z(-1) + az.rango(0, 4)), 0x6a4a3a, "madera");
}

function granja(p: Pueblo) {
  const { o, az, y } = p;
  const r1 = p.buscar(4, 2, -2, -3);
  if (r1) p.ed(r1[0], r1[1], 4, 2, {
    pisos: 2, muro: "tablas", colorMuro: 0xb84a34, techo: "dosAguas", tejado: "tejadoMetal", colorTejado: 0x8a8e94, sinForjados: true,
    suelo: "tablas", ventanas: "ventanaAlta", ventanasBajo: "lleno", puertas: [{ lado: "S", k: 1, forma: "porton" }, { lado: "N", k: 2, forma: "porton" }], interiorTipo: "taller",
    esquinas: "maderaPintada", colorEsquinas: 0xf4f2ee,
  });
  const r2 = p.buscar(3, 2, 2, 2, 5) ?? p.buscar(2, 2, 2, 2, 5);
  if (r2) p.casa(r2[0], r2[1], r2[2] - r2[0], 2, "N", -1, 2);
  const r3 = p.buscar(1, 1, -3, 2, 3);
  if (r3) { M.molino(new Local(o, p.cx(r3[0]), y, p.cz(r3[1]), Math.PI / 2)); p.marcar(r3); }
  const r4 = p.buscar(1, 1, 3, -3, 3);
  if (r4) { M.silo(new Local(o, p.cx(r4[0]), y, p.cz(r4[1])), 3.6, 11, "metal", 0xc8ccd0); p.marcar(r4); }
  // huerto con surcos y pacas
  const r5 = p.buscar(3, 2, -2, 2, 4);
  if (r5) {
    o.bloque("surco", p.X(r5[0]) + 0.4, y - 0.1, p.Z(r5[1]) + 0.4, p.X(r5[2]) - 0.4, y + 0.12, p.Z(r5[3]) - 0.4, { indestructible: true });
    p.marcar(r5);
    M.valla(o, p.X(r5[0]), p.Z(r5[1]), p.X(r5[2]), p.Z(r5[1]), y);
    M.valla(o, p.X(r5[0]), p.Z(r5[3]), p.X(r5[2]), p.Z(r5[3]), y);
  }
  for (let k = 0; k < 5; k++) M.paca(new Local(o, p.X(0) + az.rango(-12, 12), y, p.Z(0) + az.rango(-12, 12), az.rango(0, 3)));
  M.coche(new Local(o, p.X(1), y, p.Z(-1), 1.2), 0x8a2a1a, "pickup");
}

function aserradero(p: Pueblo) {
  const { o, az, y } = p;
  const r = p.buscar(4, 2, 0, -2);
  if (r) p.ed(r[0], r[1], 4, 2, {
    pisos: 2, muro: "tablas", techo: "dosAguas", tejado: "tejadoMetal", colorTejado: 0x9a8a7a, sinForjados: true, diafano: true,
    esquinas: "tronco", suelo: "tablas", ventanas: "ventanaAncha", puertas: [], interiorTipo: "vacio",
  });
  if (r) {
    const l = new Local(o, p.X(r[0]) + 10, y, p.Z(r[1]) + 5, 0);
    l.caja("metal", 0, 0, 0, 1.6, 1.0, 8, { color: 0x6a6e74 });
    l.cilX("metal", 0, 1.0, 0, 1.4, 0.06, { color: 0xc0c4c8 });
    l.cilZ("tronco", 0, 1.3, -1.5, 0.7, 5);
  }
  const r2 = p.buscar(2, 2, 2, 2);
  if (r2) p.ed(r2[0], r2[1], 2, 2, { pisos: 1, muro: "madera", techo: "dosAguas", tejado: "tejadoMetal", ventanas: "ventana", puertas: [{ lado: "N", k: 0 }], interiorTipo: "oficina" });
  for (let k = 0; k < 6; k++) {
    const rr = p.buscar(1, 2, az.entero(-3, 3), az.entero(-3, 3), 4);
    if (!rr) continue;
    M.pilaTroncos(new Local(o, p.cx(rr[0]), y, p.Z(rr[1]) + TILE), 7.5, az.entero(2, 4));
    p.marcar(rr);
  }
  for (let k = 0; k < 6; k++) M.pale(new Local(o, p.X(-2) + az.rango(0, 12), y, p.Z(2) + az.rango(0, 8), az.rango(0, 3)), "cajas", az);
  M.coche(new Local(o, p.X(-3), y, p.Z(1), 0.3), 0x2f5f9e, "pickup");
}

function gasolinera(p: Pueblo) {
  const { o, az, y } = p;
  // explanada de hormigón en todo el spot
  o.bloque("hormigon", p.X(-p.n), y - 0.1, p.Z(-p.n), p.X(p.n), y + 0.03, p.Z(p.n), { indestructible: true, color: 0x8e8a84 });
  const can = p.buscar(3, 2, 0, 0, 5);
  if (can) {
    p.marcar(can);
    const x0 = p.X(can[0]), z0 = p.Z(can[1]), x1 = p.X(can[2]), z1 = p.Z(can[3]);
    for (const [x, z] of [[x0 + 1.5, z0 + 1.5], [x1 - 1.5, z0 + 1.5], [x0 + 1.5, z1 - 1.5], [x1 - 1.5, z1 - 1.5]]) o.caja("pintura", x, y + 2.6, z, 0.5, 5.2, 0.5, 0, { color: 0xe8e8e8 });
    o.bloque("pintura", x0, y + 5.2, z0, x1, y + 6.0, z1, { color: 0xf4f4f4 });
    o.bloque("pintura", x0 - 0.05, y + 5.3, z0 - 0.05, x1 + 0.05, y + 5.7, z1 + 0.05, { solido: false, color: 0xc8302a });
    for (let k = 0; k < 3; k++) {
      const l = new Local(o, x0 + 3 + k * 4.5, y, (z0 + z1) / 2);
      l.caja("hormigon", 0, 0, 0, 1.2, 0.2, 3.2, { color: 0xd8d4cc });
      l.caja("pintura", 0, 0.2, 0, 0.8, 1.6, 0.5, { color: 0xc8302a });
      l.caja("pintura", 0, 1.2, 0.26, 0.5, 0.3, 0.02, { solido: false, color: 0x1a1a1a });
    }
  }
  const t = p.buscar(3, 2, 0, -3, 5) ?? p.buscar(2, 2, 0, -3, 5);
  if (t) p.tienda(t[0], t[1], t[2] - t[0], 2, t[1] < 0 ? "S" : "N", -1, 1, "tienda");
  const ll = p.buscar(1, 1, 3, 3, 3);
  if (ll) {
    const l = new Local(o, p.cx(ll[0]), y, p.cz(ll[1]));
    l.caja("metal", 0, 0, 0, 0.4, 9, 0.4, { color: 0x6a6e74 });
    l.caja("pintura", 0, 7, 0, 3.4, 2.4, 0.3, { color: 0xc8302a });
    l.caja("pintura", 0, 7.4, 0.16, 2.8, 0.7, 0.02, { solido: false, color: 0xf4f4f4 });
  }
  for (let k = 0; k < 2; k++) M.coche(new Local(o, p.X(-2) + k * 6, y, p.Z(2) + 1.5, Math.PI / 2), az.elegir(M.COLORES_COCHE));
  M.contenedorBasura(new Local(o, p.X(-3) + 1.5, y, p.Z(-3) + 1));
}

function motel(p: Pueblo) {
  const { o, az, y } = p;
  // tres alas de habitaciones alrededor de una piscina; cada celda es una habitación con su puerta
  const ala = (u0: number, v0: number, w: number, d: number, f: Lado) => {
    if (!p.rectLibre([u0, v0, u0 + w, v0 + d])) return;
    const largo = f === "N" || f === "S" ? w : d;
    const puertas = Array.from({ length: largo }, (_, k) => ({ lado: f, k, forma: "puertaVentana" as FormaMuro }));
    const tabiques = Array.from({ length: largo - 1 }, (_, k) => f === "N" || f === "S"
      ? { u: k + 1, v: 0, eje: "z" as const, forma: "lleno" as FormaMuro } : { u: 0, v: k + 1, eje: "x" as const, forma: "lleno" as FormaMuro });
    p.ed(u0, v0, w, d, { pisos: 1, muro: "yeso", colorMuro: 0xf0d8b8, techo: "plano", tejado: "hormigon", interior: "yeso", suelo: "baldosa", colorSuelo: 0xc8b8a0,
      ventanas: "lleno", puertas, tabiques, interiorTipo: "motel", cornisa: "pintura", colorCornisa: 0x2a8a9a });
  };
  ala(-4, -4, 6, 1, "S");
  ala(-4, -3, 1, 5, "E");
  ala(1, -3, 1, 5, "O");
  // piscina
  const x0 = p.X(-2) + 0.5, z0 = p.Z(-2) + 1;
  o.bloque("baldosa", p.X(-3), y - 0.1, p.Z(-3), p.X(1), y + 0.15, p.Z(2), { indestructible: true, color: 0xe8dcc8 });
  o.bloque("piedra", x0, y + 0.15, z0, x0 + 10, y + 0.5, z0 + 7, { color: 0xf0ece4 });
  o.bloque("agua", x0 + 0.4, y + 0.45, z0 + 0.4, x0 + 9.6, y + 0.52, z0 + 6.6, { solido: false, color: 0x4ac0e8 });
  p.marcar([-3, -3, 1, 2]);
  for (let k = 0; k < 3; k++) M.sombrilla(new Local(o, p.X(-3) + 2 + k * 5, y + 0.15, p.Z(2) - 0.8), az.elegir(PALETA_TOLDO));
  // cartel y coches
  const c = new Local(o, p.X(3) + 2, y, p.Z(-4) + 2);
  c.caja("metal", 0, 0, 0, 0.3, 7, 0.3, { color: 0x3a3d42 });
  c.caja("pintura", 0, 5, 0, 0.3, 2.2, 4.2, { color: 0x2a8a9a });
  c.caja("pintura", 0.17, 5.5, 0, 0.02, 1.2, 3.4, { solido: false, color: 0xf8e8c8 });
  for (let k = 0; k < 3; k++) M.coche(new Local(o, p.X(-3) + 2.5 + k * 5, y, p.Z(3) + 2, 0), az.elegir(M.COLORES_COCHE), k === 1 ? "pickup" : "turismo");
}

function mina(p: Pueblo) {
  const { o, az, y } = p;
  M.castillete(new Local(o, p.X(0), y, p.Z(0), az.rango(0, 3)));
  p.marcar([-1, -1, 1, 1]);
  o.bloque("madera", p.X(0) - 2, y, p.Z(0) - 2, p.X(0) + 2, y + 0.3, p.Z(0) + 2, { color: 0x5a4030 });
  const r = p.buscar(2, 2, -2, 2, 3);
  if (r) p.ed(r[0], r[1], 2, 2, { pisos: 1, muro: "tablas", techo: "dosAguas", tejado: "tejadoMetal", colorTejado: 0x9a5a3a, ventanas: "ventana", puertas: [{ lado: "N", k: 1 }], interiorTipo: "taller" });
  const r2 = p.buscar(2, 1, 2, -2, 3);
  if (r2) p.ed(r2[0], r2[1], 2, 1, { pisos: 1, muro: "oxido", techo: "plano", tejado: "tejadoMetal", ventanas: "ventanaAlta", puertas: [{ lado: "S", k: 0 }], interiorTipo: "taller", pretil: false });
  M.via(new Local(o, p.X(0) + 4, y, p.Z(0), 0), 26);
  M.vagoneta(new Local(o, p.X(0) + 4, y + 0.2, p.Z(0) + 4));
  M.vagoneta(new Local(o, p.X(0) + 4, y + 0.2, p.Z(0) - 6), false);
  for (let k = 0; k < 4; k++) M.monton(new Local(o, p.X(0) + az.rango(-12, -4), y, p.Z(0) + az.rango(-12, 12)), az.rango(4, 7), az.rango(1.8, 3.2), az.elegir([0x8a4a2a, 0x9a6a4a, 0x6a5a4a]));
  for (let k = 0; k < 4; k++) M.cajon(new Local(o, p.X(0) + az.rango(-6, 6), y, p.Z(0) + az.rango(6, 12), az.rango(0, 3)), 1.0, 0xa87a4a);
}

// ==================================================================== entrada

const MONTADORES: Record<string, (p: Pueblo) => void> = {
  villa, puerto, hacienda, fabrica, oasis, antena, casas, granja, aserradero, gasolinera, motel, mina,
};

/** Puentes donde una carretera cruza agua: tablero recto de orilla a orilla, con pretiles y pilares. */
function puentes(o: Obra, datos: DatosMapa) {
  const t = datos.terreno;
  for (const c of datos.json.carreteras) {
    // muestreo cada metro a lo largo de la carretera
    const pts: number[][] = [];
    for (let k = 0; k < c.puntos.length - 1; k++) {
      const [ax, az] = c.puntos[k], [bx, bz] = c.puntos[k + 1];
      const L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(L));
      for (let i = 0; i < n; i++) pts.push([ax + (bx - ax) * i / n, az + (bz - az) * i / n]);
    }
    let i = 0;
    while (i < pts.length) {
      if (!t.hayAgua(pts[i][0], pts[i][1], 0.05)) { i++; continue; }
      let j = i;
      while (j + 1 < pts.length && t.hayAgua(pts[j + 1][0], pts[j + 1][1], 0.05)) j++;
      const a = pts[Math.max(0, i - 5)], b = pts[Math.min(pts.length - 1, j + 5)];
      const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz);
      const yaw = Math.atan2(dx, dz);
      const y = Math.max(t.altura(a[0], a[1]), t.altura(b[0], b[1]), t.nivelAgua(pts[i][0], pts[i][1]) + 0.8) + 0.1;
      const l = new Local(o, (a[0] + b[0]) / 2, y, (a[1] + b[1]) / 2, yaw);
      l.caja("hormigon", 0, -0.6, 0, 8.4, 0.6, L + 2, { indestructible: true, color: 0xb0aca4 });
      l.caja("asfalto", 0, 0, 0, 7, 0.06, L + 2, { solido: false });
      for (const sx of [-4.0, 4.0]) l.caja("hormigon", sx, 0, 0, 0.4, 0.9, L + 2, { color: 0xc8c4bc });
      const n = Math.max(1, Math.floor(L / 9));
      for (let k = 1; k <= n; k++) {
        const z = -L / 2 + (k * L) / (n + 1);
        const fondo = t.altura(l.px(0, z), l.pz(0, z));
        if (fondo < y - 1.5) l.caja("hormigon", 0, fondo - y - 0.5, z, 5, y - fondo - 0.1, 1.2, { color: 0xa8a49c });
      }
      i = j + 6;
    }
  }
}

export function montarSpots(datos: DatosMapa): { piezas: Pieza[]; luces: number[][] } {
  const o = new Obra();
  puentes(o, datos);
  datos.json.spots.forEach((s, k) => {
    const f = MONTADORES[s.tipo];
    if (!f) return;
    f(new Pueblo(o, s, new Azar(1000 + k * 7919), datos));
  });
  datos.json.arboles.push(...o.arboles);
  void PISO; void MURO;
  return { piezas: o.piezas, luces: o.luces };
}
