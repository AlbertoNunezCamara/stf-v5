// Competidor: un jugador de la partida (el humano o un bot) con su personaje, inventario y marcador. Sin gráficos.

import { Personaje } from "./personaje";
import { Inventario } from "./inventario";
import { Stats, Personalidad } from "../data/bots";
import { IdMaterial, Objeto, ARMAS } from "../data/objetos";
import { Ordenes, ClaveOrden } from "./ordenes";

/** Algo que se oye: disparos, construcciones, golpes de pico y pasos. */
export interface Ruido { x: number; y: number; z: number; radio: number; autor: Competidor; t: number; /** Qué se oye, si importa (curarse, recargar). */ tipo?: "curar" | "recargar"; }

export class Competidor {
  inv = new Inventario();
  aBordo = true;
  kills = 0;
  /** Puesto final (0 = sigue vivo). */
  puesto = 0;
  materialSel: IdMaterial = "madera";
  /** Último que le hizo daño y cuándo (s de partida). */
  atacante: Competidor | null = null;
  tDano = -99;
  relojTormenta = 0;
  /** Equipo (en solos, uno por jugador) y compañero en dúos. */
  equipo: number;
  companero: Competidor | null = null;
  /** Compenetración con el compañero (0–100). */
  compenetracion = 50;
  /** Conocimiento de cada spot (0–100). */
  conocimiento: Record<string, number> = {};
  /** Rival con el que está peleando (lo ve el compañero: "comparten objetivo"). */
  objetivoActual: Competidor | null = null;
  /** Punto al que rota (el compañero rota al mismo). */
  puntoRotacion: { x: number; z: number; fase: number } | null = null;
  /** Tarjeta de reboot del compañero que lleva encima. */
  tarjeta: Competidor | null = null;
  /** Spot en el que cayó (para el conocimiento de spot). */
  spotCaida = "";
  /** Dónde piensa caer (en dúos, el compañero cae al lado). */
  destinoCaida: { x: number; z: number } | null = null;
  /** Estadísticas de la partida (sección 14): daño hecho, daño de surge recibido y materiales gastados. */
  marcador = { dano: 0, danoSurge: 0, materiales: 0 };
  /** Disciplina (0–100): cuánto hace caso al coach. */
  disciplina = 70;
  /** Órdenes del coach (solo el equipo entrenado) y si obedece cada una. */
  ordenes: Ordenes | null = null;
  obedece: Record<ClaveOrden, boolean> = { caida: true, actitud: true, rotar: true, prioridad: true, reagrupar: true, evitarSurge: true };

  constructor(readonly id: number, readonly nombre: string, readonly p: Personaje, readonly stats: Stats | null, readonly personalidad: Personalidad = "equilibrado") {
    this.equipo = id;
  }

  /** Del mismo equipo (o él mismo). */
  aliado(o: Competidor) { return o.equipo === this.equipo; }

  get esBot() { return this.stats !== null; }
  get vivo() { return this.p.vivo; }
  /** En el mapa y vivo (ni en el dirigible ni eliminado). */
  get enJuego() { return this.p.vivo && !this.aBordo; }
  get materiales() { return this.inv.materiales.madera + this.inv.materiales.piedra + this.inv.materiales.metal; }

  reiniciar() {
    this.inv = new Inventario();
    this.aBordo = true;
    this.kills = 0;
    this.puesto = 0;
    this.atacante = null;
    this.tDano = -99;
    this.relojTormenta = 0;
    this.objetivoActual = null;
    this.puntoRotacion = null;
    this.tarjeta = null;
    this.spotCaida = "";
    this.destinoCaida = null;
    this.marcador = { dano: 0, danoSurge: 0, materiales: 0 };
    this.p.vida = 100;
    this.p.escudo = 0;
    this.p.aire = "no";
    this.p.danoHecho = -30;   // todos empiezan «30 below» en el surge
    this.p.vel.x = this.p.vel.y = this.p.vel.z = 0;
  }

  /** Todo lo que lleva (para soltarlo al ser eliminado). */
  pertenencias(): Objeto[] {
    const l: Objeto[] = [];
    for (const o of this.inv.casillas) if (o) l.push(o);
    for (const [m, n] of Object.entries(this.inv.municion)) if (n > 0) l.push({ tipo: "municion", municion: m as keyof typeof this.inv.municion, cantidad: n });
    for (const [m, n] of Object.entries(this.inv.materiales)) if (n > 0) l.push({ tipo: "material", material: m as IdMaterial, cantidad: n });
    return l;
  }

  /** Casilla del arma de ese tipo (o −1). */
  casillaArma(arma: "escopeta" | "fusil"): number {
    return this.inv.casillas.findIndex((o) => o?.tipo === "arma" && o.arma === arma);
  }

  /** Tiene ese arma con balas o munición para recargarla. */
  armaUsable(arma: "escopeta" | "fusil"): number {
    const i = this.casillaArma(arma);
    if (i < 0) return -1;
    const o = this.inv.casillas[i]!;
    return o.tipo === "arma" && (o.balas > 0 || this.inv.municion[ARMAS[arma].municion] > 0) ? i : -1;
  }
}
