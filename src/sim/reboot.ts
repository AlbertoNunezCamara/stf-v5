// Reboot (sección 9, solo dúos): al morir se suelta una tarjeta; el compañero la recoge y la usa en una furgoneta. Sin gráficos.

import { Competidor } from "./competidor";
import { MundoColision } from "./colision";
import { Spot } from "../world/datosMapa";
import { REBOOT } from "../data/bots";

export interface Tarjeta { de: Competidor; x: number; y: number; z: number; caduca: number; }
export interface Furgoneta { x: number; y: number; z: number; yaw: number; usando: Competidor | null; progreso: number; }

export class Reboot {
  tarjetas: Tarjeta[] = [];
  furgonetas: Furgoneta[] = [];

  /** Una furgoneta en terreno abierto junto a cada spot. */
  constructor(col: MundoColision, spots: Spot[]) {
    spots.forEach((s, i) => {
      for (let r = s.mitad + 6; r < s.mitad + 40; r += 4) for (let a = 0; a < 8; a++) {
        const ang = (a / 8) * Math.PI * 2 + i, x = s.x + Math.cos(ang) * r, z = s.z + Math.sin(ang) * r;
        const y = col.superficie(x, z, 300), t = col.terreno.altura(x, z);
        const llano = Math.abs(col.terreno.altura(x + 3, z) - t) < 0.6 && Math.abs(col.terreno.altura(x, z + 3) - t) < 0.6;
        if (Math.abs(y - t) < 0.2 && t > col.terreno.nivelAgua(x, z) + 0.3 && llano && col.techo(x, z, y + 0.1) > y + 6) {
          col.agregarColisionador({ tipo: 0, cx: x, cz: z, c: Math.cos(ang), s: Math.sin(ang), hx: 1.1, hz: 2.4, y0: y, y1: y + 2.4, grosor: 0, pieza: -1 });
          this.furgonetas.push({ x, y, z, yaw: ang, usando: null, progreso: 0 });
          return;
        }
      }
    });
  }

  reiniciar() {
    this.tarjetas.length = 0;
    for (const f of this.furgonetas) { f.usando = null; f.progreso = 0; }
  }

  soltarTarjeta(de: Competidor, t: number) {
    this.tarjetas.push({ de, x: de.p.pos.x, y: de.p.pos.y, z: de.p.pos.z, caduca: t + REBOOT.duracionTarjeta });
  }

  /** Distancia en planta desde (x, z) hasta la carrocería de la furgoneta. */
  static distancia(f: Furgoneta, x: number, z: number): number {
    const dx = x - f.x, dz = z - f.z, c = Math.cos(f.yaw), s = Math.sin(f.yaw);
    const lx = Math.abs(dx * c - dz * s) - 1.1, lz = Math.abs(dx * s + dz * c) - 2.4;
    return Math.hypot(Math.max(lx, 0), Math.max(lz, 0));
  }

  /** Punto junto al costado de la furgoneta (donde se usa). */
  static costado(f: Furgoneta): { x: number; z: number } {
    return { x: f.x + Math.cos(f.yaw) * 2, z: f.z - Math.sin(f.yaw) * 2 };
  }

  /** Furgoneta más cercana (o null). */
  cercana(x: number, z: number): Furgoneta | null {
    let m: Furgoneta | null = null, d = Infinity;
    for (const f of this.furgonetas) { const dd = Math.hypot(f.x - x, f.z - z); if (dd < d) { d = dd; m = f; } }
    return m;
  }

  /**
   * Avanza las tarjetas (recoger al pasar por encima, caducar) y el uso de las furgonetas.
   * usando(c) dice si c está pidiendo usar la furgoneta este tick. Devuelve a quién hay que reaparecer.
   */
  paso(dt: number, t: number, competidores: Competidor[], usando: (c: Competidor) => boolean): { quien: Competidor; f: Furgoneta }[] {
    for (let i = this.tarjetas.length - 1; i >= 0; i--) {
      const k = this.tarjetas[i];
      const comp = k.de.companero;
      if (t > k.caduca || !comp || !comp.vivo) { this.tarjetas.splice(i, 1); continue; }
      if (comp.enJuego && Math.hypot(comp.p.pos.x - k.x, comp.p.pos.y - k.y, comp.p.pos.z - k.z) < 1.6) { comp.tarjeta = k.de; this.tarjetas.splice(i, 1); }
    }
    const listos: { quien: Competidor; f: Furgoneta }[] = [];
    for (const c of competidores) {
      if (!c.tarjeta) continue;
      if (!c.vivo) { c.tarjeta = null; continue; }
      const f = this.cercana(c.p.pos.x, c.p.pos.z);
      const cerca = f && Reboot.distancia(f, c.p.pos.x, c.p.pos.z) < REBOOT_RADIO;
      if (f && cerca && usando(c) && (f.usando === null || f.usando === c)) {
        f.usando = c;
        f.progreso += dt;
        if (f.progreso >= REBOOT_USO) { listos.push({ quien: c.tarjeta, f }); c.tarjeta = null; f.usando = null; f.progreso = 0; }
      } else if (f && f.usando === c) { f.usando = null; f.progreso = 0; }
    }
    return listos;
  }
}

const REBOOT_RADIO = REBOOT.radio, REBOOT_USO = REBOOT.uso;
