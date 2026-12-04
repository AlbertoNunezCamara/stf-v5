// Edificios sobre la rejilla de construcción: cada muro ocupa un borde de celda, cada suelo una celda
// y cada escalera una celda que sube un piso. Se recorren por dentro y llevan muebles.

import { Azar } from "../core/mates";
import { Estilo } from "./piezas";
import { Obra, TILE, PISO, GROSOR, MURO, CRISTAL, Lado, DIR, OPUESTO } from "./rejilla";
import * as M from "./mobiliario";
import { Local } from "./mobiliario";

export type FormaMuro = keyof typeof MURO;
export type Interior = "casa" | "tienda" | "nave" | "oficina" | "bar" | "taller" | "vacio" | "motel";

export interface Hueco {
  lado: Lado;
  /** Índice de la celda a lo largo de ese lado (0 = la de menor coordenada). */
  k: number;
  piso?: number;
  forma?: FormaMuro;
}

export interface Plano {
  /** Celda de la esquina noroeste (índices globales) y tamaño en celdas. */
  i0: number; j0: number; w: number; d: number;
  /** Altura del suelo de la planta baja. */
  y: number;
  pisos: number;
  muro: Estilo; colorMuro?: number;
  /** Acabado interior de los muros exteriores. */
  interior?: Estilo; colorInterior?: number;
  suelo?: Estilo; colorSuelo?: number;
  esquinas?: Estilo; colorEsquinas?: number;
  /** Moldura entre plantas. */
  cornisa?: Estilo; colorCornisa?: number;
  techo: "dosAguas" | "plano";
  tejado?: Estilo; colorTejado?: number;
  /** Forma de muro para las fachadas que no son puerta. */
  ventanas?: FormaMuro;
  /** Ventanas solo en celdas alternas. */
  alternas?: boolean;
  /** Ventanas de la planta baja (por defecto, las mismas). */
  ventanasBajo?: FormaMuro;
  puertas: Hueco[];
  /** Celdas donde se fuerza otra forma de muro (huecos de fachada especiales). */
  huecos?: Hueco[];
  escalera?: { u: number; v: number; sube: Lado };
  /** Tabiques interiores: borde de celda en coordenadas relativas (eje x: de (u,v) a (u+1,v)). */
  tabiques?: { u: number; v: number; eje: "x" | "z"; forma?: FormaMuro; piso?: number }[];
  interiorTipo?: Interior;
  /** Muebles de las plantas altas (si son distintos). */
  interiorAlto?: Interior;
  /** Pretil de la azotea. */
  pretil?: boolean;
  /** Elementos sobre la azotea (máquinas, depósitos). */
  azotea?: boolean;
  semilla?: number;
  /** Sin muros en la planta baja (soportales, marquesinas). */
  diafano?: boolean;
  /** Un solo espacio de doble o triple altura (naves): sin forjados intermedios ni escalera. */
  sinForjados?: boolean;
}

