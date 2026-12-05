// Núcleo de una partida sin gráficos (Hito 6): mundo, botín, construcciones, balas, tormenta, surge, reboot,
// los 20 competidores y sus cerebros. Lo usa la partida con gráficos (que le pone delante al humano, la cámara y
// el HUD) y la simulación rápida de torneos (en un Worker, sin nada más). No importa three ni toca el DOM.

import { Navegador } from "../ai/camino";
import { DT } from "../data/fisica";
import { Mundo } from "../world/mundo";
import { Personaje } from "./personaje";
import { Tormenta } from "./tormenta";
import { Transporte } from "./transporte";
import { Inventario, Disparo } from "./inventario";
import { Botin, ObjetoSuelo } from "./botin";
import { Proyectiles, Impacto } from "./proyectiles";
import { Destruccion } from "./destruccion";
import { Construccion, Hueco } from "./construccion";
import { TipoPieza, COSTE } from "../data/construccion";
import { Azar } from "../core/mates";
import { PICO, IdMaterial, ARMAS } from "../data/objetos";
import { Competidor, Ruido } from "./competidor";
import { CerebroBot, ContextoBot, utilParaBot, cambioInventario, nivelDe } from "../ai/bot";
import { TORNEOS, IdTorneo, puntosPuesto, PUNTOS } from "../data/torneo";
import { PERCEPCION, REBOOT, DatosBot } from "../data/bots";
import { Surge, SURGE_DANO } from "./surge";
import { Reboot, Furgoneta } from "./reboot";
import { conocimientoDe, compenetracionDe } from "../game/progreso";
import { Ordenes, ClaveOrden, decidirObediencia } from "./ordenes";
import type { ResultadoPartida } from "./clasificacion";

/** Dirección de la mirada a partir de yaw y pitch (convenio del juego). */
export const dirDe = (yaw: number, pitch: number) => ({ x: -Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: -Math.cos(yaw) * Math.cos(pitch) });

export type SonidoSim = "cofre" | "recargar" | "curar" | "escopeta" | "fusil" | "rotura" | "pico" | "vacio";

/** Lo que pasa en la simulación y le puede interesar a quien la dibuja (todo opcional). */
export interface EventosSim {
  sonido?(s: SonidoSim, x: number, y: number, z: number): void;
  eliminacion?(v: Competidor, por: Competidor | null, texto: string): void;
  dano?(v: Competidor, atk: Competidor, dano: number, hecho: number, cabeza: boolean, escudo: boolean, x: number, y: number, z: number): void;
  danoAmbiente?(c: Competidor, n: number): void;
  material?(c: Competidor, n: number, mat: IdMaterial, x: number, y: number, z: number): void;
  golpePico?(c: Competidor): void;
  reaparece?(c: Competidor): void;
  fin?(): void;
}

export interface OpcionesSim {
  /** Quién es el competidor 0: null = el humano lo maneja; si no, un bot (el jugador del coach). */
  cero: DatosBot | null;
  /** Nombre del humano (si cero es null). */
  humano?: string;
  /** Los otros 19, en orden (en dúos el primero va con el 0, y luego por parejas). */
  resto: DatosBot[];
  duos: boolean;
  torneo: IdTorneo;
}

/** Cada cuánto (s de partida) vuelven a decidir si obedecen al coach. */
const PERIODO_OBEDIENCIA = 30;

