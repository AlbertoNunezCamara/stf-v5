// Menú del prototipo (Hito 7): elegir modo y formato, tipo de torneo, editar los 20 jugadores y la tabla de
// puntuación, y borrar lo guardado. Se abre al arrancar y con la tecla del menú. Lo editado es un borrador:
// se aplica (y se guarda) al empezar un torneo nuevo.

import { Config, STATS, configPorDefecto, validarConfig, mismaConfig, copiaConfig, PUNTOS_POR_DEFECTO, JUGADORES_POR_DEFECTO } from "../data/config";
import { PERSONALIDADES, Personalidad } from "../data/bots";
import { TORNEOS, IdTorneo } from "../data/torneo";

export interface AccionesMenu {
  /** Aplica la configuración y empieza un torneo nuevo. */
  empezar(c: Config): void;
  /** Cierra el menú y sigue con lo que había. */
  continuar(): void;
  controles(): void;
  /** Texto del torneo en curso ("" si no hay). */
  estadoTorneo(): string;
  borrar(que: "estadisticas" | "progreso" | "todo"): void;
}

type Pestana = "jugar" | "jugadores" | "puntos" | "datos";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const hex = (n: number) => "#" + n.toString(16).padStart(6, "0");
const nivel = (s: { aim: number; build: number; edit: number; decisiones: number }) => Math.round(s.aim * 0.4 + s.build * 0.2 + s.edit * 0.15 + s.decisiones * 0.25);

export class Menu {
  private div: HTMLDivElement;
  private cuerpo: HTMLDivElement;
  private aviso: HTMLDivElement;
  private pestanas = new Map<Pestana, HTMLButtonElement>();
  private pestana: Pestana = "jugar";
  private borrador: Config;
  abierto = false;

  constructor(raiz: HTMLElement, private aplicada: () => Config, private acc: AccionesMenu) {
    this.borrador = copiaConfig(aplicada());
    this.div = document.createElement("div");
    this.div.className = "menu";
    this.div.style.display = "none";
    this.div.innerHTML = `<div class="menu-caja"><div class="menu-cab"><div><h1>STF V5</h1><div class="sub">Simulador de torneos battle royale · 20 jugadores</div></div><div class="menu-pestanas"></div></div><div class="menu-cuerpo"></div><div class="menu-aviso"></div><div class="menu-pie"></div></div>`;
    raiz.appendChild(this.div);
    this.cuerpo = this.div.querySelector(".menu-cuerpo")!;
    this.aviso = this.div.querySelector(".menu-aviso")!;
    const cab = this.div.querySelector(".menu-pestanas")!;
    for (const [p, t] of [["jugar", "Jugar"], ["jugadores", "Jugadores"], ["puntos", "Puntuación"], ["datos", "Datos guardados"]] as [Pestana, string][]) {
      const b = this.boton(t, "pestana", () => { this.pestana = p; this.pintar(); });
      this.pestanas.set(p, b); cab.appendChild(b);
    }
    const pie = this.div.querySelector(".menu-pie")!;
    pie.append(
      this.boton("Controles", "boton-orden", () => this.acc.controles()),
      this.boton("Continuar", "boton-orden continuar", () => this.acc.continuar()),
      this.boton("Empezar torneo nuevo", "boton-listo", () => { this.borrador = validarConfig(this.borrador); this.acc.empezar(copiaConfig(this.borrador)); }),
    );
    // el menú se lleva sus propias teclas (escribir nombres no mueve al jugador)
    this.div.addEventListener("keydown", (e) => e.stopPropagation());
    window.addEventListener("keydown", (e) => { if (this.abierto && e.code === "Escape" && this.acc.estadoTorneo()) this.acc.continuar(); }, true);
  }

  private boton(texto: string, cls: string, f: () => void): HTMLButtonElement {
    const b = document.createElement("button");
    b.className = cls; b.textContent = texto;
    b.onclick = (ev) => { ev.stopPropagation(); f(); };
    return b;
  }

  abrir() {
    this.borrador = copiaConfig(this.aplicada());
    this.abierto = true;
    this.div.style.display = "";
    this.pintar();
  }

  cerrar() { this.abierto = false; this.div.style.display = "none"; }

  /** Avisos de abajo: torneo en curso y cambios sin aplicar. */
  private pintarAviso() {
    const estado = this.acc.estadoTorneo();
    const cambios = !mismaConfig(validarConfig(this.borrador), this.aplicada());
    this.aviso.innerHTML = (estado ? `<span>${estado}</span>` : "") + (cambios ? `<span class="cambios">Hay cambios sin aplicar: se aplican (y se guardan) al empezar un torneo nuevo.</span>` : "");
    this.div.querySelector<HTMLButtonElement>(".continuar")!.style.display = estado ? "" : "none";
  }

