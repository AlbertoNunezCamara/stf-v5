import { actualizarNaturaleza } from "../render/naturaleza";
import { uViento } from "../render/vegetacion";
// Bucle principal del Hito 1: mundo, jugador en tercera persona, cámara libre y HUD de pruebas.

import * as THREE from "three";
import { DT } from "../data/fisica";
import { Mundo } from "../world/mundo";
import { Personaje, Mando, mandoVacio, interpolar } from "../sim/personaje";
import { Escena } from "../render/escena";
import { ModeloJugador } from "../render/modeloJugador";
import { Agua } from "../render/terreno";
import { Entrada } from "./entrada";
import { CamaraTerceraPersona, CamaraLibre } from "./camara";
import { Hud } from "../hud/hud";
import { Tormenta } from "../sim/tormenta";
import { MuroTormenta, AnilloZona } from "../render/tormenta";
import { Transporte } from "../sim/transporte";
import { crearDirigible, crearParacaidas } from "../render/transporte";
import { Inventario, Disparo } from "../sim/inventario";
import { Botin, ObjetoSuelo } from "../sim/botin";
import { Proyectiles, Impacto } from "../sim/proyectiles";
import { Destruccion } from "../sim/destruccion";
import { VistaBotin, VistaProyectiles, VistaRoturas } from "../render/botin";
import { MallasPiezas } from "../render/piezas";
import { MallasModelos } from "../render/modelos";
import { HudInventario } from "../hud/inventarioHud";
import { PanelControles } from "../hud/controlesHud";
import { Accion } from "./entrada";
import { Construccion, vidaPieza, cajaHueco, PiezaC } from "../sim/construccion";
import { VistaConstruccion, Fantasma, RejillaEdicion } from "../render/construccion";
import { TipoPieza, COSTE, TURBO } from "../data/construccion";
import { ocultarNatural, restaurarNaturales } from "../render/registroNatural";
import { Sonidos } from "../hud/sonido";
import { Azar } from "../core/mates";
import { PICO, nombreObjeto, IdMaterial, MATERIALES, rutaImagen, ARMAS } from "../data/objetos";
import { Competidor, Ruido } from "../sim/competidor";
import { CerebroBot, ContextoBot, utilParaBot, nivelDe } from "../ai/bot";
import { TORNEOS, IdTorneo, PUNTOS, puntosPuesto } from "../data/torneo";
import { BOTS, PERCEPCION, REBOOT } from "../data/bots";
import { Surge, margenSurge, SURGE_DANO } from "../sim/surge";
import { Reboot, Furgoneta } from "../sim/reboot";
import { VistaReboot } from "../render/reboot";
import { Hueco } from "../sim/construccion";
import { conocimientoDe, compenetracionDe, apuntarPartida } from "./progreso";

/** Dirección de la mirada a partir de yaw y pitch (convenio del juego). */
const dirDe = (yaw: number, pitch: number) => ({ x: -Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: -Math.cos(yaw) * Math.cos(pitch) });

export class Partida {
  private jugador: Personaje;
  private modelo = new ModeloJugador();
  private camTP = new CamaraTerceraPersona();
  private camLibre = new CamaraLibre();
  private libre = false;
  private acumulado = 0;
  private ultimo = performance.now();
  private tiempo = 0;
  private mando: Mando = mandoVacio();
  private indiceSpot = 0;
  private destinos: { nombre: string; x: number; z: number }[];
  private tormenta!: Tormenta;
  private muro = new MuroTormenta();
  private anillo!: AnilloZona;
  private tiempoPartida = 0;
  private transporte!: Transporte;
  /** true mientras el jugador va dentro del dirigible. */
  private get aBordo() { return this.yo.aBordo; }
  private set aBordo(v: boolean) { this.yo.aBordo = v; }
  private dirigible = crearDirigible();
  private paracaidas = crearParacaidas();
  private get inv(): Inventario { return this.yo.inv; }
  /** Todos los jugadores de la partida: el humano (id 0) y 19 bots. */
  private competidores: Competidor[] = [];
  private yo!: Competidor;
  private porPersonaje = new Map<Personaje, Competidor>();
  private bots: { c: Competidor; cerebro: CerebroBot; modelo: ModeloJugador; paracaidas: THREE.Object3D }[] = [];
  private ruidos: Ruido[] = [];
  private tPasos = 0;
  private ganador: Competidor | null = null;
  private caidas = new Map<string, number>();
  private surge = new Surge();
  private reboot: Reboot;
  private vistaReboot: VistaReboot;
  /** Formato: solos o dúos (F2 cambia y empieza otra partida). */
  private duos = false;
  /** Tipo de torneo (F4 cambia y empieza otra partida): decide cuánto arriesgan los bots. */
  private torneo: IdTorneo = "clasificatoria";
  private nivelMedio = 60;
  private usandoVan = new Set<Competidor>();
  /** El jugador mantiene E junto a la furgoneta este frame. */
  private yoUsaVan = false;
  private apuntada = false;
  private botin!: Botin;
  private vistaBotin?: VistaBotin;
  private proy = new Proyectiles();
  private vistaProy = new VistaProyectiles(this.proy);
  private destruccion: Destruccion;
  private roturas: VistaRoturas;
  private hudInv: HudInventario;
  private panelControles: PanelControles;
  private sonido = new Sonidos();
  private az = new Azar(12345);
  private impactos: Impacto[] = [];
  private apuntando = false;
  // construcción y edición
  private obra: Construccion;
  private vistaObra: VistaConstruccion;
  private fantasma = new Fantasma();
  private rejilla = new RejillaEdicion();
  private modo: "armas" | "construir" | "editar" = "armas";
  private modoPrevio: "armas" | "construir" = "armas";
  private piezaSel: TipoPieza = "muro";
  private materialSel: IdMaterial = "madera";
  private tTurbo = 0;
  private editando: { pieza: PiezaC; marcas: number; camino: number[]; arrastre: boolean | null; ultima: number } | null = null;
  private fov = 75;

