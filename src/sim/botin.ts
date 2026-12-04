// Botín: cofres dentro de los edificios de los spots y objetos en el suelo. Sin gráficos.

import { Azar } from "../core/mates";
import { MundoColision } from "./colision";
import { Spot } from "../world/datosMapa";
import { Objeto, IdArma, IdCura, ARMAS, MUNICIONES, PROB_RAREZA_COFRE, PROB_RAREZA_SUELO, IdMaterial } from "../data/objetos";

export interface ObjetoSuelo { id: number; x: number; y: number; z: number; obj: Objeto; }
export interface Cofre { id: number; x: number; y: number; z: number; yaw: number; abierto: boolean; }

export const BOTIN = {
  cofresPorSpot: [4, 7] as [number, number],      // pequeño / grande
  sueloPorSpot: [5, 9] as [number, number],
  radioRecoger: 2.2,
  radioCofre: 2.4,
};

let siguienteId = 1;

function rareza(az: Azar, prob: number[]): number {
  let r = az.sig();
  for (let i = 0; i < prob.length; i++) { if ((r -= prob[i]) < 0) return i; }
  return prob.length - 1;
}

export function armaAlAzar(az: Azar, prob: number[]): Objeto {
  const arma: IdArma = az.prob(0.5) ? "escopeta" : "fusil";
  const r = rareza(az, prob);
  return { tipo: "arma", arma, rareza: r, balas: ARMAS[arma].cargador[r] };
}

function curaAlAzar(az: Azar): Objeto {
  const cura = az.elegir<IdCura>(["vendaje", "vendaje", "miniEscudo", "miniEscudo", "escudoGrande", "botiquin", "salpicon"]);
  const cantidad = cura === "vendaje" ? 5 : cura === "miniEscudo" ? 3 : cura === "salpicon" ? 2 : 1;
  return { tipo: "cura", cura, cantidad };
}

const municionDe = (o: Objeto): Objeto | null =>
  o.tipo === "arma" ? { tipo: "municion", municion: ARMAS[o.arma].municion, cantidad: MUNICIONES[ARMAS[o.arma].municion].caja } : null;

export class Botin {
  suelo: ObjetoSuelo[] = [];
  cofres: Cofre[] = [];
  /** Se incrementa con cada cambio (para que el render sepa cuándo rehacer). */
  version = 0;

  constructor(private col: MundoColision, spots: Spot[], semilla: number) {
    const az = new Azar(semilla);
    for (const s of spots) {
      const nCofres = s.grande ? BOTIN.cofresPorSpot[1] : BOTIN.cofresPorSpot[0];
      const nSuelo = s.grande ? BOTIN.sueloPorSpot[1] : BOTIN.sueloPorSpot[0];
      for (let k = 0; k < nCofres; k++) {
        const p = this.buscarSitio(az, s, true);
        if (p) this.cofres.push({ id: siguienteId++, ...p, yaw: Math.round(az.rango(0, 4)) * Math.PI / 2, abierto: false });
      }
      for (let k = 0; k < nSuelo; k++) {
        const p = this.buscarSitio(az, s, false);
        if (!p) continue;
        const o = az.prob(0.45) ? armaAlAzar(az, PROB_RAREZA_SUELO) : az.prob(0.5) ? curaAlAzar(az) :
          { tipo: "municion" as const, municion: az.prob(0.5) ? "cartuchos" as const : "mediana" as const, cantidad: 0 };
        if (o.tipo === "municion") o.cantidad = MUNICIONES[o.municion].caja;
        this.soltar(o, p.x, p.y, p.z);
        const m = municionDe(o);
        if (m) this.soltar(m, p.x + 0.6, p.y, p.z + 0.3);
      }
    }
  }

  /** Punto libre en el suelo de un spot. Los cofres van bajo techo (dentro de edificios) en cualquier planta. */
  private buscarSitio(az: Azar, s: Spot, bajoTecho: boolean): { x: number; y: number; z: number } | null {
    const t = this.col.terreno;
    for (let intento = 0; intento < 40; intento++) {
      const x = s.x + az.rango(-s.mitad, s.mitad), z = s.z + az.rango(-s.mitad, s.mitad);
      const base = t.altura(x, z);
      const planta = bajoTecho ? az.entero(0, 2) : 0;
      const y = this.col.superficie(x, z, base + 1.5 + planta * 4);
      if (y < t.nivelAgua(x, z) + 0.1) continue;
      const techo = this.col.techo(x, z, y + 0.05);
      if (bajoTecho ? !(techo > y + 2.2 && techo < y + 6) : techo < y + 2.2) continue;
      // lejos de paredes (y que el suelo sea llano alrededor)
      const q = { x, z };
      if (this.col.resolverHorizontal(q, 0.7, y, y + 1.8, 0.3)) continue;
      if (Math.abs(this.col.suelo(x, z, y + 0.3, 0.7) - y) > 0.25) continue;
      return { x, y, z };
    }
    return null;
  }

  soltar(obj: Objeto, x: number, y: number, z: number) {
    this.suelo.push({ id: siguienteId++, x, y, z, obj });
    this.version++;
  }

  /** Objeto del suelo más cercano a (x, y, z) dentro del radio de recogida. */
  cercano(x: number, y: number, z: number): ObjetoSuelo | null {
    let mejor: ObjetoSuelo | null = null, d = BOTIN.radioRecoger;
    for (const o of this.suelo) {
      const dd = Math.hypot(o.x - x, (o.y - y) * 2, o.z - z);
      if (dd < d) { d = dd; mejor = o; }
    }
    return mejor;
  }

  cofreCercano(x: number, y: number, z: number): Cofre | null {
    let mejor: Cofre | null = null, d = BOTIN.radioCofre;
    for (const c of this.cofres) {
      if (c.abierto) continue;
      const dd = Math.hypot(c.x - x, (c.y - y) * 2, c.z - z);
      if (dd < d) { d = dd; mejor = c; }
    }
    return mejor;
  }

  quitar(o: ObjetoSuelo) {
    const i = this.suelo.indexOf(o);
    if (i >= 0) { this.suelo.splice(i, 1); this.version++; }
  }

  /** Abre un cofre: arma (sin comunes), curación, munición y madera, repartidos delante. */
  abrir(c: Cofre, az: Azar) {
    c.abierto = true;
    const arma = armaAlAzar(az, PROB_RAREZA_COFRE);
    const objs: Objeto[] = [arma, municionDe(arma)!, curaAlAzar(az), { tipo: "material", material: az.elegir<IdMaterial>(["madera", "madera", "piedra", "metal"]), cantidad: 30 }];
    const fx = -Math.sin(c.yaw), fz = -Math.cos(c.yaw);
    objs.forEach((o, i) => {
      const lado = (i - 1.5) * 0.55;
      this.soltar(o, c.x + fx * 1.1 + fz * lado, c.y, c.z + fz * 1.1 - fx * lado);
    });
    this.version++;
  }
}
