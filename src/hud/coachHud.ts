// HUD del modo coach y del torneo (Hito 6): barra del coach, panel de órdenes (con el mapa para marcar dónde
// caer y si cada jugador obedece) y panel de clasificación (torneo, partida, estadísticas y simulación rápida).

import { Ordenes, ClaveOrden, NOMBRE_ORDEN } from "../sim/ordenes";
import { pintarMapa, MarcasMapa } from "./minimapa";
import type { FilaEquipo, FilaJugador } from "../sim/clasificacion";
import type { EstadisticaJugador } from "../game/estadisticas";

const el = (tag: string, cls: string, html = "") => { const d = document.createElement(tag); d.className = cls; d.innerHTML = html; return d; };

/** Barra del modo coach (abajo en el centro, encima del aviso de eliminación). */
export class BarraCoach {
  private div: HTMLDivElement;
  constructor(raiz: HTMLElement) { this.div = el("div", "barra-coach") as HTMLDivElement; this.div.style.display = "none"; raiz.appendChild(this.div); }
  mostrar(html: string | null) {
    this.div.style.display = html ? "" : "none";
    if (html && this.div.innerHTML !== html) this.div.innerHTML = html;
  }
}

const OPCIONES: { k: ClaveOrden; titulo: string; valores: [unknown, string][] }[] = [
  { k: "actitud", titulo: "Actitud", valores: [["normal", "Normal"], ["agresivo", "Agresivo"], ["pasivo", "Pasivo"]] },
  { k: "rotar", titulo: "Rotación", valores: [["normal", "Normal"], ["pronto", "Rotar pronto"], ["tarde", "Rotar tarde"]] },
  { k: "prioridad", titulo: "Prioridad", valores: [["normal", "Equilibrada"], ["kills", "Kills"], ["posicion", "Posición"]] },
  { k: "reagrupar", titulo: "Dúos", valores: [[false, "Cada uno a lo suyo"], [true, "Reagruparse"]] },
  { k: "evitarSurge", titulo: "Surge", valores: [[false, "Normal"], [true, "Priorizar evitar el surge"]] },
];

export interface MiembroCoach { nombre: string; disciplina: number; personalidad: string; obedece: Record<ClaveOrden, boolean>; prob: Record<ClaveOrden, number>; }

/** Panel de órdenes: botones por orden y el mapa (clic = zona de aterrizaje, clic derecho = quitarla). */
export class PanelOrdenes {
  private div: HTMLDivElement;
  private mapa: HTMLCanvasElement;
  private lista: HTMLDivElement;
  private botones = new Map<string, HTMLButtonElement>();
  abierto = false;
  private tPintar = 0;

  constructor(raiz: HTMLElement, private fondo: HTMLCanvasElement, private tam: number,
    private alCambiar: <K extends ClaveOrden>(k: K, v: Ordenes[K]) => void, alCerrar: () => void) {
    this.div = el("div", "panel-coach panel-ordenes") as HTMLDivElement;
    this.div.style.display = "none";
    this.div.innerHTML = `<h2>Órdenes del coach</h2><div class="ayuda-panel">Las órdenes van a tu jugador (y a su compañero en dúos). Que las cumplan depende de su disciplina y de su personalidad: lo vuelven a pensar cada 30 s.</div>`;
    const cuerpo = el("div", "cuerpo-ordenes");
    const izq = el("div", "col");
    izq.appendChild(el("div", "titulo-orden", "Zona de aterrizaje <small>(clic en el mapa · clic derecho la quita)</small>"));
    this.mapa = document.createElement("canvas");
    this.mapa.width = this.mapa.height = 300;
    this.mapa.className = "mapa-ordenes";
    this.mapa.addEventListener("mousedown", (ev) => {
      ev.stopPropagation();
      const r = this.mapa.getBoundingClientRect();
      if (ev.button === 2) { this.alCambiar("caida", null); return; }
      const x = ((ev.clientX - r.left) / r.width) * this.tam, z = ((ev.clientY - r.top) / r.height) * this.tam;
      this.alCambiar("caida", { x, z });
    });
    izq.appendChild(this.mapa);
    const der = el("div", "col");
    for (const o of OPCIONES) {
      der.appendChild(el("div", "titulo-orden", o.titulo));
      const fila = el("div", "fila-botones");
      for (const [v, txt] of o.valores) {
        const b = document.createElement("button");
        b.className = "boton-orden"; b.textContent = txt;
        b.onclick = (ev) => { ev.stopPropagation(); this.alCambiar(o.k, v as never); };
        fila.appendChild(b);
        this.botones.set(o.k + ":" + String(v), b);
      }
      der.appendChild(fila);
    }
    this.lista = el("div", "obediencia") as HTMLDivElement;
    der.appendChild(this.lista);
    cuerpo.append(izq, der);
    this.div.appendChild(cuerpo);
    const cerrar = document.createElement("button");
    cerrar.className = "boton-listo"; cerrar.textContent = "Listo";
    cerrar.onclick = (ev) => { ev.stopPropagation(); alCerrar(); };
    this.div.appendChild(cerrar);
    raiz.appendChild(this.div);
  }