export class Simulacion {
  readonly obra: Construccion;
  /** Búsqueda de caminos de los bots (compartida). */
  readonly nav: Navegador;
  readonly destruccion: Destruccion;
  readonly reboot: Reboot;
  readonly proy = new Proyectiles();
  botin!: Botin;
  tormenta!: Tormenta;
  transporte!: Transporte;
  surge = new Surge();
  competidores: Competidor[] = [];
  bots: { c: Competidor; cerebro: CerebroBot }[] = [];
  ruidos: Ruido[] = [];
  impactos: Impacto[] = [];
  tiempo = 0;
  ganador: Competidor | null = null;
  caidas = new Map<string, number>();
  nivelMedio = 60;
  usandoVan = new Set<Competidor>();
  porPersonaje = new Map<Personaje, Competidor>();
  ev: EventosSim = {};
  /** Órdenes del coach para el equipo del competidor 0 (null en el modo jugador). */
  ordenes: Ordenes | null = null;
  semilla = 0;
  duos: boolean;
  torneo: IdTorneo;
  private cero: DatosBot | null;
  private humano = "Tú";
  private resto: DatosBot[] = [];
  private az = new Azar(12345);
  private azOrden = new Azar(777);
  private tPasos = 0;
  private tObediencia = 0;
  private terminada = false;

  constructor(readonly mundo: Mundo, op: OpcionesSim) {
    this.destruccion = new Destruccion(mundo.piezas, mundo.colision);
    this.reboot = new Reboot(mundo.colision, mundo.datos.json.spots);
    this.obra = new Construccion(mundo.colision);
    this.nav = new Navegador(mundo.colision);
    this.cero = op.cero;
    this.duos = op.duos;
    this.torneo = op.torneo;
    this.configurar(op);
  }

  /** Pone la plantilla (quién es el 0 y los demás), el formato y el torneo. Hace falta una partida nueva después. */
  configurar(op: OpcionesSim) {
    this.cero = op.cero;
    this.humano = op.humano ?? "Tú";
    this.resto = op.resto;
    this.duos = op.duos;
    this.torneo = op.torneo;
    const ini = this.mundo.datos.json.spots[1] ?? { x: 300, z: 300 };
    this.competidores = [this.crearCero(ini.x, ini.z)];
    this.resto.slice(0, 19).forEach((b, i) => {
      const c = new Competidor(i + 1, b.nombre, new Personaje(ini.x, 0, ini.z), b.stats, b.personalidad);
      c.disciplina = b.disciplina;
      this.competidores.push(c);
    });
    this.rehacerBots();
  }

  /** El competidor 0 (tú o el jugador del coach). */
  get cero0() { return this.competidores[0]; }
  get coach() { return this.cero !== null; }

  private crearCero(x: number, z: number): Competidor {
    const d = this.cero;
    const c = d ? new Competidor(0, d.nombre, new Personaje(x, 0, z), d.stats, d.personalidad) : new Competidor(0, this.humano, new Personaje(x, 0, z), null);
    if (d) c.disciplina = d.disciplina;
    return c;
  }

  private rehacerBots() {
    this.bots = this.competidores.filter((c) => c.esBot).map((c) => ({ c, cerebro: new CerebroBot(c, this.semilla + c.id + 1) }));
    this.porPersonaje.clear();
    for (const c of this.competidores) this.porPersonaje.set(c.p, c);
  }


  /** Partida nueva con esa semilla: dirigible, tormenta, botín, edificios enteros y equipos. */
  nuevaPartida(semilla: number) {
    this.semilla = semilla;
    this.transporte = new Transporte(semilla);
    for (const c of this.competidores) c.reiniciar();
    const spots = this.mundo.datos.json.spots.map((s) => s.nombre);
    this.competidores.forEach((c, i) => {
      c.equipo = this.duos ? Math.floor(i / 2) : i;
      c.companero = this.duos ? this.competidores[i ^ 1] ?? null : null;
      c.compenetracion = c.companero ? compenetracionDe(c.nombre, c.companero.nombre) : 50;
      c.conocimiento = conocimientoDe(c.nombre, spots);
    });
    this.repartirOrdenes();
    this.rehacerBots();
    this.nivelMedio = this.competidores.reduce((s, c) => s + nivelDe(c), 0) / this.competidores.length;
    this.surge = new Surge();
    this.reboot.reiniciar();
    this.ruidos.length = 0;
    this.impactos.length = 0;
    this.ganador = null;
    this.terminada = false;
    this.caidas.clear();
    this.usandoVan.clear();
    this.tormenta = new Tormenta(semilla ^ 0x5bd1e995, this.transporte.duracion + 12);
    this.tiempo = 0;
    this.tObediencia = 0;
    this.proy.lista.length = 0;
    this.destruccion.reiniciar();
    this.obra.vaciar();
    this.botin = new Botin(this.mundo.colision, this.mundo.datos.json.spots, semilla);
  }

