// Personaje: movimiento en tercera persona (correr, sprint, saltar, agacharse, nadar) con colisiones.
// Lo usan tanto el jugador humano como los bots (mismo código, mismas reglas).

import { V3, v3, clamp } from "../core/mates";
import { PERSONAJE as K, MAPA, AIRE } from "../data/fisica";
import { MundoColision } from "./colision";

/** Lo que el controlador (teclado o IA) pide en un tick. */
export interface Mando {
  adelante: number;    // −1..1
  derecha: number;     // −1..1
  saltar: boolean;
  sprint: boolean;
  agachar: boolean;
  yaw: number;         // dirección de la mirada (convenio Three.js: mira hacia −z con yaw 0)
  pitch: number;
}

export const mandoVacio = (): Mando => ({ adelante: 0, derecha: 0, saltar: false, sprint: false, agachar: false, yaw: 0, pitch: 0 });

export class Personaje {
  pos: V3;
  prev: V3;
  vel: V3 = v3();
  yaw = 0;
  pitch = 0;
  enSuelo = false;
  agachado = false;
  nadando = false;
  /** Tiempo acumulado andando (para la animación). */
  fase = 0;
  private saltoPrevio = false;
  /** Vida (0–100) y escudo (0–100). El escudo absorbe el daño antes que la vida, salvo el de la tormenta. */
  vida = 100;
  escudo = 0;
  /** En el aire tras saltar del transporte: caída libre o paracaídas abierto. */
  aire: "no" | "caida" | "planeo" = "no";
  /** Daño total hecho a otros jugadores (decide quién va "por debajo" en el surge). */
  danoHecho = 0;
  get vivo() { return this.vida > 0; }

  /** Aplica daño. La tormenta y el surge quitan vida directamente. Devuelve el daño hecho. */
  danar(cantidad: number, ignoraEscudo = false): number {
    if (!this.vivo) return 0;
    let resto = cantidad;
    if (!ignoraEscudo) { const e = Math.min(this.escudo, resto); this.escudo -= e; resto -= e; }
    const v = Math.min(this.vida, resto);
    this.vida -= v;
    return cantidad - resto + v;
  }

  constructor(x: number, y: number, z: number) {
    this.pos = v3(x, y, z);
    this.prev = v3(x, y, z);
  }

  get alto() { return this.agachado ? K.altoAgachado : K.alto; }
  get alturaOjos() { return this.agachado ? K.alturaOjosAgachado : K.alturaOjos; }
  get velocidadHorizontal() { return Math.hypot(this.vel.x, this.vel.z); }

