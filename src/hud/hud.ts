// HUD del Hito 1: mira, nombre de la zona al entrar, ayuda de controles y datos de depuración.
// (El HUD completo de partida llega en el Hito 6.)

import { Personaje } from "../sim/personaje";
import { Mundo } from "../world/mundo";

export class Hud {
  private dep: HTMLDivElement;
  private zona: HTMLDivElement;
  private aviso: HTMLDivElement;
  private mira: HTMLDivElement;
  private verDep = true;
  private fps = 60;
  private zonaActual = "";
  private tZona = 0;

  constructor(raiz: HTMLElement) {
    const div = (cls: string, html = "") => { const d = document.createElement("div"); d.className = cls; d.innerHTML = html; raiz.appendChild(d); return d; };
    this.mira = div("mira");
    this.dep = div("depuracion");
    this.zona = div("zona");
    this.aviso = div("aviso-clic", "Haz clic para jugar");
    div("ayuda", "<b>WASD</b> moverse · <b>Shift</b> sprint · <b>Espacio</b> saltar · <b>Ctrl / C</b> agacharse<br>" +
      "<b>V</b> cámara libre (Espacio/Ctrl sube/baja) · <b>T</b> ir al siguiente spot · <b>F3</b> datos · <b>Esc</b> soltar ratón");
  }

  alternarDepuracion() { this.verDep = !this.verDep; this.dep.style.display = this.verDep ? "" : "none"; }

  actualizar(dt: number, p: Personaje, libre: boolean, mundo: Mundo, bloqueado: boolean, info: { calls: number; triangles: number }) {
    this.fps += (1 / Math.max(dt, 1e-4) - this.fps) * 0.05;
    this.aviso.style.display = bloqueado ? "none" : "";
    this.mira.style.display = libre ? "none" : "";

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