  /** Las órdenes del coach van al equipo del competidor 0 (si es un bot). */
  private repartirOrdenes() {
    for (const c of this.competidores) c.ordenes = null;
    if (!this.ordenes || !this.coach) return;
    for (const c of this.competidores) if (c.aliado(this.cero0) && c.esBot) { c.ordenes = this.ordenes; decidirObediencia(c, this.azOrden); }
  }

  /** Pone órdenes nuevas (y cada jugador decide si hace caso a lo que ha cambiado). */
  ponerOrdenes(o: Ordenes | null, cambiada?: ClaveOrden) {
    this.ordenes = o;
    for (const c of this.competidores) {
      const antes = c.ordenes;
      c.ordenes = o && this.coach && c.aliado(this.cero0) && c.esBot ? o : null;
      if (c.ordenes) decidirObediencia(c, this.azOrden, antes ? cambiada : undefined);
    }
  }

  get terminado() { return this.ganador !== null; }

  /** Lo que los bots pueden consultar del mundo en este tick. */
  contextoBots(): ContextoBot {
    const col = this.mundo.colision;
    return {
      col, obra: this.obra, botin: this.botin, tormenta: this.tormenta, transporte: this.transporte,
      competidores: this.competidores, ruidos: this.ruidos, nav: this.nav, navPresupuesto: { n: 3 }, naturales: this.mundo.naturales as Map<number, IdMaterial>,
      spots: this.mundo.datos.json.spots, tiempo: this.tiempo, caidas: this.caidas,
      surge: { estado: this.surge.estado, limite: this.surge.limite }, reboot: this.reboot,
      torneo: { importancia: TORNEOS[this.torneo].importancia, duos: this.duos }, nivelMedio: this.nivelMedio, equiposVivos: this.equiposVivos().size,
      rompible: (k) => {
        const pieza = col.cols[k].pieza;
        return Construccion.idDeColisionador(pieza) >= 0 || this.mundo.naturales.has(k) || (pieza >= 0 && this.destruccion.material(pieza) !== null);
      },
      materialDe: (k) => {
        const n = this.mundo.naturales.get(k);
        if (n) return n;
        const pieza = col.cols[k].pieza;
        if (pieza < 0 || Construccion.idDeColisionador(pieza) >= 0) return null;
        return this.destruccion.material(pieza) as IdMaterial | null;
      },
    };
  }

