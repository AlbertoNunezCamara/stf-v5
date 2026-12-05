// HUD de partida (sección 13): arriba a la izquierda el equipo, arriba en el centro los avisos, arriba a la derecha
// el minimapa y debajo la información de partida y el surge, abajo en el centro las eliminaciones y los PTS,
// abajo a la izquierda vida y escudo, abajo a la derecha el inventario (inventarioHud). Y la ayuda de controles.

import { Personaje } from "../sim/personaje";
import { Mundo } from "../world/mundo";
import { Tormenta } from "../sim/tormenta";
import { ESCALA_RELOJ } from "../data/tormenta";
import type { Accion } from "../game/entrada";

const relojTxt = (s: number) => { const t = Math.max(0, Math.ceil(s)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`; };
/** Iconos del HUD (SVG con el color del texto). */
const svg = (d: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
export const ICONO = {
  reloj: svg(`<circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="2.6"/><path d="M12 7.5V12l3 2" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>`),
  persona: svg(`<circle cx="12" cy="7" r="4.5" fill="currentColor"/><path d="M3.5 22c0-5 3.8-8.5 8.5-8.5s8.5 3.5 8.5 8.5z" fill="currentColor"/>`),
  mira: svg(`<circle cx="12" cy="12" r="7" fill="none" stroke="currentColor" stroke-width="2.6"/><path d="M12 1.5v6M12 16.5v6M1.5 12h6M16.5 12h6" stroke="currentColor" stroke-width="2.6"/>`),
};

export class Hud {
  private dep: HTMLDivElement;
  private zona: HTMLDivElement;
  private aviso: HTMLDivElement;
  private mira: HTMLDivElement;
  private verDep = false;
  private fps = 60;
  private zonaActual = "";
  private tZona = 0;
  private infoTormenta: HTMLDivElement;
  private barras: HTMLDivElement;
  private vidaBarra: HTMLDivElement;
  private vidaTexto: HTMLDivElement;
  private escudoBarra: HTMLDivElement;
  private escudoTexto: HTMLDivElement;
  private velo: HTMLDivElement;
  private muerte: HTMLDivElement;
  private golpes: HTMLDivElement;

  private botonControles: HTMLButtonElement;
  private botonMenu: HTMLButtonElement;
  private indic: HTMLDivElement;
  private feed: HTMLDivElement;
  private equipo: HTMLDivElement;
  private anuncioDiv: HTMLDivElement;
  private tAnuncio = 0;
  private ptsDiv: HTMLDivElement;

  constructor(raiz: HTMLElement) {
    const div = (cls: string, html = "") => { const d = document.createElement("div"); d.className = cls; d.innerHTML = html; raiz.appendChild(d); return d; };
    this.mira = div("mira");
    this.dep = div("depuracion");
    this.dep.style.display = "none";
    this.zona = div("zona");
    this.aviso = div("aviso-clic", "Haz clic para jugar");
    this.velo = div("velo-tormenta");
    this.infoTormenta = div("info-tormenta");
    this.barras = div("barras",
      `<div class="barra-fila"><div class="barra escudo"><div class="relleno"></div></div><span class="num"></span></div>` +
      `<div class="barra-fila"><div class="barra vida"><div class="relleno"></div></div><span class="num"></span></div>`);
    [this.escudoBarra, this.vidaBarra] = [...this.barras.querySelectorAll<HTMLDivElement>(".relleno")];
    [this.escudoTexto, this.vidaTexto] = [...this.barras.querySelectorAll<HTMLDivElement>(".num")];
    this.golpes = div("golpes");
    this.indic = div("indicacion");
    this.feed = div("feed-elim");
    this.equipo = div("equipo");
    this.equipo.style.display = "none";
    this.anuncioDiv = div("anuncio");
    this.ptsDiv = div("pts");
    this.muerte = div("muerte", "");
    this.muerte.style.display = "none";

    this.botonControles = document.createElement("button");
    this.botonControles.className = "boton-controles";
    this.botonControles.textContent = "⚙ Controles";
    raiz.appendChild(this.botonControles);
    this.botonMenu = document.createElement("button");
    this.botonMenu.className = "boton-controles boton-menu";
    this.botonMenu.textContent = "☰ Menú";
    raiz.appendChild(this.botonMenu);
  }

  /** Teclas que se recuerdan con el juego en pausa (la lista completa está en el panel de controles). */
  private teclas: (a: Accion) => string = () => "";
  ayudaControles(t: (a: Accion) => string) { this.teclas = t; }

  /** Aviso grande arriba en el centro (cambio de fase, surge) durante unos segundos. */
  anuncio(html: string, s = 4) {
    this.anuncioDiv.innerHTML = html;
    this.tAnuncio = s;
  }

  /** PTS del torneo en directo (abajo en el centro); "" lo oculta. */
  pts(html: string) {
    this.ptsDiv.style.display = html ? "" : "none";
    if (html && this.ptsDiv.innerHTML !== html) this.ptsDiv.innerHTML = html;
  }

  /** Qué hace el botón "⚙ Controles". */
  alPulsarControles(f: () => void) { this.botonControles.onclick = (ev) => { ev.stopPropagation(); f(); }; }
  alPulsarMenu(f: () => void) { this.botonMenu.onclick = (ev) => { ev.stopPropagation(); f(); }; }

  /** Mensaje de ayuda contextual en la parte baja de la pantalla ("" lo oculta). */
  indicacion(html: string) {
    if (this.indic.innerHTML !== html) this.indic.innerHTML = html;
    this.indic.style.display = html ? "" : "none";
  }

  /** Número de daño recibido que sube y se desvanece. */
  golpe(n: number) {
    const d = document.createElement("div");
    d.className = "golpe";
    d.textContent = "−" + n;
    d.style.left = 48 + Math.random() * 4 + "%";
    this.golpes.appendChild(d);
    setTimeout(() => d.remove(), 900);
  }

  /** Información del equipo arriba a la izquierda: vida, escudo, nombre, kills y estado de cada uno ([] lo oculta). */
  miembros(l: { nombre: string; vida: number; escudo: number; kills: number; estado: string; seguido?: boolean }[]) {
    this.equipo.style.display = l.length ? "" : "none";
    const html = l.map((c) => `<div class="miembro${c.seguido ? " seguido" : ""}"><div class="nombre">${c.nombre}<span>${c.estado ? c.estado + " · " : ""}${ICONO.mira}${c.kills}</span></div>` +
      `<div class="mini escudo"><div style="width:${c.escudo}%"></div></div><div class="mini vida"><div style="width:${c.vida}%"></div></div></div>`).join("");
    if (this.equipo.innerHTML !== html) this.equipo.innerHTML = html;
  }

  /** Mensaje final (eliminado o victoria); null lo oculta. */
  resultado(html: string | null) {
    this.muerte.style.display = html ? "" : "none";
    if (html && this.muerte.innerHTML !== html) this.muerte.innerHTML = html;
  }

  /** Aviso de eliminación abajo en el centro (resaltado si te afecta). */
  eliminacion(html: string, mia: boolean) {
    const d = document.createElement("div");
    d.className = "elim" + (mia ? " mia" : "");
    d.innerHTML = html;
    this.feed.appendChild(d);
    while (this.feed.children.length > 5) this.feed.firstElementChild!.remove();
    setTimeout(() => d.remove(), 6000);
  }

  /**
   * Bajo el minimapa: reloj de la tormenta (blanco en espera, morado cerrándose), vivos y eliminaciones; y el surge
   * solo cuando hay aviso o está activo (con el above / below del que se mira).
   */
  partida(p: { vida: number; escudo: number; vivo: boolean; pos: { x: number; z: number } }, t: Tormenta, camX: number, camZ: number, vivos: number, kills: number,
    surge: { estado: "aviso" | "activo"; limite: number; margen: number } | null) {
    this.vidaBarra.style.width = p.vida + "%";
    this.escudoBarra.style.width = p.escudo + "%";
    this.vidaTexto.textContent = String(Math.ceil(p.vida));
    this.escudoTexto.textContent = String(Math.ceil(p.escudo));
    this.velo.style.opacity = t.fuera(camX, camZ) ? "1" : "0";
    const cerrando = t.estado === "cierre";
    const reloj = t.estado === "final" ? "" : `<span class="dato reloj${cerrando ? " cerrando" : ""}" title="${cerrando ? "La tormenta se está cerrando" : "La tormenta se cierra en"}">${ICONO.reloj}${relojTxt(t.restante * ESCALA_RELOJ)}</span>`;
    let html = `<div class="fila-info">${reloj}<span class="dato" title="Jugadores vivos">${ICONO.persona}${vivos}</span><span class="dato" title="Eliminaciones">${ICONO.mira}${kills}</span></div>`;
    if (surge) {
      const m = surge.margen === Infinity ? "" : surge.margen >= 0 ? `<span class="above">▲ ${Math.round(surge.margen)}</span>` : `<span class="below">▼ ${Math.round(-surge.margen)}</span>`;
      html += `<div class="surge ${surge.estado}">SURGE${surge.estado === "aviso" ? " (aviso)" : ""} · ${surge.limite} ${m}</div>`;
    }
    if (this.infoTormenta.innerHTML !== html) this.infoTormenta.innerHTML = html;
  }

  alternarDepuracion() { this.verDep = !this.verDep; this.dep.style.display = this.verDep ? "" : "none"; }

  /** Con el modo coach no hay mira ni clic para jugar. */
  coach = false;

  actualizar(dt: number, p: Personaje, libre: boolean, mundo: Mundo, bloqueado: boolean, info: { calls: number; triangles: number }) {
    this.fps += (1 / Math.max(dt, 1e-4) - this.fps) * 0.05;
    this.aviso.style.display = bloqueado ? "none" : "";
    const t = this.teclas;
    const html = this.coach
      ? `Haz clic para girar la cámara con el ratón<small><b>${t("ordenes")}</b> órdenes · <b>${t("vistaCoach")}</b> cámara · <b>${t("jugadorAnterior")} ${t("jugadorSiguiente")}</b> jugador · <b>${t("velocidad")}</b> velocidad · <b>${t("clasificacion")}</b> clasificación · <b>${t("menu")}</b> menú · <b>${t("controles")}</b> todos los controles</small>`
      : `Haz clic para jugar<small><b>${t("menu")}</b> menú · <b>${t("clasificacion")}</b> clasificación · <b>${t("minimapa")}</b> mapa · <b>${t("reiniciar")}</b> siguiente partida · <b>${t("coach")}</b> modo coach · <b>${t("controles")}</b> todos los controles</small>`;
    if (this.aviso.innerHTML !== html) this.aviso.innerHTML = html;
    this.tAnuncio -= dt;
    this.anuncioDiv.style.opacity = this.tAnuncio > 0 ? "1" : "0";

    this.botonControles.style.display = bloqueado ? "none" : "";   // los controles se ven solo con el juego en pausa
    this.botonMenu.style.display = bloqueado ? "none" : "";
    this.mira.style.display = "none";   // la mira la dibuja el HUD del inventario según el objeto

    // zona: spot más cercano dentro de su radio
    const j = mundo.datos.json;
    let zona = "";
    for (const s of j.spots) if (Math.max(Math.abs(p.pos.x - s.x), Math.abs(p.pos.z - s.z)) < s.mitad + 8) zona = s.nombre;
    if (zona && zona !== this.zonaActual) { this.zona.textContent = zona; this.tZona = 3; }
    this.zonaActual = zona;
    this.tZona -= dt;
    this.zona.style.opacity = this.tZona > 0 ? "1" : "0";

    if (this.verDep) {
      const estado = p.nadando ? "nadando" : !p.enSuelo ? "en el aire" : p.agachado ? "agachado" : "en el suelo";
      this.dep.textContent =
        `FPS ${this.fps.toFixed(0)}  ·  ${info.calls} llamadas  ·  ${(info.triangles / 1e6).toFixed(2)} M triángulos\n` +
        `Posición ${p.pos.x.toFixed(1)}, ${p.pos.z.toFixed(1)}  ·  altura ${p.pos.y.toFixed(1)} m\n` +
        `Velocidad ${p.velocidadHorizontal.toFixed(1)} m/s  ·  ${estado}${libre ? "  ·  CÁMARA LIBRE" : ""}\n` +
        `Piezas ${mundo.piezas.length}  ·  colisionadores ${mundo.colision.cols.length}`;
    }
  }
}
