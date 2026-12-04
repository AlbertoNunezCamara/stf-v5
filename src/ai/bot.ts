// Cerebro de un bot (Hito 4): percepción (vista y oído), caída, loteo, farmeo, rotación con la tormenta,
// combate con apuntado humano según sus stats y construcción defensiva y rampas. Sin gráficos.
// Produce cada tick lo mismo que el teclado y el ratón del humano: un Mando y unas órdenes.

import { Azar, difAngulo, clamp } from "../core/mates";
import { Mando, mandoVacio } from "../sim/personaje";
import { MundoColision } from "../sim/colision";
import { Construccion } from "../sim/construccion";
import { Botin, Cofre, ObjetoSuelo, BOTIN } from "../sim/botin";
import { Tormenta } from "../sim/tormenta";
import { Transporte } from "../sim/transporte";
import { Competidor, Ruido } from "../sim/competidor";
import { Spot } from "../world/datosMapa";
import { TipoPieza, COSTE } from "../data/construccion";
import { Objeto, ARMAS, IdCura, IdMaterial, MATERIAL_MAX } from "../data/objetos";
import { PERCEPCION as PER, COMBATE, lerpStat } from "../data/bots";
import { FASES } from "../data/tormenta";

/** Lo que el bot necesita del mundo (todo lo que podría saber un jugador; lo que ve lo filtra la percepción). */
export interface ContextoBot {
  col: MundoColision;
  obra: Construccion;
  botin: Botin;
  tormenta: Tormenta;
  transporte: Transporte;
  competidores: Competidor[];
  ruidos: Ruido[];
  naturales: Map<number, IdMaterial>;
  spots: Spot[];
  tiempo: number;
  /** Cuántos van ya a caer en cada spot (se ve a los demás en el aire): se reparten. */
  caidas: Map<string, number>;
  /** Se puede romper con el pico (pieza del mapa, construcción o árbol/roca). */
  rompible(col: number): boolean;
}

export interface AccionBot {
  mando: Mando;
  disparar: boolean;
  recargar: boolean;
  /** Casilla que quiere en la mano (−1 = pico; null = no cambiar). */
  casilla: number | null;
  abrir: Cofre | null;
  recoger: ObjetoSuelo | null;
  construir: TipoPieza | null;
  /** Hacia dónde construye (si no, hacia donde mira). */
  yawObra: number | null;
  saltarBus: boolean;
}

type Tarea =
  | { tipo: "cofre"; c: Cofre; desde: number }
  | { tipo: "objeto"; o: ObjetoSuelo; desde: number }
  | { tipo: "farmear"; k: number; x: number; y: number; z: number; desde: number }
  | { tipo: "ir"; x: number; y: number; z: number; motivo: "zona" | "ruido" | "pasear"; desde: number };

interface Recuerdo { x: number; y: number; z: number; t: number; visto: boolean; }

/** Dirección "hacia delante" del convenio del juego (yaw 0 mira a −z). */
export const yawHacia = (dx: number, dz: number) => Math.atan2(-dx, -dz);

function gauss(az: Azar): number {
  return Math.sqrt(-2 * Math.log(Math.max(1e-9, az.sig()))) * Math.cos(2 * Math.PI * az.sig());
}

/** ¿Le sirve este objeto? (arma de un tipo que no tiene o mejor, curas que caben, munición y materiales que faltan). */
export function utilParaBot(c: Competidor, o: Objeto): boolean {
  const inv = c.inv;
  if (o.tipo === "arma") {
    const i = c.casillaArma(o.arma);
    if (i < 0) return inv.cabe(o);
    const t = inv.casillas[i]!;
    return t.tipo === "arma" && t.rareza < o.rareza;
  }
  if (o.tipo === "cura") return inv.cabe(o);
  if (o.tipo === "municion") return inv.municion[o.municion] < 150;
  return inv.materiales[o.material] < MATERIAL_MAX;
}