  /**
   * Un tick de 1/60 s. El humano (si lo hay) se mueve en «mover» (después del dirigible) y usa armas,
   * pico y curas en «armas» (después de las construcciones), igual que antes de separar la simulación.
   */
  tick(humano?: { mover(): void; armas(): void }) {
    this.transporte.paso(DT);
    humano?.mover();
    const ctx = this.contextoBots();
    for (const b of this.bots) this.pasoBot(b, ctx);
    this.obra.paso(DT);
    humano?.armas();
    this.proy.paso(DT, this.mundo.colision, this.competidores.filter((c) => c.enJuego).map((c) => c.p), this.impactos,
      this.duos ? (a, b) => !!this.porPersonaje.get(a)?.aliado(this.porPersonaje.get(b)!) : undefined);
    this.aplicarImpactos();
    this.tormenta.paso(DT);
    this.tiempo += DT;
    // daño de la tormenta: una vez por segundo mientras se esté fuera del círculo (el primero, tras 1 s dentro)
    for (const c of this.competidores) {
      if (!c.enJuego || !this.tormenta.fuera(c.p.pos.x, c.p.pos.z)) { c.relojTormenta = 0; continue; }
      c.relojTormenta += DT;
      if (c.relojTormenta < 1) continue;
      c.relojTormenta -= 1;
      c.p.danar(this.tormenta.dano, true);
      this.ev.danoAmbiente?.(c, this.tormenta.dano);
      if (!c.vivo) this.eliminar(c, null);
    }
    // surge: daño a los que van por debajo
    if (!this.ganador) for (const v of this.surge.paso(DT, this.tormenta, this.competidores.map((c) => c.p))) {
      const c = this.porPersonaje.get(v as Personaje)!;
      c.marcador.danoSurge += SURGE_DANO;
      this.ev.danoAmbiente?.(c, SURGE_DANO);
      if (!c.vivo) this.eliminar(c, null, "ha caído por el surge");
    }
    // reboot: tarjetas y furgonetas
    for (const { quien, f } of this.reboot.paso(DT, this.tiempo, this.competidores, (c) => this.usandoVan.has(c)))
      if (!quien.vivo && !this.ganador) this.reaparecer(quien, f);
    this.usandoVan.clear();
    // spot en el que cae cada uno (para el conocimiento de spot)
    for (const c of this.competidores) if (!c.spotCaida && c.enJuego && c.p.aire === "no") {
      const s = this.mundo.datos.json.spots.find((s) => Math.max(Math.abs(s.x - c.p.pos.x), Math.abs(s.z - c.p.pos.z)) < s.mitad + 25);
      c.spotCaida = s ? s.nombre : "-";
    }
    // pasos (los oyen los bots cercanos) y ruidos viejos fuera
    if ((this.tPasos -= DT) <= 0) {
      this.tPasos = 0.5;
      for (const c of this.competidores) {
        if (c.enJuego && c.p.enSuelo && c.p.velocidadHorizontal > 1.5)
          this.ruido(c, c.p.velocidadHorizontal > 6 ? PERCEPCION.pasosSprint : PERCEPCION.pasos);
        // curarse y recargar se oyen de cerca
        if (c.enJuego && c.inv.curando > 0) this.ruido(c, PERCEPCION.curar, "curar");
        else if (c.enJuego && c.inv.recargando > 0) this.ruido(c, PERCEPCION.curar * 0.75, "recargar");
      }
    }
    while (this.ruidos.length && this.ruidos[0].t < this.tiempo - 1) this.ruidos.shift();
    // obediencia: cada cierto tiempo lo vuelven a pensar
    if (this.ordenes && (this.tObediencia += DT) >= PERIODO_OBEDIENCIA) {
      this.tObediencia = 0;
      for (const c of this.competidores) if (c.ordenes) decidirObediencia(c, this.azOrden);
    }
  }