  constructor(private mundo: Mundo, private esc: Escena, private agua: Agua, private entrada: Entrada, private hud: Hud,
    mallas: { piezas: MallasPiezas; modelos: MallasModelos }) {
    this.destruccion = new Destruccion(mundo.piezas, mundo.colision);
    this.reboot = new Reboot(mundo.colision, mundo.datos.json.spots);
    this.vistaReboot = new VistaReboot(this.reboot);
    esc.escena.add(this.vistaReboot.grupo);
    this.obra = new Construccion(mundo.colision);
    this.vistaObra = new VistaConstruccion(this.obra);
    this.roturas = new VistaRoturas(mallas.piezas, mallas.modelos);
    const delante = () => ({ x: this.jugador.pos.x - Math.sin(this.jugador.yaw) * 1.2, y: this.jugador.pos.y, z: this.jugador.pos.z - Math.cos(this.jugador.yaw) * 1.2 });
    this.hudInv = new HudInventario(document.getElementById("hud")!, () => this.inv, {
      soltarCasilla: (i) => { const o = this.inv.sacar(i); if (o) { const d = delante(); this.botin.soltar(o, d.x, d.y, d.z); } },
      soltarMunicion: (m, n) => {
        n = Math.min(n, this.inv.municion[m]); if (n <= 0) return;
        this.inv.municion[m] -= n; const d = delante(); this.botin.soltar({ tipo: "municion", municion: m, cantidad: n }, d.x, d.y, d.z);
      },
      soltarMaterial: (m, n) => {
        n = Math.min(n, this.inv.materiales[m]); if (n <= 0) return;
        this.inv.materiales[m] -= n; const d = delante(); this.botin.soltar({ tipo: "material", material: m, cantidad: n }, d.x, d.y, d.z);
      },
    });
    // controles: panel para cambiarlos, y la ayuda y las etiquetas siguen a las teclas asignadas
    this.panelControles = new PanelControles(document.getElementById("hud")!, entrada, () => {});
    hud.alPulsarControles(() => this.panelControles.alternar());
    const ponerTeclas = () => { hud.ayudaControles((a) => entrada.tecla(a)); this.hudInv.teclas((a) => entrada.teclaCorta(a)); };
    entrada.alCambiar.push(ponerTeclas);
    ponerTeclas();
    const j = mundo.datos.json;
    this.destinos = j.spots.map((s) => ({ nombre: s.nombre, x: s.x, z: s.z }));
    const inicio = this.destinos[1] ?? { x: 300, z: 300 };
    this.jugador = new Personaje(inicio.x, 0, inicio.z);
    this.yo = new Competidor(0, "Tú", this.jugador, null);
    this.competidores.push(this.yo);
    BOTS.forEach((b, i) => {
      const c = new Competidor(i + 1, b.nombre, new Personaje(inicio.x, 0, inicio.z), b.stats, b.personalidad);
      const modelo = new ModeloJugador({ piel: [0xd9a77e, 0xb5835a, 0x8d5a3b, 0xf0c8a0][i % 4], camiseta: b.camiseta, pantalon: b.pantalon, botas: 0x231f1c, pelo: b.pelo });
      const paracaidas = crearParacaidas();
      esc.escena.add(modelo.raiz, paracaidas);
      this.competidores.push(c);
      this.bots.push({ c, cerebro: new CerebroBot(c, i + 1), modelo, paracaidas });
    });
    for (const c of this.competidores) this.porPersonaje.set(c.p, c);
    this.soltarEn(inicio.x + 4, inicio.z + 4);
    this.camTP.yaw = Math.PI * 0.75;
    esc.escena.add(this.modelo.raiz);
    const ter = mundo.datos.terreno;
    // el anillo sigue el terreno y el agua
    this.anillo = new AnilloZona((x, z) => Math.max(ter.altura(x, z), ter.nivelAgua(x, z), 0));
    esc.escena.add(this.muro.malla, this.anillo.malla, this.dirigible, this.paracaidas, this.vistaProy.malla,
      this.vistaObra.grupo, this.fantasma.malla, this.rejilla.grupo);
    this.nuevaPartida();
  }

  /** Nueva partida: dirigible con ruta nueva, tormenta en espera hasta que todos hayan caído, vida al máximo. */
  private nuevaPartida() {
    const semilla = (Math.random() * 1e9) | 0;
    this.transporte = new Transporte(semilla);
    for (const c of this.competidores) c.reiniciar();
    // equipos: en solos cada uno el suyo; en dúos, tú con el primer bot y el resto por parejas
    const spots = this.mundo.datos.json.spots.map((s) => s.nombre);
    this.competidores.forEach((c, i) => {
      c.equipo = this.duos ? Math.floor(i / 2) : i;
      c.companero = this.duos ? this.competidores[i ^ 1] ?? null : null;
      c.compenetracion = c.companero ? compenetracionDe(c.nombre, c.companero.nombre) : 50;
      c.conocimiento = conocimientoDe(c.nombre, spots);
    });
    this.bots.forEach((b, i) => { b.cerebro = new CerebroBot(b.c, semilla + i + 1); });
    this.nivelMedio = this.competidores.reduce((s, c) => s + nivelDe(c), 0) / this.competidores.length;
    this.surge = new Surge();
    this.reboot.reiniciar();
    this.apuntada = false;
    this.ruidos.length = 0;
    this.ganador = null;
    this.caidas.clear();
    // la tormenta no empieza hasta que acaba la ruta y da tiempo a aterrizar
    this.tormenta = new Tormenta(semilla ^ 0x5bd1e995, this.transporte.duracion + 12);
    this.camTP.yaw = this.transporte.yaw + Math.PI / 2;
    this.camTP.pitch = -0.35;
    this.tiempoPartida = 0;
    // botín nuevo y edificios enteros otra vez
    this.proy.lista.length = 0;
    this.destruccion.reiniciar();
    if (this.editando) this.salirEdicion(false);
    this.modo = "armas";
    this.obra.vaciar();
    this.roturas.restaurar();
    restaurarNaturales();
    if (this.vistaBotin) this.esc.escena.remove(this.vistaBotin.grupo);
    this.botin = new Botin(this.mundo.colision, this.mundo.datos.json.spots, semilla);
    this.vistaBotin = new VistaBotin(this.botin);
    this.esc.escena.add(this.vistaBotin.grupo);
  }

  /** Lo que los bots pueden consultar del mundo en este tick. */
  private contextoBots(): ContextoBot {
    const col = this.mundo.colision;
    return {
      col, obra: this.obra, botin: this.botin, tormenta: this.tormenta, transporte: this.transporte,
      competidores: this.competidores, ruidos: this.ruidos, naturales: this.mundo.naturales as Map<number, IdMaterial>,
      spots: this.mundo.datos.json.spots, tiempo: this.tiempoPartida, caidas: this.caidas,
      surge: { estado: this.surge.estado, limite: this.surge.limite }, reboot: this.reboot,
      torneo: { importancia: TORNEOS[this.torneo].importancia, duos: this.duos }, nivelMedio: this.nivelMedio, equiposVivos: this.equiposVivos().size,
      rompible: (k) => {
        const pieza = col.cols[k].pieza;
        return Construccion.idDeColisionador(pieza) >= 0 || this.mundo.naturales.has(k) || (pieza >= 0 && this.destruccion.material(pieza) !== null);
      },
    };
  }

