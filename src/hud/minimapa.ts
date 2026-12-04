// Minimapa (sección 13, arriba a la derecha): relieve del mapa, zona actual y siguiente, ruta del dirigible,
// jugadores (los del equipo siempre; en el modo coach, todos) y la zona de aterrizaje que ha marcado el coach.

import { Mundo } from "../world/mundo";
import { Tormenta } from "../sim/tormenta";
import { Transporte } from "../sim/transporte";
import { Competidor } from "../sim/competidor";

/** Dibuja una vez el relieve del mapa en un lienzo (agua, alturas y spots). */
export function fondoMapa(mundo: Mundo, lado = 320): HTMLCanvasElement {
  const t = mundo.datos.terreno, tam = mundo.datos.json.tamano;
  const lz = document.createElement("canvas");
  lz.width = lz.height = lado;
  const g = lz.getContext("2d")!;
  const img = g.createImageData(lado, lado);
  for (let j = 0; j < lado; j++) for (let i = 0; i < lado; i++) {
    const x = ((i + 0.5) / lado) * tam, z = ((j + 0.5) / lado) * tam;
    const h = t.altura(x, z), agua = t.nivelAgua(x, z) > h + 0.2;
    // sombreado sencillo con la pendiente (luz del noroeste)
    const dh = t.altura(x + 2, z + 2) - h;
    const luz = Math.max(-30, Math.min(30, -dh * 10));
    let r: number, gg: number, b: number;
    if (agua) { const p = Math.min(1, (t.nivelAgua(x, z) - h) / 8); r = 40 - p * 20; gg = 110 - p * 40; b = 170 - p * 30; }
    else if (h < 1.5) { r = 214; gg = 200; b = 150; }
    else if (h > 28) { r = 150 + luz; gg = 146 + luz; b = 138 + luz; }
    else { const k = h / 28; r = 92 + k * 50 + luz; gg = 140 - k * 20 + luz; b = 70 + k * 20 + luz; }
    const o = (j * lado + i) * 4;
    img.data[o] = r; img.data[o + 1] = gg; img.data[o + 2] = b; img.data[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const k = lado / tam;
  g.fillStyle = "#d8d4ccaa";
  for (const s of mundo.datos.json.spots) g.fillRect((s.x - s.mitad) * k, (s.z - s.mitad) * k, s.mitad * 2 * k, s.mitad * 2 * k);
  return lz;
}

export interface MarcasMapa {
  tormenta: Tormenta;
  transporte: Transporte;
  competidores: Competidor[];
  /** Equipo que se muestra siempre (el tuyo o el que entrenas). */
  equipo: number;
  /** Ver a todos (espectador). */
  todos: boolean;
  /** Jugador seguido (se resalta) y dirección de la cámara. */
  seguido: Competidor | null;
  camara: { x: number; z: number; yaw: number };
  caida: { x: number; z: number } | null;
  nombres: boolean;
  /** El que se mira: si está fuera de la próxima zona, una línea le marca el camino. */
  foco?: { x: number; z: number } | null;
}

/** Pinta el mapa con lo que haya que marcar en un lienzo del tamaño que sea. */
export function pintarMapa(g: CanvasRenderingContext2D, fondo: HTMLCanvasElement, tam: number, m: MarcasMapa) {
  const L = g.canvas.width, k = L / tam;
  g.drawImage(fondo, 0, 0, L, L);
  const t = m.tormenta;
  // fuera de la zona: velo morado
  g.save();
  g.fillStyle = "#6a1fa866";
  g.beginPath(); g.rect(0, 0, L, L); g.arc(t.actual.x * k, t.actual.z * k, Math.max(0, t.actual.r * k), 0, Math.PI * 2, true); g.fill("evenodd");
  g.restore();
  g.lineWidth = Math.max(1.5, L / 200);
  g.strokeStyle = "#ffffff"; g.setLineDash([5, 4]);
  if (t.estado !== "final") { g.beginPath(); g.arc(t.siguiente.x * k, t.siguiente.z * k, Math.max(0, t.siguiente.r * k), 0, Math.PI * 2); g.stroke(); }
  g.setLineDash([]);
  g.strokeStyle = "#c06cff";
  g.beginPath(); g.arc(t.actual.x * k, t.actual.z * k, Math.max(0, t.actual.r * k), 0, Math.PI * 2); g.stroke();
  // camino a la zona segura (al borde más cercano) si se está fuera
  const zona = t.estado === "final" ? t.actual : t.siguiente;
  if (m.foco) {
    const dx = zona.x - m.foco.x, dz = zona.z - m.foco.z, d = Math.hypot(dx, dz);
    if (d > zona.r) {
      const k2 = (d - zona.r) / d;
      g.strokeStyle = "#ffffffdd"; g.lineWidth = 2; g.setLineDash([4, 3]);
      g.beginPath(); g.moveTo(m.foco.x * k, m.foco.z * k); g.lineTo((m.foco.x + dx * k2) * k, (m.foco.z + dz * k2) * k); g.stroke(); g.setLineDash([]);
    }
  }
  // ruta del dirigible mientras alguien va a bordo
  const tr = m.transporte;
  if (m.competidores.some((c) => c.vivo && c.aBordo)) {
    g.strokeStyle = "#ffffffcc"; g.setLineDash([2, 4]);
    g.beginPath(); g.moveTo(tr.ax * k, tr.az * k); g.lineTo(tr.bx * k, tr.bz * k); g.stroke(); g.setLineDash([]);
    const q = tr.posicion();
    g.fillStyle = "#fff"; g.beginPath(); g.arc(q.x * k, q.z * k, 4, 0, Math.PI * 2); g.fill();
  }
  if (m.caida) {
    g.strokeStyle = "#ffd84a"; g.lineWidth = 2;
    const x = m.caida.x * k, z = m.caida.z * k;
    g.beginPath(); g.moveTo(x - 6, z - 6); g.lineTo(x + 6, z + 6); g.moveTo(x + 6, z - 6); g.lineTo(x - 6, z + 6); g.stroke();
  }
  // jugadores
  g.font = `${Math.max(10, L / 30)}px system-ui, sans-serif`;
  g.textAlign = "center";
  for (const c of m.competidores) {
    if (!c.vivo || c.aBordo) continue;
    const mio = c.equipo === m.equipo;
    if (!mio && !m.todos) continue;
    const x = c.p.pos.x * k, z = c.p.pos.z * k;
    g.fillStyle = c === m.seguido ? "#ffd84a" : mio ? "#4fc3ff" : "#ff5a4a";
    g.strokeStyle = "#000"; g.lineWidth = 1;
    g.beginPath(); g.arc(x, z, c === m.seguido ? 4.5 : mio ? 3.5 : 2.6, 0, Math.PI * 2); g.fill(); g.stroke();
    if (m.nombres && (mio || c === m.seguido)) { g.fillStyle = "#fff"; g.fillText(c.nombre, x, z - 7); }
  }
  // cámara: flecha hacia donde mira
  const cx = m.camara.x * k, cz = m.camara.z * k, fx = -Math.sin(m.camara.yaw), fz = -Math.cos(m.camara.yaw);
  g.strokeStyle = "#ffffff"; g.lineWidth = 2;
  g.beginPath(); g.moveTo(cx, cz); g.lineTo(cx + fx * 12, cz + fz * 12); g.stroke();
}

/** El minimapa del HUD (se agranda con la tecla del minimapa). */
export class Minimapa {
  readonly lienzo: HTMLCanvasElement;
  private g: CanvasRenderingContext2D;
  grande = false;
  private tPintar = 0;

  constructor(raiz: HTMLElement, private fondo: HTMLCanvasElement, private tam: number) {
    this.lienzo = document.createElement("canvas");
    this.lienzo.className = "minimapa";
    this.lienzo.width = this.lienzo.height = 200;
    raiz.appendChild(this.lienzo);
    this.g = this.lienzo.getContext("2d")!;
  }

  alternar() {
    this.grande = !this.grande;
    this.lienzo.classList.toggle("grande", this.grande);
    this.lienzo.width = this.lienzo.height = this.grande ? 560 : 200;
    this.tPintar = 0;
  }

  /** Se repinta unas 15 veces por segundo. */
  actualizar(dt: number, m: MarcasMapa) {
    if ((this.tPintar -= dt) > 0) return;
    this.tPintar = 1 / 15;
    pintarMapa(this.g, this.fondo, this.tam, { ...m, nombres: this.grande || m.nombres });
  }
}