export class CerebroBot {
  private az: Azar;
  private yaw = 0;
  private pitch = 0;
  private tPercibir = 0;
  private tPensar = 0;
  private tRuido = 0;
  private mem = new Map<Competidor, Recuerdo>();
  private vistos = new Map<Competidor, number>();   // desde cuándo lo ve sin interrupción
  private modo: "mover" | "pelear" | "curar" = "mover";
  private objetivo: Competidor | null = null;
  private tarea: Tarea | null = null;
  private ignorados = new Set<number>();
  private destino: { x: number; z: number; cofre: Cofre | null } | null = null;
  private dBusPrevio = Infinity;
  private retardoSalto: number;
  // apuntado
  private errYaw = 0;
  private errPitch = 0;
  private tErr = 0;
  private cabeza = false;
  private pulsoPrevio = false;
  // movimiento
  private atasco = 0;
  private tAtasco = 0;
  private refX = 0;
  private refZ = 0;
  private tLateral = 0;
  private lateral = 0;
  private tConstruir = 0;
  private piezaDefensa = 0;
  /** Rodeo para salir de un atasco: dirección y tiempo que queda. */
  private rodeoYaw = 0;
  private tRodeo = 0;
  /** Para depurar: qué está haciendo. */
  estado = "dirigible";

  constructor(private c: Competidor, semilla: number) {
    this.az = new Azar(semilla);
    this.retardoSalto = this.az.rango(0, 2.5);
    this.tPensar = this.az.rango(0, 0.3);
  }

  private get s() { return this.c.stats!; }
  private ojo() { const p = this.c.p; return { x: p.pos.x, y: p.pos.y + p.alturaOjos, z: p.pos.z }; }

  paso(ctx: ContextoBot, dt: number): AccionBot {
    const a: AccionBot = { mando: mandoVacio(), disparar: false, recargar: false, casilla: null, abrir: null, recoger: null, construir: null, yawObra: null, saltarBus: false };
    const p = this.c.p;
    if (this.c.aBordo) { this.enDirigible(ctx, a); return a; }
    if (p.aire !== "no") { this.enAire(ctx, a, dt); return a; }

    this.tPercibir -= dt;
    if (this.tPercibir <= 0) { this.tPercibir = PER.periodo; this.percibir(ctx); }
    this.tPensar -= dt;
    if (this.tPensar <= 0) { this.tPensar = lerpStat(COMBATE.pensar, this.s.decisiones) * this.az.rango(0.8, 1.2); this.pensar(ctx); }
    this.tConstruir -= dt;

    if (this.modo === "pelear" && this.objetivo) this.pelear(ctx, a, dt);
    else if (this.modo === "curar") this.curar(a, dt);
    else this.moverTarea(ctx, a, dt);

    a.mando.yaw = this.yaw;
    a.mando.pitch = this.pitch;
    return a;
  }

  // ------------------------------------------------------------------ dirigible y caída

  private enDirigible(ctx: ContextoBot, a: AccionBot) {
    if (!this.destino) this.destino = this.elegirCaida(ctx);
    const b = ctx.transporte.posicion();
    const d = Math.hypot(b.x - this.destino.x, b.z - this.destino.z);
    // salta cuando el destino está a tiro y el dirigible empieza a alejarse (o ya está muy cerca)
    if (ctx.transporte.puedeSaltar && ctx.transporte.t > this.retardoSalto && (d < 60 || (d > this.dBusPrevio && d < 190))) a.saltarBus = true;
    this.dBusPrevio = d;
    this.estado = "dirigible";
  }