/** Construye el edificio y devuelve la altura de su punto más alto. */
export function edificio(o: Obra, p: Plano): number {
  const az = new Azar(p.semilla ?? ((p.i0 * 7349 + p.j0 * 1931) >>> 0));
  const x0 = p.i0 * TILE, z0 = p.j0 * TILE, x1 = x0 + p.w * TILE, z1 = z0 + p.d * TILE;
  const yTop = p.y + p.pisos * PISO;
  const suelo = p.suelo ?? "madera";
  const esc = p.escalera;
  const escCelda = (u: number, v: number) => !!esc && esc.u === u && esc.v === v;
  const dentro = (u: number, v: number) => u >= 0 && u < p.w && v >= 0 && v < p.d;

  // ---------------------------------------------------------------- suelos
  o.bloque(suelo, x0, p.y - 0.3, z0, x1, p.y + 0.02, z1, { color: p.colorSuelo, indestructible: true });
  for (let k = 1; k <= p.pisos; k++) {
    const y = p.y + k * PISO;
    const ultimo = k === p.pisos;
    if (!ultimo && p.sinForjados) continue;
    const estilo: Estilo = ultimo ? (p.techo === "plano" ? (p.tejado ?? "hormigon") : "yeso") : suelo;
    const color = ultimo ? (p.techo === "plano" ? p.colorTejado : 0xe8e4dc) : p.colorSuelo;
    for (let v = 0; v < p.d; v++) {      // filas de celdas fusionadas, saltando el hueco de la escalera
      let u0 = -1;
      for (let u = 0; u <= p.w; u++) {
        const hay = u < p.w && !(escCelda(u, v) && !ultimo);
        if (hay && u0 < 0) u0 = u;
        if (!hay && u0 >= 0) { o.sueloRect(p.i0 + u0, p.j0 + v, p.i0 + u, p.j0 + v + 1, y, estilo, { color }); u0 = -1; }
      }
    }
  }

  // ---------------------------------------------------------------- fachadas
  const vestido: "yeso" | "piedra" | undefined = p.muro === "yeso" ? "yeso" : p.muro === "ladrillo" || p.muro === "piedra" ? "piedra" : undefined;
  const forma = (lado: Lado, k: number, piso: number): FormaMuro => {
    for (const h of p.puertas) if (h.lado === lado && h.k === k && (h.piso ?? 0) === piso) return h.forma ?? "puerta";
    for (const h of p.huecos ?? []) if (h.lado === lado && h.k === k && (h.piso ?? 0) === piso) return h.forma ?? "ventana";
    if (p.alternas && k % 2 === 1) return "lleno";
    return piso === 0 ? (p.ventanasBajo ?? p.ventanas ?? "ventana") : (p.ventanas ?? "ventana");
  };
  for (let piso = 0; piso < p.pisos; piso++) {
    if (piso === 0 && p.diafano) continue;
    const y = p.y + piso * PISO;
    const op = (f: FormaMuro, signo: number) => ({
      mascara: MURO[f], cristal: (CRISTAL as Record<string, number>)[f] ?? 0,
      interior: p.interior, signo, color: p.colorMuro, colorInterior: p.colorInterior,
      vestido,
    });
    for (let u = 0; u < p.w; u++) {
      o.muro(x0 + u * TILE, z0, "x", y, p.muro, op(forma("N", u, piso), 1));
      o.muro(x0 + u * TILE, z1, "x", y, p.muro, op(forma("S", u, piso), -1));
    }
    for (let v = 0; v < p.d; v++) {
      o.muro(x0, z0 + v * TILE, "z", y, p.muro, op(forma("O", v, piso), 1));
      o.muro(x1, z0 + v * TILE, "z", y, p.muro, op(forma("E", v, piso), -1));
    }
  }
  // cornisas entre plantas y remate
  if (p.cornisa) {
    const g = GROSOR / 2 + 0.14, c = { color: p.colorCornisa, solido: false };
    for (let piso = 1; piso <= p.pisos; piso++) {
      const y = p.y + piso * PISO;
      o.bloque(p.cornisa, x0 - g, y - 0.14, z0 - g, x1 + g, y + 0.1, z0 + g, c);
      o.bloque(p.cornisa, x0 - g, y - 0.14, z1 - g, x1 + g, y + 0.1, z1 + g, c);
      o.bloque(p.cornisa, x0 - g, y - 0.14, z0 + g, x0 + g, y + 0.1, z1 - g, c);
      o.bloque(p.cornisa, x1 - g, y - 0.14, z0 + g, x1 + g, y + 0.1, z1 - g, c);
    }
  }
  const pretil = p.techo === "plano" && p.pretil !== false;
  const altoPilar = p.pisos * PISO + (pretil ? PISO / 3 : 0);
  // en fachadas vestidas, las esquinas son pilares de madera oscura (yeso) o de piedra, algo más gruesos que el modelo
  const estP: Estilo = vestido === "yeso" ? "madera" : vestido === "piedra" ? "piedra" : p.esquinas ?? p.muro;
  const colP = vestido === "yeso" ? 0x5e4028 : vestido ? 0xb8ad9c : p.esquinas ? p.colorEsquinas : p.colorMuro;
  const anchoP = vestido ? 0.62 : undefined;
  for (const [x, z] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) o.pilar(x, z, p.y, altoPilar, estP, colP, anchoP);
  if (p.diafano) {
    for (let u = 1; u < p.w; u++) { o.pilar(x0 + u * TILE, z0, p.y, PISO, estP, colP, anchoP); o.pilar(x0 + u * TILE, z1, p.y, PISO, estP, colP, anchoP); }
    for (let v = 1; v < p.d; v++) { o.pilar(x0, z0 + v * TILE, p.y, PISO, estP, colP, anchoP); o.pilar(x1, z0 + v * TILE, p.y, PISO, estP, colP, anchoP); }
  }

  // ---------------------------------------------------------------- tabiques
  for (const t of p.tabiques ?? [])
    for (let piso = 0; piso < p.pisos; piso++) {
      if (t.piso !== undefined && t.piso !== piso) continue;
      o.muro(x0 + t.u * TILE, z0 + t.v * TILE, t.eje, p.y + piso * PISO, p.interior ?? "yeso", { mascara: MURO[t.forma ?? "puerta"], color: p.colorInterior });
    }

  // ---------------------------------------------------------------- escaleras
  if (esc && p.pisos > 1 && !p.sinForjados) {
    const ci = p.i0 + esc.u, cj = p.j0 + esc.v;
    for (let k = 0; k < p.pisos - 1; k++) o.escalera(ci, cj, p.y + k * PISO, esc.sube);
    const [dx] = DIR[esc.sube];
    for (let k = 1; k < p.pisos; k++) {      // barandillas alrededor del hueco
      const y = p.y + k * PISO;
      const bordes: Lado[] = dx !== 0 ? ["N", "S"] : ["E", "O"];
      if (k === p.pisos - 1) bordes.push(OPUESTO[esc.sube]);
      for (const l of bordes) {
        const [ex, ez] = DIR[l];
        if (!dentro(esc.u + ex, esc.v + ez)) continue;      // ese borde ya es fachada
        const bx = ci * TILE + (l === "E" ? TILE : 0), bz = cj * TILE + (l === "S" ? TILE : 0);
        o.barandilla(bx, bz, l === "N" || l === "S" ? "x" : "z", y);
      }
    }
  }

  // ---------------------------------------------------------------- tejado
  let altura = yTop;
  if (p.techo === "dosAguas" && Math.min(p.w, p.d) === 2 && vestido && (p.tejado ?? "teja") === "teja") {
    o.agrupar(() => tejadoKit(o, p, x0, z0, x1, z1, yTop, az));
    altura = yTop + PISO;
  } else if (p.techo === "dosAguas" && Math.min(p.w, p.d) === 2) {
    const tej = p.tejado ?? "teja", col = p.colorTejado;
    if (p.w >= p.d) {
      for (let u = 0; u < p.w; u++) { o.tejado(p.i0 + u, p.j0, yTop, "S", tej, col); o.tejado(p.i0 + u, p.j0 + 1, yTop, "N", tej, col); }
      o.pinon(x0, z0 + TILE, yTop, "z", 2 * TILE, p.muro, p.colorMuro);
      o.pinon(x1, z0 + TILE, yTop, "z", 2 * TILE, p.muro, p.colorMuro);
      o.caja(tej, (x0 + x1) / 2, yTop + PISO + 0.05, z0 + TILE, x1 - x0 + 0.1, 0.2, 0.45, 0, { color: col, solido: false });
    } else {
      for (let v = 0; v < p.d; v++) { o.tejado(p.i0, p.j0 + v, yTop, "E", tej, col); o.tejado(p.i0 + 1, p.j0 + v, yTop, "O", tej, col); }
      o.pinon(x0 + TILE, z0, yTop, "x", 2 * TILE, p.muro, p.colorMuro);
      o.pinon(x0 + TILE, z1, yTop, "x", 2 * TILE, p.muro, p.colorMuro);
      o.caja(tej, x0 + TILE, yTop + PISO + 0.05, (z0 + z1) / 2, 0.45, 0.2, z1 - z0 + 0.1, 0, { color: col, solido: false });
    }
    altura = yTop + PISO;
    if (az.prob(0.6)) {
      const largo = p.w >= p.d;
      const cx = largo ? x0 + TILE * (0.5 + az.entero(0, p.w - 1)) : x0 + TILE * 0.5 + 1.2;
      const cz = largo ? z0 + TILE * 0.5 + 1.2 : z0 + TILE * (0.5 + az.entero(0, p.d - 1));
      o.caja("ladrillo", cx, yTop + 3.4, cz, 0.8, 3.0, 0.8, 0, { solido: false });
    }
  } else {
    if (pretil) {
      for (let u = 0; u < p.w; u++) {
        o.muro(x0 + u * TILE, z0, "x", yTop, p.muro, { mascara: MURO.medio, color: p.colorMuro });
        o.muro(x0 + u * TILE, z1, "x", yTop, p.muro, { mascara: MURO.medio, color: p.colorMuro });
      }
      for (let v = 0; v < p.d; v++) {
        o.muro(x0, z0 + v * TILE, "z", yTop, p.muro, { mascara: MURO.medio, color: p.colorMuro });
        o.muro(x1, z0 + v * TILE, "z", yTop, p.muro, { mascara: MURO.medio, color: p.colorMuro });
      }
    }
    if (p.azotea) azotea(o, p, az, yTop);
  }

  // ---------------------------------------------------------------- muebles
  for (let piso = 0; piso < (p.sinForjados ? 1 : p.pisos); piso++) {
    const libre = Array.from({ length: p.w }, (_, u) => Array.from({ length: p.d }, (_, v) => !escCelda(u, v)));
    for (const h of p.puertas) if ((h.piso ?? 0) === piso) {     // delante de las puertas no se pone nada
      const [u, v] = celdaDeLado(p, h.lado, h.k);
      if (dentro(u, v)) libre[u][v] = false;
    }
    if (esc) {   // ni en la llegada ni en la salida de la escalera
      const [dx, dz] = DIR[esc.sube];
      if (piso > 0 && dentro(esc.u + dx, esc.v + dz)) libre[esc.u + dx][esc.v + dz] = false;
      if (piso < p.pisos - 1 && dentro(esc.u - dx, esc.v - dz)) libre[esc.u - dx][esc.v - dz] = false;
    }
    const tipo = piso > 0 && p.interiorAlto ? p.interiorAlto : (p.interiorTipo ?? "casa");
    amueblar(o, p, piso, tipo, libre, az);
    if (tipo !== "vacio") o.luz((x0 + x1) / 2, p.y + piso * PISO + 3.4, (z0 + z1) / 2);
  }
  return altura;
}

