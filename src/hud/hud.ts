// HUD de partida (sección 13): arriba a la izquierda el equipo, arriba en el centro los avisos, arriba a la derecha
// el minimapa y debajo la información de partida y el surge, abajo en el centro las eliminaciones y los PTS,
// abajo a la izquierda vida y escudo, abajo a la derecha el inventario (inventarioHud). Y la ayuda de controles.

import { Personaje } from "../sim/personaje";
import { Mundo } from "../world/mundo";
import { Tormenta } from "../sim/tormenta";
import { FASES, ESCALA_RELOJ } from "../data/tormenta";
import type { Accion } from "../game/entrada";

const reloj = (s: number) => { const t = Math.max(0, Math.ceil(s)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`; };
const RUMBOS = ["N", "NE", "E", "SE", "S", "SO", "O", "NO"];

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
  private ayuda: HTMLDivElement;
  private botonControles: HTMLButtonElement;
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
    this.ayuda = div("ayuda");
    this.botonControles = document.createElement("button");
    this.botonControles.className = "boton-controles";
    this.botonControles.textContent = "⚙ Controles";
    raiz.appendChild(this.botonControles);
  }

  /** Ayuda de controles con las teclas asignadas (t da el nombre de la tecla de cada acción). */
  ayudaControles(t: (a: Accion) => string) {
    const b = (a: Accion) => `<b>${t(a)}</b>`;
    const mov = (["adelante", "izquierda", "atras", "derecha"] as Accion[]).map(t).join("");
    const casillas = (["casilla1", "casilla2", "casilla3", "casilla4", "casilla5"] as Accion[]).map(t).join(" ");
    this.ayuda.innerHTML =
      `<b>${mov.length === 4 ? mov : (["adelante", "izquierda", "atras", "derecha"] as Accion[]).map(t).join(" ")}</b> moverse · ${b("sprint")} sprint · ${b("saltar")} saltar · ${b("agachar")} agacharse<br>` +
      `${b("muro")} muro · ${b("suelo")} suelo · ${b("rampa")} rampa · ${b("cono")} cono · ${b("apuntar")} (construyendo) cambiar material · ${b("editar")} editar (clic en casillas, ${b("editar")} confirma, ${b("recargar")} la deja entera)<br>` +
      `${b("disparar")} disparar / pico · ${b("apuntar")} apuntar · ${b("recargar")} recargar · ${b("interactuar")} recoger / abrir cofre · ${b("pico")} pico · <b>${casillas}</b>, ${b("siguiente")} y ${b("anterior")} casillas · ${b("inventario")} inventario<br>` +
      `${b("camaraLibre")} cámara libre (${b("subir")} / ${b("bajar")} sube y baja) · ${b("teletransporte")} ir al siguiente spot · ${b("reiniciar")} siguiente partida · ${b("formato")} solos/dúos · ${b("torneo")} tipo de torneo · ${b("depuracion")} datos · ${b("controles")} controles · <b>Esc</b> soltar ratón<br>` +
      `${b("clasificacion")} clasificación y estadísticas · ${b("minimapa")} minimapa grande · ${b("coach")} <b>modo coach</b>: ${b("ordenes")} órdenes · ${b("vistaCoach")} cámara · ${b("jugadorAnterior")} ${b("jugadorSiguiente")} jugador · ${b("velocidad")} velocidad`;
  }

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
    const html = l.map((c) => `<div class="miembro${c.seguido ? " seguido" : ""}"><div class="nombre">${c.nombre}<span>✖ ${c.kills}${c.estado ? " · " + c.estado : ""}</span></div>` +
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

  partida(p: { vida: number; escudo: number; vivo: boolean; pos: { x: number; z: number } }, t: Tormenta, tiempo: number, camX: number, camZ: number, vivos = 1, kills = 0, surge = "") {
    this.vidaBarra.style.width = p.vida + "%";
    this.escudoBarra.style.width = p.escudo + "%";
    this.vidaTexto.textContent = String(Math.ceil(p.vida));
    this.escudoTexto.textContent = String(Math.ceil(p.escudo));
    this.velo.style.opacity = t.fuera(camX, camZ) ? "1" : "0";

    const fase = Math.min(t.fase + 1, FASES.length);
    let linea: string;
    if (t.estado === "previa") linea = `La tormenta aparece en ${reloj(t.restante * ESCALA_RELOJ)}`;
    else if (t.estado === "espera") linea = `Fase ${fase} · la tormenta se cierra en <b>${reloj(t.restante * ESCALA_RELOJ)}</b>`;
    else if (t.estado === "cierre") linea = `Fase ${fase} · <b class="cerrando">la tormenta se está cerrando</b> · ${reloj(t.restante * ESCALA_RELOJ)}`;
    else linea = "La tormenta se ha cerrado del todo";
    // distancia y rumbo hasta la próxima zona segura
    const obj = t.estado === "final" ? t.actual : t.siguiente;
    const dx = obj.x - p.pos.x, dz = obj.z - p.pos.z;
    const dist = Math.hypot(dx, dz) - obj.r;
    let zona = "Dentro de la próxima zona segura";
    if (dist > 0) {
      const ang = Math.atan2(dx, -dz);   // 0 = norte (−z), sentido horario
      zona = `Próxima zona segura a <b>${Math.ceil(dist)} m</b> al ${RUMBOS[((Math.round(ang / (Math.PI / 4)) % 8) + 8) % 8]}`;
    }
    this.infoTormenta.innerHTML = `<div>${linea}</div><div class="sub">${zona} · daño ${t.dano}/s · surge ${t.limiteSurge}</div>` +
      `<div class="sub">Tiempo de partida ${reloj(tiempo * ESCALA_RELOJ)}</div>` +
      `<div class="vivos">👤 ${vivos} vivos · ✖ ${kills} eliminaciones</div>` + surge;
  }

  alternarDepuracion() { this.verDep = !this.verDep; this.dep.style.display = this.verDep ? "" : "none"; }

  /** Con el modo coach no hay mira ni clic para jugar. */
  coach = false;

  actualizar(dt: number, p: Personaje, libre: boolean, mundo: Mundo, bloqueado: boolean, info: { calls: number; triangles: number }) {
    this.fps += (1 / Math.max(dt, 1e-4) - this.fps) * 0.05;
    this.aviso.style.display = bloqueado ? "none" : "";
    this.aviso.textContent = this.coach ? "Haz clic para mover la cámara con el ratón" : "Haz clic para jugar";
    this.tAnuncio -= dt;
    this.anuncioDiv.style.opacity = this.tAnuncio > 0 ? "1" : "0";
    this.ayuda.style.display = bloqueado ? "none" : "";
    this.botonControles.style.display = bloqueado ? "none" : "";   // los controles se ven solo con el juego en pausa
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