  private elegirCaida(ctx: ContextoBot): { x: number; z: number; cofre: Cofre | null } {
    const t = ctx.transporte;
    // spots a tiro de la ruta, con más peso los grandes
    const cand = ctx.spots.map((s) => {
      const vx = t.bx - t.ax, vz = t.bz - t.az, l2 = vx * vx + vz * vz;
      const u = clamp(((s.x - t.ax) * vx + (s.z - t.az) * vz) / l2, 0, 1);
      const dRuta = Math.hypot(s.x - (t.ax + u * vx), s.z - (t.az + u * vz));
      const ya = ctx.caidas.get(s.nombre) ?? 0;
      return { s, peso: dRuta < 170 ? ((s.grande ? 1.8 : 1) * this.az.rango(0.3, 1)) / (1 + 1.5 * ya) : 0 };
    }).filter((c) => c.peso > 0);
    const spot = cand.length ? cand.reduce((m, c) => (c.peso > m.peso ? c : m)).s : this.az.elegir(ctx.spots);
    ctx.caidas.set(spot.nombre, (ctx.caidas.get(spot.nombre) ?? 0) + 1);
    const cofres = ctx.botin.cofres.filter((c) => Math.max(Math.abs(c.x - spot.x), Math.abs(c.z - spot.z)) < spot.mitad + 2);
    const cofre = cofres.length ? this.az.elegir(cofres) : null;
    if (!cofre) return { x: spot.x + this.az.rango(-spot.mitad, spot.mitad) * 0.6, z: spot.z + this.az.rango(-spot.mitad, spot.mitad) * 0.6, cofre: null };
    // aterrizar en un sitio abierto a la altura del cofre, cerca de él (no encima del tejado)
    const a0 = this.az.rango(0, Math.PI * 2);
    for (const r of [4, 7, 10, 14]) for (let k = 0; k < 8; k++) {
      const a = a0 + (k * Math.PI) / 4, x = cofre.x + Math.cos(a) * r, z = cofre.z + Math.sin(a) * r;
      const y = ctx.col.superficie(x, z, 300);
      if (Math.abs(y - cofre.y) < 1.2 && y > ctx.col.terreno.nivelAgua(x, z)) return { x, z, cofre };
    }
    return { x: cofre.x, z: cofre.z, cofre };
  }

  private enAire(ctx: ContextoBot, a: AccionBot, dt: number) {
    const p = this.c.p, d = this.destino ?? { x: p.pos.x, z: p.pos.z, cofre: null };
    const dx = d.x - p.pos.x, dz = d.z - p.pos.z, dist = Math.hypot(dx, dz);
    this.girarHacia(yawHacia(dx, dz), 0, 6, dt);
    a.mando.yaw = this.yaw;
    a.mando.adelante = dist > 3 ? 1 : 0;
    // lejos: caída normal (avanza más); cerca: en picado
    a.mando.pitch = p.aire === "caida" && dist < 70 ? -1.3 : 0;
    this.estado = p.aire === "caida" ? "cayendo" : "paracaídas";
    if (d.cofre && !d.cofre.abierto) this.tarea = { tipo: "cofre", c: d.cofre, desde: ctx.tiempo };
  }

  // ------------------------------------------------------------------ percepción

  private percibir(ctx: ContextoBot) {
    const o = this.ojo(), yo = this.c;
    for (const otro of ctx.competidores) {
      if (otro === yo || !otro.enJuego) { this.vistos.delete(otro); continue; }
      const q = otro.p.pos;
      const dx = q.x - o.x, dz = q.z - o.z, dy = q.y + 1.2 - o.y;
      const d = Math.hypot(dx, dy, dz);
      let ve = false;
      if (d < PER.distanciaVista && (d < PER.cerca || Math.abs(difAngulo(yo.p.yaw, yawHacia(dx, dz))) < PER.campoVista / 2)) {
        const r = ctx.col.rayo(o.x, o.y, o.z, dx / d, dy / d, dz / d, d);
        ve = r.t >= d - 0.4;
        if (!ve) {   // si no se le ve el pecho, quizá la cabeza
          const dy2 = q.y + 1.7 - o.y, d2 = Math.hypot(dx, dy2, dz);
          ve = ctx.col.rayo(o.x, o.y, o.z, dx / d2, dy2 / d2, dz / d2, d2).t >= d2 - 0.4;
        }
      }
      if (ve) {
        this.mem.set(otro, { x: q.x, y: q.y, z: q.z, t: ctx.tiempo, visto: true });
        if (!this.vistos.has(otro)) this.vistos.set(otro, ctx.tiempo);
      } else this.vistos.delete(otro);
    }
    // oído: disparos, construcciones, pico y pasos (posición aproximada)
    for (const r of ctx.ruidos) {
      if (r.t <= this.tRuido || r.autor === yo || !r.autor.enJuego || this.vistos.has(r.autor)) continue;
      const d = Math.hypot(r.x - o.x, r.z - o.z);
      if (d > r.radio) continue;
      const e = d * 0.08;
      this.mem.set(r.autor, { x: r.x + this.az.rango(-e, e), y: r.y, z: r.z + this.az.rango(-e, e), t: ctx.tiempo, visto: false });
    }
    this.tRuido = ctx.tiempo;
    // quien le dispara: sabe de dónde viene el daño
    const at = yo.atacante;
    if (at && at.enJuego && yo.tDano > ctx.tiempo - 0.4 && !this.vistos.has(at))
      this.mem.set(at, { x: at.p.pos.x + this.az.rango(-2, 2), y: at.p.pos.y, z: at.p.pos.z + this.az.rango(-2, 2), t: ctx.tiempo, visto: false });
    for (const [k, m] of this.mem) if (!k.enJuego || ctx.tiempo - m.t > PER.memoria) this.mem.delete(k);
  }

