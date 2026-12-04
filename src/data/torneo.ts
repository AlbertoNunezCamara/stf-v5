// Torneos y puntuación (sección 3). Los bots deciden con esto qué les conviene más: pelear o posicionarse.

/** Puntos por puesto (índice 0 = puesto 1) y por eliminación. */
export const PUNTOS = {
  solos: [40, 32, 28, 24, 21, 18, 15, 12, 10, 8, 5, 5, 0, 0, 0, 0, 0, 0, 0, 0],
  duos: [28, 20, 16, 12, 8, 4, 0, 0, 0, 0],
  eliminacion: 2,
};

export const puntosPuesto = (duos: boolean, puesto: number) => (duos ? PUNTOS.duos : PUNTOS.solos)[puesto - 1] ?? 0;

export type IdTorneo = "abierta" | "clasificatoria" | "final";

export interface DatosTorneo {
  nombre: string;
  descripcion: string;
  /** 0–1: cuánto pesa no morir (más = se juega a posición). */
  importancia: number;
}

export const TORNEOS: Record<IdTorneo, DatosTorneo> = {
  abierta: { nombre: "Copa abierta", descripcion: "Torneo abierto: se arriesga más y se buscan kills", importancia: 0.15 },
  clasificatoria: { nombre: "Clasificatoria", descripcion: "Hay que entrar en el corte: se cuida más la vida", importancia: 0.55 },
  final: { nombre: "Final cerrada", descripcion: "Fase cerrada a la que se ha clasificado: a full posición", importancia: 1 },
};

/** Cómo valoran los bots el riesgo (todo en puntos de torneo). */
export const RIESGO = {
  /** Peso de lo que se pierde al morir: base + importancia del torneo. */
  pesoMuerte: [0.5, 2.2] as [number, number],
  /** Diferencia de nivel (puntos de stat) que da un 73 % de ganar un duelo. */
  escalaNivel: 12,
  /** Nivel que se supone al humano (los bots no saben sus stats). */
  nivelHumano: 68,
  /** Por encima de la media del lobby en estos puntos se es "de los mejores": las kills les valen más. */
  elite: 6,
  /** A menos de esto la pelea no se puede evitar. */
  encontronazo: 9,
};