  /** Un tick de un bot: su cerebro decide y aquí se aplica con las mismas reglas que al humano. */
  private pasoBot(b: { c: Competidor; cerebro: CerebroBot }, ctx: ContextoBot) {
    const c = b.c, p = c.p;
    if (!c.vivo) return;
    const acc = b.cerebro.paso(ctx, DT);
    if (c.aBordo) {
      const q = this.transporte.posicion(), tam = this.mundo.datos.json.tamano;
      p.pos.x = p.prev.x = Math.min(Math.max(q.x, 1), tam - 1); p.pos.z = p.prev.z = Math.min(Math.max(q.z, 1), tam - 1); p.pos.y = p.prev.y = q.y - 3;
      const dentro = q.x > 2 && q.z > 2 && q.x < tam - 2 && q.z < tam - 2;
      if ((acc.saltarBus && dentro) || this.transporte.terminado) { c.aBordo = false; p.saltarDelTransporte(this.transporte.vx * 0.4, this.transporte.vz * 0.4); }
      return;
    }
    p.paso(acc.mando, this.mundo.colision, DT);
    if (p.aire !== "no") return;
    if (acc.casilla !== null && acc.casilla !== c.inv.sel) c.inv.seleccionar(acc.casilla);
    if (acc.abrir && !acc.abrir.abierto) { this.botin.abrir(acc.abrir, this.az); this.ev.sonido?.("cofre", acc.abrir.x, acc.abrir.y, acc.abrir.z); this.ruido(c, PERCEPCION.cofre); }
    if (acc.recoger && !acc.recoger.quitado) this.recogerBot(c, acc.recoger, acc.soltar);
    for (const o of [...this.botin.suelo]) if ((o.obj.tipo === "municion" || o.obj.tipo === "material") && Math.hypot(o.x - p.pos.x, o.y - p.pos.y, o.z - p.pos.z) < 1.3 && utilParaBot(c, o.obj)) this.recogerBot(c, o);
    if (acc.construir) this.construirPieza(c, acc.construir, acc.yawObra ?? p.yaw, acc.pitchObra);
    if (acc.hueco) this.construirHueco(c, acc.hueco);
    if (acc.editar) {
      const pz = this.obra.piezas.get(acc.editar.id);
      if (pz && this.competidores[pz.dueno]?.aliado(c) && pz.edicion !== acc.editar.e && !this.obra.editar(pz.id, acc.editar.e)) this.ruido(c, PERCEPCION.pico);
    }
    if (acc.usarVan) this.usandoVan.add(c);
    const r = c.inv.paso(DT, { disparar: acc.disparar && !acc.construir && !acc.hueco, recargar: acc.recargar, apuntar: acc.apuntar, moviendo: p.velocidadHorizontal > 1 || !p.enSuelo }, p);
    const ojo = { x: p.pos.x, y: p.pos.y + p.alturaOjos, z: p.pos.z }, dir = dirDe(p.yaw, p.pitch);
    if (r === "pico") { this.golpe(c, ojo, dir, PICO.alcance + 0.5); this.ev.golpePico?.(c); }
    else if (r) this.dispararDesde(c, ojo, dir, r);
    if (r === null && c.inv.curando > 0 && c.inv.curando < DT * 1.5) this.ev.sonido?.("curar", p.pos.x, p.pos.y, p.pos.z);
  }

  /** El bot coge un objeto; soltar: la casilla que ha decidido cambiar por él (si no, lo que diga la valoración común). */
  private recogerBot(c: Competidor, o: ObjetoSuelo, soltar: number | null = null) {
    if (soltar === null && !utilParaBot(c, o.obj)) return;
    // arma o curación: suelta lo que cambia por ella (el arma peor del mismo tipo o la curación que menos vale)
    if (o.obj.tipo === "arma" || o.obj.tipo === "cura") {
      const i = soltar ?? cambioInventario(c, o.obj)?.suelta ?? -1;
      if (i >= 0 && c.inv.casillas[i]) this.botin.soltar(c.inv.sacar(i)!, o.x + 0.5, o.y, o.z + 0.3);
    }
    const resto = c.inv.recoger(o.obj);
    this.botin.quitar(o);
    if (resto) this.botin.soltar(resto, o.x, o.y, o.z);
  }

  /** Coloca una pieza de un competidor hacia donde mira (si tiene material y el hueco vale). */
  private construirPieza(c: Competidor, tipo: TipoPieza, yaw: number, pitch = 0): boolean {
    const p = c.p;
    return this.construirHueco(c, this.obra.objetivo(tipo, p.pos.x, p.pos.y, p.pos.z, yaw, pitch));
  }

  /** Coloca una pieza de un competidor en un hueco concreto (con su material o el que le quede). */
  construirHueco(c: Competidor, h: Hueco, material?: IdMaterial): boolean {
    const mats = c.inv.materiales;
    if (material) c.materialSel = material;
    if (mats[c.materialSel] < COSTE) {
      const otro = (["madera", "piedra", "metal"] as IdMaterial[]).find((m) => mats[m] >= COSTE);
      if (!otro) return false;
      c.materialSel = otro;
    }
    const p = c.p;
    if (!this.obra.puedeColocar(h) || !this.obra.colocar(h, c.materialSel, c.id)) return false;
    mats[c.materialSel] -= COSTE;
    c.marcador.materiales += COSTE;
    this.ruido(c, PERCEPCION.construir);
    this.ev.sonido?.("recargar", p.pos.x, p.pos.y, p.pos.z);
    return true;
  }