  // ------------------------------------------------------------------ decisiones

  private pensar(ctx: ContextoBot) {
    const yo = this.c, p = yo.p;
    // enemigo: el visible más cercano; si no, el recuerdo más reciente
    let enemigo: Competidor | null = null, mejor = Infinity;
    for (const [o, m] of this.mem) {
      const d = Math.hypot(m.x - p.pos.x, m.z - p.pos.z) + (this.vistos.has(o) ? 0 : 40) + (ctx.tiempo - m.t) * 10;
      if (d < mejor) { mejor = d; enemigo = o; }
    }
    const armado = yo.armaUsable("escopeta") >= 0 || yo.armaUsable("fusil") >= 0;
    const dEnemigo = enemigo ? Math.hypot(enemigo.p.pos.x - p.pos.x, enemigo.p.pos.z - p.pos.z) : Infinity;
    // sin arma solo se pelea a pico si le están pegando a bocajarro; si no, primero a lotear
    const aPico = !armado && dEnemigo < 3.5 && yo.tDano > ctx.tiempo - 1.5;
    // pelea si está cerca, si ya estaba peleando con él o si le están disparando
    const meDisparan = yo.tDano > ctx.tiempo - 3 && yo.atacante === enemigo;
    const quiere = dEnemigo < COMBATE.distPelea || meDisparan || (this.modo === "pelear" && this.objetivo === enemigo && dEnemigo < COMBATE.distPelea * 1.6);
    if (enemigo && quiere && (armado || aPico)) {
      this.modo = "pelear"; this.objetivo = enemigo; this.estado = "peleando con " + enemigo.nombre; return;
    }
    this.objetivo = null;
    const ultimoPeligro = Math.max(yo.tDano, ...[...this.mem.values()].map((m) => m.t), -99);
    if (this.curaUtil() >= 0 && ctx.tiempo - ultimoPeligro > 2.5 && !ctx.tormenta.fuera(p.pos.x, p.pos.z)) {
      this.modo = "curar"; this.estado = "curándose"; return;
    }
    if (this.modo === "curar") this.c.inv.curando = 0;
    this.modo = "mover";
    this.tarea = this.elegirTarea(ctx);
  }

  /** Casilla de la curación que conviene usar ahora (−1 si ninguna). */
  private curaUtil(): number {
    const { inv, p } = this.c;
    const tiene = (id: IdCura) => inv.casillas.findIndex((o) => o?.tipo === "cura" && o.cura === id);
    const orden: [IdCura, boolean][] = [
      ["salpicon", p.vida < 90 || p.escudo < 80],
      ["miniEscudo", p.escudo < 50],
      ["escudoGrande", p.escudo < 60],
      ["botiquin", p.vida < 50],
      ["vendaje", p.vida < 70],
    ];
    for (const [id, vale] of orden) if (vale) { const i = tiene(id); if (i >= 0) return i; }
    return -1;
  }

