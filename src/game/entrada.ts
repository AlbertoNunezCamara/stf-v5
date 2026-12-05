// Entrada de teclado y ratón con acciones configurables.
// Admite cualquier tecla, los 5 botones del ratón (incluidos los laterales) y la rueda (arriba / abajo).

export type Accion =
  | "adelante" | "atras" | "izquierda" | "derecha" | "saltar" | "agachar" | "sprint"
  | "camaraLibre" | "subir" | "bajar" | "teletransporte" | "depuracion" | "reiniciar" | "formato" | "torneo" | "controles"
  | "disparar" | "recargar" | "interactuar" | "pico" | "casilla1" | "casilla2" | "casilla3" | "casilla4" | "casilla5"
  | "siguiente" | "anterior" | "inventario" | "apuntar"
  | "muro" | "suelo" | "rampa" | "cono" | "editar"
  | "menu" | "coach" | "vistaCoach" | "jugadorSiguiente" | "jugadorAnterior" | "velocidad" | "ordenes" | "clasificacion" | "minimapa";

/** Códigos: los de KeyboardEvent.code, "Raton0".."Raton4" y "RuedaArriba" / "RuedaAbajo". */
export const CONTROLES_POR_DEFECTO: Record<Accion, string[]> = {
  adelante: ["KeyW"],
  atras: ["KeyS"],
  izquierda: ["KeyA"],
  derecha: ["KeyD"],
  saltar: ["Space"],
  agachar: ["ControlLeft"],
  sprint: ["ShiftLeft"],
  camaraLibre: ["F8"],
  subir: ["Space"],
  bajar: ["ControlLeft"],
  teletransporte: ["KeyT"],
  depuracion: ["F3"],
  reiniciar: ["KeyP"],
  formato: ["F2"],
  torneo: ["F4"],
  controles: ["F10"],
  disparar: ["Raton0"],
  recargar: ["KeyR"],
  interactuar: ["KeyE"],
  pico: ["KeyF"],
  casilla1: ["Digit1"], casilla2: ["Digit2"], casilla3: ["Digit3"], casilla4: ["Digit4"], casilla5: ["Digit5"],
  siguiente: ["RuedaAbajo"],
  anterior: ["RuedaArriba"],
  inventario: ["Tab", "KeyI"],
  apuntar: ["Raton2"],
  muro: ["KeyQ"], suelo: ["KeyZ"], rampa: ["KeyC"], cono: ["KeyV"], editar: ["KeyG"],
  menu: ["F1"], coach: ["F6"], vistaCoach: ["F7"], jugadorSiguiente: ["ArrowRight"], jugadorAnterior: ["ArrowLeft"], velocidad: ["KeyX"],
  ordenes: ["KeyO"], clasificacion: ["KeyL"], minimapa: ["KeyM"],
};

export const NOMBRE_ACCION: Record<Accion, string> = {
  adelante: "Adelante", atras: "Atrás", izquierda: "Izquierda", derecha: "Derecha", saltar: "Saltar", agachar: "Agacharse",
  sprint: "Sprint", camaraLibre: "Cámara libre", subir: "Subir (cámara libre)", bajar: "Bajar (cámara libre)",
  teletransporte: "Ir al siguiente spot (pruebas)", depuracion: "Datos de depuración", reiniciar: "Reiniciar partida (pruebas)", formato: "Cambiar entre solos y dúos", torneo: "Cambiar el tipo de torneo", controles: "Abrir los controles",
  disparar: "Disparar / golpear", recargar: "Recargar", interactuar: "Recoger / abrir cofre", pico: "Pico",
  casilla1: "Casilla 1", casilla2: "Casilla 2", casilla3: "Casilla 3", casilla4: "Casilla 4", casilla5: "Casilla 5",
  siguiente: "Casilla siguiente", anterior: "Casilla anterior", inventario: "Inventario", apuntar: "Apuntar (en construcción: cambiar material)",
  muro: "Construir muro", suelo: "Construir suelo", rampa: "Construir rampa", cono: "Construir cono", editar: "Editar",
  menu: "Menú", coach: "Modo coach / modo jugador", vistaCoach: "Coach: cambiar de cámara", jugadorSiguiente: "Coach: siguiente jugador", jugadorAnterior: "Coach: jugador anterior",
  velocidad: "Coach: velocidad x1 / x2 / x4", ordenes: "Coach: órdenes", clasificacion: "Clasificación y estadísticas", minimapa: "Minimapa grande",
};

const CLAVE_GUARDADO = "stf5_controles";
const CLAVE_SENSIBILIDAD = "stf5_sensibilidad";
export const SENSIBILIDAD_POR_DEFECTO = 0.0022;
/** Teclas máximas por acción (principal y secundaria). */
export const RANURAS = 2;

/** Acciones que pueden compartir tecla (la cámara libre usa saltar/agacharse para subir/bajar). */
const COMPATIBLES: Accion[][] = [["saltar", "subir"], ["agachar", "bajar"]];
const compatibles = (a: Accion, b: Accion) => COMPATIBLES.some((g) => g.includes(a) && g.includes(b));

