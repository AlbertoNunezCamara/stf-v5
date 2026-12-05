// Simulación rápida (Hito 6): juega partidas enteras sin gráficos, tan rápido como da el procesador, con el mismo
// núcleo que la partida con gráficos (Simulacion). Corre en un Worker: la página no se congela.

import { cargarMapa } from "../world/datosMapa";
import { construirMundo, Mundo } from "../world/mundo";
import { Simulacion, OpcionesSim } from "./simulacion";
import { fijarProgreso, Progreso } from "../game/progreso";
import { Ordenes } from "./ordenes";
import { aplicarPuntos, TablaPuntos } from "../data/config";

export type MensajeAlWorker =
  | { tipo: "iniciar"; opciones: OpcionesSim; ordenes: Ordenes | null; progreso: Progreso; puntos: TablaPuntos }
  | { tipo: "partida"; indice: number; semilla: number };

export type MensajeDelWorker =
  | { tipo: "listo" }
  | { tipo: "avance"; indice: number; tiempo: number; vivos: number }
  | { tipo: "resultado"; indice: number; resultado: ReturnType<Simulacion["resultado"]>; progreso: ReturnType<Simulacion["datosProgreso"]> }
  | { tipo: "error"; mensaje: string };

/** Una partida no dura más de esto (s de partida): si se alarga, se corta y se ordena por vida. */
const LIMITE = 1200;

let mundo: Mundo | null = null;
let sim: Simulacion | null = null;
const enviar = (m: MensajeDelWorker) => (self as unknown as Worker).postMessage(m);

self.onmessage = async (ev: MessageEvent<MensajeAlWorker>) => {
  const m = ev.data;
  try {
    if (m.tipo === "iniciar") {
      fijarProgreso(m.progreso);
      aplicarPuntos(m.puntos);
      mundo ??= construirMundo(await cargarMapa());
      sim = new Simulacion(mundo, m.opciones);
      sim.ponerOrdenes(m.ordenes);
      enviar({ tipo: "listo" });
    } else if (m.tipo === "partida" && sim) {
      sim.nuevaPartida(m.semilla);
      let n = 0;
      while (!sim.terminado && sim.tiempo < LIMITE) {
        sim.tick();
        if (++n % 1200 === 0) enviar({ tipo: "avance", indice: m.indice, tiempo: sim.tiempo, vivos: sim.competidores.filter((c) => c.vivo).length });
      }
      if (!sim.terminado) sim.forzarFinal();
      enviar({ tipo: "resultado", indice: m.indice, resultado: sim.resultado(true), progreso: sim.datosProgreso() });
    }
  } catch (e) {
    enviar({ tipo: "error", mensaje: e instanceof Error ? e.message : String(e) });
  }
};