  private elegirTarea(ctx: ContextoBot): Tarea | null {
    const yo = this.c, p = yo.p, t = ctx.tormenta;
    // rotación: zona segura siguiente, con más margen cuanto mejor rota
    const zona = t.estado === "final" ? t.actual : t.siguiente;
    const dZona = Math.hypot(p.pos.x - zona.x, p.pos.z - zona.z);
    if (t.estado !== "previa" && dZona > zona.r * 0.8) {
      const necesita = (dZona - zona.r * 0.5) / 5.4;
      const margen = 30 - this.s.rotacion * 0.2;
      const queda = t.estado === "espera" ? t.restante + FASES[t.fase].cierre * 0.5 : t.estado === "cierre" ? t.restante * 0.5 : 0;
      if (t.fuera(p.pos.x, p.pos.z) || queda < necesita + margen) {
        const ya = this.tarea?.tipo === "ir" && this.tarea.motivo === "zona" ? this.tarea : null;
        if (ya) return ya;
        const k = (zona.r * this.az.rango(0.2, 0.55)) / Math.max(1, dZona);
        const x = zona.x + (p.pos.x - zona.x) * k, z = zona.z + (p.pos.z - zona.z) * k;
        this.estado = "rotando";
        return { tipo: "ir", x, y: ctx.col.superficie(x, z, 300), z, motivo: "zona", desde: ctx.tiempo };
      }
    }
    // mantener la tarea de loteo/farmeo en curso si sigue valiendo
    const tt = this.tarea;
    if (tt?.tipo === "cofre" && !tt.c.abierto && !this.ignorados.has(tt.c.id)) return tt;
    if (tt?.tipo === "objeto" && ctx.botin.suelo.includes(tt.o) && utilParaBot(yo, tt.o.obj)) return tt;
    if (tt?.tipo === "farmear" && ctx.col.cols[tt.k].y1 > -1e5 && yo.materiales < 300) return tt;
    // botín: cofres y objetos útiles cerca
    let mejor: Tarea | null = null, dMejor = Infinity;
    const quiereBotin = yo.inv.casillas.filter((o) => o).length < 5 || yo.armaUsable("fusil") < 0 || yo.armaUsable("escopeta") < 0;
    if (quiereBotin) for (const c of ctx.botin.cofres) {
      if (c.abierto || this.ignorados.has(c.id)) continue;
      const d = Math.hypot(c.x - p.pos.x, c.z - p.pos.z) + Math.abs(c.y - p.pos.y) * 3;
      if (d < 70 && d < dMejor) { dMejor = d; mejor = { tipo: "cofre", c, desde: ctx.tiempo }; }
    }
    for (const o of ctx.botin.suelo) {
      if (this.ignorados.has(o.id) || !utilParaBot(yo, o.obj)) continue;
      const lejos = o.obj.tipo === "municion" || o.obj.tipo === "material" ? 25 : 55;
      const d = (Math.hypot(o.x - p.pos.x, o.z - p.pos.z) + Math.abs(o.y - p.pos.y) * 3) * 0.85;
      if (d < lejos && d < dMejor) { dMejor = d; mejor = { tipo: "objeto", o, desde: ctx.tiempo }; }
    }
    if (mejor) { this.estado = "loteando"; return mejor; }
    // farmear si va corto de materiales
    if (yo.materiales < 150) {
      const r = 35, cols = ctx.col.consultar(p.pos.x - r, p.pos.z - r, p.pos.x + r, p.pos.z + r);
      let k = -1, dk = Infinity;
      for (const i of cols) {
        if (!ctx.naturales.has(i) || this.ignorados.has(-i - 1)) continue;
        const c = ctx.col.cols[i];
        if (c.y1 < -1e5 || Math.abs(c.y0 - p.pos.y) > 3) continue;
        const d = Math.hypot(c.cx - p.pos.x, c.cz - p.pos.z);
        if (d < dk) { dk = d; k = i; }
      }
      if (k >= 0) { const c = ctx.col.cols[k]; this.estado = "farmeando"; return { tipo: "farmear", k, x: c.cx, y: c.y0, z: c.cz, desde: ctx.tiempo }; }
    }
    // ir a por lo que ha oído (si va armado) o pasear hacia dentro de la zona
    if (tt?.tipo === "ir" && tt.motivo !== "zona" && Math.hypot(tt.x - p.pos.x, tt.z - p.pos.z) > 4) return tt;
    const zr = zona.r * 0.6, a = this.az.rango(0, Math.PI * 2), rr = Math.sqrt(this.az.sig()) * zr;
    const x = zona.x + Math.cos(a) * rr, z = zona.z + Math.sin(a) * rr;
    this.estado = "posicionándose";
    return { tipo: "ir", x, y: ctx.col.superficie(x, z, 300), z, motivo: "pasear", desde: ctx.tiempo };
  }

  // ------------------------------------------------------------------ movimiento

  private girarHacia(yaw: number, pitch: number, vel: number, dt: number) {
    const d = difAngulo(this.yaw, yaw), m = vel * dt;
    this.yaw += Math.abs(d) < m ? d : Math.sign(d) * m;
    const dp = pitch - this.pitch;
    this.pitch += Math.abs(dp) < m ? dp : Math.sign(dp) * m;
    this.pitch = clamp(this.pitch, -1.45, 1.45);
  }

