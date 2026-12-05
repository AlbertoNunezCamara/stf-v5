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
import { Objeto, ARMAS, CURAS, IdCura, IdMaterial, MATERIAL_MAX, MATERIALES, PICO } from "../data/objetos";
import { VIDA_ARBOL, VIDA_ROCA } from "../sim/destruccion";
import { PERCEPCION as PER, COMBATE, lerpStat, lerpLineal, lerpElite, PERSONALIDADES, ERRORES, OBRA_BOT, REBOOT, LOOTEO } from "../data/bots";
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
  /** Material que da al picarlo (árbol, roca o pieza del mapa; null si no da o es una construcción de alguien). */
  materialDe(col: number): IdMaterial | null;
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
  /** Al coger: la casilla que suelta a cambio (null: lo que diga la valoración común). */
  soltar: number | null;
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
  | { tipo: "ir"; x: number; y: number; z: number; motivo: "zona" | "ruido" | "pasear" | "companero" | "reboot" | "tarjeta" | "explorar" | "spot"; desde: number };

/** Clave de un objeto (tipo y clase) para reconocer lo que uno mismo ha dejado. */
const claveObjeto = (o: Objeto) => o.tipo === "arma" ? "arma:" + o.arma : o.tipo === "cura" ? "cura:" + o.cura : o.tipo;
/** Materiales que da algo con esa vida al picarlo entero. */
const rindeDe = (vida: number) => (vida / PICO.dano) * (PICO.materiales[0] + PICO.materiales[1]) / 2;
/** Zona del mapa (para marcar las partes del spot que ya ha mirado). */
const celdaExplorar = (x: number, z: number) => Math.floor(x / LOOTEO.explorar) * 4096 + Math.floor(z / LOOTEO.explorar);

interface Recuerdo { x: number; y: number; z: number; t: number; visto: boolean; /** Cómo se movía cuando se le vio. */ vx?: number; vz?: number; }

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

/**
 * Lo que vale cada curación en el inventario: por unidad y cuántas unidades sirven de verdad (más ya casi no cuentan).
 * Igual para todos los jugadores: todos saben qué es mejor llevar.
 */
const CURA_VALOR: Record<IdCura, [number, number]> = {
  escudoGrande: [5.5, 2], botiquin: [5, 2], salpicon: [3, 4], miniEscudo: [2.5, 4], vendaje: [1, 5],
};

/** Lo que vale lo que hay en una casilla (las armas siempre por encima de cualquier curación). */
function valorCasilla(o: Objeto | null): number {
  if (!o) return 0;
  if (o.tipo === "arma") return 50 + o.rareza;
  if (o.tipo === "cura") {
    const [u, m] = CURA_VALOR[o.cura];
    return u * Math.min(o.cantidad, m) + u * 0.15 * Math.max(0, o.cantidad - m);
  }
  return 0;
}

/**
 * Qué haría para quedarse con este arma o curación: la casilla que soltaría (−1: cabe sin soltar nada) y lo que gana su
 * inventario. null si no le mejora. Armas: una de cada tipo y la de más rareza; curaciones: se juntan en su pila y, con
 * el inventario lleno, cambia la curación que menos vale por una que valga claramente más.
 */
export function cambioInventario(c: Competidor, o: Objeto, extra = 0): { suelta: number; gana: number } | null {
  const inv = c.inv, cas = inv.casillas;
  const peorCura = (salvo?: IdCura) => {
    let k = -1, v = Infinity;
    cas.forEach((t, i) => { if (t?.tipo === "cura" && t.cura !== salvo && valorCasilla(t) < v) { v = valorCasilla(t); k = i; } });
    return k;
  };
  if (o.tipo === "arma") {
    const i = c.casillaArma(o.arma);
    if (i >= 0) { const t = cas[i]!; return t.tipo === "arma" && t.rareza < o.rareza ? { suelta: i, gana: o.rareza - t.rareza } : null; }
    if (cas.includes(null)) return { suelta: -1, gana: valorCasilla(o) };
    const k = peorCura();
    return k >= 0 ? { suelta: k, gana: valorCasilla(o) - valorCasilla(cas[k]) } : null;
  }
  if (o.tipo !== "cura") return null;
  const pila = CURAS[o.cura].pila;
  let resto = o.cantidad, gana = 0;
  for (const t of cas) if (t?.tipo === "cura" && t.cura === o.cura && t.cantidad < pila && resto > 0) {
    const n = Math.min(resto, pila - t.cantidad);
    gana += valorCasilla({ ...t, cantidad: t.cantidad + n }) - valorCasilla(t);
    resto -= n;
  }
  if (resto > 0) {
    // cuenta también las que sabe que hay cerca (dos botiquines separados valen como dos)
    const nuevo = valorCasilla({ ...o, cantidad: Math.min(resto + extra, pila) });
    if (cas.includes(null)) return { suelta: -1, gana: gana + nuevo };
    const k = peorCura(o.cura);
    if (k >= 0 && nuevo - valorCasilla(cas[k]) > 1) return { suelta: k, gana: gana + nuevo - valorCasilla(cas[k]) };
  }
  return gana > 0.05 ? { suelta: -1, gana } : null;
}

/** ¿Le sirve este objeto? (arma de un tipo que no tiene o mejor, curas que mejoran lo que lleva, munición y materiales que faltan). */
export function utilParaBot(c: Competidor, o: Objeto, extra = 0): boolean {
  if (o.tipo === "arma" || o.tipo === "cura") return cambioInventario(c, o, extra) !== null;
  if (o.tipo === "municion") return c.inv.municion[o.municion] < 150;
  return c.inv.materiales[o.material] < MATERIAL_MAX;
}