  abrir() { this.abierto = true; this.div.style.display = ""; this.tPintar = 0; }
  cerrar() { this.abierto = false; this.div.style.display = "none"; }

  actualizar(dt: number, o: Ordenes, miembros: MiembroCoach[], marcas: MarcasMapa) {
    if (!this.abierto || (this.tPintar -= dt) > 0) return;
    this.tPintar = 0.2;
    for (const [clave, b] of this.botones) {
      const [k, v] = clave.split(":");
      b.classList.toggle("activo", String(o[k as ClaveOrden] ?? "") === v);
    }
    pintarMapa(this.mapa.getContext("2d")!, this.fondo, this.tam, { ...marcas, caida: o.caida, nombres: true });
    const cambiadas = (Object.keys(o) as ClaveOrden[]).filter((k) => (k === "caida" ? o.caida !== null : o[k] !== ({ actitud: "normal", rotar: "normal", prioridad: "normal", reagrupar: false, evitarSurge: false } as Record<string, unknown>)[k]));
    const html = `<div class="titulo-orden">¿Te hacen caso?</div>` + (cambiadas.length === 0 ? `<div class="sub">Sin órdenes: juegan a su manera.</div>` :
      miembros.map((m) => `<div class="miembro"><b>${m.nombre}</b> <span class="sub">${m.personalidad} · disciplina ${m.disciplina}</span><br>` +
        cambiadas.map((k) => `<span class="${m.obedece[k] ? "si" : "no"}">${m.obedece[k] ? "✔ obedece" : "✖ ignora"}</span> ${NOMBRE_ORDEN[k].toLowerCase()} <span class="sub">(${Math.round(m.prob[k] * 100)} %)</span>`).join("<br>") +
        `</div>`).join(""));
    if (this.lista.innerHTML !== html) this.lista.innerHTML = html;
  }
}

export interface DatosClasificacion {
  titulo: string;
  jugadas: number;
  total: number;
  tabla: FilaEquipo[];
  /** Equipo propio (se resalta). */
  mio: string;
  partida: { titulo: string; filas: (FilaJugador & { equipoNombre: string; vivo: boolean })[] } | null;
  estadisticas: [string, EstadisticaJugador][];
  simulando: { texto: string; fraccion: number } | null;
  terminado: boolean;
}

/** Panel de clasificación: torneo, partida actual (o la última) y estadísticas acumuladas. */
export class PanelClasificacion {
  private div: HTMLDivElement;
  private cont: HTMLDivElement;
  private pestanas: HTMLButtonElement[] = [];
  private barra: HTMLDivElement;
  private botonSim: HTMLButtonElement;
  private botonNuevo: HTMLButtonElement;
  private pestana: "torneo" | "partida" | "estadisticas" = "torneo";
  abierto = false;
  private tPintar = 0;

  constructor(raiz: HTMLElement, alSimular: () => void, alNuevo: () => void, alCerrar: () => void) {
    this.div = el("div", "panel-coach panel-clasif") as HTMLDivElement;
    this.div.style.display = "none";
    const cab = el("div", "pestanas");
    (["torneo", "partida", "estadisticas"] as const).forEach((p) => {
      const b = document.createElement("button");
      b.className = "pestana"; b.textContent = { torneo: "Torneo", partida: "Partida", estadisticas: "Estadísticas" }[p];
      b.onclick = (ev) => { ev.stopPropagation(); this.pestana = p; this.tPintar = 0; };
      this.pestanas.push(b); cab.appendChild(b);
    });
    this.cont = el("div", "contenido-clasif") as HTMLDivElement;
    this.barra = el("div", "progreso-sim", `<div class="texto"></div><div class="barra-sim"><div></div></div>`) as HTMLDivElement;
    const pie = el("div", "fila-botones");
    this.botonSim = document.createElement("button");
    this.botonSim.className = "boton-orden"; this.botonSim.onclick = (ev) => { ev.stopPropagation(); alSimular(); };
    this.botonNuevo = document.createElement("button");
    this.botonNuevo.className = "boton-orden"; this.botonNuevo.textContent = "Nuevo torneo";
    this.botonNuevo.onclick = (ev) => { ev.stopPropagation(); alNuevo(); };
    const listo = document.createElement("button");
    listo.className = "boton-listo"; listo.textContent = "Cerrar";
    listo.onclick = (ev) => { ev.stopPropagation(); alCerrar(); };
    pie.append(this.botonSim, this.botonNuevo, listo);
    this.div.append(cab, this.cont, this.barra, pie);
    raiz.appendChild(this.div);
  }