  private moverTarea(ctx: ContextoBot, a: AccionBot, dt: number) {
    const t = this.tarea, p = this.c.p;
    if (!t) { this.girarHacia(this.yaw + 0.5, 0, 1, dt); this.estado = "mirando"; return; }
    this.estado = t.tipo === "cofre" || t.tipo === "objeto" ? "loteando" : t.tipo === "farmear" ? "farmeando" : t.motivo === "zona" ? "rotando" : "posicionándose";
    if (ctx.tiempo - t.desde > 28) {   // no hay manera de llegar: a otra cosa
      if (t.tipo === "cofre") this.ignorados.add(t.c.id);
      else if (t.tipo === "objeto") this.ignorados.add(t.o.id);
      else if (t.tipo === "farmear") this.ignorados.add(-t.k - 1);
      this.tarea = null; return;
    }
    if (t.tipo === "cofre") {
      if (t.c.abierto) { this.tarea = null; return; }
      if (Math.hypot(t.c.x - p.pos.x, (t.c.y - p.pos.y) * 2, t.c.z - p.pos.z) < BOTIN.radioCofre - 0.3) { a.abrir = t.c; this.tarea = null; this.tPensar = 0.4; return; }
      this.irA(ctx, a, t.c.x, t.c.y, t.c.z, dt, true);
    } else if (t.tipo === "objeto") {
      if (!ctx.botin.suelo.includes(t.o)) { this.tarea = null; return; }
      if (Math.hypot(t.o.x - p.pos.x, (t.o.y - p.pos.y) * 2, t.o.z - p.pos.z) < 1.6) { a.recoger = t.o; this.tarea = null; this.tPensar = 0.2; return; }
      this.irA(ctx, a, t.o.x, t.o.y, t.o.z, dt, true);
    } else if (t.tipo === "farmear") {
      const c = ctx.col.cols[t.k];
      if (c.y1 < -1e5) { this.tarea = null; this.tPensar = 0; return; }
      const dh = Math.hypot(c.cx - p.pos.x, c.cz - p.pos.z) - Math.max(c.hx, 0.4);
      if (dh < 1.6) {
        const o = this.ojo();
        a.casilla = -1;
        this.girarHacia(yawHacia(c.cx - o.x, c.cz - o.z), Math.atan2(Math.min(c.y1, p.pos.y + 1.2) - o.y, dh + 0.5), 8, dt);
        a.disparar = true;
      } else this.irA(ctx, a, c.cx, c.y0, c.cz, dt, true);
    } else {
      if (Math.hypot(t.x - p.pos.x, t.z - p.pos.z) < 3.5) { this.tarea = null; this.tPensar = 0; return; }
      this.irA(ctx, a, t.x, t.y, t.z, dt, t.motivo !== "ruido");
    }
  }