  /** Un tick de un bot: su cerebro decide y aquí se aplica con las mismas reglas que al humano. */
  private pasoBot(b: { c: Competidor; cerebro: CerebroBot; modelo: ModeloJugador }, ctx: ContextoBot) {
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
    if (acc.abrir && !acc.abrir.abierto) { this.botin.abrir(acc.abrir, this.az); this.oir("cofre", acc.abrir.x, acc.abrir.y, acc.abrir.z); }
    if (acc.recoger && this.botin.suelo.includes(acc.recoger)) this.recogerBot(c, acc.recoger);
    for (const o of [...this.botin.suelo]) if ((o.obj.tipo === "municion" || o.obj.tipo === "material") && Math.hypot(o.x - p.pos.x, o.y - p.pos.y, o.z - p.pos.z) < 1.3 && utilParaBot(c, o.obj)) this.recogerBot(c, o);
    if (acc.construir) this.construirPieza(c, acc.construir, acc.yawObra ?? p.yaw, acc.pitchObra);
    if (acc.hueco) this.construirHueco(c, acc.hueco);
    if (acc.editar) {
      const pz = this.obra.piezas.get(acc.editar.id);
      if (pz && this.competidores[pz.dueno]?.aliado(c) && pz.edicion !== acc.editar.e && !this.obra.editar(pz.id, acc.editar.e)) this.ruido(c, PERCEPCION.pico);
    }
    if (acc.usarVan) this.usandoVan.add(c);
    const r = c.inv.paso(DT, { disparar: acc.disparar && !acc.construir && !acc.hueco, recargar: acc.recargar, moviendo: p.velocidadHorizontal > 1 || !p.enSuelo }, p);
    const ojo = { x: p.pos.x, y: p.pos.y + p.alturaOjos, z: p.pos.z }, dir = dirDe(p.yaw, p.pitch);
    if (r === "pico") { this.golpe(c, ojo, dir, PICO.alcance + 0.5); b.modelo.golpear(); }
    else if (r) this.dispararDesde(c, ojo, dir, r);
    if (r === null && c.inv.curando > 0 && c.inv.curando < DT * 1.5) this.oir("curar", p.pos.x, p.pos.y, p.pos.z);
  }