  abrir(p?: "torneo" | "partida" | "estadisticas") { this.abierto = true; this.div.style.display = ""; this.tPintar = 0; if (p) this.pestana = p; }
  cerrar() { this.abierto = false; this.div.style.display = "none"; }

  actualizar(dt: number, d: DatosClasificacion) {
    if (!this.abierto || (this.tPintar -= dt) > 0) return;
    this.tPintar = 0.5;
    this.pestanas.forEach((b, i) => b.classList.toggle("activo", ["torneo", "partida", "estadisticas"][i] === this.pestana));
    let html = "";
    if (this.pestana === "torneo") {
      html = `<h2>${d.titulo}</h2><div class="sub">Partida ${Math.min(d.jugadas + (d.terminado ? 0 : 1), d.total)} de ${d.total}${d.terminado ? " · torneo terminado" : ""} · ${d.jugadas} jugadas</div>`;
      html += d.tabla.length === 0 ? `<p class="sub">Aún no ha terminado ninguna partida del torneo.</p>` :
        `<table><tr><th>#</th><th>Equipo</th><th>Pts</th>${[...Array(d.total).keys()].map((i) => `<th>P${i + 1}</th>`).join("")}<th>Vict.</th><th>Elim.</th></tr>` +
        d.tabla.map((f, i) => `<tr class="${f.equipo === d.mio ? "mio" : ""}"><td>${i + 1}</td><td>${f.equipo}</td><td><b>${f.pts}</b></td>` +
          [...Array(d.total).keys()].map((k) => `<td>${f.porPartida[k] ?? "–"}</td>`).join("") + `<td>${f.victorias}</td><td>${f.kills}</td></tr>`).join("") + `</table>`;
    } else if (this.pestana === "partida") {
      const p = d.partida;
      html = !p ? `<p class="sub">No hay partida.</p>` : `<h2>${p.titulo}</h2><table><tr><th>Jugador</th><th>Equipo</th><th>Puesto</th><th>Elim.</th><th>Daño</th><th>Daño surge</th><th>Materiales</th><th>Pts</th></tr>` +
        p.filas.map((f) => `<tr class="${f.equipoNombre === d.mio ? "mio" : ""}${f.vivo ? "" : " fuera"}"><td>${f.nombre}</td><td>${f.equipoNombre}</td><td>${f.puesto ? "#" + f.puesto : "vivo"}</td><td>${f.kills}</td><td>${f.dano}</td><td>${f.danoSurge}</td><td>${f.materiales}</td><td>${f.puntos}</td></tr>`).join("") + `</table>`;
    } else {
      html = `<h2>Estadísticas acumuladas</h2>` + (d.estadisticas.length === 0 ? `<p class="sub">Todavía no hay partidas terminadas.</p>` :
        `<table><tr><th>Jugador</th><th>Partidas</th><th>Victorias</th><th>Elim.</th><th>Elim./p.</th><th>Daño/p.</th><th>Puesto medio</th><th>Pts/p.</th><th>Surge/p.</th><th>Mat./p.</th></tr>` +
        d.estadisticas.map(([n, e]) => { const k = Math.max(1, e.partidas); return `<tr><td>${n}</td><td>${e.partidas}</td><td>${e.victorias}</td><td>${e.kills}</td><td>${(e.kills / k).toFixed(1)}</td><td>${Math.round(e.dano / k)}</td><td>${(e.sumaPuesto / k).toFixed(1)}</td><td>${(e.puntos / k).toFixed(1)}</td><td>${Math.round(e.danoSurge / k)}</td><td>${Math.round(e.materiales / k)}</td></tr>`; }).join("") + `</table>`);
    }
    if (this.cont.innerHTML !== html) this.cont.innerHTML = html;
    this.barra.style.display = d.simulando ? "" : "none";
    if (d.simulando) {
      this.barra.querySelector<HTMLDivElement>(".texto")!.textContent = d.simulando.texto;
      this.barra.querySelector<HTMLDivElement>(".barra-sim div")!.style.width = Math.round(d.simulando.fraccion * 100) + "%";
    }
    const quedan = d.total - d.jugadas;
    this.botonSim.textContent = d.simulando ? "Cancelar la simulación" : d.terminado ? "Simular un torneo entero" : `Simular ${quedan === 1 ? "la última partida" : `las ${quedan} partidas que quedan`}`;
  }
}