  /** Andar hacia un punto: subir rompiendo techos o con rampas, bajar rompiendo el suelo, y salir de atascos. */
  private irA(ctx: ContextoBot, a: AccionBot, x: number, y: number, z: number, dt: number, sprint: boolean) {
    const p = this.c.p, m = a.mando;
    const dx = x - p.pos.x, dz = z - p.pos.z, dh = Math.hypot(dx, dz), dy = y - p.pos.y;
    let yawObj = yawHacia(dx, dz);
    if (this.tRodeo > 0) { this.tRodeo -= dt; yawObj = this.rodeoYaw; }
    m.adelante = 1;
    m.sprint = sprint;
    let pitchObj = 0;
    if (dy > 2.4 && dh < 6) {
      // está encima: si hay techo, romperlo; si no, rampa
      const techo = ctx.col.techo(p.pos.x, p.pos.z, p.pos.y + 1.9);
      if (techo < p.pos.y + 4.6) { a.casilla = -1; pitchObj = 1.35; a.disparar = true; m.adelante = 0; }
      else if (this.c.materiales >= COSTE && this.tConstruir <= 0) { a.construir = "rampa"; a.yawObra = yawObj; this.tConstruir = 0.5; }
    } else if (dy < -2.4 && dh < 2.2) {
      // está debajo: romper el suelo
      a.casilla = -1; pitchObj = -1.4; a.disparar = true; m.adelante = 0.2;
    }
    this.girarHacia(yawObj, pitchObj, 7, dt);
    // atascos
    this.tAtasco -= dt;
    if (this.tAtasco <= 0) {
      this.tAtasco = 0.7;
      const movido = Math.hypot(p.pos.x - this.refX, p.pos.z - this.refZ);
      this.atasco = movido < 0.5 && dh > 1.5 && m.adelante > 0.5 ? this.atasco + 1 : 0;
      this.refX = p.pos.x; this.refZ = p.pos.z;
      // atascado de verdad: rodear (de lado, y si sigue, en cualquier dirección)
      if (this.atasco >= 4 && this.tRodeo <= 0) {
        this.rodeoYaw = yawObj + (this.atasco >= 7 ? this.az.rango(-Math.PI, Math.PI) : (this.az.prob(0.5) ? 1 : -1) * Math.PI / 2);
        this.tRodeo = this.az.rango(1.2, 2.5);
      }
    }
    if (this.atasco >= 1 && this.atasco < 3) m.saltar = this.az.prob(0.5);
    if (this.atasco >= 2) {
      // ¿algo rompible delante? a picarlo
      const o = this.ojo(), fx = -Math.sin(yawObj), fz = -Math.cos(yawObj);
      let r = ctx.col.rayo(o.x, p.pos.y + 1.1, o.z, fx, 0, fz, 2.6), alto = true;
      if (!(r.col >= 0 && ctx.rompible(r.col))) { r = ctx.col.rayo(o.x, p.pos.y + 0.45, o.z, fx, 0, fz, 2.6); alto = false; }
      if (r.col >= 0 && ctx.rompible(r.col)) { a.casilla = -1; a.disparar = true; this.pitch = alto ? -0.25 : -0.65; }
      else if (this.atasco >= 3 && this.c.materiales >= COSTE && this.tConstruir <= 0 && dy > 0.8) { a.construir = "rampa"; a.yawObra = yawObj; this.tConstruir = 0.6; }
    }
  }

  // ------------------------------------------------------------------ curarse

  private curar(a: AccionBot, dt: number) {
    const i = this.curaUtil();
    if (i < 0) { this.modo = "mover"; this.tPensar = 0; return; }
    a.casilla = i;
    // la curación empieza al pulsar: se suelta y se vuelve a pulsar entre una y otra
    a.disparar = this.c.inv.curando > 0 ? true : !this.pulsoPrevio;
    this.pulsoPrevio = a.disparar;
    a.mando.agachar = true;
    this.girarHacia(this.yaw, 0, 2, dt);
  }

  // ------------------------------------------------------------------ combate

