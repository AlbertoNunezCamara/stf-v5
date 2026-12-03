// Fases de la tormenta (sección 4 del documento de diseño). Tiempos en segundos reales.

export interface FaseTormenta {
  espera: number;     // tormenta parada
  cierre: number;     // tormenta moviéndose
  diametro: number;   // diámetro del círculo al acabar el cierre (m)
  dano: number;       // vida por segundo fuera del círculo
  surge: number;      // límite de jugadores vivos
}

export const FASES: FaseTormenta[] = [
  { espera: 35, cierre: 25, diametro: 260, dano: 1, surge: 20 },
  { espera: 25, cierre: 25, diametro: 170, dano: 2, surge: 18 },
  { espera: 20, cierre: 20, diametro: 100, dano: 3, surge: 15 },
  { espera: 20, cierre: 20, diametro: 50, dano: 5, surge: 12 },
  { espera: 15, cierre: 20, diametro: 20, dano: 8, surge: 9 },
  { espera: 10, cierre: 20, diametro: 0, dano: 10, surge: 6 },
];

/** Antes de la fase 1 (autobús y caída) la tormenta deja fuera solo el mar lejano. */
export const DIAMETRO_INICIAL = 1000;
/** Centro aproximado de la isla y radio en el que debe caer el primer círculo. */
export const CENTRO_ISLA = { x: 220, z: 220, radio: 50 };
/** El reloj de partida que se muestra va ×5 respecto al tiempo real. */
export const ESCALA_RELOJ = 5;