/** Cuánto le sirve un objeto ahora (0 = nada): armas que faltan o mejores, escudos, curas, munición y materiales. */
export function valorObjeto(c: Competidor, o: Objeto, extra = 0): number {
  const cambio = o.tipo === "arma" || o.tipo === "cura" ? cambioInventario(c, o, extra) : null;
  if (!utilParaBot(c, o, extra)) return 0;
  const p = c.p, inv = c.inv;
  if (o.tipo === "arma") {
    const i = c.casillaArma(o.arma);
    // un arma sin munición para ella vale menos (salvo que no tenga ninguna)
    const sinBalas = o.balas <= 0 && inv.municion[ARMAS[o.arma].municion] <= 0 ? 0.6 : 1;
    if (i < 0) return ((c.armaUsable("fusil") < 0 && c.armaUsable("escopeta") < 0 ? 14 : 9) + o.rareza) * sinBalas;
    return 2.5 + cambio!.gana * 1.8;
  }
  if (o.tipo === "cura") {
    const d = CURAS[o.cura];
    // lo que le cura ahora mismo y lo que mejora su inventario
    const falta = (d.escudo > 0 ? Math.max(0, d.escudoMax - p.escudo) : 0) + (d.vida > 0 ? Math.max(0, d.vidaMax - p.vida) : 0);
    // con hueco libre siempre se coge (por poco que valga)
    return Math.max(cambio!.suelta < 0 ? 2.5 : 0, Math.min(6, 0.8 + cambio!.gana * 0.5)) + Math.min(3, falta / 30);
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
  /** Su plan: los pasos que piensa hacer, en orden (el primero es el que hace ahora); cuándo y por qué lo hizo. */
  plan: Tarea[] = [];
  private tPlan = -99;
  private fasePlan = -1;
  motivoPlan = "";
  /** Acaba de salir de una pelea o de curarse: lo que tenía pensado puede no valer. */
  private trasPelea = false;
  private pasoActual: Tarea | null = null;
  /** Desde cuándo está al lado del botín que busca sin conseguir cogerlo (-1: no lo está). */
  private tCerca = -1;
  /** Botín del suelo que ha visto (y recuerda) y cofres que sabe dónde están (vistos, oídos o porque conoce su spot). */
  private botinVisto = new Map<number, ObjetoSuelo>();
  private cofresConocidos = new Set<number>();
  /** Lo que vio de lejos y no se le quedó (hasta cuándo no lo vuelve a mirar). */
  private olvidados = new Map<number, number>();
  /** Lo último que ha dejado en el suelo al cambiarlo (para no volver a por ello). */
  private dejado: { clave: string; x: number; z: number; hasta: number } | null = null;
  /** Ha aprendido algo nuevo del botín (un cofre, algo que le sirve): toca mirar el plan. */
  private novedad = false;
  private replanYa = false;
  /** Su spot (donde cayó o al que se ha ido), las zonas que ya ha mirado y si ya se ha ido de uno. */
  spot: Spot | null = null;
  private explorados = new Set<number>();
  private aterrizado = false;
  private seFue = false;
  /** Materiales con los que se da por servido (según lo que dé su spot). */
  private objetivoMats = 300;
  /** Mirar hacia un ruido (pasos, pico, cofre, obra) de alguien que no ve. */
  private mirar: { x: number; z: number; desde: number; hasta: number } | null = null;
  /** Antes de cubrirse para curarse, suelta un último tiro para igualar (cuándo lo decidió). */
  private tTiroCaja = -99;
  /** En el aire: cuándo vuelve a mirar cuánta gente cae en su spot y si ya ha cambiado de spot. */
  private tMiraCaida = 0;
  private cambioCaida = false;
  /** Se aparta sin hacer ruido (no construye ni corre). */
  private sigilo = false;
  /** Rivales que ha visto u oído hace poco (hasta 30 s): para saber si hay terceros cerca antes y después de pelear. */
  private amenazas = new Map<Competidor, { x: number; z: number; t: number }>();
  /** Cuándo oyó a cada rival curándose o recargando (es el momento de empujarle). */
  private ocupadoOido = new Map<Competidor, number>();
  private ahora = 0;
  /** Subiendo con rampas para tomar altura (s que le quedan). */
  private tSubida = 0;
  /** Lo que hace mientras no ve a su rival en la pelea (se decide una vez y se mantiene hasta que pasa algo). */
  /** Cuándo acabó (o dejó) el último paso del plan: entre un paso y el siguiente no se pone a mirar alrededor. */
  private tFinPaso = -99;
  /** Cuándo se giró por última vez a mirar a cada rival que oye sin verle (no se gira una y otra vez por el mismo). */
  private mirados = new Map<Competidor, number>();
  private tactica: { o: Competidor; dec: "empujar" | "curar" | "aguantar" | "buscar"; hasta: number; desde: number } | null = null;
  /** Cuándo construye en respuesta al daño que le acaban de hacer (−1: nada pendiente) y a qué daño respondió por última vez. */
  private tReacObra = -1;
  private tDanoAtendido = -99;
  /** Cuándo acabó su última pelea (después: caja y curarse, que los disparos atraen a otros). */
  private tFinPelea = -99;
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
  /** 0 = nunca falla, 1 = falla todo lo que puede (según la consistencia, con curva). */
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
    // con curva, como el resto de stats: los muy consistentes casi no tienen fallos de este tipo
    this.fallo = lerpStat([0.9, 0.03], c.stats?.consistencia ?? 50);
    this.tarde = this.az.prob(ERRORES.rotacionTardia * this.fallo);
    this.reserva = (c.stats?.consistencia ?? 50) >= 60 ? ERRORES.reservaMateriales : 0;
  }

  private get s() { return this.c.stats!; }
  private ojo() { const p = this.c.p; return { x: p.pos.x, y: p.pos.y + p.alturaOjos, z: p.pos.z }; }

  paso(ctx: ContextoBot, dt: number): AccionBot {
    const a: AccionBot = { mando: mandoVacio(), disparar: false, recargar: false, apuntar: false, casilla: null, abrir: null, recoger: null, soltar: null, construir: null, yawObra: null,
      pitchObra: 0, hueco: null, editar: null, usarVan: false, saltarBus: false };
    const p = this.c.p;
    this.ahora = ctx.tiempo;
    if (this.c.aBordo) { this.enDirigible(ctx, a); return a; }
    if (p.aire !== "no") { this.enAire(ctx, a, dt); return a; }
    if (!this.aterrizado) { this.aterrizado = true; this.entrarEnSpot(ctx, this.spotEn(ctx, p.pos.x, p.pos.z) ?? this.spot); }

    this.tPercibir -= dt;
    if (this.tPercibir <= 0) { this.tPercibir = lerpStat(PER.periodo, this.s.decisiones); this.percibir(ctx); this.percibirBotin(ctx); }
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
    return this.puntoCaida(ctx, spot);
  }

  /**
   * Dónde aterrizar en un spot. El que se lo sabe cae justo al lado del cofre que mejor empieza su ruta (el que tiene
   * más cofres cerca); el que no, cae junto a uno cualquiera o donde sea.
   */
  private puntoCaida(ctx: ContextoBot, spot: Spot): { x: number; z: number; cofre: Cofre | null } {
    const comp = this.c.companero;
    this.spot = spot;
    this.kSpot = this.c.conocimiento[spot.nombre] ?? 20;
    // cofre: uno distinto del del compañero
    const cofres = ctx.botin.cofres.filter((c) => Math.max(Math.abs(c.x - spot.x), Math.abs(c.z - spot.z)) < spot.mitad + 2
      && (!comp?.destinoCaida || Math.hypot(c.x - comp.destinoCaida.x, c.z - comp.destinoCaida.z) > 6));
    let cofre: Cofre | null = null;
    if (cofres.length && this.az.prob(0.4 + this.kSpot / 160)) {
      if (this.kSpot >= 50) {
        let nota = -1;
        for (const c of cofres) {
          const n = cofres.filter((o) => o !== c && Math.hypot(o.x - c.x, o.z - c.z) < 20).length + this.az.rango(0, 0.8);
          if (n > nota) { nota = n; cofre = c; }
        }
      } else cofre = this.az.elegir(cofres);
    }
    const fin = (d: { x: number; z: number; cofre: Cofre | null }) => { this.c.destinoCaida = { x: d.x, z: d.z }; return d; };
    if (!cofre) return fin({ x: spot.x + this.az.rango(-spot.mitad, spot.mitad) * 0.6, z: spot.z + this.az.rango(-spot.mitad, spot.mitad) * 0.6, cofre: null });
    // aterrizar en un sitio abierto a la altura del cofre, cerca de él (no encima del tejado)
    const a0 = this.az.rango(0, Math.PI * 2);
    const radios = this.kSpot > 60 ? [1.5, 3, 5, 8, 12] : [4, 7, 10, 14];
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
    if (!this.siguiendo && !this.cambioCaida && this.spot && ctx.tiempo >= this.tMiraCaida && !(comp?.vivo)) {
      this.tMiraCaida = ctx.tiempo + 0.5;
      this.quizaOtroSpot(ctx);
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

  /**
   * Cayendo: cuenta a los que ve caer (o ya en el suelo) en su spot. Si son más de los que está dispuesto a aguantar
   * (según lo agresivo que sea y lo que le compense pelear), se va planeando a otro spot cercano con menos gente.
   */
  private quizaOtroSpot(ctx: ContextoBot) {
    const s = this.spot!, p = this.c.p.pos, yo = this.c;
    if (!this.destino || Math.hypot(this.destino.x - p.x, this.destino.z - p.z) < 45) return;
    const en = (sp: Spot) => ctx.competidores.filter((o) => o !== yo && o.enJuego && !o.aBordo && !o.aliado(yo)
      && Math.max(Math.abs(o.p.pos.x - sp.x), Math.abs(o.p.pos.z - sp.z)) < sp.mitad + 30).length;
    const n = en(s);
    const aguanta = (this.per.riesgo > 0.5 ? 4 : this.per.riesgo >= 0 ? 2 : 1) + (this.valorPelea(ctx, null) > 0 ? 1 : 0);
    if (n <= aguanta) return;
    let mejor: Spot | null = null, nota = -Infinity;
    for (const sp of ctx.spots) {
      if (sp === s) continue;
      const d = Math.hypot(sp.x - p.x, sp.z - p.z);
      if (d > Math.max(120, p.y * 2.2)) continue;   // a donde llega planeando
      const k = yo.conocimiento[sp.nombre] ?? 20;
      const v = -en(sp) * 2 - d / 60 + k / 40 + (sp.grande ? 0.5 : 0);
      if (v > nota) { nota = v; mejor = sp; }
    }
    if (!mejor) return;
    this.cambioCaida = true;
    ctx.caidas.set(s.nombre, Math.max(0, (ctx.caidas.get(s.nombre) ?? 1) - 1));
    ctx.caidas.set(mejor.nombre, (ctx.caidas.get(mejor.nombre) ?? 0) + 1);
    this.destino = this.puntoCaida(ctx, mejor);
    this.tarea = null;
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
        this.mem.set(otro, { x: q.x, y: q.y, z: q.z, t: ctx.tiempo, visto: true, vx: otro.p.vel.x, vz: otro.p.vel.z });
        if (!this.vistos.has(otro)) this.vistos.set(otro, ctx.tiempo);
      } else this.vistos.delete(otro);
    }
    // oído: disparos, construcciones, pico y pasos (posición aproximada)
    for (const r of ctx.ruidos) {
      if (r.t <= this.tRuido || r.autor.aliado(yo) || !r.autor.enJuego) continue;
      const d = Math.hypot(r.x - o.x, r.z - o.z);
      if (d > r.radio) continue;
      if (r.tipo) this.ocupadoOido.set(r.autor, r.t);
      if (!this.oido || r.t > this.oido.t + 0.5 || (r.radio >= PER.disparo && !this.oido.disparo))
        this.oido = { x: r.x, y: r.y, z: r.z, t: r.t, disparo: r.radio >= PER.disparo };
      if (this.vistos.has(r.autor)) continue;
      // alguien cerca que no ve (pasos, pico, cofre, obra): se gira a mirar (antes cuanto mejor decide)
      // (no se gira una y otra vez por el mismo: cada rato, más a menudo cuanto mejor decide)
      if (d < PER.girarse && r.radio <= PER.construir && this.modo !== "pelear" && (!this.mirar || ctx.tiempo > this.mirar.hasta + 3)
        && ctx.tiempo - (this.mirados.get(r.autor) ?? -99) > lerpStat([12, 4], this.s.decisiones)) {
        const reac = lerpStat(COMBATE.reaccion, this.s.decisiones);
        this.mirar = { x: r.x, z: r.z, desde: ctx.tiempo + reac, hasta: ctx.tiempo + reac + 0.9 };
        this.mirados.set(r.autor, ctx.tiempo);
      }
      const e = d * 0.08;
      this.mem.set(r.autor, { x: r.x + this.az.rango(-e, e), y: r.y, z: r.z + this.az.rango(-e, e), t: ctx.tiempo, visto: false });
    }
    this.tRuido = ctx.tiempo;
    // quien le dispara: sabe de dónde viene el daño
    const at = yo.atacante;
    if (at && at.enJuego && yo.tDano > ctx.tiempo - 0.4 && !this.vistos.has(at))
      this.mem.set(at, { x: at.p.pos.x + this.az.rango(-2, 2), y: at.p.pos.y, z: at.p.pos.z + this.az.rango(-2, 2), t: ctx.tiempo, visto: false });
    for (const [k, m] of this.mem) if (!k.enJuego || ctx.tiempo - m.t > PER.memoria) this.mem.delete(k);
    // quién anda cerca (dura más que el recuerdo para pelear: sirve para saber si hay terceros)
    for (const [k, m] of this.mem) if (m.t === ctx.tiempo) this.amenazas.set(k, { x: m.x, z: m.z, t: m.t });
    for (const [k, m] of this.amenazas) if (!k.enJuego || ctx.tiempo - m.t > 30) this.amenazas.delete(k);
  }

  // ------------------------------------------------------------------ decisiones
  //
  // Como un jugador de verdad: decide y se compromete. Pelear, curarse, apartarse o seguir con lo suyo tienen una
  // condición para entrar y otra más exigente para salir; los motivos para cambiar de idea tienen que durar un momento
  // (menos cuanto mejor decide) y no se tira el dado en cada vistazo: lo que se equivoca al valorar una pelea es un
  // sesgo fijo con cada rival (más grande cuanto peor decide).

  /** Desde cuándo se cumple cada motivo para cambiar de idea. */
  private motivos = new Map<string, number>();
  /** Lo que se equivoca al valorar la pelea con cada rival (siempre lo mismo con el mismo). */
  private sesgos = new Map<Competidor, number>();
  /** Rivales con los que ha decidido no pelear y hasta cuándo (no le da más vueltas salvo que pase algo). */
  private evitarHasta = new Map<Competidor, number>();
  /** Cuándo empezó a apartarse de cada rival que le dispara de lejos (si no lo consigue, se planta). */
  private evitandoDesde = new Map<Competidor, number>();
  /** El rival al que presta atención (cambiar de rival cuesta). */
  private foco: Competidor | null = null;

  /** El motivo se cumple sin interrupción desde hace al menos t segundos. */
  private durante(clave: string, cond: boolean, t: number): boolean {
    if (!cond) { this.motivos.delete(clave); return false; }
    let desde = this.motivos.get(clave);
    if (desde === undefined) { desde = this.ahora; this.motivos.set(clave, desde); }
    return this.ahora - desde >= t;
  }

  private sesgo(o: Competidor): number {
    let v = this.sesgos.get(o);
    if (v === undefined) { v = gauss(this.az) * lerpStat(COMBATE.sesgo, this.s.decisiones); this.sesgos.set(o, v); }
    return v;
  }

  /**
   * El rival al que atender: el visible más cercano o el recuerdo más reciente (mejor el mismo que el compañero, el que
   * le dispara, el tocado o el ocupado). Peleando no cambia de rival por un instante: solo si otro le está dando (o está
   * a punto de caer) y lo ve durante un momento.
   */
  private elegirRival(ctx: ContextoBot): Competidor | null {
    const yo = this.c, p = yo.p, comp = yo.companero;
    let enemigo: Competidor | null = null, mejor = Infinity;
    for (const [o, m] of this.mem) {
      const ve = this.vistos.has(o);
      let d = Math.hypot(m.x - p.pos.x, m.z - p.pos.z) + (ve ? 0 : 40) + (ctx.tiempo - m.t) * 10 - (comp && o === comp.objetivoActual ? 20 : 0);
      if (o === this.foco) d -= 15;
      if (yo.atacante === o && yo.tDano > ctx.tiempo - 3) d -= 15;
      if (ve) d -= this.debil(o) * 25 + (this.ocupado(o) ? 10 : 0);
      if (d < mejor) { mejor = d; enemigo = o; }
    }
    const f = this.objetivo;
    if (this.modo === "pelear" && f && enemigo && enemigo !== f && f.enJuego && this.mem.has(f)) {
      const ve = this.vistos.has(enemigo);
      const leDa = ve && yo.atacante === enemigo && yo.tDano > ctx.tiempo - 1;
      const cae = ve && this.debil(enemigo) > 0.6 && !this.vistos.has(f);
      if (!this.durante("cambioRival", leDa || cae, 0.4)) enemigo = f;
    } else this.durante("cambioRival", false, 0);
    this.foco = enemigo;
    return enemigo;
  }

  private entrarPelea(o: Competidor) {
    if (this.objetivo !== o) { this.sobreext = this.az.prob(ERRORES.sobreextender * this.fallo); this.muroRival = null; this.tactica = null; }
    this.mirar = null;
    this.modo = "pelear"; this.objetivo = o; this.c.objetivoActual = o; this.estado = "peleando con " + o.nombre;
    this.durante("dejar", false, 0);
  }

  /** Se aparta de o (huyendo, con sigilo o retirándose a curarse) y, si evita > 0, no le busca pelea en ese tiempo. */
  private apartarse(ctx: ContextoBot, o: Competidor, t: number, sigilo: boolean, estado: string, evita: number) {
    this.modo = "huir"; this.huir = t; this.objetivo = o; this.sigilo = sigilo; this.estado = estado;
    if (evita > 0) this.evitarHasta.set(o, ctx.tiempo + evita);
  }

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
    // el compañero avisa de con quién pelea y de quién le dispara (si están compenetrados)
    if (comp?.enJuego && yo.compenetracion >= 30 && Math.hypot(comp.p.pos.x - p.pos.x, comp.p.pos.z - p.pos.z) < 100) {
      const o = comp.objetivoActual ?? (comp.tDano > ctx.tiempo - 2 ? comp.atacante : null);
      if (o && o.enJuego && !o.aliado(yo) && !this.vistos.has(o))
        this.mem.set(o, { x: o.p.pos.x + this.az.rango(-3, 3), y: o.p.pos.y, z: o.p.pos.z + this.az.rango(-3, 3), t: ctx.tiempo, visto: false });
    }
    const enemigo = this.elegirRival(ctx);
    const armado = yo.armaUsable("escopeta") >= 0 || yo.armaUsable("fusil") >= 0;
    const dEnemigo = enemigo ? Math.hypot(enemigo.p.pos.x - p.pos.x, enemigo.p.pos.z - p.pos.z) : Infinity;
    const visible = !!enemigo && this.vistos.has(enemigo);
    // la zona aprieta: aunque pelee, se moverá hacia ella
    this.urgente = this.zonaUrgente(ctx);
    // apartándose o retirándose: lo termina
    if (this.modo === "huir" && this.huir > 0) return;
    const tDecidir = lerpStat(COMBATE.decidir, s.decisiones);
    const puedeCaja = s.build >= 40 && yo.materiales >= 5 * COSTE && !this.encajado(ctx);
    const meDisparan = !!enemigo && yo.tDano > ctx.tiempo - 3 && yo.atacante === enemigo;
    // sin arma solo se pelea a pico si le están pegando a bocajarro; si no, primero a lotear
    const aPico = !armado && dEnemigo < 3.5 && yo.tDano > ctx.tiempo - 1.5;
    const persigue = this.per.persigue * (this.sobreext ? 2 : 1);
    // ¿qué le beneficia más: ir a por la kill o seguir posicionándose? (con su forma de equivocarse con este rival;
    // los que se sobreextienden se lo creen todo)
    const valor = enemigo ? this.valorPelea(ctx, enemigo) + this.sesgo(enemigo) + (this.sobreext ? 1.5 : 0) : 0;
    this.valor = valor;
    const t = ctx.tormenta, zona = t.estado === "final" ? t.actual : t.siguiente;
    const vaJusto = t.fuera(p.pos.x, p.pos.z) || Math.hypot(p.pos.x - zona.x, p.pos.z - zona.z) > zona.r * 0.9;
    // alcance útil de lo que lleva: con fusil se pica desde lejos; con escopeta solo, hay que estar cerca
    const alcance = yo.armaUsable("fusil") >= 0 ? COMBATE.alcanceFusil : yo.armaUsable("escopeta") >= 0 ? COMBATE.alcanceEscopeta : 0;
    // si le ve y él también le está mirando, apartarse sale caro: la pelea llega igual
    const meVe = visible && enemigo!.objetivoActual === yo;
    const meMira = visible && (meVe || Math.abs(difAngulo(enemigo!.p.yaw, yawHacia(p.pos.x - enemigo!.p.pos.x, p.pos.z - enemigo!.p.pos.z))) < 0.7);
    // al final de la partida (círculos pequeños, pocos vivos) no hay dónde esconderse
    const final = t.fase >= FASES.length - 2 || ctx.equiposVivos <= (ctx.torneo.duos ? 3 : 4);
    // a quien está tocado, recargando o curándose se le empuja
    const oportunidad = visible && (this.debil(enemigo!) > 0.55 || this.ocupado(enemigo!)) && dEnemigo < Math.max(distPelea, 45);
    const atacaYa = !!enemigo && (meDisparan || (enemigo.objetivoActual === yo && dEnemigo < RIESGO.encontronazo));
    let dejando = false;

    // ---- peleando: sigue hasta que haya un motivo claro (y que dure) para dejarlo
    if (this.modo === "pelear" && enemigo && enemigo === this.objetivo) {
      // con poca vida y curas: caja y a curarse (o salir de ahí si no hay caja y el rival está lejos o no le ve); los que
      // peor deciden apuran demasiado. Si el rival también está tocado, se remata; si se sobreextiende, ni se lo plantea
      const rivalTocado = visible && this.debil(enemigo) > 0.55;
      if (p.vida + p.escudo < lerpStat([35, 50], s.decisiones) && !this.sobreext && dEnemigo > 5 && this.curaUtil() >= 0 && !rivalTocado
        && (puedeCaja || dEnemigo > 25 || !visible)) {
        // antes de cubrirse, si el rival tiene más vida que él, suelta un tiro para igualar (si lo tiene a tiro)
        const masVida = visible && enemigo.p.vida + enemigo.p.escudo > p.vida + p.escudo && dEnemigo < 45 && armado;
        if (masVida && ctx.tiempo - this.tTiroCaja > 5) { this.tTiroCaja = ctx.tiempo; return; }
        if (ctx.tiempo - this.tTiroCaja < 1 && this.tUltimoTiro < this.tTiroCaja) return;
        this.apartarse(ctx, enemigo, 4, false, "retirándose", 0);
        if (puedeCaja) this.cola = caja(p.pos.x, p.pos.y, p.pos.z, enemigo.p.pos.x - p.pos.x, enemigo.p.pos.z - p.pos.z);
        return;
      }
      // dejarlo: no le compensa (de verdad y durante un rato) y puede irse sin regalar la espalda; se le ha ido muy
      // lejos; o se ha quedado sin arma
      const atado = (meDisparan && dEnemigo < 15) || final || oportunidad;
      const noCompensa = valor < -2.5 && !atado && (dEnemigo > 15 || !visible);
      const seVa = dEnemigo > distPelea + persigue + 20 && !meDisparan && !oportunidad;
      const sinArma = !armado && !aPico;
      if (!this.durante("dejar", noCompensa || seVa || sinArma, sinArma ? 0 : tDecidir)) return;
      this.evitarHasta.set(enemigo, ctx.tiempo + (noCompensa ? 10 : 4));
      dejando = true;
    }

    // ---- curándose: lo termina salvo que le estén dando, tenga a alguien encima o la zona apriete
    if (this.modo === "curar" && this.curaUtil() >= 0) {
      const enc = this.encajado(ctx);
      const interrumpe = (meDisparan && yo.tDano > ctx.tiempo - 0.6) || (visible && dEnemigo < (enc ? 6 : 25)) || !!this.urgente;
      if (!interrumpe) return;
    }

    if (enemigo && !dejando) {
      const evitado = (this.evitarHasta.get(enemigo) ?? -1) > ctx.tiempo;
      // le disparan de lejos y no le compensa: muro y fuera (si no va justo de zona y puede cubrirse o está lejos); los
      // que deciden peor solo se van cuando va muy mal. Si ya lo ha intentado y le siguen dando, se planta: correr en
      // campo abierto con alguien dándole es regalar la kill
      const inicio = this.evitandoDesde.get(enemigo) ?? -99;
      const yaEvita = ctx.tiempo - inicio < 8, leSiguenDando = yaEvita && ctx.tiempo - inicio > 4 && yo.tDano > ctx.tiempo - 1;
      if (meDisparan && dEnemigo > 12 && !vaJusto && valor < lerpStat([-6, -2.5], s.decisiones) && this.modo !== "pelear" && !leSiguenDando
        && ((s.build >= 40 && yo.materiales >= 2 * COSTE) || dEnemigo > 40)) {
        if (!yaEvita) this.evitandoDesde.set(enemigo, ctx.tiempo);
        this.apartarse(ctx, enemigo, 3, false, "evitando a " + enemigo.nombre, 8);
        if (s.build >= 40 && yo.materiales >= 2 * COSTE) this.cola = [muroHacia(p.pos.x, p.pos.y, p.pos.z, enemigo.p.pos.x - p.pos.x, enemigo.p.pos.z - p.pos.z)];
        return;
      }
      // de cerca (menos de 15 m) y a la vista no se sigue con lo suyo: si el rival no le ha visto, le dispara primero
      // (si le compensa); si le está mirando o disparando, planta cara (o se cubre si va muy mal); si no le compensa
      // y aún no le ha visto, se aparta sin hacer ruido. Sin arma y viéndole un rival armado, sale corriendo.
      if (visible && dEnemigo < 15) {
        if (armado) {
          const primerTiro = !meMira && !meDisparan && !evitado && valor > -3.5 - this.per.riesgo && p.vida + p.escudo >= 45;
          const plantaCara = (meMira || meDisparan) && (valor > -6 || !puedeCaja || dEnemigo < 6);
          if (primerTiro || plantaCara) { this.entrarPelea(enemigo); return; }
          if (!meMira) { this.apartarse(ctx, enemigo, 2.5, true, "apartándose de " + enemigo.nombre, 6); return; }
        } else if (meMira && enemigo.armaUsable("fusil") + enemigo.armaUsable("escopeta") > -2 && !aPico) {
          this.apartarse(ctx, enemigo, 2.5, false, "huyendo de " + enemigo.nombre, 0); return;
        }
      }
      // ¿va a por él? (con uno al que ha decidido evitar, solo si se le echa encima o se lo pone a huevo)
      const quiere = evitado
        ? (meDisparan && (dEnemigo < 25 || yo.tDano > ctx.tiempo - 1)) || oportunidad || (final && dEnemigo < 30)
        : (dEnemigo < RIESGO.encontronazo && (valor > -2.5 || atacaYa)) || meDisparan
          || (valor > 0 && dEnemigo < distPelea)
          // a la vista y a tiro: se le dispara (en los torneos importantes, de lejos solo si compensa)
          || (visible && dEnemigo < alcance && (valor > -1.5 - s.aim / 50 + ctx.torneo.importancia * 1.2 || meVe || final))
          || (final && dEnemigo < Math.max(distPelea, 55) && valor > -4)
          || oportunidad;
      if (quiere && (armado || aPico)) { this.entrarPelea(enemigo); return; }
    }
    if (this.modo === "curar" && this.curaUtil() >= 0 && !(visible && dEnemigo < 25) && !this.urgente) return;
    this.objetivo = null;
    yo.objetivoActual = null;
    this.cerrarPeek();
    this.tactica = null;
    if (this.modo === "pelear") this.tFinPelea = ctx.tiempo;
    const ultimoPeligro = Math.max(yo.tDano, ...[...this.mem.values()].map((m) => m.t), -99);
    const resguardado = this.encajado(ctx) && ctx.tiempo - yo.tDano > 1.2;
    // tras una pelea (o con gente cerca) no se espera: caja y a curarse (los disparos atraen a otros)
    const cubrirse = s.build >= 35 && yo.materiales >= 5 * COSTE && ctx.tiempo - yo.tDano > 0.8 && !visible;
    if (this.curaUtil() >= 0 && (ctx.tiempo - ultimoPeligro > 2.5 || resguardado || cubrirse) && !t.fuera(p.pos.x, p.pos.z)) {
      this.modo = "curar"; this.estado = "curándose"; return;
    }
    if (this.modo === "curar") { this.c.inv.curando = 0; this.cubiertoCura = false; }
    if (this.modo !== "mover") this.trasPelea = true;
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
      if (o.p.pos.y - p.pos.y > 3) x -= 0.5;
      else if (p.pos.y - o.p.pos.y > 3) x += 0.5;
      const comp = yo.companero;
      if (comp?.enJuego && Math.hypot(comp.p.pos.x - p.pos.x, comp.p.pos.z - p.pos.z) < 40) x += 0.5;
      const suyo = o.companero;
      if (suyo?.enJuego && Math.hypot(suyo.p.pos.x - o.p.pos.x, suyo.p.pos.z - o.p.pos.z) < 40) x -= 0.5;
    }
    if (ocupado) x += 0.8;
    // terceros cerca: aunque gane, puede caer después (los que mejor deciden lo tienen más en cuenta)
    x -= Math.min(3, this.terceros(ctx, o)) * 0.4 * (0.5 + this.s.decisiones / 200);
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
    let peso = lerpLineal(RIESGO.pesoMuerte, ctx.torneo.importancia * 100);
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

  /** Lo tocado que se ve a un rival (0 = entero, 1 = a punto de caer): se ve al dispararle (los números de daño y la barra). */
  private debil(o: Competidor): number {
    return clamp((175 - o.p.vida - o.p.escudo) / 175, 0, 1);
  }

  /** El rival está recargando, curándose o peleando con otro: buen momento para empujarle. */
  private ocupado(o: Competidor): boolean {
    const visto = this.vistos.has(o);
    return (visto && (o.inv.recargando > 0 || o.inv.curando > 0)) || this.ahora - (this.ocupadoOido.get(o) ?? -99) < 0.9
      || (visto && !!o.objetivoActual && o.objetivoActual !== this.c);
  }

  /** Rivales (que no son o ni su compañero) que andan cerca: una pelea aquí puede acabar con un tercero encima. */
  private terceros(ctx: ContextoBot, o: Competidor | null): number {
    const p = this.c.p.pos;
    let n = 0;
    for (const [k, m] of this.amenazas)
      if (k !== o && k !== o?.companero && k.enJuego && !k.aliado(this.c) && ctx.tiempo - m.t < 20 && Math.hypot(m.x - p.x, m.z - p.z) < 55) n++;
    return o ? n : Math.max(0, n - 1);
  }

  /** El rival está metido en una caja (tres muros alrededor). */
  private encajadoOtro(ctx: ContextoBot, o: Competidor): boolean {
    const q = o.p.pos;
    let n = 0;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (ctx.obra.ocupado(muroHacia(q.x, q.y, q.z, dx, dz))) n++;
    return n >= 3;
  }

  /** La construcción de otro sobre la que está el rival (rampa, suelo): centro y colisionador, si se le puede disparar. */
  private piezaBajo(ctx: ContextoBot, o: Competidor, ojo: { x: number; y: number; z: number }): { x: number; y: number; z: number } | null {
    const q = o.p.pos;
    const r = ctx.col.rayo(q.x, q.y + 0.3, q.z, 0, -1, 0, 1.2);
    if (r.col < 0) return null;
    const id = Construccion.idDeColisionador(ctx.col.cols[r.col].pieza);
    const pz = id >= 0 ? ctx.obra.piezas.get(id) : undefined;
    if (!pz || this.nuestra(ctx, pz)) return null;
    const c = cajaHueco(pz.hueco), x = (c[0] + c[3]) / 2, y = (c[1] + c[4]) / 2, z = (c[2] + c[5]) / 2;
    const dx = x - ojo.x, dy = y - ojo.y, dz = z - ojo.z, l = Math.hypot(dx, dy, dz);
    const v = ctx.col.rayo(ojo.x, ojo.y, ojo.z, dx / l, dy / l, dz / l, l);
    return v.col === r.col || v.t >= l - 0.3 ? { x, y, z } : null;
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
    // lo que más aprovecha cada curación (sin desperdiciarla), igual para todos
    const orden: [IdCura, boolean][] = [
      ["miniEscudo", p.escudo <= 25],
      ["escudoGrande", p.escudo <= 50],
      ["miniEscudo", p.escudo < 50],
      ["salpicon", p.vida <= 80 || p.escudo <= 80],
      ["botiquin", p.vida <= 40],
      ["vendaje", p.vida <= 60],
      ["escudoGrande", p.escudo < 75],
      ["botiquin", p.vida < 60],
      ["vendaje", p.vida < 75],
    ];
    for (const [id, vale] of orden) if (vale) { const i = tiene(id); if (i >= 0) return i; }
    return -1;
  }

  // ------------------------------------------------------------------ botín: lo que ve, recuerda y sabe de su spot

  private spotEn(ctx: ContextoBot, x: number, z: number): Spot | null {
    return ctx.spots.find((s) => Math.max(Math.abs(s.x - x), Math.abs(s.z - z)) < s.mitad + 10) ?? null;
  }

  /** Llega a un spot: lo que sabe de él (dónde están los cofres, según lo que lo conozca) y cuántos materiales saca de ahí. */
  private entrarEnSpot(ctx: ContextoBot, s: Spot | null) {
    this.spot = s;
    this.explorados.clear();
    if (!s) { this.kSpot = 10; this.objetivoMats = 250; return; }
    this.kSpot = this.c.conocimiento[s.nombre] ?? 20;
    const r = s.mitad + 10;
    for (const c of ctx.botin.cofres)
      if (!c.abierto && Math.max(Math.abs(c.x - s.x), Math.abs(c.z - s.z)) < r && this.az.prob(this.kSpot / 100)) this.cofresConocidos.add(c.id);
    // lo que da el spot (árboles y rocas): cuanto más da, más materiales se pide
    let cap = 0;
    for (const k of [...ctx.col.consultar(s.x - r, s.z - r, s.x + r, s.z + r)]) {
      const m = ctx.naturales.get(k);
      if (m && ctx.col.cols[k].y1 > -1e5) cap += rindeDe(m === "madera" ? VIDA_ARBOL : VIDA_ROCA);
    }
    this.objetivoMats = clamp(LOOTEO.mats[0] + cap * 0.25, LOOTEO.mats[0], LOOTEO.mats[1]);
    this.replanYa = true;
  }

  /**
   * Lo que ve del botín: cofres (también los oye de cerca, aunque haya paredes) y objetos del suelo a la vista, en su
   * campo de visión. Casi todo lo que ve se le queda; algo de lo que ve de lejos se le pasa (más a los irregulares).
   */
  private percibirBotin(ctx: ContextoBot) {
    const o = this.ojo(), yo = this.c, t = ctx.tiempo;
    this.explorados.add(celdaExplorar(o.x, o.z));
    // ha entrado en otro spot (al principio de la partida): lo que sabe de ese
    if (ctx.tormenta.estado === "previa" || ctx.tormenta.fase <= 1) {
      const sp = this.spotEn(ctx, o.x, o.z);
      if (sp && sp !== this.spot) this.entrarEnSpot(ctx, sp);
    }
    let rayos = 8;
    const campo = PER.campoVista / 2 + 0.2, V = LOOTEO.vista;
    const olvido = lerpStat(LOOTEO.olvido, this.s.consistencia);
    const ve = (x: number, y: number, z: number) => {
      const dx = x - o.x, dy = y - o.y, dz = z - o.z, d = Math.hypot(dx, dy, dz);
      if (d < 2.5) return d;
      if (d > V || rayos <= 0) return -1;
      if (d > 6 && Math.abs(difAngulo(yo.p.yaw, yawHacia(dx, dz))) > campo) return -1;
      rayos--;
      return ctx.col.rayo(o.x, o.y, o.z, dx / d, dy / d, dz / d, d).t >= d - 0.5 ? d : -1;
    };
    const quedarse = (id: number, d: number) => {
      if (d > 8 && this.az.prob(olvido)) { this.olvidados.set(id, t + 15); return false; }
      return true;
    };
    const lleno = this.completo();
    for (const c of ctx.botin.cofres) {
      if (c.abierto || this.cofresConocidos.has(c.id) || Math.abs(c.x - o.x) > V || Math.abs(c.z - o.z) > V) continue;
      if ((this.olvidados.get(c.id) ?? 0) > t) continue;
      const oye = Math.hypot(c.x - o.x, c.y - o.y, c.z - o.z) < LOOTEO.oirCofre;
      const d = oye ? 1 : ve(c.x, c.y + 0.5, c.z);
      if (d >= 0 && quedarse(c.id, d)) { this.cofresConocidos.add(c.id); if (!lleno) this.novedad = true; }
    }
    for (const b of ctx.botin.suelo) {
      if (this.botinVisto.has(b.id) || Math.abs(b.x - o.x) > V || Math.abs(b.z - o.z) > V) continue;
      if ((this.olvidados.get(b.id) ?? 0) > t) continue;
      // lo que acaba de dejar él mismo al cambiarlo: no lo quiere
      const dj = this.dejado;
      if (dj && t < dj.hasta && Math.hypot(b.x - dj.x, b.z - dj.z) < 2.5 && claveObjeto(b.obj) === dj.clave) { this.ignorados.add(b.id); continue; }
      const d = ve(b.x, b.y + 0.25, b.z);
      if (d >= 0 && quedarse(b.id, d)) {
        this.botinVisto.set(b.id, b);
        if (valorObjeto(yo, b.obj) >= 3) this.novedad = true;
      }
    }
    for (const [id, b] of this.botinVisto) if (b.quitado) this.botinVisto.delete(id);
    if (this.olvidados.size > 400) this.olvidados.clear();
  }

  /** Unidades de esa misma curación que sabe que hay cerca de este objeto (para cambiar contando con todas). */
  private extraConocido(o: ObjetoSuelo): number {
    const ob = o.obj;
    if (ob.tipo !== "cura") return 0;
    let n = 0;
    for (const b of this.botinVisto.values())
      if (b !== o && !b.quitado && b.obj.tipo === "cura" && b.obj.cura === ob.cura && !this.ignorados.has(b.id) && Math.hypot(b.x - o.x, b.z - o.z) < 20) n += b.obj.cantidad;
    return n;
  }

  /** Ya va servido: las dos armas con munición, tres curaciones (o todo lleno) y los materiales que se pedía. */
  private completo(): boolean {
    const yo = this.c, inv = yo.inv, cas = inv.casillas;
    const curas = cas.filter((q) => q?.tipo === "cura").length;
    return yo.armaUsable("fusil") >= 0 && yo.armaUsable("escopeta") >= 0 && inv.municion.mediana >= 60 && inv.municion.cartuchos >= 10
      && (curas >= 3 || !cas.includes(null)) && yo.materiales >= this.objetivoMats;
  }

  /**
   * Botín que tiene al lado y no estaba en su plan: lo coge al pasar (cualquier cosa que le sirva a unos metros; un arma
   * que le falta o una buena curación, algo más lejos; un cofre al lado si aún no va servido).
   */
  private botinDePaso(ctx: ContextoBot): Tarea | null {
    if (this.urgente) return null;
    const yo = this.c, p = yo.p.pos, p0 = this.plan[0];
    if (p0 && (p0.tipo === "objeto" || p0.tipo === "cofre")) {
      const x = p0.tipo === "cofre" ? p0.c.x : p0.o.x, z = p0.tipo === "cofre" ? p0.c.z : p0.o.z;
      if (Math.hypot(x - p.x, z - p.z) < 4) return null;
    }
    const enPlan = new Set(this.plan.map((q) => (q.tipo === "objeto" ? q.o.id : q.tipo === "cofre" ? q.c.id : -1)));
    let mejor: Tarea | null = null, nota = 0;
    for (const o of this.botinVisto.values()) {
      if (o.quitado || enPlan.has(o.id) || this.ignorados.has(o.id) || Math.abs(o.y - p.y) > 1.6) continue;
      const d = Math.hypot(o.x - p.x, o.z - p.z);
      if (d > LOOTEO.deCaminoValioso) continue;
      const v = valorObjeto(yo, o.obj, this.extraConocido(o));
      if (v <= 0.5 || (d > LOOTEO.deCamino && v < 5)) continue;
      const n = v / (d + 3);
      if (n > nota) { nota = n; mejor = { tipo: "objeto", o, desde: ctx.tiempo }; }
    }
    if (!this.completo() && !this.debeRotar(ctx)) for (const c of ctx.botin.cofres) {
      if (c.abierto || !this.cofresConocidos.has(c.id) || enPlan.has(c.id) || this.ignorados.has(c.id) || Math.abs(c.y - p.y) > 1.6) continue;
      const d = Math.hypot(c.x - p.x, c.z - p.z);
      if (d > 9) continue;
      const n = 6 / (d + 3);
      if (n > nota) { nota = n; mejor = { tipo: "cofre", c, desde: ctx.tiempo }; }
    }
    return mejor;
  }

  /**
   * Lo mejor para picar cerca de un punto. El que conoce el spot sabe qué rinde más (rocas y paredes de metal o piedra,
   * por lo que dan y lo que se tarda en llegar); el que no, pica el árbol o la roca que tiene más a mano.
   */
  private mejorFarmeo(ctx: ContextoBot, desde: { x: number; y: number; z: number }, r: number, usados: Set<number>): { k: number; rinde: number; d: number } | null {
    const sabe = this.kSpot >= 55;
    let mejor: { k: number; rinde: number; d: number } | null = null, nota = -Infinity;
    for (const i of [...ctx.col.consultar(desde.x - r, desde.z - r, desde.x + r, desde.z + r)]) {
      if (usados.has(i) || this.ignorados.has(-i - 1)) continue;
      const m = ctx.materialDe(i);
      if (!m) continue;
      const c = ctx.col.cols[i], natural = ctx.naturales.has(i);
      if (c.y1 < -1e5 || Math.abs(c.y0 - desde.y) > 2.5) continue;
      // de los edificios, solo paredes (y solo quien sabe que rinden)
      if (!natural && (!sabe || c.y1 - c.y0 < 1.5)) continue;
      const d = Math.hypot(c.cx - desde.x, c.cz - desde.z);
      if (d > r) continue;
      const rinde = rindeDe(natural ? (m === "madera" ? VIDA_ARBOL : VIDA_ROCA) : MATERIALES[m].vida);
      const tiempo = d / 5.4 + (rinde / 6) / PICO.cadencia;
      const n = sabe ? rinde / (tiempo + 2) : -d;
      if (n > nota) { nota = n; mejor = { k: i, rinde, d }; }
    }
    return mejor;
  }

  /** Una parte de su spot que aún no ha mirado (la más cercana de unas cuantas): a buscar botín. */
  private puntoExplorar(ctx: ContextoBot, desde: { x: number; z: number }): Extract<Tarea, { tipo: "ir" }> | null {
    const s = this.spot;
    if (!s) return null;
    let mejor: { x: number; z: number } | null = null, dm = Infinity;
    for (let i = 0; i < 12; i++) {
      const x = s.x + this.az.rango(-s.mitad, s.mitad) * 0.9, z = s.z + this.az.rango(-s.mitad, s.mitad) * 0.9;
      if (this.explorados.has(celdaExplorar(x, z))) continue;
      const d = Math.hypot(x - desde.x, z - desde.z);
      if (d < dm) { dm = d; mejor = { x, z }; }
    }
    if (!mejor) return null;
    return { tipo: "ir", x: mejor.x, y: ctx.col.terreno.altura(mejor.x, mejor.z), z: mejor.z, motivo: "explorar", desde: ctx.tiempo };
  }

  /**
   * ¿Se va de su spot? Si hay más rivales de los que aguanta (según lo agresivo que sea y si va armado y le compensa
   * pelear), o su ruta ya no da para nada (casi no quedan cofres que sepa) y hay alguien: a otro spot cercano.
   */
  private irseDelSpot(ctx: ContextoBot): Tarea | null {
    const s = this.spot, t = ctx.tormenta, p = this.c.p.pos, yo = this.c;
    if (!s || this.seFue || (t.estado !== "previa" && t.fase > 1) || this.completo()) return null;
    const dentro = (x: number, z: number, sp: Spot) => Math.max(Math.abs(x - sp.x), Math.abs(z - sp.z)) < sp.mitad + 15;
    let rivales = 0;
    for (const m of this.mem.values()) if (ctx.tiempo - m.t < 8 && dentro(m.x, m.z, s)) rivales++;
    if (!rivales) return null;
    const armado = yo.armaUsable("fusil") >= 0 || yo.armaUsable("escopeta") >= 0;
    const aguanta = (this.per.riesgo > 0.5 ? 3 : this.per.riesgo >= 0 ? 2 : 1) + (armado && this.valorPelea(ctx, null) > -1 ? 1 : 0);
    const quedan = ctx.botin.cofres.filter((c) => !c.abierto && this.cofresConocidos.has(c.id) && dentro(c.x, c.z, s)).length;
    // (si ya no le queda casi nada que sepa, con alguien en el spot se va: salvo los agresivos, que van a por él)
    if (rivales <= aguanta && !(quedan <= 1 && this.per.riesgo < 0.5)) return null;
    let mejor: Spot | null = null, nota = -Infinity;
    for (const sp of ctx.spots) {
      if (sp === s) continue;
      const d = Math.hypot(sp.x - p.x, sp.z - p.z);
      if (d > 260) continue;
      let n = 0;
      for (const m of this.mem.values()) if (ctx.tiempo - m.t < 15 && dentro(m.x, m.z, sp)) n++;
      const v = -n * 2 - d / 80 + (yo.conocimiento[sp.nombre] ?? 20) / 50 + (t.estado !== "previa" && t.fuera(sp.x, sp.z) ? -3 : 0);
      if (v > nota) { nota = v; mejor = sp; }
    }
    if (!mejor) return null;
    this.seFue = true;
    return { tipo: "ir", x: mejor.x, y: ctx.col.terreno.altura(mejor.x, mejor.z), z: mejor.z, motivo: "spot", desde: ctx.tiempo };
  }

  private elegirTarea(ctx: ContextoBot): Tarea | null {
    const yo = this.c, p = yo.p, t = ctx.tormenta;
    const zona = t.estado === "final" ? t.actual : t.siguiente;
    const comp = yo.companero;
    const tt = this.tarea;
    // ---- lo que pasa por delante del plan (se mira siempre): reboot, compañero lejos, ruidos que le interesan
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
      return tt?.tipo === "ir" && tt.motivo === "companero" ? tt : { tipo: "ir", x: comp.p.pos.x, y: comp.p.pos.y, z: comp.p.pos.z, motivo: "companero", desde: ctx.tiempo };
    }
    // investigar lo que oye o meterse en una pelea ajena (según la personalidad; si va por debajo en el surge, más)
    const armado = yo.armaUsable("fusil") >= 0 || yo.armaUsable("escopeta") >= 0;
    const o = this.oido;
    if (o && armado && o.t > this.tOidoDecidido && ctx.tiempo - o.t < 3 && p.vida + p.escudo > 60 && !this.debeRotar(ctx)) {
      this.tOidoDecidido = o.t;
      // solo si le compensa: contra un rival medio, y si es una pelea ajena, con él ya ocupado
      const compensa = this.valorPelea(ctx, null, o.disparo) > 0;
      const pr = orden(yo, "prioridad");
      const prob = compensa ? (o.disparo ? this.per.terceros : this.per.investigar) * (this.margen < 0 ? 1.6 : 1) * (pr === "kills" ? 1.5 : pr === "posicion" ? 0.5 : 1) : 0;
      if (this.az.prob(prob)) { this.estado = o.disparo ? "a la pelea" : "investigando"; return { tipo: "ir", x: o.x, y: o.y, z: o.z, motivo: "ruido", desde: ctx.tiempo }; }
    }
    if (tt?.tipo === "ir" && tt.motivo === "ruido" && Math.hypot(tt.x - p.pos.x, tt.z - p.pos.z) > 4 && ctx.tiempo - tt.desde < 20) return tt;

    // ---- el plan: se sigue paso a paso y solo se rehace cuando pasa algo
    const quitados = this.depurarPlan(ctx);
    const motivo = this.motivoReplan(ctx, quitados);
    if (motivo) {
      this.plan = this.planificar(ctx);
      this.tPlan = ctx.tiempo;
      this.fasePlan = t.fase;
      this.motivoPlan = motivo;
    }
    // lo que tiene al lado y le sirve: lo coge al pasar
    const dePaso = this.botinDePaso(ctx);
    if (dePaso) this.plan.unshift(dePaso);
    const paso = this.plan[0] ?? null;
    // un paso nuevo empieza a contar ahora (para saber si se le resiste)
    if (paso && paso !== this.pasoActual) { paso.desde = ctx.tiempo; this.pasoActual = paso; this.tCerca = -1; }
    if (!paso) { this.estado = ctx.tiempo < this.tQuieto ? "en posición" : "vigilando"; return null; }
    this.estado = paso.tipo === "cofre" || paso.tipo === "objeto" ? "loteando" : paso.tipo === "farmear" ? "farmeando"
      : paso.motivo === "zona" ? "rotando" : paso.motivo === "explorar" ? "buscando botín" : paso.motivo === "spot" ? "cambiando de spot" : "posicionándose";
    void zona;
    return paso;
  }

  /** Lo que no deja seguir con su plan: si un rival que conoce está más cerca de ese botín que él (y pelear no le compensa). */
  private disputado(ctx: ContextoBot, x: number, z: number, evita = this.evitaPelea(ctx)): boolean {
    if (!evita) return false;
    const p = this.c.p.pos, d = Math.hypot(x - p.x, z - p.z);
    for (const m of this.mem.values()) {
      if (ctx.tiempo - m.t > 6) continue;
      const dr = Math.hypot(x - m.x, z - m.z);
      if (dr < 20 && dr < d) return true;
    }
    return false;
  }

  /** No quiere pelearse por el botín: va sin arma o pelear no le compensa (lotea la parte del spot lejos de los rivales). */
  private evitaPelea(ctx: ContextoBot): boolean {
    return (this.c.armaUsable("fusil") < 0 && this.c.armaUsable("escopeta") < 0) || this.valorPelea(ctx, null) < 0;
  }

  /** ¿Sigue valiendo este paso del plan? */
  private pasoValido(ctx: ContextoBot, q: Tarea): boolean {
    const yo = this.c;
    if (q.tipo === "cofre") return !q.c.abierto && !this.ignorados.has(q.c.id) && !this.disputado(ctx, q.c.x, q.c.z);
    if (q.tipo === "objeto") return !q.o.quitado && !this.ignorados.has(q.o.id) && valorObjeto(yo, q.o.obj, this.extraConocido(q.o)) > 0.5 && !this.disputado(ctx, q.o.x, q.o.z);
    if (q.tipo === "farmear") return ctx.col.cols[q.k].y1 > -1e5 && yo.materiales < this.objetivoMats + 40 && !this.ignorados.has(-q.k - 1);
    if (q.motivo === "explorar") return !this.explorados.has(celdaExplorar(q.x, q.z)) && !this.completo();
    if (q.motivo === "pasear" || q.motivo === "zona") return !ctx.tormenta.fuera(q.x, q.z) || q.motivo === "zona";
    return true;
  }

  /** Quita del principio del plan los pasos que ya no valen. Devuelve cuántos ha quitado. */
  private depurarPlan(ctx: ContextoBot): number {
    let n = 0;
    while (this.plan.length && !this.pasoValido(ctx, this.plan[0])) { this.plan.shift(); n++; }
    // los de más adelante también (sin contarlos: no cambian lo que hace ahora)
    this.plan = this.plan.filter((q, i) => i === 0 || this.pasoValido(ctx, q));
    return n;
  }

  /** Tiene que ponerse a rotar ya (o está fuera de la zona). */
  private debeRotar(ctx: ContextoBot): boolean {
    return this.tiempoLibre(ctx) <= 0;
  }

  /** Segundos que le quedan antes de tener que ponerse a rotar (con su margen); Infinity si no hace falta. */
  private tiempoLibre(ctx: ContextoBot, desde?: { x: number; z: number }): number {
    const t = ctx.tormenta, yo = this.c, p = desde ?? yo.p.pos;
    if (t.estado === "previa") return Infinity;
    const zona = t.estado === "final" ? t.actual : t.siguiente;
    const dZona = Math.hypot(p.x - zona.x, p.z - zona.z);
    if (t.fuera(p.x, p.z) && !desde) return 0;
    if (dZona < zona.r * 0.8) return Infinity;
    const necesita = (dZona - zona.r * 0.5) / 5.4;
    // margen: cuanto mejor rota, antes; los pasivos y rotadores, antes aún; los w-key, tarde; y alguno se despista
    // y en los torneos importantes, antes todavía (a full posición)
    const rotar = orden(yo, "rotar"), comp = yo.companero;
    const reboot = !!yo.tarjeta || (comp && !comp.vivo && ctx.reboot.tarjetas.some((k) => k.de === comp));
    const margen = reboot ? 0 : Math.max(0, 30 - this.s.rotacion * 0.2 + this.per.margenRotacion + ctx.torneo.importancia * 20 - (this.tarde ? 18 : 0)
      + (rotar === "pronto" ? 25 : rotar === "tarde" ? -20 : 0));
    const queda = t.estado === "espera" ? t.restante + FASES[t.fase].cierre * 0.5 : t.estado === "cierre" ? t.restante * 0.5 : 0;
    return queda - necesita - margen;
  }

  /** Si hay que rehacer el plan, por qué. Los buenos buscan antes una alternativa cuando algo les tuerce el plan. */
  private motivoReplan(ctx: ContextoBot, quitados: number): string | null {
    const t = ctx.tormenta, s = this.s, hace = ctx.tiempo - this.tPlan;
    if (this.fasePlan !== t.fase) return "zona nueva";
    const primero = this.plan[0];
    // hay que rotar ya y el plan no va hacia la zona
    if (this.debeRotar(ctx) && !(primero?.tipo === "ir" && primero.motivo === "zona") && !this.deCamino(ctx, primero)) return "hay que rotar";
    // al volver de una pelea o de curarse, los que piensan rápido rehacen (el botín del caído, la zona, otra ruta)
    if (this.trasPelea) { this.trasPelea = false; if (s.decisiones >= 30 || !this.plan.length) return "tras la pelea"; }
    if (this.replanYa) { this.replanYa = false; return "spot"; }
    // se le ha acabado el plan: rehace enseguida (sin quedarse parado mirando alrededor)
    if (!this.plan.length) return ctx.tiempo < this.tQuieto && !t.fuera(this.c.p.pos.x, this.c.p.pos.z) ? null : hace > 1.2 || this.tFinPaso > this.tPlan ? "plan terminado" : null;
    // ha visto botín nuevo (un cofre, algo que le sirve): lo mete en su ruta
    if (this.novedad && hace > 1) { this.novedad = false; return "botín nuevo"; }
    // un paso ha dejado de valer: los buenos rehacen enseguida; los malos siguen con lo que les queda
    if (quitados && s.decisiones >= 45 && hace > 1) return "paso perdido";
    // algo que ve y le cambia la partida (un arma que le falta muy cerca): lo ve antes quien mejor decide
    if (hace > 1.5) {
      const p = this.c.p.pos, sinArma = this.c.armaUsable("fusil") < 0 && this.c.armaUsable("escopeta") < 0;
      for (const o of this.botinVisto.values()) {
        if (o.quitado || Math.abs(o.x - p.x) > 18 || Math.abs(o.z - p.z) > 18 || this.plan.some((q) => q.tipo === "objeto" && q.o === o)) continue;
        const v = valorObjeto(this.c, o.obj);
        if ((sinArma && v >= 9) || v >= 11) return "oportunidad";
      }
    }
    return null;
  }

  /** El paso va de camino a la zona (cerca y sin alejarse de ella). */
  private deCamino(ctx: ContextoBot, q: Tarea | undefined): boolean {
    if (!q || (q.tipo !== "cofre" && q.tipo !== "objeto")) return false;
    const t = ctx.tormenta, zona = t.estado === "final" ? t.actual : t.siguiente, p = this.c.p.pos;
    const x = q.tipo === "cofre" ? q.c.x : q.o.x, z = q.tipo === "cofre" ? q.c.z : q.o.z;
    return Math.hypot(x - p.x, z - p.z) < 10 && Math.hypot(x - zona.x, z - zona.z) < Math.hypot(p.x - zona.x, p.z - zona.z) + 2;
  }

  /**
   * El plan: una ruta de botín (voraz: lo que más le sirve por metro desde donde vaya a estar, contando con lo que ya
   * habrá cogido), farmear si va corto y le da tiempo, y su posición en la zona. Los mejores miran más opciones y
   * planean más pasos; los peores se fijan en menos cosas.
   */
  private planificar(ctx: ContextoBot): Tarea[] {
    const yo = this.c, p = yo.p.pos, t = ctx.tormenta;
    const zona = t.estado === "final" ? t.actual : t.siguiente;
    const plan: Tarea[] = [];
    const libre = this.tiempoLibre(ctx);
    const rotarYa = libre <= 0;
    // un spot con demasiada gente (o sin ruta que merezca la pena): a otro
    const otro = this.irseDelSpot(ctx);
    if (otro) return [otro];
    // lo que tendrá según vaya cogiendo
    let fusil = yo.armaUsable("fusil") >= 0, escopeta = yo.armaUsable("escopeta") >= 0;
    let huecos = yo.inv.casillas.filter((o) => !o).length;
    let mats = yo.materiales;
    const usados = new Set<number>();
    const lleno = this.completo();
    const evita = this.evitaPelea(ctx);
    // sin arma y con un rival cerca: lo primero, un arma (la más a mano)
    const urgeArma = !(fusil || escopeta) && [...this.mem.values()].some((m) => ctx.tiempo - m.t < 6 && Math.hypot(m.x - p.x, m.z - p.z) < 50);
    // el botín lo eligen todos igual de bien (lo que cambia con el nivel es cómo reaccionan cuando algo se tuerce)
    const maxPasos = rotarYa || urgeArma ? 1 : 6;
    const radio = (t.estado === "previa" || t.fase === 0 ? 70 : t.fase < 3 ? 50 : 28) + this.kSpot * 0.2;
    let q = { x: p.x, y: p.y, z: p.z }, reloj = 0;
    for (let k = 0; k < maxPasos; k++) {
      const armado = fusil || escopeta;
      const vCofre = lleno ? 0 : !armado ? 16 : !(fusil && escopeta) ? 9 : huecos > 0 ? 4 : mats < this.objetivoMats ? 2.5 : 0;
      let mejor: Tarea | null = null, nMejor = 0, dMejor = 0, xm = 0, ym = 0, zm = 0;
      const valorar = (v: number, x: number, y: number, z: number, id: number) => {
        if (v <= 0.5 || usados.has(id)) return 0;
        // ya servido: solo mejoras claras y cerca
        if (lleno && v < 4) return 0;
        const d = Math.hypot(x - q.x, z - q.z) + Math.abs(y - q.y) * 3;
        if (lleno && d > 25) return 0;
        if (urgeArma) return 1 / (d + 2);
        if (d > radio * Math.min(1.6, 0.5 + v / 8)) return 0;
        // tiempo: llegar y volver hacia la zona no puede pasarse de lo que le queda
        if (reloj + d / 5.4 > libre + (rotarYa ? 6 : 0)) return 0;
        // si hay que rotar, solo lo que no le aparta de la zona
        const dz = Math.hypot(x - zona.x, z - zona.z), dq = Math.hypot(q.x - zona.x, q.z - zona.z);
        if (rotarYa && (dz > dq + 2 || d > 12)) return 0;
        const fuera = t.estado !== "previa" && dz > zona.r ? 0.6 : 1;
        return (v * fuera) / (d + 8);
      };
      if (vCofre > 0) for (const c of ctx.botin.cofres) {
        if (c.abierto || !this.cofresConocidos.has(c.id) || this.ignorados.has(c.id) || this.disputado(ctx, c.x, c.z, evita)) continue;
        const n = valorar(vCofre, c.x, c.y, c.z, c.id);
        if (n > nMejor) { nMejor = n; mejor = { tipo: "cofre", c, desde: ctx.tiempo }; xm = c.x; ym = c.y; zm = c.z; }
      }
      for (const o of this.botinVisto.values()) {
        if (o.quitado || this.ignorados.has(o.id) || this.disputado(ctx, o.x, o.z, evita)) continue;
        const ob = o.obj;
        if (urgeArma && ob.tipo !== "arma") continue;
        // valor contando con lo que ya habrá cogido (y con las de su clase que sabe que hay cerca)
        let v = valorObjeto(yo, ob, this.extraConocido(o));
        if (ob.tipo === "arma" && ((ob.arma === "fusil" && fusil && yo.armaUsable("fusil") < 0) || (ob.arma === "escopeta" && escopeta && yo.armaUsable("escopeta") < 0))) v = 0;
        // con las casillas que ya habrá llenado, una curación de otra clase vale menos (habrá que cambiar algo)
        if (ob.tipo === "cura" && huecos <= 0 && yo.inv.cabe(ob) && !yo.inv.casillas.some((c) => c?.tipo === "cura" && c.cura === ob.cura)) v *= 0.5;
        const n = valorar(v, o.x, o.y, o.z, o.id);
        if (n > nMejor) { nMejor = n; mejor = { tipo: "objeto", o, desde: ctx.tiempo }; xm = o.x; ym = o.y; zm = o.z; }
      }
      if (!mejor) break;
      dMejor = Math.hypot(xm - q.x, zm - q.z);
      plan.push(mejor);
      usados.add(mejor.tipo === "cofre" ? mejor.c.id : mejor.tipo === "objeto" ? mejor.o.id : -1);
      reloj += dMejor / 5.4 + 0.6;
      q = { x: xm, y: ym, z: zm };
      // lo que tendrá después
      if (mejor.tipo === "cofre") { if (!fusil) fusil = true; else if (!escopeta) escopeta = true; huecos--; mats += 30; }
      else if (mejor.tipo === "objeto") {
        const ob = mejor.o.obj;
        if (ob.tipo === "arma") { if (ob.arma === "fusil") fusil = true; else escopeta = true; }
        if (ob.tipo === "arma" || ob.tipo === "cura") huecos--;
        if (ob.tipo === "material") mats += ob.cantidad;
      }
    }
    // sabe que le falta y no conoce más botín: a mirar las partes del spot que no ha visto (el que se lo sabe ya sabe
    // dónde está todo y casi no lo necesita)
    const pasosBotin = plan.length;
    if (!rotarYa && !urgeArma && !lleno && pasosBotin < 2 && (t.estado === "previa" || t.fase <= 1) && reloj + 15 < libre) {
      const e = this.puntoExplorar(ctx, q);
      if (e) { plan.push(e); reloj += Math.hypot(e.x - q.x, e.z - q.z) / 5.4; }
    }
    // materiales hasta lo que se pide (lo más rentable si conoce el spot), si le da tiempo
    if (!rotarYa && !urgeArma && mats < this.objetivoMats && (t.estado === "previa" || t.fase < 4)) {
      const usadosF = new Set<number>();
      for (let n = 0; n < 6 && mats < this.objetivoMats && reloj + 8 < libre; n++) {
        const f = this.mejorFarmeo(ctx, q, 30, usadosF);
        if (!f) break;
        usadosF.add(f.k);
        const c = ctx.col.cols[f.k];
        plan.push({ tipo: "farmear", k: f.k, x: c.cx, y: c.y0, z: c.cz, desde: ctx.tiempo });
        mats += f.rinde; reloj += f.d / 5.4 + f.rinde / 12;
        q = { x: c.cx, y: c.y0, z: c.cz };
      }
    }
    // su sitio en la zona (si ya hay zona y no está ya en el que eligió)
    const suPunto = yo.puntoRotacion;
    const yaEsta = suPunto?.fase === t.fase && !plan.length && Math.hypot(suPunto.x - p.x, suPunto.z - p.z) < 8 && !t.fuera(p.x, p.z);
    if (t.estado !== "previa" && !yaEsta) {
      const dest = this.elegirPosicion(ctx, q, rotarYa || this.tiempoLibre(ctx, q) < reloj + 10);
      if (dest) plan.push(dest);
    }
    return plan;
  }

  /**
   * Su sitio en la zona: en su lado (por donde llega), no en el mismo punto que todos y lejos de los rivales que conoce;
   * cuanto más importa la posición y mejor rota, más puntos mira y se queda con el más alto y céntrico. En dúo, al lado
   * del punto del compañero. motivo zona = rotación (con prisa); pasear = colocarse.
   */
  private elegirPosicion(ctx: ContextoBot, desde: { x: number; z: number }, rotar: boolean): Tarea | null {
    const t = ctx.tormenta, yo = this.c, comp = yo.companero;
    const zona = t.estado === "final" ? t.actual : t.siguiente;
    const motivo = rotar ? "zona" as const : "pasear" as const;
    const suyo = comp?.enJuego && comp.puntoRotacion?.fase === t.fase ? comp.puntoRotacion : null;
    if (suyo) {
      const x = suyo.x + this.az.rango(-4, 4), z = suyo.z + this.az.rango(-4, 4);
      return { tipo: "ir", x, y: ctx.col.superficie(x, z, 300), z, motivo, desde: ctx.tiempo };
    }
    const imp = ctx.torneo.importancia;
    const zr = zona.r * 0.7, n = 2 + Math.round(imp * 4 + this.s.rotacion / 30);
    const lado = Math.atan2(desde.z - zona.z, desde.x - zona.x);
    const conocidos = [...this.mem.values()].filter((m) => ctx.tiempo - m.t < 5);
    let mejor: { x: number; y: number; z: number } | null = null, nota = -Infinity;
    for (let i = 0; i < n; i++) {
      const a = lado + this.az.rango(-1, 1), rr = zr * this.az.rango(0.3, 1);
      const x = zona.x + Math.cos(a) * rr, z = zona.z + Math.sin(a) * rr, y = ctx.col.superficie(x, z, 300);
      if (y < ctx.col.terreno.nivelAgua(x, z)) continue;
      const cerca = conocidos.reduce((m, q) => Math.min(m, Math.hypot(q.x - x, q.z - z)), 60);
      const v = Math.min(y, 30) * (0.2 + imp * 0.6) + cerca * (0.1 + imp * 0.2) - rr * 0.05 + this.az.rango(0, 4);
      if (v > nota) { nota = v; mejor = { x, y, z }; }
    }
    if (!mejor) return null;
    yo.puntoRotacion = { x: mejor.x, z: mejor.z, fase: t.fase };
    return { tipo: "ir", ...mejor, motivo, desde: ctx.tiempo };
  }

  /** Suelta la tarea en curso (hecha o imposible) y, si era el paso del plan en curso, pasa al siguiente. */
  private soltarTarea() {
    const t = this.tarea;
    this.tarea = null;
    this.tFinPaso = this.ahora;
    if (t && this.plan[0] === t) this.plan.shift();
    if (t?.tipo === "ir" && (t.motivo === "explorar" || t.motivo === "spot")) this.replanYa = true;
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
    // ha oído a alguien cerca que no ve: se para y se gira a mirar con el arma en la mano
    // recargar lo gastado mientras va a lo suyo (sin rivales a la vista)
    const ar = this.c.inv.actual;
    if (ar?.tipo === "arma" && ar.balas < ARMAS[ar.arma].cargador[ar.rareza] * 0.6 && this.vistos.size === 0 && this.c.inv.municion[ARMAS[ar.arma].municion] > 0) a.recargar = true;
    const mr = this.mirar;
    if (mr && ctx.tiempo >= mr.desde && ctx.tiempo < mr.hasta) {
      this.girarHacia(yawHacia(mr.x - p.pos.x, mr.z - p.pos.z), 0, 10, dt);
      const e = this.c.armaUsable("escopeta"), f = this.c.armaUsable("fusil");
      a.casilla = Math.hypot(mr.x - p.pos.x, mr.z - p.pos.z) < 12 && e >= 0 ? e : f >= 0 ? f : e >= 0 ? e : null;
      this.estado = "mirando un ruido";
      return;
    }
    // recién acabado un paso (abrir, coger): sigue a lo suyo mientras piensa el siguiente, sin girarse
    if (!t && ctx.tiempo - this.tFinPaso < 0.6) { a.mando.adelante = 0; return; }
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
      : ({ zona: "rotando", ruido: "investigando", pasear: "posicionándose", companero: "con el compañero", reboot: "a la furgoneta", tarjeta: "a por la tarjeta", explorar: "buscando botín", spot: "cambiando de spot" } as const)[t.motivo];
    if (ctx.tiempo - t.desde > (t.tipo === "ir" && (t.motivo === "reboot" || t.motivo === "tarjeta") ? 90 : 28)) {   // no hay manera de llegar: a otra cosa
      if (t.tipo === "cofre") this.ignorados.add(t.c.id);
      else if (t.tipo === "objeto") this.ignorados.add(t.o.id);
      else if (t.tipo === "farmear") this.ignorados.add(-t.k - 1);
      this.soltarTarea(); return;
    }
    if (t.tipo === "cofre") {
      if (t.c.abierto) { this.soltarTarea(); return; }
      if (Math.hypot(t.c.x - p.pos.x, t.c.z - p.pos.z) < BOTIN.radioCofre - 0.4 && Math.abs(t.c.y - p.pos.y) < 1.6) { a.abrir = t.c; this.soltarTarea(); this.tPensar = 0.3 - this.kSpot / 600; return; }
      this.irA(ctx, a, t.c.x, t.c.y, t.c.z, dt, Math.hypot(t.c.x - p.pos.x, t.c.z - p.pos.z) > 2.5);
      if (!this.alcanzable || this.seResiste(ctx, t.c.x, t.c.z)) { this.ignorados.add(t.c.id); this.soltarTarea(); this.tPensar = 0; }
    } else if (t.tipo === "objeto") {
      if (t.o.quitado) { this.soltarTarea(); return; }
      if (Math.hypot(t.o.x - p.pos.x, t.o.z - p.pos.z) < 1.7 && Math.abs(t.o.y - p.pos.y) < 1.9) {
        // arma o curación: qué suelta a cambio, contando con las de su clase que sabe que hay cerca
        const ob = t.o.obj;
        if (ob.tipo === "arma" || ob.tipo === "cura") {
          const ch = cambioInventario(this.c, ob, this.extraConocido(t.o));
          if (!ch) { this.ignorados.add(t.o.id); this.soltarTarea(); this.tPensar = 0; return; }
          a.soltar = ch.suelta;
          const dej = ch.suelta >= 0 ? this.c.inv.casillas[ch.suelta] : null;
          if (dej) this.dejado = { clave: claveObjeto(dej), x: t.o.x, z: t.o.z, hasta: ctx.tiempo + 60 };
        }
        a.recoger = t.o; this.soltarTarea(); this.tPensar = 0.15 - this.kSpot / 1000; return;
      }
      this.irA(ctx, a, t.o.x, t.o.y, t.o.z, dt, Math.hypot(t.o.x - p.pos.x, t.o.z - p.pos.z) > 2.5);
      if (!this.alcanzable || this.seResiste(ctx, t.o.x, t.o.z)) { this.ignorados.add(t.o.id); this.soltarTarea(); this.tPensar = 0; }
    } else if (t.tipo === "farmear") {
      const c = ctx.col.cols[t.k];
      if (c.y1 < -1e5) { this.soltarTarea(); this.tPensar = 0; return; }
      const dh = Math.hypot(c.cx - p.pos.x, c.cz - p.pos.z) - Math.max(c.hx, 0.4);
      if (dh < 1.6) {
        const o = this.ojo();
        a.casilla = -1;
        this.girarHacia(yawHacia(c.cx - o.x, c.cz - o.z), Math.atan2(Math.min(c.y1, p.pos.y + 1.2) - o.y, dh + 0.5), 8, dt);
        a.disparar = true;
      } else this.irA(ctx, a, c.cx, c.y0, c.cz, dt, true);
    } else if ((t.motivo === "reboot" || t.motivo === "tarjeta") && this.sinProgreso(ctx, Math.hypot(t.x - p.pos.x, t.y - p.pos.y, t.z - p.pos.z))) {
      this.sinReboot = ctx.tiempo; this.soltarTarea(); this.tPensar = 0;   // no hay manera de llegar: lo intentará más tarde
    } else if (t.motivo === "reboot") {
      if (!this.c.tarjeta) { this.soltarTarea(); this.tPensar = 0; return; }
      const f = ctx.reboot.cercana(p.pos.x, p.pos.z);
      if (f && Reboot.distancia(f, p.pos.x, p.pos.z) < REBOOT.radio * 0.7) {
        a.usarVan = true;
        this.girarHacia(this.yaw + 1.2, 0, 2, dt);   // vigilando mientras tanto
        this.estado = "reapareciendo al compañero";
      } else this.irA(ctx, a, t.x, t.y, t.z, dt, true);
    } else if (t.motivo === "tarjeta") {
      if (this.c.tarjeta || !ctx.reboot.tarjetas.some((k) => k.de === this.c.companero)) { this.soltarTarea(); this.tPensar = 0; return; }
      this.irA(ctx, a, t.x, t.y, t.z, dt, true);
    } else if (t.motivo === "companero") {
      const comp = this.c.companero;
      if (!comp?.enJuego || Math.hypot(comp.p.pos.x - p.pos.x, comp.p.pos.z - p.pos.z) < 10) { this.soltarTarea(); this.tPensar = 0; return; }
      this.irA(ctx, a, comp.p.pos.x, comp.p.pos.y, comp.p.pos.z, dt, true);
    } else {
      if (Math.hypot(t.x - p.pos.x, t.z - p.pos.z) < 3.5) {
        if (t.motivo === "pasear" || t.motivo === "zona")
          this.tQuieto = ctx.tiempo + this.az.rango(4, 10) * (0.5 + ctx.torneo.importancia * 1.5) * (this.per.riesgo > 0.5 ? 0.5 : 1)
            * (orden(this.c, "prioridad") === "posicion" ? 1.5 : 1);
        this.soltarTarea(); this.tPensar = 0; return;
      }
      this.irA(ctx, a, t.x, t.y, t.z, dt, t.motivo !== "ruido");
    }
  }

  /** Lleva un rato al lado del botín sin poder cogerlo (está en otro piso, detrás de algo): lo da por imposible. */
  private seResiste(ctx: ContextoBot, x: number, z: number): boolean {
    const p = this.c.p.pos;
    if (Math.hypot(x - p.x, z - p.z) > 4) { this.tCerca = -1; return false; }
    if (this.tCerca < 0) this.tCerca = ctx.tiempo;
    return ctx.tiempo - this.tCerca > 5;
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
    const amenaza = [...this.amenazas.values()].filter((m) => ctx.tiempo - m.t < 20 && Math.hypot(m.x - p.pos.x, m.z - p.pos.z) < 80)
      .sort((a, b) => b.t - a.t)[0] ?? (ctx.tiempo - this.tFinPelea < 8 ? { x: p.pos.x + 1, z: p.pos.z, t: 0 } : undefined);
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
    // sin verle: dónde estará ahora (con lo que se movía cuando se le vio; los que mejor deciden lo calculan mejor)
    const perdidoT = ctx.tiempo - rec.t;
    const pred = !visible && rec.visto && rec.vx !== undefined ? Math.min(perdidoT, 1.2) * (0.3 + s.decisiones / 140) : 0;
    const tx = visible ? o.p.pos.x : rec.x + (rec.vx ?? 0) * pred, ty = visible ? o.p.pos.y : rec.y, tz = visible ? o.p.pos.z : rec.z + (rec.vz ?? 0) * pred;
    const ojo = this.ojo();
    const d = Math.hypot(tx - ojo.x, ty + 1.2 - ojo.y, tz - ojo.z);
    // arma según la distancia: escopeta cerca y fusil lejos; con la escopeta vacía (o recién disparada, si es bueno)
    // se saca el fusil en vez de esperar; con el fusil vacío y el rival cerca, la escopeta
    const esc = yo.armaUsable("escopeta"), fus = yo.armaUsable("fusil");
    const balas = (i: number) => { const x = i >= 0 ? yo.inv.casillas[i] : null; return x?.tipo === "arma" ? x.balas : 0; };
    // rival más alto sobre una construcción suya: los que saben le tiran la pieza de debajo con el fusil (pierde la altura)
    const bajo = fus >= 0 && s.build >= 40 && s.decisiones >= 45 && ty - p.pos.y > 1.8 && d < 45 ? this.piezaBajo(ctx, o, ojo) : null;
    let casilla = bajo ? fus : d < COMBATE.distEscopeta && esc >= 0 ? esc : fus >= 0 ? fus : esc;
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
      this.cabeza = this.az.prob(lerpElite(COMBATE.cabeza, s.aim));
    }
    const vuelo = datos ? d / datos.velocidad : 0;
    // adelanta el movimiento (los buenos lo calculan mejor)
    const lead = visible && !bajo ? 0.6 + s.aim / 250 : 0;
    const ax = bajo ? bajo.x : tx + o.p.vel.x * vuelo * lead, az = bajo ? bajo.z : tz + o.p.vel.z * vuelo * lead;
    const ay = bajo ? bajo.y : ty + (o.p.agachado ? 0.8 : this.cabeza ? 1.62 : 1.2) + (visible && !o.p.enSuelo ? o.p.vel.y * vuelo * lead : 0);
    const dxa = ax - ojo.x, dza = az - ojo.z, dya = ay - ojo.y;
    const yawObj = yawHacia(dxa, dza), pitchObj = Math.atan2(dya, Math.hypot(dxa, dza));
    this.girarHacia(yawObj + this.errYaw, pitchObj + this.errPitch, lerpStat(COMBATE.giro, s.aim), dt);

    // piece control: ¿hay una pieza del rival entre los dos? se dispara a ella y, cuando cae, se ocupa el hueco
    const romper = this.controlPiezas(ctx, a, ojo, tx, ty, tz, d, visible) || !!bajo;
    this.estado = bajo ? "tirando la rampa de " + o.nombre : visible ? "peleando con " + o.nombre : this.estado;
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
    const enc = this.encajado(ctx);
    const quieto = this.peek !== null || (!visible && enc);
    const m = a.mando;
    // sin verle: decide una vez qué hace (empujar, curarse si le da tiempo, aguantar el ángulo o ir a buscarle) y lo
    // mantiene hasta que pasa algo (le vuelve a ver, le dan, le oye curarse o recargar) o se acaba el tiempo que se da
    let tc: "empujar" | "curar" | "aguantar" | "buscar" = "aguantar";
    if (visible) this.tactica = null;
    else if (!romper && !this.peek && !this.urgente) {
      tc = this.tacticaSinVer(ctx, rec, enc);
      if (tc === "curar") { if (this.curaEnPausa(a, enc)) return; this.tactica = null; tc = "aguantar"; }
    }

    // moverse: si la zona aprieta, hacia ella (disparando por el camino); si no, a la distancia de su arma,
    // de lado y saltando algo; a tiros sueltos, agachado
    if (this.urgente && !quieto) {
      this.moverMirando(ctx, a, dt, this.urgente.x, this.urgente.y, this.urgente.z, !a.disparar);
      if (a.casilla === -1 && casilla >= 0 && !a.disparar) a.casilla = casilla;
      this.estado = "rotando y peleando con " + o.nombre;
    } else if (quieto) {
      m.adelante = 0; m.derecha = 0;
    } else if (visible || (!romper && !this.tactica && perdidoT < 0.6)) {
      // (si acaba de perderle de vista un instante, sigue igual: no se para por un parpadeo)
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
      // con la altura ganada, no se baja: dispara desde arriba
      if (p.pos.y - ty > 2.5 && d < 30) { m.adelante = 0; m.derecha = 0; m.saltar = false; }
    } else if (!romper) {
      // perdido de vista: si le conviene empujar (rival tocado u ocupado, es agresivo, va por debajo en el surge o se
      // sobreextiende), va a por él apuntando a donde estaba; si no, aguanta el ángulo (agachado, apuntando a donde
      // asomará, recargando) y solo pasado un rato se acerca con cuidado
      const dh = Math.hypot(tx - p.pos.x, tz - p.pos.z);
      if (dh < 2.5) { this.mem.delete(o); this.objetivo = null; this.modo = "mover"; this.tactica = null; this.tPensar = 0; return; }
      if (tc === "empujar" || tc === "buscar") {
        this.moverMirando(ctx, a, dt, tx, ty, tz, tc === "empujar" && dh > 8);
        if (a.casilla === -1 && casilla >= 0 && !a.disparar) a.casilla = casilla;
        this.estado = (tc === "empujar" ? "empujando a " : "buscando a ") + o.nombre;
      } else {
        m.adelante = 0; m.derecha = 0;
        m.agachar = true;
        this.estado = "aguantando el ángulo a " + o.nombre;
      }
    }

    // tomando altura: rampas hacia él (y un muro delante de cada pocas para cubrirse al subir) hasta quedar por encima
    if (this.tSubida > 0) {
      this.tSubida -= dt;
      if (p.pos.y - ty > 3.2 || yo.materiales < 2 * COSTE || this.urgente) this.tSubida = 0;
      else {
        m.adelante = 1; m.derecha = 0; m.sprint = false; m.agachar = false;
        if (this.tConstruir <= 0 && !this.cola.length && !a.hueco) {
          const muro = s.build >= 60 && this.piezaDefensa++ % 3 === 2;
          a.construir = muro ? "muro" : "rampa"; a.yawObra = yawHacia(tx - p.pos.x, tz - p.pos.z); a.pitchObra = muro ? 0.8 : 0;
          a.disparar = false;
          this.tConstruir = lerpStat(OBRA_BOT.intervalo, s.build) * 1.6;
        }
        this.estado = "tomando altura contra " + o.nombre;
        return;
      }
    }
    // construir: caja si le dan (los buenos), muro o rampa si no; rampas con muro delante si el rival está más alto;
    // en campo abierto contra un fusil, un muro para cubrirse mientras se pica
    // al recibir daño (una vez por tanda de daño), pasado su tiempo de reacción: los que construyen bien se meten en una
    // caja (y desde ahí, ediciones para disparar), salvo que estén rematando a un rival tocado; los demás, muro o rampa
    // para cortar la línea de tiro
    if (yo.tDano > ctx.tiempo - 0.5 && yo.atacante && yo.tDano > this.tDanoAtendido + 1 && this.tReacObra < 0 && !enc) {
      this.tDanoAtendido = yo.tDano;
      if (s.build >= 25) this.tReacObra = ctx.tiempo + lerpStat(COMBATE.reaccionObra, s.build) * this.az.rango(0.85, 1.2);
    }
    if (this.tReacObra >= 0 && (ctx.tiempo > this.tReacObra + 1.5 || enc)) this.tReacObra = -1;
    if (this.tConstruir <= 0 && !this.cola.length && !this.peek && yo.materiales >= COSTE && !a.hueco) {
      const at = yo.atacante;
      const reacciona = this.tReacObra >= 0 && ctx.tiempo >= this.tReacObra && !!at && at.enJuego;
      if (reacciona) this.tReacObra = -1;
      if (reacciona && s.build >= 55 && yo.materiales >= 5 * COSTE && !this.urgente && !(at === o && this.debil(o) > 0.55 && p.vida + p.escudo >= 100)) {
        this.cola = caja(p.pos.x, p.pos.y, p.pos.z, at!.p.pos.x - p.pos.x, at!.p.pos.z - p.pos.z);
        this.estado = "caja contra " + at!.nombre;
      } else if (reacciona) {
        a.construir = this.urgente || this.piezaDefensa++ % 2 === 0 ? "muro" : "rampa";
        a.yawObra = yawHacia(at!.p.pos.x - p.pos.x, at!.p.pos.z - p.pos.z);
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
      } else if (s.build >= 50 && !enc && !this.urgente && Math.abs(ty - p.pos.y) < 2.6 && d > 4 && d < 30 && yo.materiales >= 6 * COSTE
        && (this.encajadoOtro(ctx, o) || (!visible && ctx.tiempo - rec.t > 0.8)) && this.az.prob(dt * (0.15 + s.build / 150))) {
        // el rival se ha encajado o escondido cerca: los que construyen bien toman altura para dispararle desde arriba
        this.tSubida = this.az.rango(1.6, 2.8);
      }
    }
  }

  /**
   * Sin ver a su rival: qué hace y hasta cuándo. Empuja si es el momento (rival tocado u ocupado, es agresivo, va por
   * debajo en el surge o se sobreextiende); si no, se cura si le da tiempo; si no, aguanta el ángulo (agachado,
   * apuntando a donde asomará) y, pasado un rato, va a buscarle con cuidado. Lo cambia si le vuelven a dar o si le oye
   * curarse o recargar.
   */
  private tacticaSinVer(ctx: ContextoBot, rec: Recuerdo, enc: boolean): "empujar" | "curar" | "aguantar" | "buscar" {
    const o = this.objetivo!, yo = this.c, s = this.s;
    let tc = this.tactica;
    if (tc && (tc.o !== o || ctx.tiempo > tc.hasta || (yo.tDano > tc.desde && tc.dec !== "empujar") || (tc.dec !== "empujar" && this.ocupado(o)))) tc = null;
    if (tc) return tc.dec;
    const perdido = ctx.tiempo - rec.t;
    const empujar = this.debil(o) > 0.45 || this.ocupado(o) || this.per.riesgo > 0.7 || this.margen < 0 || this.sobreext;
    // recién perdido de vista: un momento a ver si vuelve a asomar
    if (!empujar && perdido < 0.6) return "aguantar";
    const aguanta = 2.5 + s.decisiones / 50;
    const ci = empujar ? -1 : this.curaEnPausaPosible(ctx, rec, enc);
    const cu = ci >= 0 ? yo.inv.casillas[ci] : null;
    const [dec, dur]: ["empujar" | "curar" | "aguantar" | "buscar", number] = empujar ? ["empujar", 4]
      : cu?.tipo === "cura" ? ["curar", CURAS[cu.cura].tiempo + 0.6]
      : perdido < aguanta ? ["aguantar", aguanta - perdido] : ["buscar", 6];
    this.tactica = { o, dec, hasta: ctx.tiempo + dur, desde: ctx.tiempo };
    return dec;
  }

  /**
   * ¿Le da tiempo a curarse sin ver a su rival? (no le tiene encima y la curación es rápida, o está metido en su caja):
   * casilla de la curación o −1.
   */
  private curaEnPausaPosible(ctx: ContextoBot, rec: Recuerdo, enc: boolean): number {
    const yo = this.c, p = yo.p;
    if (Math.hypot(rec.x - p.pos.x, rec.z - p.pos.z) < 7 && !enc) return -1;
    if (this.per.riesgo > 0.7 && p.vida + p.escudo > 120) return -1;
    const ci = this.curaUtil();
    if (ci < 0) return -1;
    const cu = yo.inv.casillas[ci], tc = cu?.tipo === "cura" ? CURAS[cu.cura].tiempo : 99;
    return tc <= 2.2 || (enc && tc <= 5.5) || (enc && ctx.tiempo - rec.t > 3) ? ci : -1;
  }

  /** Se cura en plena pelea (sin moverse, agachado): false si ya no tiene nada que le sirva. */
  private curaEnPausa(a: AccionBot, enc: boolean): boolean {
    const yo = this.c, o = this.objetivo!;
    const ci = this.curaUtil();
    const rec = this.mem.get(o);
    if (ci < 0 || !rec || (Math.hypot(rec.x - yo.p.pos.x, rec.z - yo.p.pos.z) < 5 && !enc)) return false;
    a.casilla = ci;
    a.disparar = yo.inv.curando > 0 ? true : !this.pulsoPrevio;
    this.pulsoPrevio = a.disparar;
    a.recargar = false;
    a.mando.adelante = 0; a.mando.derecha = 0; a.mando.agachar = true;
    this.estado = "curándose en la pelea con " + o.nombre;
    return true;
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
      if (!ctx.obra.ocupado(mr.h) && Math.hypot(cx - yo.p.pos.x, cz - yo.p.pos.z) < 7 && yo.materiales >= COSTE && (s.build >= 70 || this.az.prob(0.3 + s.build / 150))) {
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
    const mal = this.az.prob(ERRORES.edicion * lerpStat([0.9, 0.03], s.edit));
    const lenta = mal && this.az.prob(0.5);
    this.peek = { id: pz.id, fase: "editando", t: lerpStat(OBRA_BOT.tiempoEdicion, s.edit) * (lenta ? 2.2 : 1), desde: ctx.tiempo, mal: mal && !lenta };
  }

  // ------------------------------------------------------------------ retirarse

  private retirarse(ctx: ContextoBot, a: AccionBot, dt: number) {
    const p = this.c.p, o = this.objetivo!;
    this.huir -= dt;
    if (this.huir <= 0 || !o.enJuego || this.encajado(ctx)) { this.huir = 0; this.modo = "mover"; this.sigilo = false; this.tPensar = 0; return; }
    if (this.cola.length) {   // haciéndose la caja: quieto, mirando al rival
      this.girarHacia(yawHacia(o.p.pos.x - p.pos.x, o.p.pos.z - p.pos.z), 0, 8, dt);
      return;
    }
    // sin caja: correr en dirección contraria (hacia la zona si puede), poniendo muros entre los dos si tiene materiales
    if (!this.sigilo && this.c.materiales >= COSTE && this.tConstruir <= 0 && this.vistos.has(o)) {
      a.construir = "muro"; a.yawObra = yawHacia(o.p.pos.x - p.pos.x, o.p.pos.z - p.pos.z);
      this.tConstruir = lerpStat(COMBATE.construirCada, this.s.build) + 0.4;
    }
    const t = ctx.tormenta, z = t.estado === "final" ? t.actual : t.siguiente;
    let dx = p.pos.x - o.p.pos.x, dz = p.pos.z - o.p.pos.z;
    const l = Math.hypot(dx, dz) || 1, lz = Math.hypot(z.x - p.pos.x, z.z - p.pos.z) || 1;
    dx = dx / l + (z.x - p.pos.x) / lz * 0.5; dz = dz / l + (z.z - p.pos.z) / lz * 0.5;
    this.irA(ctx, a, p.pos.x + dx * 20, p.pos.y, p.pos.z + dz * 20, dt, !this.sigilo);
  }
}