  private pintar() {
    for (const [p, b] of this.pestanas) b.classList.toggle("activo", p === this.pestana);
    const c = this.borrador;
    this.cuerpo.innerHTML = "";
    if (this.pestana === "jugar") this.pintarJugar(c);
    else if (this.pestana === "jugadores") this.pintarJugadores(c);
    else if (this.pestana === "puntos") this.pintarPuntos(c);
    else this.pintarDatos();
    this.pintarAviso();
  }

  /** Grupo de botones de los que se elige uno. */
  private opciones<T>(titulo: string, valores: [T, string, string?][], actual: T, f: (v: T) => void) {
    const g = document.createElement("div");
    g.className = "menu-grupo";
    g.innerHTML = `<div class="titulo-orden">${titulo}</div>`;
    const fila = document.createElement("div");
    fila.className = "menu-opciones";
    for (const [v, t, d] of valores) {
      const b = this.boton("", "menu-opcion" + (v === actual ? " activo" : ""), () => { f(v); this.pintar(); });
      b.innerHTML = `<b>${t}</b>${d ? `<span>${d}</span>` : ""}`;
      fila.appendChild(b);
    }
    g.appendChild(fila);
    this.cuerpo.appendChild(g);
  }

  private pintarJugar(c: Config) {
    this.opciones<Config["modo"]>("Modo", [["jugador", "Jugador", "Juegas tú en tercera persona contra 19 bots"], ["coach", "Coach", "Entrenas a un jugador: cámaras, velocidad y órdenes"]], c.modo, (v) => { c.modo = v; });
    this.opciones("Formato", [[false, "Solos", "20 equipos de 1"], [true, "Dúos", "10 equipos de 2, con reboot"]], c.duos, (v) => { c.duos = v; });
    this.opciones("Torneo", (Object.keys(TORNEOS) as IdTorneo[]).map((k) => [k, TORNEOS[k].nombre, TORNEOS[k].descripcion] as [IdTorneo, string, string]), c.torneo, (v) => { c.torneo = v; });
    const g = document.createElement("div");
    g.className = "menu-grupo menu-filas";
    const pareja = c.jugadores[c.elegido ^ 1];
    g.innerHTML = `<label>Partidas por torneo <input type="number" min="1" max="12" value="${c.partidas}" data-k="partidas"></label>` +
      `<label>${c.modo === "coach" ? "Jugador que entrenas" : "Juegas en el sitio de"} <select data-k="elegido">${c.jugadores.map((j, i) => `<option value="${i}"${i === c.elegido ? " selected" : ""}>${esc(j.nombre)} (nivel ${nivel(j.stats)})</option>`).join("")}</select></label>` +
      (c.duos ? `<span class="sub">Compañero en dúos: <b>${esc(pareja.nombre)}</b> (las parejas van por orden en la lista de jugadores)</span>` : "") +
      (c.modo === "jugador" ? `<label>Tu nombre <input type="text" maxlength="16" value="${esc(c.nombre)}" data-k="nombre"></label>` : "");
    g.addEventListener("change", (e) => {
      const t = e.target as HTMLInputElement | HTMLSelectElement;
      if (t.dataset.k === "partidas") c.partidas = Number(t.value);
      else if (t.dataset.k === "elegido") c.elegido = Number(t.value);
      else if (t.dataset.k === "nombre") c.nombre = t.value;
      this.pintar();
    });
    this.cuerpo.appendChild(g);
  }