/** Largos (en m) de los tejados de teja del kit, de 10 m de luz, ordenados. */
const TEJADOS_KIT: [string, number][] = [["8x8", 10.33], ["8x10", 11.86], ["8x12", 14.14], ["8x14", 15.71]];

/**
 * Tejado a dos aguas con piezas del kit medieval: la colisión son las rampas de siempre (invisibles)
 * y encima va el tejado de teja curva, los piñones de entramado y, a veces, una chimenea.
 */
function tejadoKit(o: Obra, p: Plano, x0: number, z0: number, x1: number, z1: number, yTop: number, az: Azar) {
  const largoX = p.w >= p.d;           // la cumbrera va a lo largo del lado largo
  if (largoX) for (let u = 0; u < p.w; u++) { o.tejado(p.i0 + u, p.j0, yTop, "S", "invisible"); o.tejado(p.i0 + u, p.j0 + 1, yTop, "N", "invisible"); }
  else for (let v = 0; v < p.d; v++) { o.tejado(p.i0, p.j0 + v, yTop, "E", "invisible"); o.tejado(p.i0 + 1, p.j0 + v, yTop, "O", "invisible"); }
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const largo = (largoX ? x1 - x0 : z1 - z0) + 0.9;
  // el modelo más largo que no se pase, estirado hasta el largo exacto (o varios seguidos si no llega)
  let [nombre, lm] = TEJADOS_KIT[0];
  for (const t of TEJADOS_KIT) if (t[1] <= largo) [nombre, lm] = t;
  const n = Math.max(1, Math.round(largo / lm));
  const tramo = largo / n;
  for (let k = 0; k < n; k++) {
    const d = -largo / 2 + (k + 0.5) * tramo;
    o.modelo("Roof_RoundTiles_" + nombre, largoX ? cx + d : cx, yTop, largoX ? cz : cz + d, largoX ? Math.PI / 2 : 0, 11.4 / 9.96, PISO / 5.6, tramo / lm);
  }
  // piñones (colisión aproximada + modelo de entramado mirando hacia fuera)
  const sx = 10 / 8.5, sy = PISO / 5.31;
  if (largoX) {
    o.pinon(x0, cz, yTop, "z", 2 * TILE, p.muro, undefined, false);
    o.pinon(x1, cz, yTop, "z", 2 * TILE, p.muro, undefined, false);
    o.modelo("Roof_Front_Brick8", x0 - 0.12, yTop, cz, -Math.PI / 2, sx, sy, 1);
    o.modelo("Roof_Front_Brick8", x1 + 0.12, yTop, cz, Math.PI / 2, sx, sy, 1);
  } else {
    o.pinon(cx, z0, yTop, "x", 2 * TILE, p.muro, undefined, false);
    o.pinon(cx, z1, yTop, "x", 2 * TILE, p.muro, undefined, false);
    o.modelo("Roof_Front_Brick8", cx, yTop, z0 - 0.12, Math.PI, sx, sy, 1);
    o.modelo("Roof_Front_Brick8", cx, yTop, z1 + 0.12, 0, sx, sy, 1);
  }
  if (az.prob(0.6)) {
    const px = largoX ? x0 + TILE * (0.5 + az.entero(0, p.w - 1)) : x0 + TILE * 0.5 + 1.2;
    const pz = largoX ? z0 + TILE * 0.5 + 1.2 : z0 + TILE * (0.5 + az.entero(0, p.d - 1));
    o.modelo(az.prob(0.5) ? "Prop_Chimney" : "Prop_Chimney2", px, yTop + 1.6, pz, 0, 0.9, 1, 0.9);
  }
}