  paso(m: Mando, mundo: MundoColision, dt: number) {
    const p = this.pos, v = this.vel;
    this.prev.x = p.x; this.prev.y = p.y; this.prev.z = p.z;
    this.yaw = m.yaw;
    this.pitch = m.pitch;
    const t = mundo.terreno;
    if (this.aire !== "no") { this.pasoAire(m, mundo, dt); return; }

    // agacharse / levantarse (si hay techo, se sigue agachado)
    if (m.agachar && !this.nadando) this.agachado = true;
    else if (this.agachado) {
      const techo = mundo.techo(p.x, p.z, p.y + K.altoAgachado - 0.05);
      if (techo > p.y + K.alto + 0.02) this.agachado = false;
    }

    // dirección deseada
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    let wx = -sy * m.adelante + cy * m.derecha;
    let wz = -cy * m.adelante - sy * m.derecha;
    const wl = Math.hypot(wx, wz);
    if (wl > 1) { wx /= wl; wz /= wl; }
    let vmax = K.velocidad;
    if (this.nadando) vmax = K.velocidadNado;
    else if (this.agachado) vmax = K.velocidadAgachado;
    else if (m.sprint && m.adelante > 0.3) vmax = K.velocidadSprint;
    if (m.adelante < 0) vmax *= K.factorAtras;

    const acel = this.enSuelo || this.nadando ? K.aceleracionSuelo : K.aceleracionAire;
    const ox = wx * vmax - v.x, oz = wz * vmax - v.z;
    const ol = Math.hypot(ox, oz), maxD = acel * dt;
    if (ol > maxD) { v.x += (ox / ol) * maxD; v.z += (oz / ol) * maxD; } else { v.x += ox; v.z += oz; }

    // vertical
    const nivel = t.nivelAgua(p.x, p.z);
    if (this.nadando) {
      const objetivo = nivel - K.profundidadNado - 0.1;
      v.y = clamp((objetivo - p.y) * 4, -3, 3);
      if (m.saltar && !this.saltoPrevio && nivel - t.altura(p.x, p.z) < 2.2) v.y = K.impulsoSalto * 0.8;
    } else {
      if (this.enSuelo && m.saltar && !this.saltoPrevio) { v.y = K.impulsoSalto; this.enSuelo = false; this.agachado = false; }
      v.y -= K.gravedad * dt;
      if (v.y < -55) v.y = -55;
    }
    this.saltoPrevio = m.saltar;

    // horizontal con pendiente máxima del terreno
    let nx = p.x + v.x * dt, nz = p.z + v.z * dt;
    if (this.enSuelo && !this.nadando) {
      const hAct = t.altura(p.x, p.z), hNue = t.altura(nx, nz);
      if (hNue > hAct && t.pendiente(nx, nz) > K.pendienteMaxima && p.y - hAct < 0.1) {
        // demasiado empinado: deslizar hacia abajo
        const e = 0.6;
        const gx = (t.altura(nx + e, nz) - t.altura(nx - e, nz)) / (2 * e), gz = (t.altura(nx, nz + e) - t.altura(nx, nz - e)) / (2 * e);
        const gl = Math.hypot(gx, gz) || 1;
        const proy = (v.x * gx + v.z * gz) / gl;
        if (proy > 0) { v.x -= (gx / gl) * proy; v.z -= (gz / gl) * proy; }
        nx = p.x + v.x * dt; nz = p.z + v.z * dt;
      }
    }
    const pos2 = { x: nx, z: nz };
    mundo.resolverHorizontal(pos2, K.radio, p.y, p.y + this.alto, this.enSuelo ? K.paso : 0.15);
    // si el choque nos ha frenado, ajustar la velocidad
    if (dt > 0) {
      const rvx = (pos2.x - p.x) / dt, rvz = (pos2.z - p.z) / dt;
      if (Math.abs(rvx) < Math.abs(v.x)) v.x = rvx;
      if (Math.abs(rvz) < Math.abs(v.z)) v.z = rvz;
    }
    p.x = clamp(pos2.x, 0.5, MAPA.tamano - 0.5);
    p.z = clamp(pos2.z, 0.5, MAPA.tamano - 0.5);

    // vertical: suelo y techo
    const ny = p.y + v.y * dt;
    if (v.y > 0) {
      const techo = mundo.techo(p.x, p.z, p.y + this.alto - 0.05);
      if (ny + this.alto > techo) { p.y = techo - this.alto; v.y = 0; }
      else p.y = ny;
      this.enSuelo = false;
    } else {
      const margen = this.enSuelo ? K.paso : 0.05;
      const suelo = mundo.suelo(p.x, p.z, p.y + margen, K.radio);
      if (ny <= suelo) { p.y = suelo; v.y = 0; this.enSuelo = true; }
      else if (this.enSuelo && ny - suelo < 0.45) { p.y = suelo; v.y = 0; this.enSuelo = true; }
      else { p.y = ny; this.enSuelo = false; }
    }

    // agua
    const nivel2 = t.nivelAgua(p.x, p.z);
    this.nadando = nivel2 - p.y > K.profundidadNado;
    if (this.nadando) { this.enSuelo = false; this.agachado = false; }

    if (this.enSuelo) this.fase += this.velocidadHorizontal * dt;
  }