  private pelear(ctx: ContextoBot, a: AccionBot, dt: number) {
    const yo = this.c, p = yo.p, o = this.objetivo!, s = this.s;
    const rec = this.mem.get(o);
    if (!o.enJuego || !rec) { this.objetivo = null; this.modo = "mover"; this.tPensar = 0; return; }
    const visible = this.vistos.has(o);
    const tx = visible ? o.p.pos.x : rec.x, ty = visible ? o.p.pos.y : rec.y, tz = visible ? o.p.pos.z : rec.z;
    const ojo = this.ojo();
    const d = Math.hypot(tx - ojo.x, ty + 1.2 - ojo.y, tz - ojo.z);
    // arma según la distancia
    const esc = yo.armaUsable("escopeta"), fus = yo.armaUsable("fusil");
    const casilla = d < COMBATE.distEscopeta && esc >= 0 ? esc : fus >= 0 ? fus : esc;
    a.casilla = casilla;
    const arma = casilla >= 0 ? yo.inv.casillas[casilla] : null;
    const datos = arma?.tipo === "arma" ? ARMAS[arma.arma] : null;

    // punto al que apunta: pecho o cabeza, adelantando el movimiento del rival
    this.tErr -= dt;
    if (this.tErr <= 0) {
      this.tErr = this.az.rango(0.22, 0.5);
      const sigma = lerpStat(COMBATE.error, s.aim) * (p.velocidadHorizontal > 1 ? 1.3 : 1);
      const grande = this.az.prob(lerpStat(COMBATE.fallo, s.consistencia)) ? 4 : 1;
      this.errYaw = gauss(this.az) * sigma * grande;
      this.errPitch = gauss(this.az) * sigma * 0.7 * grande;
      this.cabeza = this.az.prob(0.1 + s.aim / 350);
    }
    const vuelo = datos ? d / datos.velocidad : 0;
    const ax = tx + (visible ? o.p.vel.x * vuelo : 0), az = tz + (visible ? o.p.vel.z * vuelo : 0);
    const ay = ty + (o.p.agachado ? 0.8 : this.cabeza ? 1.62 : 1.2) * (this.cabeza && !o.p.agachado ? 1 : 1);
    const dxa = ax - ojo.x, dza = az - ojo.z, dya = ay - ojo.y;
    const yawObj = yawHacia(dxa, dza), pitchObj = Math.atan2(dya, Math.hypot(dxa, dza));
    this.girarHacia(yawObj + this.errYaw, pitchObj + this.errPitch, lerpStat(COMBATE.giro, s.aim), dt);

    // disparar: viéndole, tras el tiempo de reacción y con la mira casi encima
    const reaccion = lerpStat(COMBATE.reaccion, s.decisiones);
    const desde = this.vistos.get(o) ?? Infinity;
    const encima = Math.abs(difAngulo(this.yaw, yawObj + this.errYaw)) < 0.05 && Math.abs(this.pitch - pitchObj - this.errPitch) < 0.05;
    if (visible && ctx.tiempo - desde > reaccion && encima && (!datos || d < datos.alcance * 0.9)) {
      a.disparar = datos?.automatica ? true : !this.pulsoPrevio;
    }
    if (!datos && d < 2.4) a.disparar = !this.pulsoPrevio;   // a pico
    this.pulsoPrevio = a.disparar;
    if (!visible && arma?.tipo === "arma" && datos && arma.balas < datos.cargador[arma.rareza] * 0.5) a.recargar = true;

    // moverse: distancia según el arma, de lado y saltando algo
    const m = a.mando;
    if (visible) {
      const pref = !datos ? 1 : datos.perdigones > 1 ? 3.5 : 22;
      m.adelante = d > pref + 4 ? 1 : d < pref - 6 ? -1 : 0;
      this.tLateral -= dt;
      if (this.tLateral <= 0) { this.tLateral = this.az.rango(0.35, 1.1); this.lateral = this.az.elegir([-1, 0, 1]); }
      m.derecha = this.lateral;
      m.saltar = d < 12 && this.az.prob(0.006);
      m.sprint = !datos && d > 4;
    } else {
      // perdido de vista: ir a donde estaba (con el arma en la mano)
      const dh = Math.hypot(tx - p.pos.x, tz - p.pos.z);
      if (dh < 2.5) { this.mem.delete(o); this.objetivo = null; this.modo = "mover"; this.tPensar = 0; return; }
      const guardaYaw = this.yaw, guardaPitch = this.pitch;
      this.irA(ctx, a, tx, ty, tz, dt, false);
      if (a.casilla === -1 && casilla >= 0 && !a.disparar) a.casilla = casilla;
      this.yaw = guardaYaw + difAngulo(guardaYaw, this.yaw); this.pitch = guardaPitch + (this.pitch - guardaPitch);
    }

    // construir para defenderse cuando le dan, y rampas si el rival está más alto
    if (this.tConstruir <= 0 && yo.materiales >= COSTE) {
      const dano = yo.tDano > ctx.tiempo - 0.5 && yo.atacante;
      if (dano && this.az.prob(0.25 + s.build / 160)) {
        const at = yo.atacante!;
        a.construir = this.piezaDefensa++ % 2 === 0 ? "muro" : "rampa";
        a.yawObra = yawHacia(at.p.pos.x - p.pos.x, at.p.pos.z - p.pos.z);
        a.disparar = false;
        this.tConstruir = lerpStat(COMBATE.construirCada, s.build);
      } else if (ty - p.pos.y > 2.6 && d < 30 && this.az.prob(0.3 + s.build / 200)) {
        a.construir = "rampa";
        a.yawObra = yawHacia(tx - p.pos.x, tz - p.pos.z);
        m.adelante = 1;
        this.tConstruir = lerpStat(COMBATE.construirCada, s.build) * 0.8;
      }
    }
  }
}