function celdaDeLado(p: Plano, lado: Lado, k: number): [number, number] {
  switch (lado) {
    case "N": return [k, 0];
    case "S": return [k, p.d - 1];
    case "O": return [0, k];
    default: return [p.w - 1, k];
  }
}

/** Muebles de una planta: cada celda libre pegada a la fachada recibe un conjunto apoyado en ella. */
function amueblar(o: Obra, p: Plano, piso: number, tipo: Interior, libre: boolean[][], az: Azar) {
  if (tipo === "vacio") return;
  const y = p.y + piso * PISO + 0.02;
  const x0 = p.i0 * TILE, z0 = p.j0 * TILE;
  const conjuntos = piso === 0 ? ["sofa", "cocina", "mesa", "estanteria", "tele"] : ["cama", "armario", "cama", "estanteria", "mesa"];
  let n = 0;
  for (let u = 0; u < p.w; u++)
    for (let v = 0; v < p.d; v++) {
      if (!libre[u][v]) continue;
      const lados: Lado[] = [];
      if (v === 0) lados.push("N");
      if (v === p.d - 1) lados.push("S");
      if (u === 0) lados.push("O");
      if (u === p.w - 1) lados.push("E");
      const cx = x0 + (u + 0.5) * TILE, cz = z0 + (v + 0.5) * TILE;
      if (!lados.length) {
        if (tipo === "tienda") M.gondola(new Local(o, cx, y, cz, 0), 3.6, az);
        else if (tipo === "nave" || tipo === "taller") { if (az.prob(0.6)) M.pale(new Local(o, cx + az.rango(-1, 1), y, cz + az.rango(-1, 1), az.rango(0, 3)), "cajas", az); }
        else if (tipo === "oficina") M.escritorio(new Local(o, cx, y, cz - 0.4, 0), az);
        else if (tipo === "bar") M.mesa(new Local(o, cx, y, cz, 0), 0.9, 0.9, 4);
        else if (az.prob(0.5)) M.alfombra(new Local(o, cx, y, cz, 0), 2.6, 1.8, az.elegir(M.COLORES_TELA));
        continue;
      }
      const lado = lados[n % lados.length];
      const [dx, dz] = DIR[lado];
      // marco del mueble: espalda contra la fachada, mirando al interior
      const bx = cx + dx * (TILE / 2 - GROSOR / 2 - 0.05), bz = cz + dz * (TILE / 2 - GROSOR / 2 - 0.05);
      const l = new Local(o, bx, y, bz, Math.atan2(-dx, -dz));
      const delante = (d: number) => new Local(o, l.px(0, d), y, l.pz(0, d), l.yaw);
      n++;
      switch (tipo) {
        case "casa": case "motel": {
          const c = tipo === "motel" ? (n % 2 ? "cama" : "tele") : conjuntos[(n + u * 3 + v) % conjuntos.length];
          if (c === "sofa") { M.sofa(l, az.elegir(M.COLORES_TELA)); M.alfombra(delante(2.0), 2.4, 1.6, az.elegir(M.COLORES_TELA)); }
          else if (c === "cocina") M.cocina(l, 2.6);
          else if (c === "mesa") M.mesa(delante(1.8));
          else if (c === "estanteria") M.estanteria(l, 1.8, 2, az);
          else if (c === "tele") M.tele(l);
          else if (c === "cama") M.cama(l, az.prob(0.6), az.elegir(M.COLORES_TELA));
          else M.armario(l);
          break;
        }
        case "tienda": if (n === 1) M.mostrador(delante(0.9), 3); else if (n % 2) M.nevera(l); else M.estanteria(l, 3, 2, az); break;
        case "bar": if (n === 1) M.mostrador(delante(1.2), 3.6); else M.mesa(delante(1.6), 0.9, 0.9, 4); break;
        case "oficina":
          if (n % 3 === 0) { M.archivador(new Local(o, l.px(-1.2, 0), y, l.pz(-1.2, 0), l.yaw)); M.archivador(new Local(o, l.px(-0.6, 0), y, l.pz(-0.6, 0), l.yaw)); }
          else M.escritorio(delante(0.2), az);
          break;
        case "nave": M.estanteriaIndustrial(delante(0.6), 4.4, 2, az); break;
        case "taller":
          if (az.prob(0.5)) M.estanteria(l, 2.4, 2, az);
          else M.barril(new Local(o, l.px(az.rango(-1.5, 1.5), 0.5), y, l.pz(0, 0.5), 0), az.elegir([0x3a6a9a, 0xb83a2a, 0x3a8a4a]));
          break;
      }
    }
}