  private saltoPrevioAire = false;

  /** Sale del transporte en caída libre. El botón de salto que se usó no abre el paracaídas hasta soltarlo. */
  saltarDelTransporte(vx: number, vz: number) {
    this.aire = "caida";
    this.vel.x = vx; this.vel.z = vz; this.vel.y = -4;
    this.saltoPrevioAire = true;
    this.enSuelo = false;
  }

  /** Salto desde el transporte: caída libre controlada y paracaídas (se abre con Saltar o solo, cerca del suelo). */
  private pasoAire(m: Mando, mundo: MundoColision, dt: number) {
    const p = this.pos, v = this.vel, t = mundo.terreno;
    this.agachado = false;
    const sueloBajo = Math.max(t.altura(p.x, p.z), t.nivelAgua(p.x, p.z));
    const alturaSobreSuelo = p.y - sueloBajo;
    if (this.aire === "caida" && ((m.saltar && !this.saltoPrevioAire) || alturaSobreSuelo < AIRE.alturaAperturaAuto)) this.aire = "planeo";
    this.saltoPrevioAire = m.saltar;
    this.saltoPrevio = m.saltar;   // que el botón de abrir el paracaídas no se convierta en un salto al aterrizar

    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    let wx = -sy * m.adelante + cy * m.derecha, wz = -cy * m.adelante - sy * m.derecha;
    const wl = Math.hypot(wx, wz);
    if (wl > 1) { wx /= wl; wz /= wl; }
    let vmax: number, acel: number, objetivoY: number;
    if (this.aire === "caida") {
      // mirar hacia abajo y avanzar = picado (más rápido hacia abajo, menos hacia delante)
      const picado = m.adelante > 0 ? clamp((-this.pitch - 0.3) / 0.8, 0, 1) : 0;
      vmax = AIRE.horizontalCaida * (1 - 0.45 * picado);
      acel = AIRE.aceleracionCaida;
      objetivoY = -(AIRE.caidaNormal + (AIRE.caidaPicado - AIRE.caidaNormal) * picado);
    } else {
      vmax = AIRE.horizontalPlaneo * (m.adelante < 0 ? 0.4 : 1);
      acel = AIRE.aceleracionPlaneo;
      objetivoY = -AIRE.descensoPlaneo;
    }
    const ox = wx * vmax - v.x, oz = wz * vmax - v.z, ol = Math.hypot(ox, oz), maxD = acel * dt;
    if (ol > maxD) { v.x += (ox / ol) * maxD; v.z += (oz / ol) * maxD; } else { v.x += ox; v.z += oz; }
    v.y += clamp(objetivoY - v.y, -30 * dt, 30 * dt);

    const pos2 = { x: p.x + v.x * dt, z: p.z + v.z * dt };
    mundo.resolverHorizontal(pos2, K.radio, p.y, p.y + K.alto, 0.15);
    p.x = clamp(pos2.x, 0.5, MAPA.tamano - 0.5);
    p.z = clamp(pos2.z, 0.5, MAPA.tamano - 0.5);
    const ny = p.y + v.y * dt;
    const suelo = mundo.suelo(p.x, p.z, p.y + 0.3, K.radio);
    const agua = t.nivelAgua(p.x, p.z);
    if (ny <= suelo) {             // aterrizaje
      p.y = suelo; v.y = 0; this.aire = "no"; this.enSuelo = true;
    } else if (agua - ny > K.profundidadNado) {
      p.y = ny; this.aire = "no"; this.nadando = true;
    } else { p.y = ny; this.enSuelo = false; }
  }
}

/** Posición interpolada entre el tick anterior y el actual (para dibujar suave). */
export function interpolar(p: Personaje, alfa: number): V3 {
  return v3(p.prev.x + (p.pos.x - p.prev.x) * alfa, p.prev.y + (p.pos.y - p.prev.y) * alfa, p.prev.z + (p.pos.z - p.prev.z) * alfa);
}
