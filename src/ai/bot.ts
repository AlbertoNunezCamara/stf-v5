// Cerebro de un bot (Hitos 4 y 5): percepción (vista y oído), caída, loteo, farmeo, rotación con la tormenta y el surge,
// combate con apuntado humano según sus stats, peleas de construcción (cajas, rampas, piece control, ediciones para
// disparar), personalidad, errores según el nivel, conocimiento de spot y juego en dúo (reboot). Sin gráficos.
// Produce cada tick lo mismo que el teclado y el ratón del humano: un Mando y unas órdenes.

import { Azar, difAngulo, clamp } from "../core/mates";
import { Mando, mandoVacio } from "../sim/personaje";
import { MundoColision } from "../sim/colision";
import { Construccion, Hueco, PiezaC, cajaHueco } from "../sim/construccion";
import { Botin, Cofre, ObjetoSuelo, BOTIN } from "../sim/botin";
import { Tormenta } from "../sim/tormenta";
import { Transporte } from "../sim/transporte";
import { Competidor, Ruido } from "../sim/competidor";
import { Spot } from "../world/datosMapa";
import { Reboot } from "../sim/reboot";
import { EstadoSurge, margenSurge } from "../sim/surge";
import { TipoPieza, COSTE, REJILLA } from "../data/construccion";
import { Objeto, ARMAS, CURAS, IdCura, IdMaterial, MATERIAL_MAX } from "../data/objetos";
import { PERCEPCION as PER, COMBATE, lerpStat, PERSONALIDADES, ERRORES, OBRA_BOT, REBOOT } from "../data/bots";
import { FASES } from "../data/tormenta";
import { PERSONAJE as FISICA_BOT } from "../data/fisica";
import { PUNTOS, RIESGO, puntosPuesto } from "../data/torneo";
import { orden } from "../sim/ordenes";
import { Navegador, Punto, celdaEn } from "./camino";

/** Lo que el bot necesita del mundo (todo lo que podría saber un jugador; lo que ve lo filtra la percepción). */
export interface ContextoBot {
  col: MundoColision;
  obra: Construccion;
  botin: Botin;
  tormenta: Tormenta;
  transporte: Transporte;
  competidores: Competidor[];
  ruidos: Ruido[];
  /** Búsqueda de caminos y cuántas búsquedas quedan en este tick (se reparten entre los bots). */
  nav: Navegador;
  navPresupuesto: { n: number };
  naturales: Map<number, IdMaterial>;
  spots: Spot[];
  tiempo: number;
  /** Cuántos van ya a caer en cada spot (se ve a los demás en el aire): se reparten. */
  caidas: Map<string, number>;
  /** Se puede romper con el pico (pieza del mapa, construcción o árbol/roca). */
  rompible(col: number): boolean;
  surge: { estado: EstadoSurge; limite: number };
  reboot: Reboot;
  /** Torneo que se juega: cuánto importa no morir y la tabla de puntos que toca. */
  torneo: { importancia: number; duos: boolean };
  /** Nivel medio del lobby (ver nivelDe). */
  nivelMedio: number;
  /** Equipos que siguen en la partida (si muere ahora, ese es su puesto). */
  equiposVivos: number;
}

/** Nivel de un jugador para comparar (la reputación que todos conocen); al humano se le supone uno. */
export function nivelDe(c: Competidor): number {
  const s = c.stats;
  return s ? s.aim * 0.4 + s.build * 0.2 + s.edit * 0.15 + s.decisiones * 0.25 : RIESGO.nivelHumano;
}

const logistica = (x: number) => 1 / (1 + Math.exp(-x));

export interface AccionBot {
  mando: Mando;
  disparar: boolean;
  recargar: boolean;
  /** Apuntar con la mira (menos dispersión; el primer tiro del fusil tras un descanso va recto). */
  apuntar: boolean;
  /** Casilla que quiere en la mano (−1 = pico; null = no cambiar). */
  casilla: number | null;
  abrir: Cofre | null;
  recoger: ObjetoSuelo | null;
  construir: TipoPieza | null;
  /** Hacia dónde construye (si no, hacia donde mira) y con qué inclinación (muros arriba, suelos abajo…). */
  yawObra: number | null;
  pitchObra: number;
  /** Pieza en un hueco concreto de la rejilla (cajas, tomar la pared del rival). */
  hueco: Hueco | null;
  /** Editar una pieza propia o del compañero (0 = dejarla entera). */
  editar: { id: number; e: number } | null;
  /** Usar la furgoneta de reboot (llevando la tarjeta del compañero). */
  usarVan: boolean;
  saltarBus: boolean;
}

type Tarea =
  | { tipo: "cofre"; c: Cofre; desde: number }
  | { tipo: "objeto"; o: ObjetoSuelo; desde: number }
  | { tipo: "farmear"; k: number; x: number; y: number; z: number; desde: number }
  | { tipo: "ir"; x: number; y: number; z: number; motivo: "zona" | "ruido" | "pasear" | "companero" | "reboot" | "tarjeta"; desde: number };

interface Recuerdo { x: number; y: number; z: number; t: number; visto: boolean; }

/** Dirección "hacia delante" del convenio del juego (yaw 0 mira a −z). */
export const yawHacia = (dx: number, dz: number) => Math.atan2(-dx, -dz);

// ------------------------------------------------------------------ rejilla (cajas y ediciones)

const W = REJILLA.lado, H = REJILLA.piso;
/** Ediciones de muro para asomarse (bits: fila·3 + columna, filas desde arriba). */
const PUERTA = (1 << 4) | (1 << 7), PUERTA_IZQ = (1 << 3) | (1 << 6), VENTANA_DER = 1 << 5;
const nivelMuro = (y: number) => Math.floor((y - REJILLA.y0 + 1.2) / H);

/** Muro del borde de la celda en la que se está, hacia (dx, dz). */
export function muroHacia(x: number, y: number, z: number, dx: number, dz: number): Hueco {
  const i = Math.floor(x / W), j = Math.floor(z / W), k = nivelMuro(y);
  if (Math.abs(dx) > Math.abs(dz)) return dx > 0 ? { tipo: "muro", i: i + 1, j, k, eje: "z", dir: 1 } : { tipo: "muro", i, j, k, eje: "z", dir: 3 };
  return dz > 0 ? { tipo: "muro", i, j: j + 1, k, eje: "x", dir: 0 } : { tipo: "muro", i, j, k, eje: "x", dir: 2 };
}

/** Caja: el muro hacia el rival, los dos lados, el de detrás y un cono de tejado. */
function caja(x: number, y: number, z: number, dx: number, dz: number): Hueco[] {
  const l = [muroHacia(x, y, z, dx, dz), muroHacia(x, y, z, dz, -dx), muroHacia(x, y, z, -dz, dx), muroHacia(x, y, z, -dx, -dz)];
  l.push({ tipo: "cono", i: Math.floor(x / W), j: Math.floor(z / W), k: nivelMuro(y) + 1, eje: "x", dir: 0 });
  return l;
}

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