  private recogerBot(c: Competidor, o: ObjetoSuelo) {
    if (!utilParaBot(c, o.obj)) return;
    if (o.obj.tipo === "arma") {
      const i = c.casillaArma(o.obj.arma);
      if (i >= 0) this.botin.soltar(c.inv.sacar(i)!, o.x + 0.5, o.y, o.z + 0.3);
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

  /** Coloca una pieza de un competidor en un hueco concreto. */
  private construirHueco(c: Competidor, h: Hueco): boolean {
    const mats = c.inv.materiales;
    if (mats[c.materialSel] < COSTE) {
      const otro = (["madera", "piedra", "metal"] as IdMaterial[]).find((m) => mats[m] >= COSTE);
      if (!otro) return false;
      c.materialSel = otro;
    }
    const p = c.p;
    if (!this.obra.puedeColocar(h) || !this.obra.colocar(h, c.materialSel, c.id)) return false;
    mats[c.materialSel] -= COSTE;
    this.ruido(c, PERCEPCION.construir);
    this.oir("recargar", p.pos.x, p.pos.y, p.pos.z);
    return true;
  }

  /** Apunta un ruido que pueden oír los bots. */
  private ruido(c: Competidor, radio: number) {
    this.ruidos.push({ x: c.p.pos.x, y: c.p.pos.y, z: c.p.pos.z, radio, autor: c, t: this.tiempoPartida });
  }

  /** Toca un sonido con el volumen según la distancia al jugador (o a la cámara libre). */
  private oir(s: Parameters<Sonidos["tocar"]>[0], x: number, _y: number, z: number) {
    const o = this.libre ? this.esc.camara.position : this.jugador.pos;
    const d = Math.hypot(x - o.x, z - o.z);
    if (d < 140) this.sonido.tocar(s, d);
  }

  /** Equipos con alguien vivo o con opción de reboot (compañero vivo). */
  private equiposVivos(): Set<number> {
    return new Set(this.competidores.filter((c) => c.vivo).map((c) => c.equipo));
  }

  /** Elimina a un competidor: suelta lo que lleva (y su tarjeta en dúos), suma la kill y comprueba si ya hay ganador. */
  private eliminar(v: Competidor, por: Competidor | null, motivo = "ha caído en la tormenta") {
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
    if (v.companero?.vivo) this.reboot.soltarTarjeta(v, this.tiempoPartida);
    this.hud.eliminacion(por && por !== v ? `<b>${por.nombre}</b> ha eliminado a <b>${v.nombre}</b>` : `<b>${v.nombre}</b> ${motivo}`,
      por === this.yo || v === this.yo || v === this.yo.companero);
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
      this.apuntarProgreso();
    }
  }

  /** Al acabar: sube el conocimiento de los spots donde cayó cada uno y la compenetración de los dúos. */
  private apuntarProgreso() {
    if (this.apuntada) return;
    this.apuntada = true;
    const caidas = this.competidores.filter((c) => c.spotCaida && c.spotCaida !== "-").map((c) => ({ jugador: c.nombre, spot: c.spotCaida }));
    const duos: [string, string][] = this.duos ? this.competidores.filter((c, i) => i % 2 === 0 && c.companero).map((c) => [c.nombre, c.companero!.nombre]) : [];
    apuntarPartida(caidas, duos);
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
    if (b) b.cerebro = new CerebroBot(c, (Math.random() * 1e9) | 0);
    if (c === this.yo) { if (this.editando) this.salirEdicion(false); this.modo = "armas"; }
    this.hud.eliminacion(`<b>${c.nombre}</b> ha vuelto con el reboot`, c === this.yo || c === this.yo.companero);
    this.oir("cofre", f.x, f.y, f.z);
  }

  /** Colocar piezas (turbo build con el clic mantenido) y marcar casillas al editar. Se llama una vez por frame. */
  private construirYEditar(enTierra: boolean, dt: number) {
    const e = this.entrada, j = this.jugador;
    this.tTurbo -= dt;
    if (!enTierra && this.modo !== "armas") { if (this.editando) this.salirEdicion(false); this.modo = "armas"; }
    // fantasma y colocación
    if (this.modo === "construir") {
      const mats = this.inv.materiales;
      if (mats[this.materialSel] < COSTE) {
        const otro = (["madera", "piedra", "metal"] as IdMaterial[]).find((m) => mats[m] >= COSTE);
        if (otro) this.materialSel = otro;
      }
      const h = this.obra.objetivo(this.piezaSel, j.pos.x, j.pos.y, j.pos.z, this.camTP.yaw, this.camTP.pitch);
      const hayMat = mats[this.materialSel] >= COSTE;
      const valido = hayMat && this.obra.puedeColocar(h);
      this.fantasma.mostrar(h, valido);
      if (e.bloqueado && e.mantenida("disparar") && this.tTurbo <= 0) {
        if (valido && this.obra.colocar(h, this.materialSel, 0)) {
          mats[this.materialSel] -= COSTE;
          this.sonido.tocar("recargar");
          this.tTurbo = TURBO.intervalo;
        } else if (e.pulsada("disparar") && !hayMat) this.hudInv.aviso("No tienes materiales");
      }
    } else this.fantasma.mostrar(null, false);
    // edición
    const ed = this.editando;
    if (this.modo === "editar" && ed) {
      if (!this.obra.piezas.has(ed.pieza.id)) { this.salirEdicion(false); return; }
      const celda = this.rejilla.apuntada(this.esc.camara);
      const esRampa = ed.pieza.hueco.tipo === "rampa";
      if (e.bloqueado && e.mantenida("disparar") && celda >= 0) {
        if (esRampa) { if (!ed.camino.includes(celda)) ed.camino.push(celda); }
        else if (e.pulsada("disparar") || ed.arrastre === null) {
          ed.arrastre = !(ed.marcas & (1 << celda));
          ed.marcas = ed.arrastre ? ed.marcas | (1 << celda) : ed.marcas & ~(1 << celda);
        } else if (celda !== ed.ultima) ed.marcas = ed.arrastre ? ed.marcas | (1 << celda) : ed.marcas & ~(1 << celda);
        ed.ultima = celda;
      }
      if (!e.mantenida("disparar")) ed.arrastre = null;
      if (e.pulsada("recargar")) {
        // dejarla entera
        this.obra.editar(ed.pieza.id, esRampa ? [] : 0);
        this.salirEdicion(false);
        return;
      }
      this.rejilla.pintar((c) => (esRampa ? ed.camino.includes(c) : !!(ed.marcas & (1 << c))), celda);
    }
  }

  /** Pieza construida bajo la mira, al alcance de edición (y lo que haya golpeado el rayo). */
  private piezaApuntada(): { p: PiezaC | undefined; col: number; punto: THREE.Vector3 } {
    const cam = this.esc.camara.position, dir = this.dirCamara(), j = this.jugador;
    const distCam = cam.distanceTo(new THREE.Vector3(j.pos.x, j.pos.y + j.alturaOjos, j.pos.z));
    const r = this.mundo.colision.rayo(cam.x, cam.y, cam.z, dir.x, dir.y, dir.z, distCam + 8);
    const id = r.col >= 0 ? Construccion.idDeColisionador(this.mundo.colision.cols[r.col].pieza) : -1;
    return { p: id >= 0 ? this.obra.piezas.get(id) : undefined, col: r.col, punto: cam.clone().addScaledVector(dir, r.t) };
  }

  /** Entra a editar la pieza propia que hay bajo la mira. */
  private entrarEdicion() {
    const { p, col } = this.piezaApuntada();
    if (!p) { this.hudInv.aviso(col >= 0 && this.mundo.colision.cols[col].pieza >= 0 ? "Solo puedes editar tus construcciones" : "Apunta a una de tus construcciones"); return; }
    if (!this.competidores[p.dueno]?.aliado(this.yo)) { this.hudInv.aviso("Solo puedes editar tus construcciones o las de tu equipo"); return; }
    this.modoPrevio = this.modo === "construir" ? "construir" : "armas";
    this.modo = "editar";
    this.editando = { pieza: p, marcas: Array.isArray(p.edicion) ? 0 : p.edicion, camino: [], arrastre: null, ultima: -1 };
    this.rejilla.abrir(p.hueco);
    if (p.hueco.tipo === "rampa" || p.hueco.tipo === "cono") this.vistaObra.transparente = p.id;
  }

  /** Sale de la edición; si aplicar, guarda lo marcado (si es una edición válida). */
  private salirEdicion(aplicar: boolean) {
    const ed = this.editando;
    if (ed && aplicar) {
      const esRampa = ed.pieza.hueco.tipo === "rampa";
      const nueva = esRampa ? ed.camino : ed.marcas;
      const cambia = esRampa ? ed.camino.length > 0 : ed.marcas !== ed.pieza.edicion;
      if (cambia) {
        const err = this.obra.editar(ed.pieza.id, nueva);
        if (err) this.hudInv.aviso(err);
      }
    }
    this.editando = null;
    this.vistaObra.transparente = -1;
    this.rejilla.cerrar();
    if (this.modo === "editar") this.modo = this.modoPrevio;
  }

  /** Tecla asignada a una acción (para los avisos). */
  private t(a: Accion) { return this.entrada.tecla(a, " o "); }

  /** Dirección de la cámara (hacia donde apunta la mira). */
  private dirCamara(): THREE.Vector3 { return this.esc.camara.getWorldDirection(new THREE.Vector3()); }

  /** Dispara desde el jugador hacia el punto que hay bajo la mira. */
  private disparar(d: Disparo) {
    const cam = this.esc.camara.position, dir = this.dirCamara(), j = this.jugador;
    // las balas siguen la línea de la mira: salen del punto de esa línea que está a la altura del jugador
    const ojo = new THREE.Vector3(j.pos.x, j.pos.y + j.alturaOjos, j.pos.z);
    const ini = cam.clone().addScaledVector(dir, Math.max(0, ojo.sub(cam).dot(dir)));
    this.dispararDesde(this.yo, ini, dir, d);
  }

  /** Crea las balas de un disparo desde un punto y en una dirección (con la dispersión del arma). */
  private dispararDesde(c: Competidor, o: { x: number; y: number; z: number }, dir: { x: number; y: number; z: number }, d: Disparo) {
    const ox = o.x, oy = o.y, oz = o.z;
    const base = new THREE.Vector3(dir.x, dir.y, dir.z);
    // base ortonormal para la dispersión
    const u = new THREE.Vector3().crossVectors(base, new THREE.Vector3(0, 1, 0)).normalize(), w = new THREE.Vector3().crossVectors(u, base);
    for (let k = 0; k < d.perdigones; k++) {
      const a = this.az.rango(0, Math.PI * 2), m = d.dispersion * Math.sqrt(this.az.sig());
      const v = base.clone().addScaledVector(u, Math.cos(a) * m).addScaledVector(w, Math.sin(a) * m).normalize();
      this.proy.disparar(c.p, ox, oy, oz, v.x, v.y, v.z, d.velocidad, d.alcance, d.dano, d.cabeza, d.estructura);
    }
    this.oir(d.perdigones > 1 ? "escopeta" : "fusil", ox, oy, oz);
    this.ruido(c, PERCEPCION.disparo);
  }

  /** Golpe de pico del jugador: desde la cámara, hacia la mira. */
  private golpePico() {
    const cam = this.esc.camara.position, dir = this.dirCamara(), j = this.jugador;
    const distCam = cam.distanceTo(new THREE.Vector3(j.pos.x, j.pos.y + j.alturaOjos, j.pos.z));
    this.golpe(this.yo, cam, dir, distCam + PICO.alcance);
  }

  /** Golpe de pico: rompe piezas y saca materiales (también de árboles y rocas). */
  private golpe(c: Competidor, o: { x: number; y: number; z: number }, dir: { x: number; y: number; z: number }, alcance: number) {
    const r = this.mundo.colision.rayo(o.x, o.y, o.z, dir.x, dir.y, dir.z, alcance);
    if (r.col < 0) return;
    const px = o.x + dir.x * r.t, py = o.y + dir.y * r.t, pz = o.z + dir.z * r.t;
    this.ruido(c, PERCEPCION.pico);
    let mat: IdMaterial | null = this.mundo.naturales.get(r.col) ?? null;
    const pieza = this.mundo.colision.cols[r.col].pieza;
    const idObra = Construccion.idDeColisionador(pieza);
    if (idObra >= 0) { this.obra.danar(idObra, PICO.dano); this.oir("pico", px, py, pz); return; }
    if (mat === "madera" || mat === "piedra") {
      if (this.destruccion.danarNatural(r.col, mat, PICO.dano) === 0) this.oir("rotura", px, py, pz);
    }
    if (pieza >= 0) {
      mat = this.destruccion.material(pieza);
      if (!mat) { this.oir("vacio", px, py, pz); return; }
      const resto = this.destruccion.danar(pieza, PICO.dano);
      if (resto === 0) this.oir("rotura", px, py, pz);
    }
    if (!mat) return;
    const n = this.az.entero(PICO.materiales[0], PICO.materiales[1]);
    c.inv.recoger({ tipo: "material", material: mat, cantidad: n });
    this.oir("pico", px, py, pz);
    if (c === this.yo) this.hudInv.numero(px, py, pz, n, "material", `+${n} <img src="${rutaImagen(MATERIALES[mat].img)}">`);
  }

  /** Aplica los impactos del tick: daño a jugadores (sumando perdigones) y a piezas. */
  private aplicarImpactos() {
    for (const im of this.impactos) {
      if (im.tipo === "mundo" && im.col >= 0) {
        const pieza = this.mundo.colision.cols[im.col].pieza;
        const nat = this.mundo.naturales.get(im.col);
        if (nat && this.destruccion.danarNatural(im.col, nat, im.dano) === 0) this.oir("rotura", im.x, im.y, im.z);
        const idObra = Construccion.idDeColisionador(pieza);
        if (idObra >= 0) this.obra.danar(idObra, im.dano);
        if (pieza >= 0 && this.destruccion.danar(pieza, im.dano) === 0) this.oir("rotura", im.x, im.y, im.z);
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
      a.v.atacante = a.atk; a.v.tDano = this.tiempoPartida;
      if (a.atk === this.yo) this.hudInv.numero(a.x, a.y, a.z, a.dano, a.cabeza ? "cabeza" : escudo ? "escudo" : "cuerpo");
      if (a.v === this.yo) this.hud.golpe(Math.round(hecho));
      if (a.atk === this.yo || a.v === this.yo) this.sonido.tocar(a.cabeza ? "cabeza" : escudo ? "escudo" : "impacto");
      if (!a.v.vivo) this.eliminar(a.v, a.atk);
    }
    this.impactos.length = 0;
  }

  /** Recoge un objeto del suelo. Si es un arma y no cabe, la cambia por la que se lleva en la mano. */
  private recoger(o: ObjetoSuelo) {
    if (!this.inv.cabe(o.obj)) {
      if (this.inv.sel < 0) return;
      const fuera = this.inv.sacar(this.inv.sel)!;
      this.botin.soltar(fuera, o.x, o.y, o.z);
    }
    const sel = this.inv.sel;
    const resto = this.inv.recoger(o.obj);
    this.botin.quitar(o);
    if (resto) this.botin.soltar(resto, o.x, o.y, o.z);
    // al recoger un arma o curación con el pico en la mano, se pasa a ella
    if (sel < 0 && (o.obj.tipo === "arma" || o.obj.tipo === "cura")) {
      const i = this.inv.casillas.findIndex((c) => c !== null && c.tipo === o.obj.tipo);
      if (i >= 0 && o.obj.tipo === "arma") this.inv.seleccionar(i);
    }
    this.sonido.tocar("recoger");
  }

  /** Coloca al jugador sobre la superficie más alta libre en (x, z). */
  private soltarEn(x: number, z: number) {
    const col = this.mundo.colision;
    let y = col.superficie(x, z, 200);
    // evitar aparecer dentro de un edificio: buscar un punto con hueco libre
    for (let r = 0; r < 30 && col.techo(x, z, y + 0.1) < y + 2.2; r += 2) { x += 2; y = col.superficie(x, z, 200); }
    const p = this.jugador;
    p.pos.x = p.prev.x = x; p.pos.z = p.prev.z = z; p.pos.y = p.prev.y = y + 0.05;
    p.vel.x = p.vel.y = p.vel.z = 0;
  }

  iniciar() {
    const bucle = () => { this.frame(); requestAnimationFrame(bucle); };
    requestAnimationFrame(bucle);
  }

  private frame() {
    const ahora = performance.now();
    const dt = Math.min(0.1, (ahora - this.ultimo) / 1000);
    this.ultimo = ahora;
    this.tiempo += dt;
    const e = this.entrada;

    if (e.pulsada("camaraLibre")) {
      this.libre = !this.libre;
      if (this.libre) {
        this.camLibre.pos.copy(this.esc.camara.position);
        this.camLibre.yaw = this.camTP.yaw; this.camLibre.pitch = this.camTP.pitch;
      }
    }
    if (e.pulsada("controles")) { e.capturar(false); this.panelControles.abrir(); }
    // si se vuelve a capturar el ratón con el panel abierto (clic en el juego), se cierra
    if (e.bloqueado && this.panelControles.abierto) this.panelControles.cerrar();
    if (e.pulsada("depuracion")) this.hud.alternarDepuracion();
    if (e.pulsada("reiniciar")) this.nuevaPartida();
    if (e.pulsada("torneo")) {
      const orden = Object.keys(TORNEOS) as IdTorneo[];
      this.torneo = orden[(orden.indexOf(this.torneo) + 1) % orden.length];
      this.nuevaPartida();
      this.hudInv.aviso(`${TORNEOS[this.torneo].nombre}: ${TORNEOS[this.torneo].descripcion}`);
    }
    if (e.pulsada("formato")) { this.duos = !this.duos; this.nuevaPartida(); this.hudInv.aviso(this.duos ? "Dúos: vas con " + this.yo.companero!.nombre : "Solos"); }
    if (e.pulsada("teletransporte") && !this.libre) {
      this.aBordo = false;
      this.jugador.aire = "no";
      this.indiceSpot = (this.indiceSpot + 1) % this.destinos.length;
      const d = this.destinos[this.indiceSpot];
      this.soltarEn(d.x + 3, d.z + 3);
    }

    // inventario
    if (e.pulsada("inventario")) e.capturar(!this.hudInv.alternarPanel());
    const enTierra = !this.aBordo && this.jugador.aire === "no" && this.jugador.vivo;
    if (enTierra) {
      // cambiar a armas sale de construir (y aplica la edición en curso)
      const aArmas = e.pulsada("pico") || e.pulsada("siguiente") || e.pulsada("anterior") ||
        (["casilla1", "casilla2", "casilla3", "casilla4", "casilla5"] as const).some((a) => e.pulsada(a));
      if (aArmas && this.modo !== "armas") {
        if (this.editando) this.salirEdicion(true);
        this.modo = "armas";
      }
      for (const t of ["muro", "suelo", "rampa", "cono"] as const) if (e.pulsada(t)) {
        if (this.editando) this.salirEdicion(true);
        this.modo = "construir";
        this.piezaSel = t;
      }
      if (e.pulsada("editar")) {
        if (this.editando) this.salirEdicion(true);
        else this.entrarEdicion();
      }
      if (this.modo === "construir" && e.pulsada("apuntar")) {
        const orden: IdMaterial[] = ["madera", "piedra", "metal"];
        this.materialSel = orden[(orden.indexOf(this.materialSel) + 1) % 3];
      }
      if (e.pulsada("pico")) this.inv.seleccionar(-1);
      (["casilla1", "casilla2", "casilla3", "casilla4", "casilla5"] as const).forEach((a, i) => { if (e.pulsada(a)) this.inv.seleccionar(i); });
      if (e.pulsada("siguiente") || e.pulsada("anterior")) {
        const paso = e.pulsada("siguiente") ? 1 : 5;
        this.inv.seleccionar(((this.inv.sel + 1 + paso) % 6) - 1);
      }
    }
    // recoger / abrir cofres (munición y materiales se recogen solos al pasar por encima)
    let aviso = "";
    this.yoUsaVan = false;
    if (enTierra) {
      const j = this.jugador;
      for (const o of [...this.botin.suelo]) if ((o.obj.tipo === "municion" || o.obj.tipo === "material") && Math.hypot(o.x - j.pos.x, o.y - j.pos.y, o.z - j.pos.z) < 1.3) this.recoger(o);
      const cofre = this.botin.cofreCercano(j.pos.x, j.pos.y, j.pos.z);
      const obj = cofre ? null : this.botin.cercano(j.pos.x, j.pos.y, j.pos.z);
      const van = this.yo.tarjeta ? this.reboot.cercana(j.pos.x, j.pos.z) : null;
      if (van && Reboot.distancia(van, j.pos.x, j.pos.z) < REBOOT.radio) {
        aviso = van.usando === this.yo ? `Reapareciendo a <b>${this.yo.tarjeta!.nombre}</b>… ${Math.ceil(REBOOT.uso - van.progreso)} s`
          : `Mantén <b>${this.t("interactuar")}</b> para reaparecer a <b>${this.yo.tarjeta!.nombre}</b>`;
        if (e.mantenida("interactuar")) this.yoUsaVan = true;
      } else if (cofre) {
        aviso = `Pulsa <b>${this.t("interactuar")}</b> para abrir el cofre`;
        if (e.pulsada("interactuar")) { this.botin.abrir(cofre, this.az); this.sonido.tocar("cofre"); }
      } else if (obj) {
        const lleno = !this.inv.cabe(obj.obj);
        aviso = lleno && this.inv.sel < 0 ? `Inventario lleno · elige una casilla para cambiarla por <b>${nombreObjeto(obj.obj)}</b>`
          : `Pulsa <b>${this.t("interactuar")}</b> para ${lleno ? "cambiar por" : "recoger"} <b>${nombreObjeto(obj.obj)}</b>`;
        if (e.pulsada("interactuar")) this.recoger(obj);
      }
    }

    const [mx, my] = e.raton();
    const adelante = (e.mantenida("adelante") ? 1 : 0) - (e.mantenida("atras") ? 1 : 0);
    const derecha = (e.mantenida("derecha") ? 1 : 0) - (e.mantenida("izquierda") ? 1 : 0);
    if (this.libre) {
      this.camLibre.girar(mx, my);
      this.camLibre.mover(adelante, derecha, (e.mantenida("subir") ? 1 : 0) - (e.mantenida("bajar") ? 1 : 0), e.mantenida("sprint"), dt);
      this.mando = mandoVacio();
      this.mando.yaw = this.jugador.yaw;
    } else {
      const enMano = this.inv.actual;
      this.apuntando = enTierra && this.modo === "armas" && e.bloqueado && enMano?.tipo === "arma" && this.inv.recargando === 0 && e.mantenida("apuntar");
      const sens = this.fov / 75;   // al apuntar con zoom, el ratón gira menos
      this.camTP.girar(mx * sens, my * sens);
      this.mando = {
        adelante, derecha, saltar: e.mantenida("saltar"), sprint: e.mantenida("sprint") && !this.apuntando, agachar: e.mantenida("agachar"),
        yaw: this.camTP.yaw, pitch: this.camTP.pitch,
      };
    }

    // simulación con paso fijo
    this.acumulado += dt;
    let n = 0;
    const vivo = this.jugador.vivo;
    if (!vivo) this.mando = { ...mandoVacio(), yaw: this.mando.yaw, pitch: this.mando.pitch };
    while (this.acumulado >= DT && n < 6) {
      this.transporte.paso(DT);
      if (this.aBordo) {
        // a bordo: el jugador viaja colgado bajo la góndola; salta con Saltar o al acabar la ruta
        const b = this.transporte.posicion(), j = this.jugador;
        j.pos.x = j.prev.x = Math.min(Math.max(b.x, 1), this.mundo.datos.json.tamano - 1);
        j.pos.z = j.prev.z = Math.min(Math.max(b.z, 1), this.mundo.datos.json.tamano - 1);
        j.pos.y = j.prev.y = b.y - 3;
        const dentroMapa = b.x > 2 && b.z > 2 && b.x < this.mundo.datos.json.tamano - 2 && b.z < this.mundo.datos.json.tamano - 2;
        if ((dentroMapa && this.transporte.puedeSaltar && e.pulsada("saltar")) || this.transporte.terminado) {
          this.aBordo = false;
          j.saltarDelTransporte(this.transporte.vx * 0.4, this.transporte.vz * 0.4);
        }
      } else if (this.jugador.vivo) this.jugador.paso(this.mando, this.mundo.colision, DT);
      // bots
      const ctx = this.contextoBots();
      for (const b of this.bots) this.pasoBot(b, ctx);
      // armas, pico y curaciones
      const disparar = enTierra && this.modo === "armas" && e.bloqueado && !this.libre && e.mantenida("disparar");
      this.obra.paso(DT);
      const accion = this.inv.paso(DT, { disparar, recargar: enTierra && this.modo === "armas" && e.pulsada("recargar") && n === 0, apuntar: this.apuntando, moviendo: this.jugador.velocidadHorizontal > 1 || !this.jugador.enSuelo }, this.jugador);
      if (accion === "pico") { this.golpePico(); this.modelo.golpear(); }
      else if (accion) this.disparar(accion);
      this.proy.paso(DT, this.mundo.colision, this.competidores.filter((c) => c.enJuego).map((c) => c.p), this.impactos,
        this.duos ? (a, b) => !!this.porPersonaje.get(a)?.aliado(this.porPersonaje.get(b)!) : undefined);
      this.aplicarImpactos();
      this.tormenta.paso(DT);
      this.tiempoPartida += DT;
      // daño de la tormenta: una vez por segundo mientras se esté fuera del círculo (el primero, tras 1 s dentro)
      for (const c of this.competidores) {
        if (!c.enJuego || !this.tormenta.fuera(c.p.pos.x, c.p.pos.z)) { c.relojTormenta = 0; continue; }
        c.relojTormenta += DT;
        if (c.relojTormenta < 1) continue;
        c.relojTormenta -= 1;
        c.p.danar(this.tormenta.dano, true);
        if (c === this.yo) this.hud.golpe(this.tormenta.dano);
        if (!c.vivo) this.eliminar(c, null);
      }
      // surge: daño a los que van por debajo
      if (!this.ganador) for (const v of this.surge.paso(DT, this.tormenta, this.competidores.map((c) => c.p))) {
        const c = this.porPersonaje.get(v as Personaje)!;
        if (c === this.yo) this.hud.golpe(SURGE_DANO);
        if (!c.vivo) this.eliminar(c, null, "ha caído por el surge");
      }
      // reboot: tarjetas y furgonetas
      if (this.yoUsaVan) this.usandoVan.add(this.yo);
      for (const { quien, f } of this.reboot.paso(DT, this.tiempoPartida, this.competidores, (c) => this.usandoVan.has(c)))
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
        for (const c of this.competidores) if (c.enJuego && c.p.enSuelo && c.p.velocidadHorizontal > 1.5)
          this.ruido(c, c.p.velocidadHorizontal > 6 ? PERCEPCION.pasosSprint : PERCEPCION.pasos);
      }
      while (this.ruidos.length && this.ruidos[0].t < this.tiempoPartida - 1) this.ruidos.shift();

      this.acumulado -= DT;
      n++;
    }
    if (n === 6) this.acumulado = 0;
    const alfa = this.acumulado / DT;

    // render
    const p = interpolar(this.jugador, alfa);
    const pv = new THREE.Vector3(p.x, p.y, p.z);
    this.modelo.actualizar(this.jugador, pv, dt);
    this.modelo.raiz.visible = !this.aBordo;
    this.modelo.sostener(enTierra && this.modo === "armas" ? (this.inv.actual ?? "pico") : null);
    // en caída libre el cuerpo va tumbado hacia delante; con el paracaídas, de pie y con la vela encima
    const j = this.jugador;
    this.modelo.raiz.rotation.x = j.aire === "caida" ? -1.25 : 0;
    this.modelo.raiz.rotation.order = "YXZ";
    this.paracaidas.visible = j.aire === "planeo";
    this.paracaidas.position.copy(pv);
    this.paracaidas.rotation.y = this.modelo.raiz.rotation.y;
    // dirigible
    const b = this.transporte.posicion();
    this.dirigible.visible = this.transporte.t < this.transporte.duracion + 8;
    this.dirigible.position.set(b.x + this.transporte.vx * Math.max(0, this.transporte.t - this.transporte.duracion), b.y + 1, b.z + this.transporte.vz * Math.max(0, this.transporte.t - this.transporte.duracion));
    this.dirigible.rotation.y = this.transporte.yaw;
    for (const h of this.dirigible.userData.helices as THREE.Object3D[]) h.rotation.z += dt * 12;

    const cam = this.esc.camara;
    this.camTP.distancia = this.aBordo ? 34 : j.aire !== "no" ? 7 : this.apuntando ? 1.7 : 3.1;
    // zoom al apuntar
    const manoAhora = this.inv.actual;
    const fovObj = this.apuntando && manoAhora?.tipo === "arma" ? ARMAS[manoAhora.arma].zoom : 75;
    this.fov += (fovObj - this.fov) * Math.min(1, dt * 14);
    if (Math.abs(cam.fov - this.fov) > 0.01) { cam.fov = this.fov; cam.updateProjectionMatrix(); }
    const tipoMira = this.libre || !enTierra ? "nada" : this.modo !== "armas" ? "cura" : !manoAhora ? "pico" : manoAhora.tipo === "arma" ? manoAhora.arma : "cura";
    this.construirYEditar(enTierra, dt);
    this.hudInv.mira(tipoMira, tipoMira === "escopeta" || tipoMira === "fusil" ? this.inv.dispersion() : 0, this.fov, window.innerHeight, dt);
    if (this.libre) this.camLibre.colocar(cam);
    else {
      // eliminado en dúos: la cámara sigue al compañero
      const comp = this.yo.companero;
      const foco = !this.yo.vivo && comp?.enJuego ? (() => { const q = interpolar(comp.p, alfa); return new THREE.Vector3(q.x, q.y, q.z); })() : pv;
      this.camTP.colocar(cam, this.aBordo ? new THREE.Vector3(b.x, b.y - 2, b.z) : foco, this.jugador.alturaOjos, this.mundo.colision, dt);
    }
    this.esc.seguirSombras(this.libre ? cam.position.clone().add(new THREE.Vector3(0, 0, -40).applyEuler(cam.rotation)) : pv);
    this.agua.actualizar(this.tiempo);
    uViento.value = this.tiempo;
    actualizarNaturaleza(cam.position.x, cam.position.z);
    this.muro.actualizar(this.tormenta, this.tiempo);
    this.anillo.actualizar(this.tormenta);
    for (const n of this.destruccion.rotasNaturales) ocultarNatural(n.x, n.z);
    this.destruccion.rotasNaturales.length = 0;
    if (this.destruccion.rotas.length) { this.roturas.ocultar(this.destruccion.rotas); this.destruccion.rotas.length = 0; }
    this.vistaBotin!.actualizar(this.tiempo, cam);
    this.vistaReboot.actualizar(this.tiempo);
    this.vistaProy.actualizar();
    for (const b of this.bots) {
      const c = b.c, q = c.p;
      const ver = c.enJuego && Math.hypot(q.pos.x - cam.position.x, q.pos.z - cam.position.z) < 220;
      b.modelo.raiz.visible = ver;
      b.paracaidas.visible = ver && q.aire === "planeo";
      if (!ver) continue;
      const pos = interpolar(q, alfa), v = new THREE.Vector3(pos.x, pos.y, pos.z);
      b.modelo.actualizar(q, v, dt);
      b.modelo.sostener(q.aire === "no" ? (c.inv.actual ?? "pico") : null);
      b.modelo.raiz.rotation.order = "YXZ";
      b.modelo.raiz.rotation.x = q.aire === "caida" ? -1.25 : 0;
      b.paracaidas.position.copy(v);
      b.paracaidas.rotation.y = b.modelo.raiz.rotation.y;
    }
    this.esc.dibujar(cam);
    this.hudInv.actualizar(dt, cam, window.innerWidth, window.innerHeight);
    // vida de las construcciones dañadas cercanas
    const barras: { x: number; y: number; z: number; vida: number; max: number }[] = [];
    for (const d of this.destruccion.danadas.values())
      if (Math.hypot(d.x - j.pos.x, d.y - j.pos.y, d.z - j.pos.z) < 9) barras.push(d);
    // y de las construcciones de los jugadores (también mientras se construyen)
    for (const p of this.obra.piezas.values()) {
      if (p.progreso >= 1 && p.dano <= 0) continue;
      const c = cajaHueco(p.hueco), x = (c[0] + c[3]) / 2, y = (c[1] + c[4]) / 2, z = (c[2] + c[5]) / 2;
      if (Math.hypot(x - j.pos.x, y - j.pos.y, z - j.pos.z) < 9) barras.push({ x, y, z, vida: Math.max(0, vidaPieza(p)), max: p.vidaMax });
    }
    if (this.obra.rotas.length) { for (const r of this.obra.rotas) this.sonido.tocar("rotura", Math.hypot(r.x - j.pos.x, r.z - j.pos.z)); this.obra.rotas.length = 0; }
    // botón "G Editar" sobre la pieza propia apuntada (y se ilumina, para saber cuál se va a editar)
    let editable: { x: number; y: number; z: number } | null = null;
    this.vistaObra.resaltada = -1;
    if (enTierra && !this.libre && this.modo !== "editar" && this.obra.piezas.size) {
      const { p, punto } = this.piezaApuntada();
      if (p && p.dueno === 0) {
        const c = cajaHueco(p.hueco);
        editable = { x: (c[0] + c[3]) / 2, y: (c[1] + c[4]) / 2, z: (c[2] + c[5]) / 2 };
        if (p.hueco.tipo !== "muro") editable = { x: punto.x, y: punto.y + 0.6, z: punto.z };
        this.vistaObra.resaltada = p.id;
      }
    }
    this.hudInv.editable(editable, this.esc.camara, innerWidth, innerHeight);
    this.vistaObra.actualizar();
    this.hudInv.obra(this.modo === "construir" ? this.piezaSel : this.modo === "editar" ? "editar" : null, this.materialSel, dt);
    this.hudInv.estructuras(barras, cam, window.innerWidth, window.innerHeight);

    this.hud.actualizar(dt, this.jugador, this.libre, this.mundo, e.bloqueado || this.hudInv.abierto, this.esc.renderer.info.render);
    const vivos = this.competidores.filter((c) => c.vivo).length;
    // surge: estado y above / below del jugador
    let surge = "";
    if (this.surge.estado !== "no" && this.yo.vivo) {
      const m = margenSurge(this.competidores.map((c) => c.p), this.jugador, this.surge.limite);
      const txt = m === Infinity ? "" : m >= 0 ? ` · <span class="above">above ${Math.round(m)}</span>` : ` · <span class="below">below ${Math.round(-m)}</span>`;
      surge = `<div class="surge ${this.surge.estado}">${this.surge.estado === "activo" ? "SURGE ACTIVO" : "AVISO DE SURGE"} (${this.surge.limite})${txt}</div>`;
    }
    // torneo y puntos del equipo en esta partida (eliminaciones y, al acabar, el puesto)
    const equipo = this.competidores.filter((c) => c.aliado(this.yo));
    const pts = equipo.reduce((s, c) => s + c.kills, 0) * PUNTOS.eliminacion + (this.yo.puesto ? puntosPuesto(this.duos, this.yo.puesto) : 0);
    surge = `<div class="sub">${TORNEOS[this.torneo].nombre} · ${this.duos ? "dúos" : "solos"} · <b>${pts} pts</b></div>` + surge;
    this.hud.partida(this.jugador, this.tormenta, this.tiempoPartida, cam.position.x, cam.position.z, vivos, this.yo.kills, surge);
    const comp = this.yo.companero;
    this.hud.companero(comp ? {
      nombre: comp.nombre, vida: comp.p.vida, escudo: comp.p.escudo,
      estado: comp.vivo ? (comp.aBordo ? "en el dirigible" : comp.tarjeta ? "lleva tu tarjeta" : "") : this.reboot.tarjetas.some((k) => k.de === comp) ? "tarjeta en el suelo" : comp.puesto ? "eliminado" : "esperando reboot",
    } : null);
    const ganamos = this.ganador !== null && this.ganador.aliado(this.yo);
    const esperando = !this.yo.vivo && !this.yo.puesto && !!comp?.vivo;
    this.hud.resultado(ganamos ? `<b>¡Victoria!</b><span>${this.duos ? "Habéis" : "Has"} ganado la partida · pulsa <b>${this.t("reiniciar")}</b> para jugar otra vez</span>`
      : esperando ? `<b>Has sido eliminado</b><span>${this.reboot.tarjetas.some((k) => k.de === this.yo) ? "Tu tarjeta está en el suelo: " + comp!.nombre + " puede recogerla" : comp!.tarjeta === this.yo ? comp!.nombre + " lleva tu tarjeta a una furgoneta" : "Sin tarjeta: sigues a " + comp!.nombre}</span>`
      : !this.yo.vivo ? `<b>Has sido eliminado</b><span>Puesto #${this.yo.puesto} · ${this.yo.kills} eliminaciones · pulsa <b>${this.t("reiniciar")}</b> para jugar otra vez</span>` : null);
    this.hud.indicacion(this.aBordo
      ? (this.transporte.puedeSaltar ? `Pulsa <b>${this.t("saltar")}</b> para saltar del dirigible` : "Preparando el salto…")
      : j.aire === "caida" ? `Pulsa <b>${this.t("saltar")}</b> para abrir el paracaídas · mira hacia abajo y avanza para caer en picado` : aviso);
    e.finFrame();
  }
}
