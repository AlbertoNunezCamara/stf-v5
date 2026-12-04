// Entrada de teclado y ratón con acciones configurables.
// Admite cualquier tecla, los 5 botones del ratón (incluidos los laterales) y la rueda (arriba / abajo).

export type Accion =
  | "adelante" | "atras" | "izquierda" | "derecha" | "saltar" | "agachar" | "sprint"
  | "camaraLibre" | "subir" | "bajar" | "teletransporte" | "depuracion" | "reiniciar" | "formato" | "torneo"
  | "disparar" | "recargar" | "interactuar" | "pico" | "casilla1" | "casilla2" | "casilla3" | "casilla4" | "casilla5"
  | "siguiente" | "anterior" | "inventario" | "apuntar"
  | "muro" | "suelo" | "rampa" | "cono" | "editar";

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
};

export const NOMBRE_ACCION: Record<Accion, string> = {
  adelante: "Adelante", atras: "Atrás", izquierda: "Izquierda", derecha: "Derecha", saltar: "Saltar", agachar: "Agacharse",
  sprint: "Sprint", camaraLibre: "Cámara libre", subir: "Subir (cámara libre)", bajar: "Bajar (cámara libre)",
  teletransporte: "Ir al siguiente spot (pruebas)", depuracion: "Datos de depuración", reiniciar: "Reiniciar partida (pruebas)", formato: "Cambiar entre solos y dúos", torneo: "Cambiar el tipo de torneo",
  disparar: "Disparar / golpear", recargar: "Recargar", interactuar: "Recoger / abrir cofre", pico: "Pico",
  casilla1: "Casilla 1", casilla2: "Casilla 2", casilla3: "Casilla 3", casilla4: "Casilla 4", casilla5: "Casilla 5",
  siguiente: "Casilla siguiente", anterior: "Casilla anterior", inventario: "Inventario", apuntar: "Apuntar (en construcción: cambiar material)",
  muro: "Construir muro", suelo: "Construir suelo", rampa: "Construir rampa", cono: "Construir cono", editar: "Editar",
};

const CLAVE_GUARDADO = "stf5_controles";

export class Entrada {
  controles: Record<Accion, string[]>;
  sensibilidad = 0.0022;
  private abajo = new Set<string>();
  private pulsadasFrame = new Set<string>();
  private dx = 0;
  private dy = 0;
  bloqueado = false;

  constructor(private lienzo: HTMLElement) {
    this.controles = { ...CONTROLES_POR_DEFECTO };
    try {
      const g = localStorage.getItem(CLAVE_GUARDADO);
      if (g) Object.assign(this.controles, JSON.parse(g));
    } catch { /* sin guardado */ }

    const pulsar = (c: string) => { if (!this.abajo.has(c)) this.pulsadasFrame.add(c); this.abajo.add(c); };
    window.addEventListener("keydown", (e) => {
      if (["Space", "Tab", "F3", "ControlLeft"].includes(e.code)) e.preventDefault();
      if (e.code === "F3") e.preventDefault();
      pulsar(e.code);
    });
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

  guardar() { localStorage.setItem(CLAVE_GUARDADO, JSON.stringify(this.controles)); }
}