const NOMBRES_CODIGO: Record<string, string> = {
  Space: "Espacio", ShiftLeft: "Shift", ShiftRight: "Shift dcho.", ControlLeft: "Ctrl", ControlRight: "Ctrl dcho.",
  AltLeft: "Alt", AltRight: "Alt Gr", Tab: "Tab", CapsLock: "Bloq Mayús", Enter: "Intro", Backspace: "Retroceso",
  Delete: "Supr", Insert: "Insert", Home: "Inicio", End: "Fin", PageUp: "Re Pág", PageDown: "Av Pág",
  ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→", Backquote: "º", Minus: "'", Equal: "¡",
  BracketLeft: "`", BracketRight: "+", Semicolon: "Ñ", Quote: "´", Backslash: "Ç", IntlBackslash: "<", Comma: ",", Period: ".", Slash: "-",
  Raton0: "Clic", Raton1: "Clic central", Raton2: "Clic derecho", Raton3: "Botón lateral 1", Raton4: "Botón lateral 2",
  RuedaArriba: "Rueda arriba", RuedaAbajo: "Rueda abajo",
};

/** Nombre legible de un código de tecla o botón. */
export function nombreTecla(c: string): string {
  if (NOMBRES_CODIGO[c]) return NOMBRES_CODIGO[c];
  if (c.startsWith("Key")) return c.slice(3);
  if (c.startsWith("Digit")) return c.slice(5);
  if (c.startsWith("Numpad")) return "Num " + c.slice(6);
  return c;
}

/** Nombre corto (para las etiquetas pequeñas del HUD). */
export function nombreCorto(c: string): string {
  return ({ Raton0: "Clic", Raton1: "Cl. c.", Raton2: "Cl. d.", Raton3: "Lat. 1", Raton4: "Lat. 2", RuedaArriba: "R↑", RuedaAbajo: "R↓", ShiftLeft: "Shift", ControlLeft: "Ctrl", Space: "Esp." } as Record<string, string>)[c] ?? nombreTecla(c);
}

export class Entrada {
  controles: Record<Accion, string[]>;
  sensibilidad = SENSIBILIDAD_POR_DEFECTO;
  /** Mientras está puesto, la siguiente tecla, botón o giro de rueda va aquí (para reasignar) y no al juego. */
  private captura: ((codigo: string | null, borrar: boolean) => void) | null = null;
  /** Con el panel de controles abierto el juego no recibe teclas. */
  pausada = false;
  /** Se llama al cambiar algún control (para rehacer la ayuda y las etiquetas). */
  alCambiar: (() => void)[] = [];
  private abajo = new Set<string>();
  private pulsadasFrame = new Set<string>();
  private dx = 0;
  private dy = 0;
  bloqueado = false;

  constructor(private lienzo: HTMLElement) {
    this.controles = copiaControles(CONTROLES_POR_DEFECTO);
    try {
      const g = JSON.parse(localStorage.getItem(CLAVE_GUARDADO) ?? "null");
      if (g) for (const a of Object.keys(CONTROLES_POR_DEFECTO) as Accion[]) if (Array.isArray(g[a])) this.controles[a] = g[a].filter((c: unknown) => typeof c === "string");
      const sen = Number(localStorage.getItem(CLAVE_SENSIBILIDAD));
      if (sen > 0) this.sensibilidad = sen;
    } catch { /* sin guardado */ }

    const pulsar = (c: string) => { if (!this.abajo.has(c)) this.pulsadasFrame.add(c); this.abajo.add(c); };
    window.addEventListener("keydown", (e) => {
      if (this.captura) {
        e.preventDefault();
        const cb = this.captura; this.captura = null;
        if (e.code === "Escape") cb(null, false);
        else if (e.code === "Delete" || e.code === "Backspace") cb(null, true);
        else cb(e.code, false);
        return;
      }
      // teclas que el navegador usaría para otra cosa (si están asignadas a algo)
      if (["Space", "Tab", "ControlLeft"].includes(e.code) || /^F\d+$/.test(e.code) && e.code !== "F5" && e.code !== "F12" && e.code !== "F11") e.preventDefault();
      if (this.pausada) return;
      pulsar(e.code);
    });
    // al reasignar, el ratón también cuenta (en cualquier parte de la página)
    window.addEventListener("mousedown", (e) => {
      if (!this.captura) return;
      e.preventDefault(); e.stopPropagation();
      const cb = this.captura; this.captura = null;
      cb("Raton" + e.button, false);
    }, true);
    window.addEventListener("wheel", (e) => {
      if (!this.captura) return;
      const cb = this.captura; this.captura = null;
      cb(e.deltaY < 0 ? "RuedaArriba" : "RuedaAbajo", false);
    }, { passive: true, capture: true });
    window.addEventListener("keyup", (e) => this.abajo.delete(e.code));
    window.addEventListener("blur", () => this.abajo.clear());
    lienzo.addEventListener("mousedown", (e) => {
      if (!this.bloqueado) { lienzo.requestPointerLock(); return; }
      pulsar("Raton" + e.button);
      e.preventDefault();
    });
    window.addEventListener("mouseup", (e) => {
      this.abajo.delete("Raton" + e.button);
      if (e.button === 3 || e.button === 4) e.preventDefault();   // evita "atrás/adelante" del navegador
    });
    window.addEventListener("contextmenu", (e) => e.preventDefault());
    window.addEventListener("wheel", (e) => {
      if (!this.bloqueado) return;
      this.pulsadasFrame.add(e.deltaY < 0 ? "RuedaArriba" : "RuedaAbajo");
    }, { passive: true });
    window.addEventListener("mousemove", (e) => {
      if (!this.bloqueado) return;
      this.dx += e.movementX; this.dy += e.movementY;
    });
    document.addEventListener("pointerlockchange", () => {
      this.bloqueado = document.pointerLockElement === lienzo;
      if (!this.bloqueado) this.abajo.clear();
    });
  }

