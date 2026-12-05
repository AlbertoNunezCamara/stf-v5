// Lanza la simulación rápida: reparte las partidas entre varios Workers (una a la vez en cada uno) y avisa del
// avance y de cada resultado.

import type { MensajeAlWorker, MensajeDelWorker } from "../sim/simRapida.worker";
import type { OpcionesSim } from "../sim/simulacion";
import type { Ordenes } from "../sim/ordenes";
import type { ResultadoPartida } from "../sim/clasificacion";
import { copiaProgreso } from "./progreso";
import { PUNTOS } from "../data/torneo";

export interface Avance { hechas: number; total: number; texto: string; fraccion: number; }

export class SimRapida {
  private workers: Worker[] = [];
  private cancelada = false;
  enMarcha = false;

  /**
   * Simula n partidas. alResultado se llama con cada una (en el orden en que acaban), alAvance con el progreso.
   * Devuelve una promesa que se cumple al acabar todas (o al cancelar).
   */
  ejecutar(n: number, opciones: OpcionesSim, ordenes: Ordenes | null,
    alResultado: (r: ResultadoPartida, progreso: { caidas: { jugador: string; spot: string }[]; duos: [string, string][] }) => void,
    alAvance: (a: Avance) => void): Promise<void> {
    if (this.enMarcha) return Promise.resolve();
    this.enMarcha = true;
    this.cancelada = false;
    const hilos = Math.max(1, Math.min(n, 4, (navigator.hardwareConcurrency || 2) - 1));
    const pendientes = [...Array(n).keys()];
    const tiempo = new Map<number, number>();
    let hechas = 0;
    const progreso = copiaProgreso();
    const avisar = () => {
      // cada partida dura unos 7 minutos de juego: lo que lleve cada una en marcha cuenta a medias
      const enCurso = [...tiempo.values()].reduce((s, t) => s + Math.min(1, t / 420), 0);
      alAvance({ hechas, total: n, fraccion: (hechas + enCurso) / n, texto: `Simulando partidas… ${hechas} de ${n} terminadas` });
    };
    avisar();
    return new Promise((resolver) => {
      const acabar = () => { this.parar(); resolver(); };
      for (let h = 0; h < hilos; h++) {
        const w = new Worker(new URL("../sim/simRapida.worker.ts", import.meta.url), { type: "module" });
        this.workers.push(w);
        const siguiente = () => {
          const i = pendientes.shift();
          if (i === undefined || this.cancelada) return;
          tiempo.set(i, 0);
          w.postMessage({ tipo: "partida", indice: i, semilla: (Math.random() * 1e9) | 0 } satisfies MensajeAlWorker);
        };
        w.onmessage = (ev: MessageEvent<MensajeDelWorker>) => {
          const m = ev.data;
          if (m.tipo === "listo") siguiente();
          else if (m.tipo === "avance") { tiempo.set(m.indice, m.tiempo); avisar(); }
          else if (m.tipo === "resultado") {
            tiempo.delete(m.indice);
            hechas++;
            if (!this.cancelada) alResultado(m.resultado, m.progreso);
            avisar();
            if (hechas >= n || this.cancelada) acabar(); else siguiente();
          } else if (m.tipo === "error") { console.error("Simulación rápida:", m.mensaje); acabar(); }
        };
        w.onerror = (e) => { console.error(e); acabar(); };
        w.postMessage({ tipo: "iniciar", opciones, ordenes, progreso, puntos: { solos: [...PUNTOS.solos], duos: [...PUNTOS.duos], eliminacion: PUNTOS.eliminacion } } satisfies MensajeAlWorker);
      }
      this.alCancelar = acabar;
    });
  }

  private alCancelar: (() => void) | null = null;

  /** Para la simulación (las partidas a medias se pierden). */
  cancelar() { this.cancelada = true; this.alCancelar?.(); }

  private parar() {
    for (const w of this.workers) w.terminate();
    this.workers = [];
    this.enMarcha = false;
    this.alCancelar = null;
  }
}
