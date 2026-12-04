// Órdenes del coach (sección 11) y si el jugador las obedece. Sin gráficos.
// Cada orden se decide por separado: la probabilidad sale de la disciplina del jugador menos lo que choca
// con su personalidad (pedirle a un w-key que juegue pasivo cuesta). Se vuelve a decidir cada cierto tiempo.

import { Azar, clamp } from "../core/mates";
import type { Competidor } from "./competidor";
import type { Personalidad } from "../data/bots";

export interface Ordenes {
  /** Zona de aterrizaje marcada en el mapa (null = la elige él). */
  caida: { x: number; z: number } | null;
  actitud: "normal" | "agresivo" | "pasivo";
  rotar: "normal" | "pronto" | "tarde";
  prioridad: "normal" | "kills" | "posicion";
  /** Dúos: ir juntos. */
  reagrupar: boolean;
  /** Que no le pille el surge: buscar daño antes de quedarse por debajo. */
  evitarSurge: boolean;
}

export type ClaveOrden = keyof Ordenes;
export const CLAVES_ORDEN: ClaveOrden[] = ["caida", "actitud", "rotar", "prioridad", "reagrupar", "evitarSurge"];

export const ordenesBase = (): Ordenes => ({ caida: null, actitud: "normal", rotar: "normal", prioridad: "normal", reagrupar: false, evitarSurge: false });

export const NOMBRE_ORDEN: Record<ClaveOrden, string> = {
  caida: "Zona de aterrizaje", actitud: "Actitud", rotar: "Rotación", prioridad: "Prioridad", reagrupar: "Reagruparse", evitarSurge: "Evitar el surge",
};

/** Cuánto choca cada orden con cada personalidad (se resta a la probabilidad de obedecer). */
const CONFLICTO: Partial<Record<string, Partial<Record<Personalidad, number>>>> = {
  "actitud:agresivo": { pasivo: 0.35, rotador: 0.2 },
  "actitud:pasivo": { wkey: 0.4, fragger: 0.25 },
  "rotar:pronto": { wkey: 0.25, fragger: 0.1 },
  "rotar:tarde": { rotador: 0.25, pasivo: 0.2 },
  "prioridad:kills": { pasivo: 0.3, rotador: 0.2 },
  "prioridad:posicion": { wkey: 0.35, fragger: 0.2 },
  "reagrupar:true": { wkey: 0.2 },
  "caida:spot": { wkey: 0.1, fragger: 0.05 },
};

const esBase = (k: ClaveOrden, v: unknown) => (k === "caida" ? v === null : v === ordenesBase()[k]);

/** Probabilidad de que c obedezca esa orden con ese valor. */
export function probObedecer(c: Competidor, k: ClaveOrden, v: unknown): number {
  if (esBase(k, v)) return 1;
  const clave = k === "caida" ? "caida:spot" : `${k}:${v}`;
  const conflicto = CONFLICTO[clave]?.[c.personalidad] ?? 0;
  // la compenetración con el coach no existe aún: la disciplina manda; los de poca consistencia se despistan más
  const despiste = (100 - (c.stats?.consistencia ?? 70)) / 400;
  return clamp(0.2 + (c.disciplina / 100) * 0.8 - conflicto - despiste, 0.05, 0.98);
}

/** Decide otra vez si obedece (todas las órdenes o solo una). */
export function decidirObediencia(c: Competidor, az: Azar, solo?: ClaveOrden) {
  if (!c.ordenes) return;
  for (const k of solo ? [solo] : CLAVES_ORDEN) c.obedece[k] = az.prob(probObedecer(c, k, c.ordenes[k]));
}

/** La orden que sigue de verdad (si no obedece o no tiene coach, lo de siempre). */
export function orden<K extends ClaveOrden>(c: Competidor, k: K): Ordenes[K] {
  return c.ordenes && c.obedece[k] ? c.ordenes[k] : ordenesBase()[k];
}