/** Máquinas, depósitos y casetas en las azoteas. */
function azotea(o: Obra, p: Plano, az: Azar, y: number) {
  const x0 = p.i0 * TILE, z0 = p.j0 * TILE;
  const n = Math.max(1, Math.floor((p.w * p.d) / 4));
  const usadas = new Set<number>();
  for (let k = 0; k < n; k++) {
    const u = az.entero(0, p.w - 1), v = az.entero(0, p.d - 1);
    if (usadas.has(u * 100 + v)) continue;
    usadas.add(u * 100 + v);
    const l = new Local(o, x0 + (u + 0.5) * TILE, y, z0 + (v + 0.5) * TILE, 0);
    const t = az.entero(0, 2);
    if (t === 0) { l.caja("metal", 0, 0, 0, 1.6, 1.2, 1.2, { color: 0xc8ccd0 }); l.cil("metal", 0, 1.2, 0, 0.9, 0.15, { solido: false, color: 0x55595e }); }
    else if (t === 1) { l.cil("metal", 0, 0, 0, 2.2, 2.4, { color: 0xb8bcc0 }); l.cono("metal", 0, 2.4, 0, 2.3, 0.6, { solido: false, color: 0xb8bcc0 }); }
    else l.caja("hormigon", 0, 0, 0, 2.2, 2.4, 2.2);
  }
}