  /** La acción está mantenida (teclas y botones; la rueda cuenta solo en el frame en que gira). */
  mantenida(a: Accion): boolean {
    return this.controles[a].some((c) => this.abajo.has(c) || this.pulsadasFrame.has(c));
  }

  /** La acción se ha pulsado en este frame. */
  pulsada(a: Accion): boolean {
    return this.controles[a].some((c) => this.pulsadasFrame.has(c));
  }

  /** Movimiento del ratón acumulado desde la última llamada (radianes). */
  raton(): [number, number] {
    const r: [number, number] = [this.dx * this.sensibilidad, this.dy * this.sensibilidad];
    this.dx = this.dy = 0;
    return r;
  }

  /** Captura el ratón (tras cerrar el inventario) o lo suelta. */
  capturar(si: boolean) {
    if (si) void this.lienzo.requestPointerLock();
    else if (document.pointerLockElement) document.exitPointerLock();
  }

  /** Llamar al final de cada frame. */
  finFrame() { this.pulsadasFrame.clear(); }

  guardar() {
    try {
      localStorage.setItem(CLAVE_GUARDADO, JSON.stringify(this.controles));
      localStorage.setItem(CLAVE_SENSIBILIDAD, String(this.sensibilidad));
    } catch { /* sin almacenamiento */ }
    for (const f of this.alCambiar) f();
  }

  /** Teclas de una acción, legibles ("—" si no tiene). */
  tecla(a: Accion, sep = " / "): string {
    const l = this.controles[a];
    return l.length ? l.map(nombreTecla).join(sep) : "—";
  }

  /** La primera tecla de la acción, en corto (para las etiquetas del HUD). */
  teclaCorta(a: Accion): string {
    const c = this.controles[a][0];
    return c ? nombreCorto(c) : "";
  }

  /** Espera la siguiente tecla, botón o rueda (Esc cancela, Supr o Retroceso quitan la tecla). */
  esperar(cb: (codigo: string | null, borrar: boolean) => void) { this.captura = cb; }
  get esperando() { return this.captura !== null; }
  cancelarEspera() { this.captura = null; }

  /**
   * Pone un código en una ranura de una acción. Si ya lo usaba otra acción, se intercambian
   * (la otra se queda con lo que tenía esta ranura). Devuelve la acción con la que se ha intercambiado.
   */
  asignar(a: Accion, ranura: number, codigo: string | null): Accion | null {
    const lista = [...this.controles[a]];
    const viejo = lista[ranura] ?? null;
    let otra: Accion | null = null;
    if (codigo) {
      if (lista.includes(codigo) && lista.indexOf(codigo) !== ranura) lista.splice(lista.indexOf(codigo), 1);
      for (const b of Object.keys(this.controles) as Accion[]) {
        if (b === a || compatibles(a, b)) continue;
        const i = this.controles[b].indexOf(codigo);
        if (i < 0) continue;
        otra = b;
        const l = [...this.controles[b]];
        if (viejo && !l.includes(viejo)) l[i] = viejo; else l.splice(i, 1);
        this.controles[b] = l;
      }
    }
    if (codigo) lista[Math.min(ranura, lista.length)] = codigo;
    else if (ranura < lista.length) lista.splice(ranura, 1);
    this.controles[a] = lista.slice(0, RANURAS);
    this.abajo.clear();
    this.guardar();
    return otra;
  }

  restablecer() {
    this.controles = copiaControles(CONTROLES_POR_DEFECTO);
    this.sensibilidad = SENSIBILIDAD_POR_DEFECTO;
    this.guardar();
  }
}

function copiaControles(c: Record<Accion, string[]>): Record<Accion, string[]> {
  return Object.fromEntries(Object.entries(c).map(([k, v]) => [k, [...v]])) as Record<Accion, string[]>;
}