  private pintarJugadores(c: Config) {
    const pers = Object.keys(PERSONALIDADES) as Personalidad[];
    const t = document.createElement("table");
    t.className = "menu-tabla";
    t.innerHTML = `<tr><th>#</th><th></th><th>Nombre</th>${STATS.map((s) => `<th>${s.nombre}</th>`).join("")}<th>Personalidad</th><th>Disciplina</th><th>Nivel</th></tr>` +
      c.jugadores.map((j, i) => `<tr class="${c.duos && Math.floor(i / 2) % 2 ? "par" : ""}${i === c.elegido ? " elegido" : ""}"><td>${i + 1}</td><td><i class="color" style="background:${hex(j.camiseta)}"></i></td>` +
        `<td><input type="text" maxlength="16" value="${esc(j.nombre)}" data-i="${i}" data-k="nombre"></td>` +
        STATS.map((s) => `<td><input type="number" min="0" max="100" value="${j.stats[s.k]}" data-i="${i}" data-k="${s.k}"></td>`).join("") +
        `<td><select data-i="${i}" data-k="personalidad">${pers.map((p) => `<option value="${p}"${p === j.personalidad ? " selected" : ""}>${PERSONALIDADES[p].nombre}</option>`).join("")}</select></td>` +
        `<td><input type="number" min="0" max="100" value="${j.disciplina}" data-i="${i}" data-k="disciplina"></td><td class="nivel">${nivel(j.stats)}</td></tr>`).join("");
    t.addEventListener("change", (e) => {
      const el = e.target as HTMLInputElement | HTMLSelectElement, i = Number(el.dataset.i), k = el.dataset.k!, j = c.jugadores[i];
      if (k === "nombre") j.nombre = el.value;
      else if (k === "personalidad") j.personalidad = el.value as Personalidad;
      else if (k === "disciplina") j.disciplina = Number(el.value);
      else (j.stats as unknown as Record<string, number>)[k] = Math.max(0, Math.min(100, Number(el.value) || 0));
      el.closest("tr")!.querySelector(".nivel")!.textContent = String(nivel(j.stats));
      this.pintarAviso();
    });
    const ayuda = document.createElement("div");
    ayuda.className = "sub";
    ayuda.innerHTML = `Stats de 0 a 100. Nivel = Aim × 0,4 + Build × 0,2 + Edit × 0,15 + Decisiones × 0,25 (es la fama que los demás conocen). La disciplina decide cuánto hacen caso al coach. En dúos las parejas van por orden: 1 con 2, 3 con 4…`;
    const pie = document.createElement("div");
    pie.className = "fila-botones";
    pie.append(this.boton("Restablecer los jugadores", "boton-orden", () => { c.jugadores = copiaConfig(JUGADORES_POR_DEFECTO); this.pintar(); }));
    this.cuerpo.append(ayuda, t, pie);
  }

  private pintarPuntos(c: Config) {
    const tabla = (titulo: string, l: number[], k: "solos" | "duos") =>
      `<div><div class="titulo-orden">${titulo}</div><table class="menu-tabla puntos"><tr><th>Puesto</th><th>Puntos</th></tr>` +
      l.map((v, i) => `<tr><td>${i + 1}.º</td><td><input type="number" min="0" max="999" value="${v}" data-k="${k}" data-i="${i}"></td></tr>`).join("") + `</table></div>`;
    const d = document.createElement("div");
    d.className = "menu-puntos";
    d.innerHTML = tabla("Solos", c.puntos.solos, "solos") + tabla("Dúos (por equipo)", c.puntos.duos, "duos") +
      `<div><div class="titulo-orden">Eliminación</div><label>Puntos por cada eliminación <input type="number" min="0" max="99" value="${c.puntos.eliminacion}" data-k="eliminacion"></label>` +
      `<p class="sub">Los bots también deciden con esta tabla si les compensa pelear o jugar a posición. Cada torneo guarda la tabla con la que empezó.</p></div>`;
    d.addEventListener("change", (e) => {
      const el = e.target as HTMLInputElement, v = Math.max(0, Number(el.value) || 0);
      if (el.dataset.k === "eliminacion") c.puntos.eliminacion = v;
      else c.puntos[el.dataset.k as "solos" | "duos"][Number(el.dataset.i)] = v;
      this.pintarAviso();
    });
    const pie = document.createElement("div");
    pie.className = "fila-botones";
    pie.append(this.boton("Restablecer la tabla", "boton-orden", () => { c.puntos = copiaConfig(PUNTOS_POR_DEFECTO); this.pintar(); }));
    this.cuerpo.append(d, pie);
  }

  private pintarDatos() {
    const d = document.createElement("div");
    d.className = "menu-grupo";
    d.innerHTML = `<p>Todo se guarda en este navegador: la configuración (modo, formato, torneo, jugadores y puntos), el torneo en curso, las estadísticas de cada jugador, el conocimiento de los spots y la compenetración de los dúos, las órdenes del coach y los controles.</p>`;
    const fila = document.createElement("div");
    fila.className = "fila-botones";
    const pedir = (txt: string, que: "estadisticas" | "progreso" | "todo") => () => { if (confirm(txt + "\n\nNo se puede deshacer.")) this.acc.borrar(que); };
    fila.append(
      this.boton("Borrar las estadísticas", "boton-orden", pedir("¿Borrar las estadísticas acumuladas de todos los jugadores?", "estadisticas")),
      this.boton("Borrar spots y compenetración", "boton-orden", pedir("¿Borrar el conocimiento de los spots y la compenetración de los dúos?", "progreso")),
      this.boton("Borrar todo", "boton-orden peligro", pedir("¿Borrar todo lo guardado (configuración, torneo, estadísticas, progreso, órdenes y controles)? La página se recargará.", "todo")),
      this.boton("Volver a la configuración por defecto", "boton-orden", () => { this.borrador = configPorDefecto(); this.pestana = "jugar"; this.pintar(); }),
    );
    d.appendChild(fila);
    this.cuerpo.appendChild(d);
  }
}