  /** Apunta un ruido que pueden oír los bots. */
  ruido(c: Competidor, radio: number, tipo?: "curar" | "recargar") {
    this.ruidos.push({ x: c.p.pos.x, y: c.p.pos.y, z: c.p.pos.z, radio, autor: c, t: this.tiempo, tipo });
  }

  /** Equipos con alguien vivo. */
  equiposVivos(): Set<number> {
    return new Set(this.competidores.filter((c) => c.vivo).map((c) => c.equipo));
  }

  /** Elimina a un competidor: suelta lo que lleva (y su tarjeta en dúos), suma la kill y comprueba si ya hay ganador. */
  eliminar(v: Competidor, por: Competidor | null, motivo = "ha caído en la tormenta") {
    if (por && por !== v) por.kills++;
    const p = v.p;
    if (v.tarjeta) v.tarjeta = null;   // la tarjeta que llevaba se pierde con él
    v.pertenencias().forEach((o, i) => {
      const a = (i / 6) * Math.PI * 2, r = 0.8 + (i % 2) * 0.5;
      this.botin.soltar(o, p.pos.x + Math.cos(a) * r, p.pos.y, p.pos.z + Math.sin(a) * r);
    });
    v.inv.casillas.fill(null);
    v.inv.materiales.madera = v.inv.materiales.piedra = v.inv.materiales.metal = 0;
    v.objetivoActual = null;
    if (v.companero?.vivo) this.reboot.soltarTarjeta(v, this.tiempo);
    this.ev.eliminacion?.(v, por, por && por !== v ? `<b>${por.nombre}</b> ha eliminado a <b>${v.nombre}</b>` : `<b>${v.nombre}</b> ${motivo}`);
    this.comprobarEquipos();
  }

  /** Puestos por equipo: un equipo queda fuera cuando no le queda nadie vivo. */
  private comprobarEquipos() {
    const vivos = this.equiposVivos();
    for (const c of this.competidores) {
      if (c.vivo || c.puesto) continue;
      if (!vivos.has(c.equipo)) for (const d of this.competidores) if (d.equipo === c.equipo) d.puesto = vivos.size + 1;
    }
    if (vivos.size === 1 && !this.ganador) {
      this.ganador = this.competidores.find((c) => c.vivo) ?? null;
      for (const c of this.competidores) if (this.ganador && c.equipo === this.ganador.equipo) c.puesto = 1;
      if (!this.terminada) { this.terminada = true; this.ev.fin?.(); }
    }
  }

  /** Corta la partida (simulación rápida que se alarga): los equipos que siguen se ordenan por vida que les queda. */
  forzarFinal() {
    if (this.ganador) return;
    const equipos = [...this.equiposVivos()].map((e) => ({ e, v: this.competidores.filter((c) => c.equipo === e && c.vivo).reduce((s, c) => s + c.p.vida + c.p.escudo, 0) }))
      .sort((a, b) => b.v - a.v);
    equipos.forEach(({ e }, i) => { for (const c of this.competidores) if (c.equipo === e) c.puesto = i + 1; });
    this.ganador = this.competidores.find((c) => c.equipo === equipos[0]?.e) ?? null;
    if (!this.terminada) { this.terminada = true; this.ev.fin?.(); }
  }

  /** Spots donde cayó cada uno y parejas de la partida (para el progreso: conocimiento y compenetración). */
  datosProgreso(): { caidas: { jugador: string; spot: string }[]; duos: [string, string][] } {
    const caidas = this.competidores.filter((c) => c.spotCaida && c.spotCaida !== "-").map((c) => ({ jugador: c.nombre, spot: c.spotCaida }));
    const duos: [string, string][] = this.duos ? this.competidores.filter((c, i) => i % 2 === 0 && c.companero).map((c) => [c.nombre, c.companero!.nombre]) : [];
    return { caidas, duos };
  }