/** Cuánto le sirve un objeto ahora (0 = nada): armas que faltan o mejores, escudos, curas, munición y materiales. */
export function valorObjeto(c: Competidor, o: Objeto): number {
  if (!utilParaBot(c, o)) return 0;
  const p = c.p, inv = c.inv;
  if (o.tipo === "arma") {
    const i = c.casillaArma(o.arma);
    if (i < 0) return (c.armaUsable("fusil") < 0 && c.armaUsable("escopeta") < 0 ? 14 : 9) + o.rareza;
    const t = inv.casillas[i]!;
    return t.tipo === "arma" ? 2.5 + (o.rareza - t.rareza) * 1.8 : 0;
  }
  if (o.tipo === "cura") {
    const d = CURAS[o.cura];
    const falta = (d.escudo > 0 ? Math.max(0, d.escudoMax - p.escudo) : 0) + (d.vida > 0 ? Math.max(0, d.vidaMax - p.vida) : 0);
    return 1.5 + Math.min(4, falta / 25) + (d.escudo > 0 ? 1 : 0);
  }
  if (o.tipo === "municion") {
    const usa = c.casillaArma(o.municion === "cartuchos" ? "escopeta" : "fusil") >= 0;
    const n = inv.municion[o.municion];
    return usa ? (n < 20 ? 5 : n < 60 ? 2.5 : 0.8) : 0.3;
  }
  const m = c.materiales;
  return m < 120 ? 3 : m < 300 ? 1.6 : 0.6;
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
  private modo: "mover" | "pelear" | "curar" | "huir" = "mover";
  private objetivo: Competidor | null = null;
  private tarea: Tarea | null = null;
  /** Puntuación de la tarea de botín en curso (para cambiar solo si aparece algo claramente mejor). */
  private notaTarea = 0;
  /** Disparo: cuándo pulsó por última vez, ráfaga en curso y cambio a fusil tras el escopetazo. */
  private tUltimoTiro = -9;
  private rafaga = 0;
  private tPausaRafaga = 0;
  private tCambioFusil = -9;
  /** La zona aprieta: aunque pelee, se mueve hacia ella. */
  private urgente: { x: number; y: number; z: number } | null = null;
  /** Se ha cubierto ya para curarse en esta tanda. */
  private cubiertoCura = false;
  /** Hacia dónde vigila cuando está quieto. */
  private yawVigia = 0;
  /** Fase en la que ha empezado a rotar (se compromete hasta llegar) y la rotación a la que volver tras lotear algo de camino. */
  private faseRotacion = -1;
  private tareaVuelta: Tarea | null = null;
  /** Camino que sigue (puntos por recorrer), adónde lleva y cuándo se calculó; sinCamino: no lo hay (va recto). */
  private ruta: Punto[] | null = null;
  private rutaMeta: Punto | null = null;
  private tRuta = -99;
  private sinCamino = false;
  /** Celdas por las que el camino pasaba pero no ha conseguido pasar (se olvidan con el tiempo). */
  private bloqueadas = new Set<number>();
  private tBloqueadas = 0;
  /** El camino calculado llega al destino (o se va recto). */
  private alcanzable = true;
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
  // personalidad y errores
  private per;
  /** 0 = nunca falla, 1 = falla todo lo que puede (según la consistencia). */
  private fallo: number;
  /** Error de esta partida: rota tarde. */
  private tarde: boolean;
  /** Materiales que guarda para pelear (los malos no guardan: se quedan sin materiales). */
  private reserva: number;
  /** En esta pelea se sobreextiende (persigue de más y no se retira con poca vida). */
  private sobreext = false;
  /** Above (+) / below (−) en el surge. */
  margen = Infinity;
  /** Lo que cree que vale la última pelea que ha valorado (puntos de torneo). */
  valor = 0;
  /** Hasta cuándo se queda quieto en su posición (jugando a posición). */
  private tQuieto = 0;
  // peleas de construcción
  private cola: Hueco[] = [];
  private peek: { id: number; fase: "editando" | "abierto"; t: number; desde: number; mal: boolean } | null = null;
  private tPeek = 0;
  private muroRival: { h: Hueco; id: number } | null = null;
  private huir = 0;
  // oído (para investigar y meterse en peleas ajenas)
  private oido: { x: number; y: number; z: number; t: number; disparo: boolean } | null = null;
  private tOidoDecidido = -1;
  // dúos
  private tSaltoComp = -1;
  private siguiendo = false;
  private kSpot = 20;
  /** Progreso hacia la tarjeta o la furgoneta: si no se acerca en un rato, lo deja. */
  private mejorD = Infinity;
  private tMejor = 0;
  private sinReboot = -99;
  private tareaProgreso: Tarea | null = null;

  constructor(private c: Competidor, semilla: number) {
    this.az = new Azar(semilla);
    this.retardoSalto = this.az.rango(0, 2.5);
    this.tPensar = this.az.rango(0, 0.3);
    this.per = PERSONALIDADES[c.personalidad];
    this.fallo = (100 - (c.stats?.consistencia ?? 50)) / 100;
    this.tarde = this.az.prob(ERRORES.rotacionTardia * this.fallo);
    this.reserva = (c.stats?.consistencia ?? 50) >= 60 ? ERRORES.reservaMateriales : 0;
  }

  private get s() { return this.c.stats!; }
  private ojo() { const p = this.c.p; return { x: p.pos.x, y: p.pos.y + p.alturaOjos, z: p.pos.z }; }

  paso(ctx: ContextoBot, dt: number): AccionBot {
    const a: AccionBot = { mando: mandoVacio(), disparar: false, recargar: false, apuntar: false, casilla: null, abrir: null, recoger: null, construir: null, yawObra: null,
      pitchObra: 0, hueco: null, editar: null, usarVan: false, saltarBus: false };
    const p = this.c.p;
    if (this.c.aBordo) { this.enDirigible(ctx, a); return a; }
    if (p.aire !== "no") { this.enAire(ctx, a, dt); return a; }

    this.tPercibir -= dt;
    if (this.tPercibir <= 0) { this.tPercibir = lerpStat(PER.periodo, this.s.decisiones); this.percibir(ctx); }
    this.tPensar -= dt;
    if (this.tPensar <= 0) { this.tPensar = lerpStat(COMBATE.pensar, this.s.decisiones) * this.az.rango(0.8, 1.2); this.pensar(ctx); }
    this.tConstruir -= dt;
    this.tPeek -= dt;
    if (this.peekPendiente !== null) { a.editar = { id: this.peekPendiente, e: 0 }; this.peekPendiente = null; }

    if (this.modo === "pelear" && this.objetivo) this.pelear(ctx, a, dt);
    else if (this.modo === "huir" && this.objetivo) this.retirarse(ctx, a, dt);
    else if (this.modo === "curar") this.curar(ctx, a, dt);
    else this.moverTarea(ctx, a, dt);
    // piezas en cola (cajas): una cada poco, según la stat de construcción
    if (this.cola.length && this.tConstruir <= 0 && !a.construir && !a.editar) {
      while (this.cola.length && ctx.obra.ocupado(this.cola[0])) this.cola.shift();
      const h = this.cola.shift();
      if (h && this.c.materiales >= COSTE) {
        a.hueco = h; a.disparar = false;
        this.tConstruir = lerpStat(OBRA_BOT.intervalo, this.s.build) * this.az.rango(0.85, 1.3);
      } else this.cola.length = 0;
    }

    a.mando.yaw = this.yaw;
    a.mando.pitch = this.pitch;
    return a;
  }

  // ------------------------------------------------------------------ dirigible y caída

  private enDirigible(ctx: ContextoBot, a: AccionBot) {
    const comp = this.c.companero;
    this.estado = "dirigible";
    // con un compañero humano: salta cuando salta él y le sigue en el aire
    if (comp && !comp.esBot && comp.vivo) {
      if (comp.aBordo) { this.estado = "esperando a que salte el compañero"; return; }
      if (this.tSaltoComp < 0) this.tSaltoComp = ctx.tiempo + this.az.rango(0.2, 1.6 - this.c.compenetracion / 100);
      this.siguiendo = true;
      a.saltarBus = ctx.tiempo >= this.tSaltoComp;
      return;
    }
    // compañero bot que ya ha saltado: detrás de él (salvo que el coach le haya marcado dónde caer y le haga caso)
    if (comp && comp.esBot && !comp.aBordo && comp.vivo && !orden(this.c, "caida")) {
      if (this.tSaltoComp < 0) this.tSaltoComp = ctx.tiempo + this.az.rango(0.1, 1.2 - this.c.compenetracion / 120);
      if (!this.destino) this.destino = this.elegirCaida(ctx);
      a.saltarBus = ctx.tiempo >= this.tSaltoComp;
      return;
    }
    if (!this.destino) this.destino = this.elegirCaida(ctx);
    const b = ctx.transporte.posicion();
    const d = Math.hypot(b.x - this.destino.x, b.z - this.destino.z);
    // salta cuando el destino está a tiro y el dirigible empieza a alejarse (o ya está muy cerca); si el coach le ha
    // marcado dónde caer, salta en el punto más cercano de la ruta aunque quede lejos
    const mandado = !!orden(this.c, "caida");
    if (ctx.transporte.puedeSaltar && ctx.transporte.t > this.retardoSalto && (d < 60 || (d > this.dBusPrevio && (d < 190 || mandado)))) a.saltarBus = true;
    this.dBusPrevio = d;
  }

  private elegirCaida(ctx: ContextoBot): { x: number; z: number; cofre: Cofre | null } {
    const t = ctx.transporte, comp = this.c.companero;
    // orden del coach: el spot más cercano al punto marcado
    const marcada = orden(this.c, "caida");
    const spotOrden = marcada ? ctx.spots.reduce((m, s) => (Math.hypot(s.x - marcada.x, s.z - marcada.z) < Math.hypot(m.x - marcada.x, m.z - marcada.z) ? s : m)) : null;
    // en dúo, el segundo en decidir cae en el mismo spot que su compañero
    const spotComp = spotOrden ?? (comp?.destinoCaida
      ? ctx.spots.reduce((m, s) => (Math.hypot(s.x - comp.destinoCaida!.x, s.z - comp.destinoCaida!.z) < Math.hypot(m.x - comp.destinoCaida!.x, m.z - comp.destinoCaida!.z) ? s : m))
      : null);
    // spots a tiro de la ruta, con más peso los grandes y los que mejor conoce
    const cand = spotComp ? [{ s: spotComp, peso: 1 }] : ctx.spots.map((s) => {
      const vx = t.bx - t.ax, vz = t.bz - t.az, l2 = vx * vx + vz * vz;
      const u = clamp(((s.x - t.ax) * vx + (s.z - t.az) * vz) / l2, 0, 1);
      const dRuta = Math.hypot(s.x - (t.ax + u * vx), s.z - (t.az + u * vz));
      const ya = ctx.caidas.get(s.nombre) ?? 0;
      const k = this.c.conocimiento[s.nombre] ?? 20;
      // el dúo pesa como uno solo al repartirse
      // en los torneos importantes se evitan más los spots compartidos
      return { s, peso: dRuta < 170 ? ((s.grande ? 1.8 : 1) * (1 + k / 40) * this.az.rango(0.3, 1)) / (1 + (1.5 + ctx.torneo.importancia * 4) * ya) : 0 };
    }).filter((c) => c.peso > 0);
    const spot = cand.length ? cand.reduce((m, c) => (c.peso > m.peso ? c : m)).s : this.az.elegir(ctx.spots);
    if (!spotComp) ctx.caidas.set(spot.nombre, (ctx.caidas.get(spot.nombre) ?? 0) + (comp ? 2 : 1));
    this.kSpot = this.c.conocimiento[spot.nombre] ?? 20;
    // cofre: uno distinto del del compañero (cuanto mejor conoce el spot, más cerca cae del cofre)
    const cofres = ctx.botin.cofres.filter((c) => Math.max(Math.abs(c.x - spot.x), Math.abs(c.z - spot.z)) < spot.mitad + 2
      && (!comp?.destinoCaida || Math.hypot(c.x - comp.destinoCaida.x, c.z - comp.destinoCaida.z) > 6));
    const cofre = cofres.length ? this.az.elegir(cofres) : null;
    const fin = (d: { x: number; z: number; cofre: Cofre | null }) => { this.c.destinoCaida = { x: d.x, z: d.z }; return d; };
    if (!cofre) return fin({ x: spot.x + this.az.rango(-spot.mitad, spot.mitad) * 0.6, z: spot.z + this.az.rango(-spot.mitad, spot.mitad) * 0.6, cofre: null });
    // aterrizar en un sitio abierto a la altura del cofre, cerca de él (no encima del tejado)
    const a0 = this.az.rango(0, Math.PI * 2);
    const radios = this.kSpot > 60 ? [3, 5, 8, 12] : [4, 7, 10, 14];
    for (const r of radios) for (let k = 0; k < 8; k++) {
      const a = a0 + (k * Math.PI) / 4, x = cofre.x + Math.cos(a) * r, z = cofre.z + Math.sin(a) * r;
      const y = ctx.col.superficie(x, z, 300);
      if (Math.abs(y - cofre.y) < 1.2 && y > ctx.col.terreno.nivelAgua(x, z)) return fin({ x, z, cofre });
    }
    return fin({ x: cofre.x, z: cofre.z, cofre });
  }

  private enAire(ctx: ContextoBot, a: AccionBot, dt: number) {
    const p = this.c.p, comp = this.c.companero;
    if (this.siguiendo && comp && comp.vivo && !comp.aBordo) {
      // detrás del compañero humano, a unos metros
      const off = 7 + (100 - this.c.compenetracion) * 0.12;
      this.destino = { x: comp.p.pos.x + off * Math.cos(this.c.id), z: comp.p.pos.z + off * Math.sin(this.c.id), cofre: null };
    }
    const d = this.destino ?? { x: p.pos.x, z: p.pos.z, cofre: null };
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
      if (otro.aliado(yo) || !otro.enJuego) { this.vistos.delete(otro); continue; }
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
      if (r.t <= this.tRuido || r.autor.aliado(yo) || !r.autor.enJuego) continue;
      const d = Math.hypot(r.x - o.x, r.z - o.z);
      if (d > r.radio) continue;
      if (!this.oido || r.t > this.oido.t + 0.5 || (r.radio >= PER.disparo && !this.oido.disparo))
        this.oido = { x: r.x, y: r.y, z: r.z, t: r.t, disparo: r.radio >= PER.disparo };
      if (this.vistos.has(r.autor)) continue;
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
    const yo = this.c, p = yo.p, comp = yo.companero, s = this.s;
    // surge: los que van por debajo buscan daño; los que van sobrados se lo toman con calma
    this.margen = ctx.surge.estado === "no" ? Infinity : margenSurge(ctx.competidores.map((c) => c.p), p, ctx.surge.limite);
    // al principio (hasta que cierra la primera zona) se lotea y se evitan peleas lejanas: el surge las provoca después
    let distPelea = this.per.distPelea;
    if (this.margen < 0) distPelea = Math.max(distPelea * 1.8, 70);
    else if (this.margen < 40) distPelea *= 1.25;
    // órdenes del coach (si las obedece)
    const actitud = orden(yo, "actitud");
    if (actitud === "agresivo") distPelea *= 1.35;
    else if (actitud === "pasivo") distPelea *= 0.65;
    if (orden(yo, "evitarSurge") && this.margen < 30) distPelea = Math.max(distPelea * 1.4, 50);
    // con el reboot del compañero pendiente se evitan peleas (salvo que le disparen o estén encima)
    if (yo.tarjeta || (comp && !comp.vivo && ctx.reboot.tarjetas.some((k) => k.de === comp))) distPelea = Math.min(distPelea, 12);
    // el compañero avisa de con quién pelea y de quién le dispara (más a menudo cuanto más compenetrados)
    if (comp?.enJuego && Math.hypot(comp.p.pos.x - p.pos.x, comp.p.pos.z - p.pos.z) < 100 && this.az.prob(0.25 + yo.compenetracion / 130)) {
      const o = comp.objetivoActual ?? (comp.tDano > ctx.tiempo - 2 ? comp.atacante : null);
      if (o && o.enJuego && !o.aliado(yo) && !this.vistos.has(o))
        this.mem.set(o, { x: o.p.pos.x + this.az.rango(-3, 3), y: o.p.pos.y, z: o.p.pos.z + this.az.rango(-3, 3), t: ctx.tiempo, visto: false });
    }
    // enemigo: el visible más cercano; si no, el recuerdo más reciente (y mejor el mismo que el compañero, el que le
    // dispara, el que está tocado o el que está ocupado recargando, curándose o con otro)
    let enemigo: Competidor | null = null, mejor = Infinity;
    for (const [o, m] of this.mem) {
      const ve = this.vistos.has(o);
      let d = Math.hypot(m.x - p.pos.x, m.z - p.pos.z) + (ve ? 0 : 40) + (ctx.tiempo - m.t) * 10 - (comp && o === comp.objetivoActual ? 20 : 0);
      if (o === this.objetivo) d -= 8;
      if (yo.atacante === o && yo.tDano > ctx.tiempo - 3) d -= 15;
      if (ve) d -= this.debil(o) * 25 + (this.ocupado(o) ? 10 : 0);
      if (d < mejor) { mejor = d; enemigo = o; }
    }
    const armado = yo.armaUsable("escopeta") >= 0 || yo.armaUsable("fusil") >= 0;
    const dEnemigo = enemigo ? Math.hypot(enemigo.p.pos.x - p.pos.x, enemigo.p.pos.z - p.pos.z) : Infinity;
    const visible = !!enemigo && this.vistos.has(enemigo);
    // la zona aprieta: aunque pelee, se moverá hacia ella
    this.urgente = this.zonaUrgente(ctx);
    // retirarse con poca vida (si sabe y no se está sobreextendiendo): caja y curarse, o salir corriendo
    if (this.modo === "huir" && this.huir > 0) return;
    // (huir corriendo de cerca es regalar la espalda: sin caja posible, solo se va si el rival está lejos o no le ve;
    // y si el rival también está tocado, se remata)
    const puedeCaja = s.build >= 40 && yo.materiales >= 5 * COSTE && !this.encajado(ctx);
    const rivalTocado = visible && this.debil(enemigo!) > 0.55;
    if (this.modo === "pelear" && enemigo && p.vida + p.escudo < 50 && !this.sobreext && dEnemigo > 5 && this.curaUtil() >= 0
      && !rivalTocado && (puedeCaja || dEnemigo > 25 || !visible) && this.az.prob(0.35 + s.decisiones / 200)) {
      this.modo = "huir"; this.huir = 4; this.objetivo = enemigo; this.estado = "retirándose";
      if (puedeCaja) this.cola = caja(p.pos.x, p.pos.y, p.pos.z, enemigo.p.pos.x - p.pos.x, enemigo.p.pos.z - p.pos.z);
      return;
    }
    // sin arma solo se pelea a pico si le están pegando a bocajarro; si no, primero a lotear
    const aPico = !armado && dEnemigo < 3.5 && yo.tDano > ctx.tiempo - 1.5;
    // pelea si está a la distancia de su personalidad, si ya estaba peleando con él o si le están disparando
    const meDisparan = yo.tDano > ctx.tiempo - 3 && yo.atacante === enemigo;
    const persigue = this.per.persigue * (this.sobreext ? 2 : 1);
    // ¿qué le beneficia más: ir a por la kill o seguir posicionándose? (los que se sobreextienden se lo creen todo)
    const valor = enemigo ? this.valorPelea(ctx, enemigo) + (this.sobreext ? 1.5 : 0) : 0;
    this.valor = valor;
    const sigue = this.modo === "pelear" && this.objetivo === enemigo;
    // no le conviene: si el rival aún no le ataca, se aparta (aunque se lo cruce); si ya le dispara, se cubre y se va si sabe
    // (lo de no atacarle ya va en «quiere»: sigue con lo suyo); huir solo si le disparan de lejos y no va justo de zona
    const t = ctx.tormenta, zona = t.estado === "final" ? t.actual : t.siguiente;
    const vaJusto = t.fuera(p.pos.x, p.pos.z) || Math.hypot(p.pos.x - zona.x, p.pos.z - zona.z) > zona.r * 0.9;
    const evitar = enemigo && !sigue && this.modo !== "huir" && valor < -2.5 && meDisparan && dEnemigo > 12 && !vaJusto && this.az.prob(s.decisiones / 130);
    if (enemigo && evitar) {
      this.modo = "huir"; this.huir = 3; this.objetivo = enemigo; this.estado = "evitando a " + enemigo.nombre;
      if (s.build >= 40 && yo.materiales >= 2 * COSTE) this.cola = [muroHacia(p.pos.x, p.pos.y, p.pos.z, enemigo.p.pos.x - p.pos.x, enemigo.p.pos.z - p.pos.z)];
      return;
    }
    const atacaYa = enemigo && (meDisparan || (enemigo.objetivoActual === yo && dEnemigo < RIESGO.encontronazo));
    // alcance útil de lo que lleva: con fusil se pica desde lejos; con escopeta solo, hay que estar cerca
    const alcance = yo.armaUsable("fusil") >= 0 ? COMBATE.alcanceFusil : yo.armaUsable("escopeta") >= 0 ? COMBATE.alcanceEscopeta : 0;
    // si le ve y él también le está mirando, apartarse sale caro: la pelea llega igual
    const meVe = visible && enemigo!.objetivoActual === yo;
    // al final de la partida (círculos pequeños, pocos vivos) no hay dónde esconderse
    const final = ctx.tormenta.fase >= FASES.length - 2 || ctx.equiposVivos <= (ctx.torneo.duos ? 3 : 4);
    // a quien está tocado, recargando o curándose se le empuja
    const oportunidad = visible && (this.debil(enemigo!) > 0.55 || this.ocupado(enemigo!)) && dEnemigo < Math.max(distPelea, 45);
    const quiere = (dEnemigo < RIESGO.encontronazo && (valor > -2.5 || atacaYa)) || meDisparan
      || (valor > 0 && dEnemigo < distPelea)
      || (sigue && valor > -1.5 && dEnemigo < distPelea + persigue)
      // a la vista y a tiro: se le dispara (en los torneos importantes, de lejos solo si compensa)
      || (visible && dEnemigo < alcance && (valor > -1.5 - s.aim / 50 + ctx.torneo.importancia * 1.2 || meVe || final))
      || (final && dEnemigo < Math.max(distPelea, 55) && valor > -4)
      || oportunidad;
    if (enemigo && quiere && (armado || aPico)) {
      if (this.objetivo !== enemigo) { this.sobreext = this.az.prob(ERRORES.sobreextender * this.fallo); this.muroRival = null; }
      this.modo = "pelear"; this.objetivo = enemigo; yo.objetivoActual = enemigo; this.estado = "peleando con " + enemigo.nombre; return;
    }
    this.objetivo = null;
    yo.objetivoActual = null;
    this.cerrarPeek();
    const ultimoPeligro = Math.max(yo.tDano, ...[...this.mem.values()].map((m) => m.t), -99);
    const resguardado = this.encajado(ctx) && ctx.tiempo - yo.tDano > 1.2;
    if (this.curaUtil() >= 0 && (ctx.tiempo - ultimoPeligro > 2.5 || resguardado) && !ctx.tormenta.fuera(p.pos.x, p.pos.z)) {
      this.modo = "curar"; this.estado = "curándose"; return;
    }
    if (this.modo === "curar") { this.c.inv.curando = 0; this.cubiertoCura = false; }
    this.modo = "mover";
    this.tarea = this.elegirTarea(ctx);
  }

  /**
   * Lo que cree que gana (en puntos de torneo) si pelea contra o (o contra un rival medio si o es null):
   * probabilidad de ganar × lo que da la kill − probabilidad de perder × lo que perdería de puesto al morir ahora.
   * El peso de morir sube con la importancia del torneo; los mejores del lobby valoran más las kills.
   */
  valorPelea(ctx: ContextoBot, o: Competidor | null, ocupado = false): number {
    const yo = this.c, p = yo.p, n = Math.max(1, ctx.equiposVivos), duos = ctx.torneo.duos;
    const yoN = nivelDe(yo), suN = o ? nivelDe(o) : ctx.nivelMedio;
    // probabilidad de ganar el duelo: nivel, vida, altura, si el rival ya está peleando con otro y los compañeros cerca
    let x = (yoN - suN) / RIESGO.escalaNivel + (p.vida + p.escudo - 150) / 120;
    if (o) {
      ocupado ||= (!!o.objetivoActual && o.objetivoActual !== yo) || (o.tDano > ctx.tiempo - 2 && o.atacante !== yo);
      // la vida del rival solo se sabe viéndole (y al dispararle)
      if (this.vistos.has(o)) x += this.debil(o) * 1.6 - 0.25;
      if (o.inv.recargando > 0 || o.inv.curando > 0) x += 0.5;
      if (o.p.pos.y - p.pos.y > 3) x -= 0.4;
      const comp = yo.companero;
      if (comp?.enJuego && Math.hypot(comp.p.pos.x - p.pos.x, comp.p.pos.z - p.pos.z) < 40) x += 0.5;
      const suyo = o.companero;
      if (suyo?.enJuego && Math.hypot(suyo.p.pos.x - o.p.pos.x, suyo.p.pos.z - o.p.pos.z) < 40) x -= 0.5;
    }
    if (ocupado) x += 0.8;
    const pGanar = logistica(x);
    // si sobrevive: puesto esperado según su nivel frente al lobby (promedio de un rango de puestos)
    const fuerza = logistica((yoN - ctx.nivelMedio) / RIESGO.escalaNivel);
    const desde = Math.max(1, Math.round(1 + (n - 1) * (1 - fuerza) * 0.4)), hasta = Math.max(desde, Math.round(1 + (n - 1) * Math.min(1, (1 - fuerza) * 1.6)));
    let suma = 0;
    for (let k = desde; k <= hasta; k++) suma += puntosPuesto(duos, k);
    const pierde = Math.max(0, suma / (hasta - desde + 1) - puntosPuesto(duos, n));
    // la kill: sus puntos y, si deja a su equipo fuera, el puesto que se sube
    const ultimo = o ? !o.companero?.vivo : false;
    const gana = PUNTOS.eliminacion + (ultimo ? puntosPuesto(duos, n - 1) - puntosPuesto(duos, n) : 0);
    const elite = Math.max(0, yoN - ctx.nivelMedio - RIESGO.elite) / 6;
    let peso = lerpStat(RIESGO.pesoMuerte, ctx.torneo.importancia * 100);
    // coach: prioridad a las kills (valen más) o a la posición (morir cuesta más)
    const prioridad = orden(yo, "prioridad");
    const gana2 = prioridad === "kills" ? gana * 1.6 : gana;
    if (prioridad === "posicion") peso *= 1.6;
    // si no pelea muere igual: por debajo en el surge, o en el último círculo (la tormenta acaba con todos)
    if (this.margen < 0) peso *= ctx.surge.estado === "activo" ? 0.15 : 0.5;
    if (ctx.tormenta.fase >= FASES.length - 1) peso *= ctx.tormenta.estado === "espera" ? 0.6 : 0.3;
    // la personalidad pesa menos cuanto más importa el torneo (en una final hasta los w-key juegan a posición; los mejores no tanto)
    let v = pGanar * gana2 * (1 + elite) - (1 - pGanar) * pierde * peso + this.per.riesgo * (1 - ctx.torneo.importancia * 0.6);
    // por debajo en el surge hace falta daño
    if (this.margen < 0) v += ctx.surge.estado === "activo" ? 3 : 1;
    // coach: más o menos agresivo, y buscar daño antes de quedarse por debajo en el surge
    const actitud = orden(yo, "actitud");
    if (actitud === "agresivo") v += 1.2;
    else if (actitud === "pasivo") v -= 1.2;
    if (orden(yo, "evitarSurge") && ctx.surge.estado !== "no" && this.margen >= 0 && this.margen < 30) v += 1;
    return v;
  }

  /** Algo que merezca la pena casi de paso hacia la zona (cerca y sin alejarse de ella). */
  private botinDeCamino(ctx: ContextoBot, zona: { x: number; z: number; r: number }): Tarea | null {
    const yo = this.c, p = yo.p.pos, dz = Math.hypot(p.x - zona.x, p.z - zona.z);
    let mejor: Tarea | null = null, nm = 0;
    for (const o of ctx.botin.suelo) {
      if (this.ignorados.has(o.id) || Math.abs(o.y - p.y) > 2) continue;
      const d = Math.hypot(o.x - p.x, o.z - p.z);
      if (d > 9 || Math.hypot(o.x - zona.x, o.z - zona.z) > dz + 2) continue;
      const v = valorObjeto(yo, o.obj);
      if (v < 2.5) continue;
      const n = v / (d + 4);
      if (n > nm) { nm = n; mejor = { tipo: "objeto", o, desde: ctx.tiempo }; }
    }
    return mejor;
  }

  /** Lo tocado que se ve a un rival (0 = entero, 1 = a punto de caer): se ve al dispararle (los números de daño y la barra). */
  private debil(o: Competidor): number {
    return clamp((175 - o.p.vida - o.p.escudo) / 175, 0, 1);
  }

  /** El rival está recargando, curándose o peleando con otro: buen momento para empujarle. */
  private ocupado(o: Competidor): boolean {
    return o.inv.recargando > 0 || o.inv.curando > 0 || (!!o.objetivoActual && o.objetivoActual !== this.c);
  }

  /** Si la zona ya no espera (está fuera o no le da tiempo a llegar con un margen), el punto al que tiene que ir. */
  private zonaUrgente(ctx: ContextoBot): { x: number; y: number; z: number } | null {
    const t = ctx.tormenta, p = this.c.p;
    if (t.estado === "previa") return null;
    const zona = t.estado === "final" ? t.actual : t.siguiente;
    const dZona = Math.hypot(p.pos.x - zona.x, p.pos.z - zona.z);
    if (dZona < zona.r * 0.85) return null;
    const necesita = (dZona - zona.r * 0.6) / (FISICA_BOT.velocidad * 0.8);
    const queda = t.estado === "espera" ? t.restante + FASES[t.fase].cierre * 0.6 : t.estado === "cierre" ? t.restante * 0.6 : 0;
    if (!t.fuera(p.pos.x, p.pos.z) && queda > necesita + 6) return null;
    const suyo = this.c.puntoRotacion?.fase === t.fase ? this.c.puntoRotacion : null;
    const k = (zona.r * 0.4) / Math.max(1, dZona);
    const x = suyo ? suyo.x : zona.x + (p.pos.x - zona.x) * k, z = suyo ? suyo.z : zona.z + (p.pos.z - zona.z) * k;
    return { x, y: ctx.col.superficie(x, z, 300), z };
  }

  /** Está metido en una caja (al menos tres muros alrededor). */
  private encajado(ctx: ContextoBot): boolean {
    const p = this.c.p;
    let n = 0;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (ctx.obra.ocupado(muroHacia(p.pos.x, p.pos.y, p.pos.z, dx, dz))) n++;
    return n >= 3;
  }

  /** La pieza es suya o de su compañero. */
  private nuestra(ctx: ContextoBot, pz: PiezaC): boolean {
    const d = ctx.competidores[pz.dueno];
    return !!d && d.aliado(this.c);
  }

  /** Cierra la edición abierta para asomarse (la deja entera en el siguiente paso). */
  private peekPendiente: number | null = null;
  private cerrarPeek() {
    if (this.peek && this.peek.fase === "abierto") this.peekPendiente = this.peek.id;
    this.peek = null;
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
    const comp = yo.companero;
    // ya rotando en esta fase: sigue hasta llegar (sin dar media vuelta por el botín: solo lo que pilla de camino)
    const rot = this.tarea?.tipo === "ir" && this.tarea.motivo === "zona" ? this.tarea : null;
    if (rot && this.faseRotacion === t.fase && dZona > zona.r * 0.5 && Math.hypot(rot.x - p.pos.x, rot.z - p.pos.z) > 3.5) {
      const deCamino = this.botinDeCamino(ctx, zona);
      if (deCamino) { this.tareaVuelta = rot; return deCamino; }
      this.estado = "rotando";
      return rot;
    }
    if (t.estado !== "previa" && dZona > zona.r * 0.8) {
      const necesita = (dZona - zona.r * 0.5) / 5.4;
      // margen: cuanto mejor rota, antes; los pasivos y rotadores, antes aún; los w-key, tarde; y alguno se despista
      // y en los torneos importantes, antes todavía (a full posición)
      const rotar = orden(yo, "rotar");
      const margen = Math.max(0, 30 - this.s.rotacion * 0.2 + this.per.margenRotacion + ctx.torneo.importancia * 20 - (this.tarde ? 18 : 0)
        + (rotar === "pronto" ? 25 : rotar === "tarde" ? -20 : 0));
      const queda = t.estado === "espera" ? t.restante + FASES[t.fase].cierre * 0.5 : t.estado === "cierre" ? t.restante * 0.5 : 0;
      // con el reboot pendiente solo rota si ya no queda tiempo (sin margen)
      const reboot = !!yo.tarjeta || (comp && !comp.vivo && ctx.reboot.tarjetas.some((k) => k.de === comp));
      if (t.fuera(p.pos.x, p.pos.z) || queda < necesita + (reboot ? 0 : margen)) {
        const ya = this.tarea?.tipo === "ir" && this.tarea.motivo === "zona" ? this.tarea : null;
        if (ya) return ya;
        this.estado = "rotando";
        this.faseRotacion = t.fase;
        // en dúo rotan al mismo punto (el que decide primero)
        const suyo = comp?.enJuego && comp.puntoRotacion?.fase === t.fase ? comp.puntoRotacion : null;
        let x: number, z: number;
        if (suyo) { x = suyo.x + this.az.rango(-4, 4); z = suyo.z + this.az.rango(-4, 4); }
        else {
          const k = (zona.r * this.az.rango(0.2, 0.55)) / Math.max(1, dZona);
          x = zona.x + (p.pos.x - zona.x) * k; z = zona.z + (p.pos.z - zona.z) * k;
          yo.puntoRotacion = { x, z, fase: t.fase };
        }
        return { tipo: "ir", x, y: ctx.col.superficie(x, z, 300), z, motivo: "zona", desde: ctx.tiempo };
      }
    }
    // tras coger algo de camino, de vuelta a la rotación
    if (this.tareaVuelta && this.faseRotacion === t.fase && (this.tarea === null || this.tarea === this.tareaVuelta || this.tarea.tipo === "cofre" || this.tarea.tipo === "objeto")) {
      const v = this.tareaVuelta;
      const sigue = this.tarea && this.tarea !== v && ((this.tarea.tipo === "cofre" && !this.tarea.c.abierto) || (this.tarea.tipo === "objeto" && ctx.botin.suelo.includes(this.tarea.o)));
      if (sigue) return this.tarea;
      this.tareaVuelta = null;
      if (v.tipo === "ir" && dZona > zona.r * 0.5) { this.estado = "rotando"; return v; }
    }
    this.tareaVuelta = null;
    const tt = this.tarea;
    // reboot: con la tarjeta, a la furgoneta más cercana; con el compañero muerto, a por su tarjeta
    const rebootPosible = ctx.tiempo - this.sinReboot > 25;
    if (yo.tarjeta && rebootPosible) {
      const f = ctx.reboot.cercana(p.pos.x, p.pos.z);
      if (f) {
        const q = Reboot.costado(f);
        this.estado = "a la furgoneta";
        return tt?.tipo === "ir" && tt.motivo === "reboot" ? tt : { tipo: "ir", x: q.x, y: f.y, z: q.z, motivo: "reboot", desde: ctx.tiempo };
      }
    }
    if (comp && !comp.vivo && rebootPosible) {
      const k = ctx.reboot.tarjetas.find((t) => t.de === comp);
      if (k && Math.hypot(k.x - p.pos.x, k.z - p.pos.z) < 300) {
        this.estado = "a por la tarjeta";
        return tt?.tipo === "ir" && tt.motivo === "tarjeta" ? tt : { tipo: "ir", x: k.x, y: k.y, z: k.z, motivo: "tarjeta", desde: ctx.tiempo };
      }
    }
    // reagruparse si el compañero se ha alejado (más pegados cuanto más compenetrados)
    if (comp?.enJuego && Math.hypot(comp.p.pos.x - p.pos.x, comp.p.pos.z - p.pos.z) > (orden(yo, "reagrupar") ? 14 : 60 - yo.compenetracion * 0.4)) {
      this.estado = "con el compañero";
      return { tipo: "ir", x: comp.p.pos.x, y: comp.p.pos.y, z: comp.p.pos.z, motivo: "companero", desde: ctx.tiempo };
    }
    // investigar lo que oye o meterse en una pelea ajena (según la personalidad; si va por debajo en el surge, más)
    const armado = yo.armaUsable("fusil") >= 0 || yo.armaUsable("escopeta") >= 0;
    const o = this.oido;
    if (o && armado && o.t > this.tOidoDecidido && ctx.tiempo - o.t < 3 && p.vida + p.escudo > 60) {
      this.tOidoDecidido = o.t;
      // solo si le compensa: contra un rival medio, y si es una pelea ajena, con él ya ocupado
      const compensa = this.valorPelea(ctx, null, o.disparo) > 0;
      const pr = orden(yo, "prioridad");
      const prob = compensa ? (o.disparo ? this.per.terceros : this.per.investigar) * (this.margen < 0 ? 1.6 : 1) * (pr === "kills" ? 1.5 : pr === "posicion" ? 0.5 : 1) : 0;
      if (this.az.prob(prob)) { this.estado = o.disparo ? "a la pelea" : "investigando"; return { tipo: "ir", x: o.x, y: o.y, z: o.z, motivo: "ruido", desde: ctx.tiempo }; }
    }
    if (tt?.tipo === "ir" && tt.motivo === "ruido" && Math.hypot(tt.x - p.pos.x, tt.z - p.pos.z) > 4 && ctx.tiempo - tt.desde < 20) return tt;
    // mantener la tarea de loteo/farmeo en curso si sigue valiendo
    // si pelear no le compensa, deja el botín que un rival conocido tiene más cerca (así no se choca con él)
    const rivales = this.valorPelea(ctx, null) < 0 ? [...this.mem.values()].filter((m) => ctx.tiempo - m.t < 4) : [];
    const disputado = (x: number, z: number) => {
      const d = Math.hypot(x - p.pos.x, z - p.pos.z);
      return rivales.some((m) => { const dr = Math.hypot(x - m.x, z - m.z); return dr < 15 && dr < d; });
    };
    // botín: lo que más le sirve por metro andado (un arma que le falta compensa un rodeo; munición sobrante, no).
    // Sigue con lo que iba a por ello salvo que aparezca algo bastante mejor.
    const sigueValiendo = (tt?.tipo === "cofre" && !tt.c.abierto && !this.ignorados.has(tt.c.id) && !disputado(tt.c.x, tt.c.z))
      || (tt?.tipo === "objeto" && ctx.botin.suelo.includes(tt.o) && valorObjeto(yo, tt.o.obj) > 0);
    let mejor: Tarea | null = null, nMejor = 0;
    const armadoBien = yo.armaUsable("fusil") >= 0 && yo.armaUsable("escopeta") >= 0;
    const libres = yo.inv.casillas.filter((o) => !o).length;
    // un cofre: arma si le falta; si no, curas y materiales
    const vCofre = !armado ? 16 : !armadoBien ? 9 : libres > 0 ? 4 : yo.materiales < 200 ? 2.5 : 0;
    // al principio se lotea con calma; cuando la zona aprieta, solo lo que está de paso
    const radio = (t.estado === "previa" || t.fase === 0 ? 70 : t.fase < 3 ? 50 : 28) + this.kSpot * 0.2;
    const notaB = (v: number, x: number, y: number, z: number) => {
      const d = Math.hypot(x - p.pos.x, z - p.pos.z) + Math.abs(y - p.pos.y) * 3;
      // lejos de la zona, menos (le aparta del camino)
      const fueraZona = t.estado !== "previa" && Math.hypot(x - zona.x, z - zona.z) > zona.r ? 0.6 : 1;
      return d < radio * Math.min(1.6, 0.5 + v / 8) ? (v * fueraZona) / (d + 8) : 0;
    };
    if (vCofre > 0) for (const c of ctx.botin.cofres) {
      if (c.abierto || this.ignorados.has(c.id) || disputado(c.x, c.z)) continue;
      const n = notaB(vCofre, c.x, c.y, c.z);
      if (n > nMejor) { nMejor = n; mejor = { tipo: "cofre", c, desde: ctx.tiempo }; }
    }
    for (const o of ctx.botin.suelo) {
      if (this.ignorados.has(o.id) || disputado(o.x, o.z)) continue;
      const v = valorObjeto(yo, o.obj);
      if (v <= 0.5) continue;
      const n = notaB(v, o.x, o.y, o.z);
      if (n > nMejor) { nMejor = n; mejor = { tipo: "objeto", o, desde: ctx.tiempo }; }
    }
    if (sigueValiendo && (!mejor || nMejor < this.notaTarea * 1.6)) { this.estado = "loteando"; return tt; }
    if (mejor) { this.estado = "loteando"; this.notaTarea = nMejor; return mejor; }
    if (tt?.tipo === "farmear" && ctx.col.cols[tt.k].y1 > -1e5 && yo.materiales < 300) return tt;
    // farmear si va corto de materiales
    if (yo.materiales < 150 + this.reserva * 2 && (t.estado === "previa" || t.fase < 3)) {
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
    if (tt?.tipo === "ir" && tt.motivo === "pasear" && Math.hypot(tt.x - p.pos.x, tt.z - p.pos.z) > 4) return tt;
    // ya en su sitio: se queda (más cuanto más importa el torneo y menos agresivo es)
    if (ctx.tiempo < this.tQuieto && !t.fuera(p.pos.x, p.pos.z)) { this.estado = "en posición"; return null; }
    // buscar sitio: cuanto más importa la posición y mejor rota, más puntos mira y se queda con el más alto y céntrico
    const imp = ctx.torneo.importancia;
    // en su lado de la zona (por donde llega), no en el mismo punto que todos, y lejos de los rivales que conoce
    const zr = zona.r * 0.7, n = 2 + Math.round(imp * 4 + this.s.rotacion / 30);
    const lado = Math.atan2(p.pos.z - zona.z, p.pos.x - zona.x);
    const conocidos = [...this.mem.values()].filter((m) => ctx.tiempo - m.t < 5);
    let mejorP = { x: p.pos.x, y: p.pos.y, z: p.pos.z }, nota = -Infinity;
    for (let i = 0; i < n; i++) {
      const a = lado + this.az.rango(-1, 1), rr = zr * this.az.rango(0.3, 1);
      const x = zona.x + Math.cos(a) * rr, z = zona.z + Math.sin(a) * rr, y = ctx.col.superficie(x, z, 300);
      if (y < ctx.col.terreno.nivelAgua(x, z)) continue;
      const cerca = conocidos.reduce((m, q) => Math.min(m, Math.hypot(q.x - x, q.z - z)), 60);
      const v = Math.min(y, 30) * (0.2 + imp * 0.6) + cerca * (0.1 + imp * 0.2) - rr * 0.05 + this.az.rango(0, 4);
      if (v > nota) { nota = v; mejorP = { x, y, z }; }
    }
    this.estado = "posicionándose";
    return { tipo: "ir", ...mejorP, motivo: "pasear", desde: ctx.tiempo };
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
    if (!t) {
      // en posición: vigilando hacia donde puede venir alguien (el último rival conocido o, si no, hacia fuera de la
      // zona, que es por donde llegan), barriendo a un lado y a otro; agachado
      const m = [...this.mem.values()].sort((a, b) => b.t - a.t)[0];
      const z = ctx.tormenta.estado === "final" ? ctx.tormenta.actual : ctx.tormenta.siguiente;
      const base = m ? yawHacia(m.x - p.pos.x, m.z - p.pos.z)
        : Math.hypot(p.pos.x - z.x, p.pos.z - z.z) > 3 ? yawHacia(p.pos.x - z.x, p.pos.z - z.z) : this.yawVigia;
      this.yawVigia = base;
      this.girarHacia(base + Math.sin(ctx.tiempo * 0.6 + this.c.id) * (m ? 0.35 : 1.1), 0, 2.5, dt);
      a.mando.agachar = ctx.tiempo < this.tQuieto;
      if (ctx.tiempo >= this.tQuieto) this.estado = "vigilando";
      // con el arma en la mano (el fusil si lo tiene)
      const f = this.c.armaUsable("fusil"), e = this.c.armaUsable("escopeta");
      a.casilla = f >= 0 ? f : e >= 0 ? e : null;
      // recargar lo que haya gastado
      const ar = this.c.inv.actual;
      if (ar?.tipo === "arma" && ar.balas < ARMAS[ar.arma].cargador[ar.rareza]) a.recargar = true;
      return;
    }
    this.estado = t.tipo === "cofre" || t.tipo === "objeto" ? "loteando" : t.tipo === "farmear" ? "farmeando"
      : ({ zona: "rotando", ruido: "investigando", pasear: "posicionándose", companero: "con el compañero", reboot: "a la furgoneta", tarjeta: "a por la tarjeta" } as const)[t.motivo];
    if (ctx.tiempo - t.desde > (t.tipo === "ir" && (t.motivo === "reboot" || t.motivo === "tarjeta") ? 90 : 28)) {   // no hay manera de llegar: a otra cosa
      if (t.tipo === "cofre") this.ignorados.add(t.c.id);
      else if (t.tipo === "objeto") this.ignorados.add(t.o.id);
      else if (t.tipo === "farmear") this.ignorados.add(-t.k - 1);
      this.tarea = null; return;
    }
    if (t.tipo === "cofre") {
      if (t.c.abierto) { this.tarea = null; return; }
      if (Math.hypot(t.c.x - p.pos.x, (t.c.y - p.pos.y) * 2, t.c.z - p.pos.z) < BOTIN.radioCofre - 0.3) { a.abrir = t.c; this.tarea = null; this.tPensar = 0.4; return; }
      this.irA(ctx, a, t.c.x, t.c.y, t.c.z, dt, true);
      if (!this.alcanzable) { this.ignorados.add(t.c.id); this.tarea = null; this.tPensar = 0; }
    } else if (t.tipo === "objeto") {
      if (!ctx.botin.suelo.includes(t.o)) { this.tarea = null; return; }
      if (Math.hypot(t.o.x - p.pos.x, (t.o.y - p.pos.y) * 2, t.o.z - p.pos.z) < 1.6) { a.recoger = t.o; this.tarea = null; this.tPensar = 0.2; return; }
      this.irA(ctx, a, t.o.x, t.o.y, t.o.z, dt, true);
      if (!this.alcanzable) { this.ignorados.add(t.o.id); this.tarea = null; this.tPensar = 0; }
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
    } else if ((t.motivo === "reboot" || t.motivo === "tarjeta") && this.sinProgreso(ctx, Math.hypot(t.x - p.pos.x, t.y - p.pos.y, t.z - p.pos.z))) {
      this.sinReboot = ctx.tiempo; this.tarea = null; this.tPensar = 0;   // no hay manera de llegar: lo intentará más tarde
    } else if (t.motivo === "reboot") {
      if (!this.c.tarjeta) { this.tarea = null; this.tPensar = 0; return; }
      const f = ctx.reboot.cercana(p.pos.x, p.pos.z);
      if (f && Reboot.distancia(f, p.pos.x, p.pos.z) < REBOOT.radio * 0.7) {
        a.usarVan = true;
        this.girarHacia(this.yaw + 1.2, 0, 2, dt);   // vigilando mientras tanto
        this.estado = "reapareciendo al compañero";
      } else this.irA(ctx, a, t.x, t.y, t.z, dt, true);
    } else if (t.motivo === "tarjeta") {
      if (this.c.tarjeta || !ctx.reboot.tarjetas.some((k) => k.de === this.c.companero)) { this.tarea = null; this.tPensar = 0; return; }
      this.irA(ctx, a, t.x, t.y, t.z, dt, true);
    } else if (t.motivo === "companero") {
      const comp = this.c.companero;
      if (!comp?.enJuego || Math.hypot(comp.p.pos.x - p.pos.x, comp.p.pos.z - p.pos.z) < 10) { this.tarea = null; this.tPensar = 0; return; }
      this.irA(ctx, a, comp.p.pos.x, comp.p.pos.y, comp.p.pos.z, dt, true);
    } else {
      if (Math.hypot(t.x - p.pos.x, t.z - p.pos.z) < 3.5) {
        if (t.motivo === "pasear" || t.motivo === "zona")
          this.tQuieto = ctx.tiempo + this.az.rango(4, 10) * (0.5 + ctx.torneo.importancia * 1.5) * (this.per.riesgo > 0.5 ? 0.5 : 1)
            * (orden(this.c, "prioridad") === "posicion" ? 1.5 : 1);
        this.tarea = null; this.tPensar = 0; return;
      }
      this.irA(ctx, a, t.x, t.y, t.z, dt, t.motivo !== "ruido");
    }
  }

  /** Lleva 12 s sin acercarse 2 m a donde va. */
  private sinProgreso(ctx: ContextoBot, d: number): boolean {
    if (this.tarea !== this.tareaProgreso || d < this.mejorD - 2) { this.tareaProgreso = this.tarea; this.mejorD = d; this.tMejor = ctx.tiempo; return false; }
    return d > 2.5 && ctx.tiempo - this.tMejor > 12;
  }

  /** Punto al que dirigirse ahora para llegar a (x, y, z): el siguiente del camino (o el propio destino si se va recto). */
  private siguientePunto(ctx: ContextoBot, x: number, y: number, z: number): Punto {
    const p = this.c.p.pos;
    const meta = this.rutaMeta;
    const cambia = !meta || Math.hypot(meta.x - x, meta.z - z) > 2.5 || Math.abs(meta.y - y) > 2;
    const atascado = this.atasco >= 2 && ctx.tiempo - this.tRuta > 1.5;
    // atascado siguiendo un camino: esa celda no se puede pasar (para él, ahora): otro camino
    if (atascado && this.ruta?.length) {
      if (ctx.tiempo - this.tBloqueadas > 25) this.bloqueadas.clear();
      this.tBloqueadas = ctx.tiempo;
      this.bloqueadas.add(celdaEn(this.ruta[0].x, this.ruta[0].z));
    }
    if ((cambia || atascado || ctx.tiempo - this.tRuta > 6) && ctx.navPresupuesto.n > 0) {
      ctx.navPresupuesto.n--;
      this.tRuta = ctx.tiempo;
      this.rutaMeta = { x, y, z };
      const d = Math.hypot(x - p.x, z - p.z);
      // desde el suelo que pisa (aunque esté en el aire de un salto)
      const py = this.c.p.enSuelo ? p.y : ctx.col.superficie(p.x, p.z, p.y + 0.1);
      // si se puede ir recto (los primeros 35 m), recto; si no, A*
      const k = Math.min(1, 35 / Math.max(1, d));
      const yr = ctx.nav.tramo(p.x, p.z, py, p.x + (x - p.x) * k, p.z + (z - p.z) * k);
      const recto = !atascado && !Number.isNaN(yr) && (k < 1 || Math.abs(yr - y) < 1.6);
      this.ruta = recto ? null : ctx.nav.buscar({ x: p.x, y: py, z: p.z }, { x, y, z }, d > 60 ? 3000 : 1800, ctx.tiempo, this.bloqueadas.size ? this.bloqueadas : undefined);
      this.sinCamino = !recto && !this.ruta;
      this.alcanzable = recto || (!!this.ruta && ctx.nav.completo);
    }
    const r = this.ruta;
    if (r) {
      while (r.length > 1 && Math.hypot(r[0].x - p.x, r[0].z - p.z) < 1.1 && Math.abs(r[0].y - p.y) < 1.8) r.shift();
      if (r.length === 1 && Math.hypot(r[0].x - p.x, r[0].z - p.z) < 1.1 && Math.abs(r[0].y - p.y) < 1.8) this.ruta = null;
      if (this.ruta) return r[0];
    }
    return { x, y, z };
  }

  /** Andar hacia un punto siguiendo el camino; si no lo hay: subir rompiendo techos o con rampas, bajar rompiendo el suelo, y salir de atascos. */
  private irA(ctx: ContextoBot, a: AccionBot, x0: number, y0: number, z0: number, dt: number, sprint: boolean) {
    const p = this.c.p, m = a.mando;
    const q = this.siguientePunto(ctx, x0, y0, z0);
    const x = q.x, y = q.y, z = q.z;
    const dx = x - p.pos.x, dz = z - p.pos.z, dh = Math.hypot(dx, dz), dy = y - p.pos.y;
    let yawObj = yawHacia(dx, dz);
    if (this.tRodeo > 0) { this.tRodeo -= dt; yawObj = this.rodeoYaw; }
    m.adelante = 1;
    m.sprint = sprint;
    // un escalón alto en el camino: saltarlo; una valla o un pretil: saltar a la distancia justa para pasar en lo alto del salto
    if (this.ruta && p.enSuelo) {
      if (q.salto) {
        const l = dh || 1, r = ctx.col.rayo(p.pos.x, p.pos.y + 0.3, p.pos.z, dx / l, 0, dz / l, 3);
        const lejos = p.velocidadHorizontal > 6 ? 2.3 : 1.8;
        if ((r.t < lejos && r.t > lejos - 1.2) || dh < 1.2) m.saltar = true;
        else if (r.t <= lejos - 1.2) m.adelante = -0.6;   // demasiado pegado: un paso atrás para coger carrerilla
      }
    }
    let pitchObj = 0;
    const directo = !this.ruta;
    if (directo && this.sinCamino && dy > 2.4 && dh < 6) {
      // está encima y no hay camino: si hay techo, romperlo; si no, rampa
      const techo = ctx.col.techo(p.pos.x, p.pos.z, p.pos.y + 1.9);
      if (techo < p.pos.y + 4.6) { a.casilla = -1; pitchObj = 1.35; a.disparar = true; m.adelante = 0; }
      else if (this.c.materiales >= COSTE + (this.modo === "pelear" ? 0 : this.reserva) && this.tConstruir <= 0) { a.construir = "rampa"; a.yawObra = yawObj; this.tConstruir = 0.5; }
    } else if (directo && this.sinCamino && dy < -2.4 && dh < 2.2) {
      // está debajo y no hay camino: romper el suelo
      a.casilla = -1; pitchObj = -1.4; a.disparar = true; m.adelante = 0.2;
    }
    this.girarHacia(yawObj, pitchObj, 9, dt);
    // atascos
    this.tAtasco -= dt;
    if (this.tAtasco <= 0) {
      this.tAtasco = 0.6;
      const movido = Math.hypot(p.pos.x - this.refX, p.pos.z - this.refZ);
      this.atasco = movido < 0.6 && (dh > 1.2 || Math.abs(dy) > 1.5) && m.adelante > 0.5 ? this.atasco + 1 : 0;
      this.refX = p.pos.x; this.refZ = p.pos.z;
      // atascado de verdad (ni con camino): rodear
      if (this.atasco >= 4 && this.tRodeo <= 0) {
        this.rodeoYaw = yawObj + (this.atasco >= 7 ? this.az.rango(-Math.PI, Math.PI) : (this.az.prob(0.5) ? 1 : -1) * Math.PI / 2);
        this.tRodeo = this.az.rango(0.8, 1.6);
        this.ruta = null; this.rutaMeta = null;
      }
    }
    if (this.atasco >= 1 && this.atasco < 3) m.saltar = this.az.prob(0.5);
    if (this.atasco >= 3) {
      // ¿algo rompible delante? a picarlo
      const o = this.ojo(), fx = -Math.sin(yawObj), fz = -Math.cos(yawObj);
      let r = ctx.col.rayo(o.x, p.pos.y + 1.1, o.z, fx, 0, fz, 2.6), alto = true;
      if (!(r.col >= 0 && ctx.rompible(r.col))) { r = ctx.col.rayo(o.x, p.pos.y + 0.45, o.z, fx, 0, fz, 2.6); alto = false; }
      // sin camino y en alto (tejado con pretil, piso sin salida): romper el suelo para bajar
      const abajo = ctx.col.rayo(o.x, p.pos.y + 0.3, o.z, 0, -1, 0, 1.2);
      if (r.col >= 0 && ctx.rompible(r.col)) { a.casilla = -1; a.disparar = true; this.pitch = alto ? -0.25 : -0.65; }
      else if (this.sinCamino && abajo.col >= 0 && ctx.rompible(abajo.col) && p.pos.y - ctx.col.terreno.altura(p.pos.x, p.pos.z) > 2.5) {
        a.casilla = -1; a.disparar = true; this.pitch = -1.45; m.adelante = 0;
      }
      else if (this.atasco >= 4 && this.c.materiales >= COSTE + this.reserva && this.tConstruir <= 0 && dy > 0.8) { a.construir = "rampa"; a.yawObra = yawObj; this.tConstruir = 0.6; }
    }
  }

  // ------------------------------------------------------------------ curarse

  private curar(ctx: ContextoBot, a: AccionBot, dt: number) {
    const i = this.curaUtil();
    if (i < 0) { this.modo = "mover"; this.tPensar = 0; this.cubiertoCura = false; return; }
    // antes de curarse con rivales cerca, una caja (si sabe construir y tiene materiales)
    const p = this.c.p;
    const amenaza = [...this.mem.values()].find((m) => ctx.tiempo - m.t < 8 && Math.hypot(m.x - p.pos.x, m.z - p.pos.z) < 70);
    if (amenaza && !this.cubiertoCura && this.s.build >= 30 && this.c.materiales >= 5 * COSTE && !this.encajado(ctx)) {
      this.cola = caja(p.pos.x, p.pos.y, p.pos.z, amenaza.x - p.pos.x, amenaza.z - p.pos.z);
      this.cubiertoCura = true;
    }
    if (this.cola.length) { a.mando.agachar = true; return; }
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
    // arma según la distancia: escopeta cerca y fusil lejos; con la escopeta vacía (o recién disparada, si es bueno)
    // se saca el fusil en vez de esperar; con el fusil vacío y el rival cerca, la escopeta
    const esc = yo.armaUsable("escopeta"), fus = yo.armaUsable("fusil");
    const balas = (i: number) => { const x = i >= 0 ? yo.inv.casillas[i] : null; return x?.tipo === "arma" ? x.balas : 0; };
    let casilla = d < COMBATE.distEscopeta && esc >= 0 ? esc : fus >= 0 ? fus : esc;
    if (casilla === esc && fus >= 0 && (balas(esc) === 0 || ctx.tiempo < this.tCambioFusil)) casilla = fus;
    else if (casilla === fus && esc >= 0 && balas(fus) === 0 && balas(esc) > 0 && d < 25) casilla = esc;
    a.casilla = casilla;
    const arma = casilla >= 0 ? yo.inv.casillas[casilla] : null;
    const datos = arma?.tipo === "arma" ? ARMAS[arma.arma] : null;
    const esFusil = !!datos && datos.perdigones === 1;

    // punto al que apunta: pecho o cabeza, adelantando el movimiento del rival
    this.tErr -= dt;
    if (this.tErr <= 0) {
      this.tErr = this.az.rango(0.22, 0.5);
      const sigma = lerpStat(COMBATE.error, s.aim) * (p.velocidadHorizontal > 1 ? 1.25 : 1) * (esFusil && d > 20 ? 0.8 : 1);
      const grande = this.az.prob(lerpStat(COMBATE.fallo, s.consistencia)) ? 4 : 1;
      this.errYaw = gauss(this.az) * sigma * grande;
      this.errPitch = gauss(this.az) * sigma * 0.7 * grande;
      this.cabeza = this.az.prob(0.1 + s.aim / 300);
    }
    const vuelo = datos ? d / datos.velocidad : 0;
    // adelanta el movimiento (los buenos lo calculan mejor)
    const lead = visible ? 0.6 + s.aim / 250 : 0;
    const ax = tx + o.p.vel.x * vuelo * lead, az = tz + o.p.vel.z * vuelo * lead;
    const ay = ty + (o.p.agachado ? 0.8 : this.cabeza ? 1.62 : 1.2) + (visible && !o.p.enSuelo ? o.p.vel.y * vuelo * lead : 0);
    const dxa = ax - ojo.x, dza = az - ojo.z, dya = ay - ojo.y;
    const yawObj = yawHacia(dxa, dza), pitchObj = Math.atan2(dya, Math.hypot(dxa, dza));
    this.girarHacia(yawObj + this.errYaw, pitchObj + this.errPitch, lerpStat(COMBATE.giro, s.aim), dt);

    // piece control: ¿hay una pieza del rival entre los dos? se dispara a ella y, cuando cae, se ocupa el hueco
    const romper = this.controlPiezas(ctx, a, ojo, tx, ty, tz, d, visible);
    // disparar: viéndole, tras el tiempo de reacción y con la mira encima (tolerancia: lo que ocupa el cuerpo a esa distancia)
    const reaccion = lerpStat(COMBATE.reaccion, s.decisiones);
    const desde = this.vistos.get(o) ?? Infinity;
    const tol = clamp(0.5 / Math.max(1, d), 0.01, 0.1);
    const encima = Math.abs(difAngulo(this.yaw, yawObj + this.errYaw)) < tol + Math.abs(this.errYaw) * 0.2
      && Math.abs(this.pitch - pitchObj - this.errPitch) < tol * 1.4;
    // apuntar con la mira con el fusil a media y larga distancia (y la escopeta no)
    a.apuntar = esFusil && d > 9;
    let puede = ((visible && ctx.tiempo - desde > reaccion) || romper) && encima && (!datos || d < datos.alcance * 0.9) && this.peek?.fase !== "editando";
    // línea de tiro: si lo que hay delante de la mira es una pared (y no la pieza que quiere romper), no gasta balas
    if (puede && !romper && datos) {
      const fx = -Math.sin(this.yaw) * Math.cos(this.pitch), fy = Math.sin(this.pitch), fz = -Math.cos(this.yaw) * Math.cos(this.pitch);
      const r = ctx.col.rayo(ojo.x, ojo.y, ojo.z, fx, fy, fz, d);
      if (r.t < d - 1.2) puede = false;
    }
    if (puede && datos) {
      if (!datos.automatica) {
        a.disparar = !this.pulsoPrevio;
        if (a.disparar && fus >= 0 && s.aim >= COMBATE.cambioArma && d < 14 && balas(casilla) > 0) this.tCambioFusil = ctx.tiempo + 1 / datos.cadencia - 0.1;
      } else if (d > COMBATE.tiroSuelto && !romper) {
        // lejos: tiros sueltos, esperando a que la mira se cierre (el primero va recto)
        a.disparar = ctx.tiempo - this.tUltimoTiro > 0.38 && !this.pulsoPrevio;
        if (a.disparar) this.tUltimoTiro = ctx.tiempo;
      } else if (d > 12 && !romper) {
        // media distancia: ráfagas cortas
        if (ctx.tiempo >= this.tPausaRafaga) {
          a.disparar = true;
          this.rafaga += dt * datos.cadencia;
          if (this.rafaga >= lerpStat(COMBATE.rafaga, s.aim) * this.az.rango(0.8, 1.2)) {
            this.rafaga = 0;
            this.tPausaRafaga = ctx.tiempo + lerpStat(COMBATE.pausaRafaga, s.aim);
          }
        }
      } else a.disparar = true;
    }
    if (!datos && d < 2.4) a.disparar = !this.pulsoPrevio;   // a pico
    this.pulsoPrevio = a.disparar;
    // recargar a cubierto o sin verle (lo que haya gastado), y sin balas, siempre
    if (arma?.tipo === "arma" && datos && !a.disparar) {
      const lleno = datos.cargador[arma.rareza];
      if (arma.balas === 0 || (!visible && arma.balas < lleno * 0.7) || (this.encajado(ctx) && arma.balas < lleno * 0.5)) a.recargar = true;
    }

    // ediciones para disparar: con la caja hecha y el rival al otro lado, abrir una puerta en el muro, disparar y cerrarla
    this.asomarse(ctx, a, dt, tx, tz, d, visible, rec.t);
    const quieto = this.peek !== null || (!visible && this.encajado(ctx));

    // moverse: si la zona aprieta, hacia ella (disparando por el camino); si no, a la distancia de su arma,
    // de lado y saltando algo; a tiros sueltos, agachado
    const m = a.mando;
    if (this.urgente && !quieto) {
      this.moverMirando(ctx, a, dt, this.urgente.x, this.urgente.y, this.urgente.z, !a.disparar);
      if (a.casilla === -1 && casilla >= 0 && !a.disparar) a.casilla = casilla;
      this.estado = "rotando y peleando con " + o.nombre;
    } else if (quieto) {
      m.adelante = 0; m.derecha = 0;
    } else if (visible) {
      // distancia preferida: escopeta pegado; fusil a media distancia (los agresivos se acercan, sobre todo si el rival está tocado)
      const empuja = this.debil(o) > 0.5 || this.ocupado(o) || this.per.riesgo > 0.5;
      const pref = !datos ? 1 : datos.perdigones > 1 ? 3.5 : empuja ? 10 : 22;
      m.adelante = d > pref + 4 ? 1 : d < pref - 6 ? -1 : 0;
      this.tLateral -= dt;
      if (this.tLateral <= 0) { this.tLateral = this.az.rango(0.3, 0.9) * (1.2 - s.aim / 200); this.lateral = this.az.elegir([-1, 1, 1, -1, 0]); }
      m.derecha = this.lateral;
      m.saltar = d < 12 && this.az.prob(0.01 + s.build / 8000);
      m.sprint = (!datos && d > 4) || (empuja && d > pref + 15);
      if (esFusil && d > COMBATE.tiroSuelto && !m.sprint) { m.agachar = true; m.adelante = 0; }
    } else if (!romper) {
      // perdido de vista: si le conviene empujar (rival tocado u ocupado, es agresivo, va por debajo en el surge o se
      // sobreextiende), va a por él apuntando a donde estaba; si no, aguanta el ángulo (agachado, apuntando a donde
      // asomará, recargando) y solo pasado un rato se acerca con cuidado
      const dh = Math.hypot(tx - p.pos.x, tz - p.pos.z);
      if (dh < 2.5) { this.mem.delete(o); this.objetivo = null; this.modo = "mover"; this.tPensar = 0; return; }
      const perdido = ctx.tiempo - rec.t;
      const empujar = this.debil(o) > 0.45 || this.ocupado(o) || this.per.riesgo > 0.7 || this.margen < 0 || this.sobreext;
      if (empujar || perdido > 2.5 + this.s.decisiones / 50) {
        this.moverMirando(ctx, a, dt, tx, ty, tz, empujar && dh > 8);
        if (a.casilla === -1 && casilla >= 0 && !a.disparar) a.casilla = casilla;
        this.estado = (empujar ? "empujando a " : "buscando a ") + o.nombre;
      } else {
        m.adelante = 0; m.derecha = 0;
        m.agachar = true;
        this.estado = "aguantando el ángulo a " + o.nombre;
      }
    }

    // construir: caja si le dan (los buenos), muro o rampa si no; rampas con muro delante si el rival está más alto;
    // en campo abierto contra un fusil, un muro para cubrirse mientras se pica
    if (this.tConstruir <= 0 && !this.cola.length && !this.peek && yo.materiales >= COSTE && !a.hueco) {
      const dano = yo.tDano > ctx.tiempo - 0.5 && yo.atacante;
      const enc = this.encajado(ctx);
      const reaccion = this.az.prob(dt * (2 + s.build / 12));   // tarda en reaccionar según la stat
      if (dano && s.build >= 55 && !enc && yo.materiales >= 5 * COSTE && reaccion && this.az.prob(0.35 + s.build / 220) && !this.urgente) {
        const at = yo.atacante!;
        this.cola = caja(p.pos.x, p.pos.y, p.pos.z, at.p.pos.x - p.pos.x, at.p.pos.z - p.pos.z);
        this.estado = "caja contra " + at.nombre;
      } else if (dano && !enc && reaccion && this.az.prob(0.3 + s.build / 150)) {
        const at = yo.atacante!;
        a.construir = this.urgente || this.piezaDefensa++ % 2 === 0 ? "muro" : "rampa";
        a.yawObra = yawHacia(at.p.pos.x - p.pos.x, at.p.pos.z - p.pos.z);
        a.disparar = false;
        this.tConstruir = lerpStat(COMBATE.construirCada, s.build);
      } else if (ty - p.pos.y > 2.6 && d < 30 && !enc && !this.urgente && this.az.prob(dt * (1 + s.build / 25))) {
        // rampa hacia él, y de vez en cuando un muro delante de la rampa para cubrirse al subir
        const muro = s.build >= 50 && this.piezaDefensa++ % 3 === 2;
        a.construir = muro ? "muro" : "rampa";
        a.yawObra = yawHacia(tx - p.pos.x, tz - p.pos.z);
        a.pitchObra = muro ? 0.8 : 0;
        m.adelante = 1;
        this.tConstruir = lerpStat(OBRA_BOT.intervalo, s.build) * 2;
      }
    }
  }

  /** Andar hacia un punto (por el camino) sin dejar de apuntar a donde apunta ahora: el avance se reparte entre delante y el lado. */
  private moverMirando(ctx: ContextoBot, a: AccionBot, dt: number, x: number, y: number, z: number, sprint: boolean) {
    const m = a.mando, guardaYaw = this.yaw, guardaPitch = this.pitch;
    const disparando = a.disparar;
    this.irA(ctx, a, x, y, z, dt, sprint);
    const rumbo = this.yaw;
    this.yaw = guardaYaw; this.pitch = guardaPitch;
    // si irA ha decidido picar algo (atasco), se respeta su mira; si no, se sigue apuntando
    if (a.casilla === -1 && a.disparar && !disparando) { this.yaw = rumbo; return; }
    const rel = difAngulo(this.yaw, rumbo);
    m.adelante = Math.cos(rel); m.derecha = -Math.sin(rel);
    if (m.adelante < 0.3) m.sprint = false;
  }

  /** Piece control: si una pieza del rival tapa la línea, se le dispara; al caer, se pone una propia en su hueco. Devuelve si está tirando su pieza. */
  private controlPiezas(ctx: ContextoBot, a: AccionBot, ojo: { x: number; y: number; z: number }, tx: number, ty: number, tz: number, d: number, visible: boolean): boolean {
    const s = this.s, yo = this.c;
    if (s.build < 45 || d > 25) { this.muroRival = null; return false; }
    const mr = this.muroRival;
    if (mr && !ctx.obra.piezas.has(mr.id)) {
      // rota: a por su hueco (con la pieza propia, que luego se edita para disparar)
      const c = cajaHueco(mr.h), cx = (c[0] + c[3]) / 2, cz = (c[2] + c[5]) / 2;
      if (!ctx.obra.ocupado(mr.h) && Math.hypot(cx - yo.p.pos.x, cz - yo.p.pos.z) < 7 && yo.materiales >= COSTE && this.az.prob(0.3 + s.build / 150)) {
        a.hueco = mr.h; a.disparar = false;
        this.tConstruir = lerpStat(OBRA_BOT.intervalo, s.build);
        this.estado = "tomando la pared";
      }
      this.muroRival = null;
      return false;
    }
    if (visible) return false;
    const dx = tx - ojo.x, dy = ty + 1.2 - ojo.y, dz = tz - ojo.z, l = Math.hypot(dx, dy, dz);
    const r = ctx.col.rayo(ojo.x, ojo.y, ojo.z, dx / l, dy / l, dz / l, l);
    if (r.col < 0) return false;
    const id = Construccion.idDeColisionador(ctx.col.cols[r.col].pieza);
    const pz = id >= 0 ? ctx.obra.piezas.get(id) : undefined;
    if (!pz || this.nuestra(ctx, pz)) return false;
    this.muroRival = { h: { ...pz.hueco }, id };
    return true;
  }

  /** Ediciones para disparar: abre una puerta en su muro hacia el rival, se asoma un rato y la cierra (o al recibir daño). */
  private asomarse(ctx: ContextoBot, a: AccionBot, dt: number, tx: number, tz: number, d: number, visible: boolean, tVisto: number) {
    const yo = this.c, p = yo.p, s = this.s;
    if (this.peek) {
      const pk = this.peek;
      if (!ctx.obra.piezas.has(pk.id)) { this.peek = null; return; }
      pk.t -= dt;
      if (pk.fase === "editando") {
        a.disparar = false;
        if (pk.t <= 0) {
          // mala edición: otra forma (la puerta a un lado o una ventanita) que deja peor ángulo
          a.editar = { id: pk.id, e: pk.mal ? this.az.elegir([PUERTA_IZQ, VENTANA_DER]) : PUERTA };
          pk.fase = "abierto"; pk.t = lerpStat(OBRA_BOT.asomarse, s.edit) * this.az.rango(0.8, 1.2);
          this.estado = "asomándose";
        }
      } else if (pk.t <= 0 || (yo.tDano > pk.desde && yo.tDano > ctx.tiempo - 0.15)) {
        a.editar = { id: pk.id, e: 0 };   // cerrar
        this.peek = null;
        this.tPeek = this.az.rango(0.5, 1.5);
      }
      return;
    }
    if (this.tPeek > 0 || s.edit < 25 || visible || d > 45 || ctx.tiempo - tVisto > 4) return;
    const pz = ctx.obra.piezaEn(muroHacia(p.pos.x, p.pos.y, p.pos.z, tx - p.pos.x, tz - p.pos.z));
    if (!pz || pz.progreso < 1 || !this.nuestra(ctx, pz) || pz.edicion !== 0) return;
    const mal = this.az.prob(ERRORES.edicion * (100 - s.edit) / 100);
    const lenta = mal && this.az.prob(0.5);
    this.peek = { id: pz.id, fase: "editando", t: lerpStat(OBRA_BOT.tiempoEdicion, s.edit) * (lenta ? 2.2 : 1), desde: ctx.tiempo, mal: mal && !lenta };
  }

  // ------------------------------------------------------------------ retirarse

  private retirarse(ctx: ContextoBot, a: AccionBot, dt: number) {
    const p = this.c.p, o = this.objetivo!;
    this.huir -= dt;
    if (this.huir <= 0 || !o.enJuego || this.encajado(ctx)) { this.huir = 0; this.modo = "mover"; this.tPensar = 0; return; }
    if (this.cola.length) {   // haciéndose la caja: quieto, mirando al rival
      this.girarHacia(yawHacia(o.p.pos.x - p.pos.x, o.p.pos.z - p.pos.z), 0, 8, dt);
      return;
    }
    // sin caja: correr en dirección contraria (hacia la zona si puede), poniendo muros entre los dos si tiene materiales
    if (this.c.materiales >= COSTE && this.tConstruir <= 0 && this.vistos.has(o)) {
      a.construir = "muro"; a.yawObra = yawHacia(o.p.pos.x - p.pos.x, o.p.pos.z - p.pos.z);
      this.tConstruir = lerpStat(COMBATE.construirCada, this.s.build) + 0.4;
    }
    const t = ctx.tormenta, z = t.estado === "final" ? t.actual : t.siguiente;
    let dx = p.pos.x - o.p.pos.x, dz = p.pos.z - o.p.pos.z;
    const l = Math.hypot(dx, dz) || 1, lz = Math.hypot(z.x - p.pos.x, z.z - p.pos.z) || 1;
    dx = dx / l + (z.x - p.pos.x) / lz * 0.5; dz = dz / l + (z.z - p.pos.z) / lz * 0.5;
    this.irA(ctx, a, p.pos.x + dx * 20, p.pos.y, p.pos.z + dz * 20, dt, true);
  }
}