  /** Puntos de un equipo en esta partida (eliminaciones y, si ya está fuera o ha ganado, el puesto). */
  puntosEquipo(equipo: number): number {
    const miembros = this.competidores.filter((c) => c.equipo === equipo);
    const puesto = miembros[0]?.puesto ?? 0;
    return miembros.reduce((s, c) => s + c.kills, 0) * PUNTOS.eliminacion + (puesto ? puntosPuesto(this.duos, puesto) : 0);
  }

  /** Resultado de la partida terminada (para la clasificación y las estadísticas). */
  resultado(simulada: boolean): ResultadoPartida {
    return {
      torneo: this.torneo, duos: this.duos, simulada, duracion: this.tiempo, ganador: this.ganador?.nombre ?? "",
      jugadores: this.competidores.map((c) => ({
        nombre: c.nombre, equipo: c.equipo, puesto: c.puesto || 1, kills: c.kills, dano: Math.round(c.marcador.dano),
        danoSurge: c.marcador.danoSurge, materiales: c.marcador.materiales,
        puntos: c.kills * PUNTOS.eliminacion + puntosPuesto(this.duos, c.puesto || 1),
      })),
    };
  }

  /** Reaparece con el reboot: planeando sobre la furgoneta con 100 de madera, 2 escudos pequeños y un fusil común. */
  private reaparecer(c: Competidor, f: Furgoneta) {
    const p = c.p;
    c.inv = new Inventario();
    c.inv.recoger({ tipo: "arma", arma: "fusil", rareza: 0, balas: ARMAS.fusil.cargador[0] });
    c.inv.recoger({ tipo: "cura", cura: "miniEscudo", cantidad: 2 });
    c.inv.recoger({ tipo: "municion", municion: "mediana", cantidad: 60 });
    c.inv.materiales.madera = 100;
    c.inv.seleccionar(0);
    c.puesto = 0; c.atacante = null; c.tDano = -99; c.relojTormenta = 0; c.aBordo = false; c.tarjeta = null;
    p.vida = 100; p.escudo = 0;
    p.pos.x = p.prev.x = f.x; p.pos.z = p.prev.z = f.z; p.pos.y = p.prev.y = f.y + REBOOT.alturaReaparicion;
    p.vel.x = p.vel.y = p.vel.z = 0;
    p.aire = "planeo";
    const b = this.bots.find((b) => b.c === c);
    if (b) b.cerebro = new CerebroBot(c, this.az.entero(0, 1e9));
    this.ev.reaparece?.(c);
    this.ev.sonido?.("cofre", f.x, f.y, f.z);
  }

  /** Crea las balas de un disparo desde un punto y en una dirección (con la dispersión del arma). */
  dispararDesde(c: Competidor, o: { x: number; y: number; z: number }, dir: { x: number; y: number; z: number }, d: Disparo) {
    const ox = o.x, oy = o.y, oz = o.z;
    // base ortonormal para la dispersión: u = dir × arriba, w = u × dir
    let ux = -dir.z, uz = dir.x;
    const lu = Math.hypot(ux, uz) || 1; ux /= lu; uz /= lu;
    const wx = -uz * dir.y, wy = uz * dir.x - ux * dir.z, wz = ux * dir.y;
    for (let k = 0; k < d.perdigones; k++) {
      const a = this.az.rango(0, Math.PI * 2), m = d.dispersion * Math.sqrt(this.az.sig());
      const ca = Math.cos(a) * m, sa = Math.sin(a) * m;
      let vx = dir.x + ux * ca + wx * sa, vy = dir.y + wy * sa, vz = dir.z + uz * ca + wz * sa;
      const l = Math.hypot(vx, vy, vz); vx /= l; vy /= l; vz /= l;
      this.proy.disparar(c.p, ox, oy, oz, vx, vy, vz, d.velocidad, d.alcance, d.dano, d.cabeza, d.estructura);
    }
    this.ev.sonido?.(d.perdigones > 1 ? "escopeta" : "fusil", ox, oy, oz);
    this.ruido(c, PERCEPCION.disparo);
  }

  /** Golpe de pico: rompe piezas y saca materiales (también de árboles y rocas). */
  golpe(c: Competidor, o: { x: number; y: number; z: number }, dir: { x: number; y: number; z: number }, alcance: number) {
    const r = this.mundo.colision.rayo(o.x, o.y, o.z, dir.x, dir.y, dir.z, alcance);
    if (r.col < 0) return;
    const px = o.x + dir.x * r.t, py = o.y + dir.y * r.t, pz = o.z + dir.z * r.t;
    this.ruido(c, PERCEPCION.pico);
    let mat: IdMaterial | null = this.mundo.naturales.get(r.col) ?? null;
    const pieza = this.mundo.colision.cols[r.col].pieza;
    const idObra = Construccion.idDeColisionador(pieza);
    if (idObra >= 0) { this.obra.danar(idObra, PICO.dano); this.ev.sonido?.("pico", px, py, pz); return; }
    if (mat === "madera" || mat === "piedra") {
      if (this.destruccion.danarNatural(r.col, mat, PICO.dano) === 0) this.ev.sonido?.("rotura", px, py, pz);
    }
    if (pieza >= 0) {
      mat = this.destruccion.material(pieza);
      if (!mat) { this.ev.sonido?.("vacio", px, py, pz); return; }
      const resto = this.destruccion.danar(pieza, PICO.dano);
      if (resto === 0) this.ev.sonido?.("rotura", px, py, pz);
    }
    if (!mat) return;
    const n = this.az.entero(PICO.materiales[0], PICO.materiales[1]);
    c.inv.recoger({ tipo: "material", material: mat, cantidad: n });
    this.ev.sonido?.("pico", px, py, pz);
    this.ev.material?.(c, n, mat, px, py, pz);
  }

  /** Aplica los impactos del tick: daño a jugadores (sumando perdigones) y a piezas. */
  private aplicarImpactos() {
    for (const im of this.impactos) {
      if (im.tipo === "mundo" && im.col >= 0) {
        const pieza = this.mundo.colision.cols[im.col].pieza;
        const nat = this.mundo.naturales.get(im.col);
        if (nat && this.destruccion.danarNatural(im.col, nat, im.dano) === 0) this.ev.sonido?.("rotura", im.x, im.y, im.z);
        const idObra = Construccion.idDeColisionador(pieza);
        if (idObra >= 0) this.obra.danar(idObra, im.dano);
        if (pieza >= 0 && this.destruccion.danar(pieza, im.dano) === 0) this.ev.sonido?.("rotura", im.x, im.y, im.z);
      }
    }
    // daño a jugadores, por tirador (los perdigones de un disparo se suman en un solo número)
    const porPar = new Map<string, { v: Competidor; atk: Competidor; dano: number; cabeza: boolean; x: number; y: number; z: number }>();
    for (const im of this.impactos) {
      if (im.tipo !== "jugador") continue;
      const v = this.porPersonaje.get(im.p), atk = this.porPersonaje.get(im.dueno);
      if (!v || !atk) continue;
      const k = v.id + ":" + atk.id, a = porPar.get(k);
      if (a) { a.dano += im.dano; a.cabeza ||= im.cabeza; }
      else porPar.set(k, { v, atk, dano: im.dano, cabeza: im.cabeza, x: im.x, y: im.y, z: im.z });
    }
    for (const a of porPar.values()) {
      if (!a.v.vivo) continue;
      const escudo = a.v.p.escudo > 0;
      const hecho = a.v.p.danar(a.dano);
      a.atk.p.danoHecho += hecho;
      a.atk.marcador.dano += hecho;
      a.v.atacante = a.atk; a.v.tDano = this.tiempo;
      this.ev.dano?.(a.v, a.atk, a.dano, hecho, a.cabeza, escudo, a.x, a.y, a.z);
      if (!a.v.vivo) this.eliminar(a.v, a.atk);
    }
    this.impactos.length = 0;
  }
}
