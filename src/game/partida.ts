import { actualizarNaturaleza } from "../render/naturaleza";
import { uViento } from "../render/vegetacion";
// Partida con gráficos: dibuja la simulación (sim/simulacion.ts) y pone delante al humano (modo jugador) o al
// coach (modo coach: cámaras de espectador, velocidades y órdenes). También lleva el torneo de varias partidas,
// el HUD completo, las estadísticas y la simulación rápida.

import * as THREE from "three";
import { DT } from "../data/fisica";
import { Mundo } from "../world/mundo";
import { Mando, mandoVacio, interpolar } from "../sim/personaje";
import { Escena } from "../render/escena";
import { ModeloJugador } from "../render/modeloJugador";
import { Agua } from "../render/terreno";
import { Entrada, Accion } from "./entrada";
import { CamaraTerceraPersona, CamaraLibre } from "./camara";
import { Hud } from "../hud/hud";
import { MuroTormenta, AnilloZona } from "../render/tormenta";
import { crearDirigible, crearParacaidas } from "../render/transporte";
import { Inventario, Disparo } from "../sim/inventario";
import { ObjetoSuelo } from "../sim/botin";
import { VistaBotin, VistaProyectiles, VistaRoturas } from "../render/botin";
import { MallasPiezas } from "../render/piezas";
import { MallasModelos } from "../render/modelos";
import { HudInventario } from "../hud/inventarioHud";
import { PanelControles } from "../hud/controlesHud";
import { Construccion, vidaPieza, cajaHueco, PiezaC } from "../sim/construccion";
import { VistaConstruccion, Fantasma, RejillaEdicion } from "../render/construccion";
import { TipoPieza, COSTE, TURBO } from "../data/construccion";
import { ocultarNatural, restaurarNaturales } from "../render/registroNatural";
import { Sonidos } from "../hud/sonido";
import { PICO, nombreObjeto, IdMaterial, MATERIALES, rutaImagen, ARMAS } from "../data/objetos";
import { Competidor } from "../sim/competidor";
import { TORNEOS, IdTorneo, PUNTOS, puntosPuesto } from "../data/torneo";
import { PERCEPCION, REBOOT, JUGADOR_SIMULADO, PERSONALIDADES } from "../data/bots";
import { Config, cargarConfig, guardarConfig, validarConfig, aplicarPuntos, plantilla } from "../data/config";
import { Menu } from "../menu/menu";
import { borrarProgreso } from "./progreso";
import { margenSurge } from "../sim/surge";
import { Reboot } from "../sim/reboot";
import { VistaReboot } from "../render/reboot";
import { apuntarPartida } from "./progreso";
import { Simulacion, SonidoSim, OpcionesSim } from "../sim/simulacion";
import { Clasificacion, ResultadoPartida } from "../sim/clasificacion";
import { Ordenes, ClaveOrden, ordenesBase, probObedecer, CLAVES_ORDEN } from "../sim/ordenes";
import { apuntarEstadisticas, estadisticas, borrarEstadisticas } from "./estadisticas";
import { Minimapa, fondoMapa, MarcasMapa } from "../hud/minimapa";
import { BarraCoach, PanelOrdenes, PanelClasificacion } from "../hud/coachHud";
import { SimRapida, Avance } from "./simRapida";
import { FASES } from "../data/tormenta";
import { Azar } from "../core/mates";

const CLAVE_TORNEO = "stf5_torneo";
const CLAVE_ORDENES = "stf5_ordenes";

type CamaraCoach = "seguir" | "aerea" | "libre" | "auto";
const NOMBRE_CAMARA: Record<CamaraCoach, string> = { seguir: "seguir", aerea: "aérea", libre: "libre", auto: "automática" };
const VELOCIDADES = [1, 2, 4];

export class Partida {
  private sim: Simulacion;
  private camTP = new CamaraTerceraPersona();
  private camLibre = new CamaraLibre();
  private libre = false;
  private acumulado = 0;
  private ultimo = performance.now();
  private tiempo = 0;
  private mando: Mando = mandoVacio();
  private indiceSpot = 0;
  private destinos: { nombre: string; x: number; z: number }[];
  private muro = new MuroTormenta();
  private anillo!: AnilloZona;
  private dirigible = crearDirigible();
  /** Modelo y paracaídas de cada competidor (por id). */
  private vistas: { modelo: ModeloJugador; paracaidas: THREE.Object3D }[] = [];
  private vistaReboot: VistaReboot;
  /** Configuración en uso (la del menú): modo, formato, torneo, jugadores y puntos. */
  private config: Config;
  /** Formato: solos o dúos. */
  private get duos() { return this.config.duos; }
  /** Tipo de torneo: decide cuánto arriesgan los bots. */
  private get torneo(): IdTorneo { return this.config.torneo; }
  /** Modo coach: tu jugador es un bot al que das órdenes y miras con cámaras de espectador. */
  private get coach() { return this.config.modo === "coach"; }
  private menu!: Menu;
  /** Con el menú abierto la partida se para. */
  private pausada = false;
  private clasif: Clasificacion;
  private ultimoResultado: ResultadoPartida | null = null;
  private ordenes: Ordenes = ordenesBase();
  private camCoach: CamaraCoach = "seguir";
  private seguido = 0;
  private tSeguido = 0;
  private tSinSeguido = 0;
  private velocidad = 1;
  /** Último disparo de cada competidor (para la cámara automática). */
  private ultimoDisparo = new Map<Competidor, number>();
  /** El jugador mantiene E junto a la furgoneta este frame. */
  private yoUsaVan = false;
  private vistaBotin?: VistaBotin;
  private vistaProy: VistaProyectiles;
  private roturas: VistaRoturas;
  private hudInv: HudInventario;
  private panelControles: PanelControles;
  private minimapa: Minimapa;
  private barraCoach: BarraCoach;
  private panelOrdenes: PanelOrdenes;
  private panelClasif: PanelClasificacion;
  private simRapida = new SimRapida();
  private avanceSim: Avance | null = null;
  private sonido = new Sonidos();
  private az = new Azar(4321);
  private apuntando = false;
  // avisos de fase y surge
  private faseVista = -1;
  private estadoVisto = "";
  private surgeVisto = "no";
  // construcción y edición (humano)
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

  /** Tú (modo jugador) o tu jugador (modo coach). */
  private get yo() { return this.sim.competidores[0]; }
  private get jugador() { return this.yo.p; }
  private get inv(): Inventario { return this.yo.inv; }
  private get aBordo() { return this.yo.aBordo; }
  private set aBordo(v: boolean) { this.yo.aBordo = v; }
  private get competidores() { return this.sim.competidores; }
  /** A quién se mira: tú, o el jugador que sigue la cámara del coach. */
  private get foco(): Competidor { return this.coach ? this.competidores[this.seguido] ?? this.yo : this.yo; }

  constructor(private mundo: Mundo, private esc: Escena, private agua: Agua, private entrada: Entrada, private hud: Hud,
    mallas: { piezas: MallasPiezas; modelos: MallasModelos }) {
    // configuración del menú, torneo guardado (se sigue donde se dejó si es de esta configuración) y órdenes del coach
    this.config = cargarConfig();
    aplicarPuntos(this.config.puntos);
    let guardado: Clasificacion | null = null;
    try {
      const j = JSON.parse(localStorage.getItem(CLAVE_TORNEO) ?? "null");
      guardado = Clasificacion.desdeJson(j);
      const c = this.config;
      if (!guardado || guardado.torneo !== c.torneo || guardado.duos !== c.duos || !!j.coach !== this.coach || guardado.total !== c.partidas) guardado = null;
      const o = JSON.parse(localStorage.getItem(CLAVE_ORDENES) ?? "null");
      if (o) this.ordenes = { ...ordenesBase(), ...o };
    } catch { /* sin guardado */ }
    this.clasif = guardado ?? new Clasificacion(this.torneo, this.duos, this.config.partidas);
    this.sim = new Simulacion(mundo, this.opcionesSim(false));
    this.conectarEventos();
    this.vistaReboot = new VistaReboot(this.sim.reboot);
    esc.escena.add(this.vistaReboot.grupo);
    this.vistaObra = new VistaConstruccion(this.sim.obra);
    this.vistaProy = new VistaProyectiles(this.sim.proy);
    this.roturas = new VistaRoturas(mallas.piezas, mallas.modelos);
    const raiz = document.getElementById("hud")!;
    const delante = () => ({ x: this.jugador.pos.x - Math.sin(this.jugador.yaw) * 1.2, y: this.jugador.pos.y, z: this.jugador.pos.z - Math.cos(this.jugador.yaw) * 1.2 });
    this.hudInv = new HudInventario(raiz, () => this.foco.inv, {
      soltarCasilla: (i) => { const o = this.inv.sacar(i); if (o) { const d = delante(); this.sim.botin.soltar(o, d.x, d.y, d.z); } },
      soltarMunicion: (m, n) => {
        n = Math.min(n, this.inv.municion[m]); if (n <= 0) return;
        this.inv.municion[m] -= n; const d = delante(); this.sim.botin.soltar({ tipo: "municion", municion: m, cantidad: n }, d.x, d.y, d.z);
      },
      soltarMaterial: (m, n) => {
        n = Math.min(n, this.inv.materiales[m]); if (n <= 0) return;
        this.inv.materiales[m] -= n; const d = delante(); this.sim.botin.soltar({ tipo: "material", material: m, cantidad: n }, d.x, d.y, d.z);
      },
    });
    // controles: panel para cambiarlos, y la ayuda y las etiquetas siguen a las teclas asignadas
    this.panelControles = new PanelControles(raiz, entrada, () => {});
    hud.alPulsarControles(() => this.panelControles.alternar());
    const ponerTeclas = () => { hud.ayudaControles((a) => entrada.tecla(a)); this.hudInv.teclas((a) => entrada.teclaCorta(a)); };
    entrada.alCambiar.push(ponerTeclas);
    ponerTeclas();
    // minimapa, modo coach y clasificación
    const fondo = fondoMapa(mundo);
    const tam = mundo.datos.json.tamano;
    this.minimapa = new Minimapa(raiz, fondo, tam);
    this.barraCoach = new BarraCoach(raiz);
    this.panelOrdenes = new PanelOrdenes(raiz, fondo, tam, (k, v) => this.cambiarOrden(k, v), () => this.cerrarPaneles(true));
    this.panelClasif = new PanelClasificacion(raiz, () => this.simular(), () => this.nuevoTorneo(), () => this.cerrarPaneles(true));
    this.sim.ponerOrdenes(this.coach ? this.ordenes : null);

    const j = mundo.datos.json;
    this.destinos = j.spots.map((s) => ({ nombre: s.nombre, x: s.x, z: s.z }));
    this.rehacerVistas();
    // menú del prototipo (se abre al arrancar y con su tecla)
    this.menu = new Menu(raiz, () => this.config, {
      empezar: (c) => { this.aplicarConfig(c); this.cerrarMenu(); },
      continuar: () => this.cerrarMenu(),
      controles: () => this.panelControles.abrir(),
      estadoTorneo: () => this.clasif.jugadas > 0 || this.sim.tiempo > 1
        ? `${this.clasif.terminado ? "Torneo terminado" : "Torneo en curso"}: ${TORNEOS[this.torneo].nombre} · ${this.duos ? "dúos" : "solos"} · ${this.coach ? "coach" : "jugador"} · ${this.clasif.jugadas} de ${this.clasif.total} partidas jugadas` : "",
      borrar: (que) => this.borrarDatos(que),
    });
    hud.alPulsarMenu(() => this.abrirMenu());
    const inicio = this.destinos[1] ?? { x: 300, z: 300 };
    this.soltarEn(inicio.x + 4, inicio.z + 4);
    this.camTP.yaw = Math.PI * 0.75;
    const ter = mundo.datos.terreno;
    // el anillo sigue el terreno y el agua
    this.anillo = new AnilloZona((x, z) => Math.max(ter.altura(x, z), ter.nivelAgua(x, z), 0));
    esc.escena.add(this.muro.malla, this.anillo.malla, this.dirigible, this.vistaProy.malla,
      this.vistaObra.grupo, this.fantasma.malla, this.rejilla.grupo);
    this.nuevaPartida(true);
  }

  /** Lo que pasa en la simulación y se ve u oye aquí. */
  private conectarEventos() {
    const mio = (c: Competidor | null) => !!c && c.aliado(this.yo);
    this.sim.ev = {
      sonido: (s, x, y, z) => this.oir(s, x, y, z),
      eliminacion: (v, por, texto) => this.hud.eliminacion(texto, mio(v) || mio(por)),
      dano: (v, atk, dano, hecho, cabeza, escudo, x, y, z) => {
        const f = this.foco;
        if (atk === f) this.hudInv.numero(x, y, z, dano, cabeza ? "cabeza" : escudo ? "escudo" : "cuerpo");
        if (v === f) this.hud.golpe(Math.round(hecho));
        if (atk === f || v === f) this.sonido.tocar(cabeza ? "cabeza" : escudo ? "escudo" : "impacto");
      },
      danoAmbiente: (c, n) => { if (c === this.foco) this.hud.golpe(n); },
      material: (c, n, mat, x, y, z) => { if (c === this.foco) this.hudInv.numero(x, y, z, n, "material", `+${n} <img src="${rutaImagen(MATERIALES[mat].img)}">`); },
      golpePico: (c) => this.vistas[c.id]?.modelo.golpear(),
      reaparece: (c) => {
        if (c === this.yo && !this.coach) { if (this.editando) this.salirEdicion(false); this.modo = "armas"; }
        this.hud.eliminacion(`<b>${c.nombre}</b> ha vuelto con el reboot`, mio(c));
      },
      fin: () => this.alAcabarPartida(),
    };
  }

  // ------------------------------------------------------------------ partidas y torneo

  /** Siguiente partida del torneo (si el torneo ya ha terminado, empieza otro; al arrancar se conserva para verlo). */
  private nuevaPartida(arranque = false) {
    if (this.clasif.terminado && !arranque) this.nuevoTorneo(false);
    const semilla = (Math.random() * 1e9) | 0;
    this.sim.nuevaPartida(semilla);
    this.ultimoResultado = null;
    this.ultimoDisparo.clear();
    this.camTP.yaw = this.sim.transporte.yaw + Math.PI / 2;
    this.camTP.pitch = -0.35;
    this.faseVista = -1; this.estadoVisto = ""; this.surgeVisto = "no";
    this.seguido = 0; this.tSeguido = 0;
    // edificios enteros, sin construcciones y botín nuevo
    if (this.editando) this.salirEdicion(false);
    this.modo = "armas";
    this.roturas.restaurar();
    restaurarNaturales();
    if (this.vistaBotin) { this.esc.escena.remove(this.vistaBotin.grupo); this.vistaBotin.liberar(); }
    this.vistaBotin = new VistaBotin(this.sim.botin);
    this.esc.escena.add(this.vistaBotin.grupo);
    this.hud.anuncio(`${TORNEOS[this.torneo].nombre} · partida ${this.clasif.jugadas + 1} de ${this.clasif.total}<small>${this.duos ? "Dúos" : "Solos"} · ${this.coach ? "modo coach: entrenas a " + this.yo.nombre : "modo jugador"}</small>`, 5);
  }

  /** Opciones de la simulación según la configuración (simulada: en el modo jugador te sustituye un bot). */
  private opcionesSim(simulada: boolean): OpcionesSim {
    const { cero, resto } = plantilla(this.config);
    if (this.coach) return { cero, resto, duos: this.duos, torneo: this.torneo };
    if (simulada) return { cero: { ...JUGADOR_SIMULADO, nombre: this.config.nombre }, resto, duos: this.duos, torneo: this.torneo };
    return { cero: null, humano: this.config.nombre, resto, duos: this.duos, torneo: this.torneo };
  }

  /** Modelos de los 20 con los colores de cada uno (el 0: tú, o el jugador que entrenas). */
  private rehacerVistas() {
    for (const v of this.vistas) this.esc.escena.remove(v.modelo.raiz, v.paracaidas);
    this.vistas = [];
    const { cero, resto } = plantilla(this.config);
    for (let i = 0; i < 20; i++) {
      const b = i === 0 ? (this.coach ? cero : null) : resto[i - 1];
      const modelo = b ? new ModeloJugador({ piel: [0xd9a77e, 0xb5835a, 0x8d5a3b, 0xf0c8a0][i % 4], camiseta: b.camiseta, pantalon: b.pantalon, botas: 0x231f1c, pelo: b.pelo }) : new ModeloJugador();
      const paracaidas = crearParacaidas();
      this.esc.escena.add(modelo.raiz, paracaidas);
      this.vistas.push({ modelo, paracaidas });
    }
  }

  /** Aplica una configuración (del menú o de los atajos) y empieza un torneo nuevo con ella. */
  private aplicarConfig(c: Config) {
    this.config = validarConfig(c);
    guardarConfig(this.config);
    aplicarPuntos(this.config.puntos);
    if (this.editando) this.salirEdicion(false);
    if (this.hudInv.abierto) this.hudInv.alternarPanel();
    this.libre = false;
    this.velocidad = 1;
    this.sim.configurar(this.opcionesSim(false));
    this.conectarEventos();
    this.sim.ponerOrdenes(this.coach ? this.ordenes : null);
    this.rehacerVistas();
    this.nuevoTorneo();
  }

  private abrirMenu() {
    this.cerrarPaneles(false);
    this.panelControles.cerrar();
    this.entrada.capturar(false);
    this.entrada.pausada = true;
    this.pausada = true;
    this.menu.abrir();
  }

  private cerrarMenu() {
    this.menu.cerrar();
    this.entrada.pausada = false;
    this.pausada = false;
    this.ultimo = performance.now();
  }

  /** Lo abre el propio arranque. */
  mostrarMenu() { this.abrirMenu(); }

  private borrarDatos(que: "estadisticas" | "progreso" | "todo") {
    if (que === "estadisticas") borrarEstadisticas();
    else if (que === "progreso") borrarProgreso();
    else {
      try { for (const k of Object.keys(localStorage)) if (k.startsWith("stf5_")) localStorage.removeItem(k); } catch { /* nada */ }
      location.reload();
    }
  }

  /** Torneo nuevo con el formato, tipo y modo actuales. */
  private nuevoTorneo(empezar = true) {
    if (this.simRapida.enMarcha) this.simRapida.cancelar();
    this.clasif = new Clasificacion(this.torneo, this.duos, this.config.partidas);
    this.guardarTorneo();
    if (empezar) this.nuevaPartida();
  }

  private guardarTorneo() {
    try { localStorage.setItem(CLAVE_TORNEO, JSON.stringify({ ...this.clasif.aJson(), coach: this.coach })); } catch { /* sin almacenamiento */ }
  }

  /** Al acabar una partida: a la clasificación, a las estadísticas y al progreso (spots y compenetración). */
  private alAcabarPartida() {
    const r = this.sim.resultado(false);
    this.ultimoResultado = r;
    this.clasif.anadir(r);
    this.guardarTorneo();
    apuntarEstadisticas(r);
    const pr = this.sim.datosProgreso();
    apuntarPartida(pr.caidas, pr.duos);
    const g = this.sim.ganador;
    if (g) this.hud.anuncio(`${Clasificacion.nombreEquipo(r, g.equipo)} gana la partida<small>${this.clasif.terminado ? "¡Torneo terminado! Mira la clasificación" : "Partida " + this.clasif.jugadas + " de " + this.clasif.total + " terminada"}</small>`, 6);
  }

  /** Nombre del equipo propio (como sale en la clasificación). */
  private nombreMiEquipo(): string {
    return this.competidores.filter((c) => c.aliado(this.yo)).map((c) => c.nombre).join(" / ");
  }

  /** Simula sin gráficos las partidas que quedan del torneo (o un torneo entero si ya ha terminado). */
  private simular() {
    if (this.simRapida.enMarcha) { this.simRapida.cancelar(); this.avanceSim = null; return; }
    if (this.clasif.terminado) this.nuevoTorneo(false);
    const n = this.clasif.total - this.clasif.jugadas;
    const clasif = this.clasif;
    this.simRapida.ejecutar(n, this.opcionesSim(true), this.coach ? this.ordenes : null,
      (r, pr) => {
        if (clasif !== this.clasif) return;
        this.clasif.anadir(r);
        this.guardarTorneo();
        apuntarEstadisticas(r);
        apuntarPartida(pr.caidas, pr.duos);
      },
      (a) => { this.avanceSim = a; }).then(() => {
      this.avanceSim = null;
      if (clasif === this.clasif && this.clasif.terminado) this.hud.anuncio("Torneo simulado<small>Ya tienes la clasificación final</small>", 5);
    });
  }

  // ------------------------------------------------------------------ modo coach

  private cambiarModo() {
    this.aplicarConfig({ ...this.config, modo: this.coach ? "jugador" : "coach" });
    this.hudInv.aviso(this.coach ? `Modo coach: entrenas a ${this.yo.nombre} · ${this.t("ordenes")} órdenes` : "Modo jugador");
  }

  private cambiarOrden<K extends ClaveOrden>(k: K, v: Ordenes[K]) {
    this.ordenes = { ...this.ordenes, [k]: v };
    this.sim.ponerOrdenes(this.ordenes, k);
    try { localStorage.setItem(CLAVE_ORDENES, JSON.stringify(this.ordenes)); } catch { /* sin almacenamiento */ }
  }

  /** Jugadores que se pueden seguir (vivos), en orden. */
  private seguibles(): Competidor[] { return this.competidores.filter((c) => c.vivo); }

  private cambiarSeguido(paso: number) {
    const l = this.seguibles();
    if (!l.length) return;
    const i = l.findIndex((c) => c.id === this.seguido);
    this.seguido = l[((i < 0 ? 0 : i + paso) % l.length + l.length) % l.length].id;
    this.tSeguido = 0;
    if (this.camCoach === "auto" || this.camCoach === "libre") this.camCoach = "seguir";
  }

  /** Cámara automática: va a la pelea más reciente (y se queda al menos 4 s en cada una). */
  private elegirAccion(dt: number) {
    this.tSeguido += dt;
    const t = this.sim.tiempo;
    const accion = (c: Competidor) => Math.max(c.tDano, this.ultimoDisparo.get(c) ?? -99, c.atacante?.vivo && c.tDano > t - 3 ? c.tDano : -99);
    const actual = this.competidores[this.seguido];
    const ocupado = actual?.vivo && accion(actual) > t - 3;
    if (actual?.vivo && (this.tSeguido < 4 || ocupado)) return;
    let mejor: Competidor | null = null, tm = t - 6;
    for (const c of this.competidores) if (c.enJuego && accion(c) > tm) { tm = accion(c); mejor = c; }
    // sin peleas: el jugador entrenado (o cualquiera que siga vivo)
    mejor ??= this.yo.vivo ? this.yo : this.competidores.find((c) => c.aliado(this.yo) && c.vivo) ?? this.seguibles()[0] ?? null;
    if (mejor && mejor.id !== this.seguido) { this.seguido = mejor.id; this.tSeguido = 0; }
  }

  // ------------------------------------------------------------------ humano

  /** Coloca una pieza del humano. */
  private colocarPiezaHumano(h: ReturnType<Construccion["objetivo"]>): boolean {
    if (!this.sim.obra.colocar(h, this.materialSel, 0)) return false;
    this.inv.materiales[this.materialSel] -= COSTE;
    this.yo.marcador.materiales += COSTE;
    this.sim.ruido(this.yo, PERCEPCION.construir);
    return true;
  }

  /** Toca un sonido con el volumen según la distancia al que se mira (o a la cámara). */
  private oir(s: SonidoSim, x: number, _y: number, z: number) {
    const o = this.libre || this.coach ? this.esc.camara.position : this.jugador.pos;
    const d = Math.hypot(x - o.x, z - o.z);
    if (d < 140) this.sonido.tocar(s, d);
  }

  /** Colocar piezas (turbo build con el clic mantenido) y marcar casillas al editar. Se llama una vez por frame. */
  private construirYEditar(enTierra: boolean, dt: number) {
    const e = this.entrada, j = this.jugador, obra = this.sim.obra;
    this.tTurbo -= dt;
    if (!enTierra && this.modo !== "armas") { if (this.editando) this.salirEdicion(false); this.modo = "armas"; }
    // fantasma y colocación
    if (this.modo === "construir") {
      const mats = this.inv.materiales;
      if (mats[this.materialSel] < COSTE) {
        const otro = (["madera", "piedra", "metal"] as IdMaterial[]).find((m) => mats[m] >= COSTE);
        if (otro) this.materialSel = otro;
      }
      const h = obra.objetivo(this.piezaSel, j.pos.x, j.pos.y, j.pos.z, this.camTP.yaw, this.camTP.pitch);
      const hayMat = mats[this.materialSel] >= COSTE;
      const valido = hayMat && obra.puedeColocar(h);
      this.fantasma.mostrar(h, valido);
      if (e.bloqueado && e.mantenida("disparar") && this.tTurbo <= 0) {
        if (valido && this.colocarPiezaHumano(h)) {
          this.sonido.tocar("recargar");
          this.tTurbo = TURBO.intervalo;
        } else if (e.pulsada("disparar") && !hayMat) this.hudInv.aviso("No tienes materiales");
      }
    } else this.fantasma.mostrar(null, false);
    // edición
    const ed = this.editando;
    if (this.modo === "editar" && ed) {
      if (!obra.piezas.has(ed.pieza.id)) { this.salirEdicion(false); return; }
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
        obra.editar(ed.pieza.id, esRampa ? [] : 0);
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
    return { p: id >= 0 ? this.sim.obra.piezas.get(id) : undefined, col: r.col, punto: cam.clone().addScaledVector(dir, r.t) };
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
        const err = this.sim.obra.editar(ed.pieza.id, nueva);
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
    this.sim.dispararDesde(this.yo, ini, dir, d);
  }

  /** Golpe de pico del jugador: desde la cámara, hacia la mira. */
  private golpePico() {
    const cam = this.esc.camara.position, dir = this.dirCamara(), j = this.jugador;
    const distCam = cam.distanceTo(new THREE.Vector3(j.pos.x, j.pos.y + j.alturaOjos, j.pos.z));
    this.sim.golpe(this.yo, cam, dir, distCam + PICO.alcance);
  }

  /** Recoge un objeto del suelo. Si es un arma y no cabe, la cambia por la que se lleva en la mano. */
  private recoger(o: ObjetoSuelo) {
    const botin = this.sim.botin;
    if (!this.inv.cabe(o.obj)) {
      if (this.inv.sel < 0) return;
      const fuera = this.inv.sacar(this.inv.sel)!;
      botin.soltar(fuera, o.x, o.y, o.z);
    }
    const sel = this.inv.sel;
    const resto = this.inv.recoger(o.obj);
    botin.quitar(o);
    if (resto) botin.soltar(resto, o.x, o.y, o.z);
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

  /** Lo que hace el humano dentro de cada tick de la simulación. */
  private ganchosHumano(enTierra: boolean, primero: boolean) {
    const e = this.entrada, sim = this.sim;
    return {
      mover: () => {
        const j = this.jugador;
        if (this.aBordo) {
          // a bordo: el jugador viaja colgado bajo la góndola; salta con Saltar o al acabar la ruta
          const b = sim.transporte.posicion(), tam = this.mundo.datos.json.tamano;
          j.pos.x = j.prev.x = Math.min(Math.max(b.x, 1), tam - 1);
          j.pos.z = j.prev.z = Math.min(Math.max(b.z, 1), tam - 1);
          j.pos.y = j.prev.y = b.y - 3;
          const dentroMapa = b.x > 2 && b.z > 2 && b.x < tam - 2 && b.z < tam - 2;
          if ((dentroMapa && sim.transporte.puedeSaltar && e.pulsada("saltar")) || sim.transporte.terminado) {
            this.aBordo = false;
            j.saltarDelTransporte(sim.transporte.vx * 0.4, sim.transporte.vz * 0.4);
          }
        } else if (j.vivo) j.paso(this.mando, this.mundo.colision, DT);
        if (this.yoUsaVan) sim.usandoVan.add(this.yo);
      },
      armas: () => {
        const disparar = enTierra && this.modo === "armas" && e.bloqueado && !this.libre && e.mantenida("disparar");
        const accion = this.inv.paso(DT, { disparar, recargar: enTierra && this.modo === "armas" && e.pulsada("recargar") && primero, apuntar: this.apuntando, moviendo: this.jugador.velocidadHorizontal > 1 || !this.jugador.enSuelo }, this.jugador);
        if (accion === "pico") { this.golpePico(); this.vistas[0].modelo.golpear(); }
        else if (accion) this.disparar(accion);
      },
    };
  }

  /** Teclado y ratón del humano en este frame (inventario, construcción, recoger…). Devuelve el aviso contextual. */
  private entradaJugador(dt: number, enTierra: boolean): string {
    const e = this.entrada;
    if (e.pulsada("teletransporte") && !this.libre) {
      this.aBordo = false;
      this.jugador.aire = "no";
      this.indiceSpot = (this.indiceSpot + 1) % this.destinos.length;
      const d = this.destinos[this.indiceSpot];
      this.soltarEn(d.x + 3, d.z + 3);
    }
    if (e.pulsada("inventario")) e.capturar(!this.hudInv.alternarPanel());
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
    const botin = this.sim.botin;
    if (enTierra) {
      const j = this.jugador;
      for (const o of [...botin.suelo]) if ((o.obj.tipo === "municion" || o.obj.tipo === "material") && Math.hypot(o.x - j.pos.x, o.y - j.pos.y, o.z - j.pos.z) < 1.3) this.recoger(o);
      const cofre = botin.cofreCercano(j.pos.x, j.pos.y, j.pos.z);
      const obj = cofre ? null : botin.cercano(j.pos.x, j.pos.y, j.pos.z);
      const van = this.yo.tarjeta ? this.sim.reboot.cercana(j.pos.x, j.pos.z) : null;
      if (van && Reboot.distancia(van, j.pos.x, j.pos.z) < REBOOT.radio) {
        aviso = van.usando === this.yo ? `Reapareciendo a <b>${this.yo.tarjeta!.nombre}</b>… ${Math.ceil(REBOOT.uso - van.progreso)} s`
          : `Mantén <b>${this.t("interactuar")}</b> para reaparecer a <b>${this.yo.tarjeta!.nombre}</b>`;
        if (e.mantenida("interactuar")) this.yoUsaVan = true;
      } else if (cofre) {
        aviso = `Pulsa <b>${this.t("interactuar")}</b> para abrir el cofre`;
        if (e.pulsada("interactuar")) { botin.abrir(cofre, this.az); this.sonido.tocar("cofre"); }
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
    if (!this.jugador.vivo) this.mando = { ...mandoVacio(), yaw: this.mando.yaw, pitch: this.mando.pitch };
    return aviso;
  }

  /** Teclado y ratón del coach: cámaras, jugador seguido, velocidad y paneles. */
  private entradaCoach(dt: number) {
    const e = this.entrada;
    if (e.pulsada("vistaCoach")) {
      const orden: CamaraCoach[] = ["seguir", "aerea", "libre", "auto"];
      this.camCoach = orden[(orden.indexOf(this.camCoach) + 1) % orden.length];
      if (this.camCoach === "libre") { this.camLibre.pos.copy(this.esc.camara.position); this.camLibre.yaw = this.camTP.yaw; this.camLibre.pitch = this.camTP.pitch; }
      this.hudInv.aviso("Cámara: " + NOMBRE_CAMARA[this.camCoach]);
    }
    if (e.pulsada("jugadorSiguiente")) this.cambiarSeguido(1);
    if (e.pulsada("jugadorAnterior")) this.cambiarSeguido(-1);
    if (e.pulsada("velocidad")) this.velocidad = VELOCIDADES[(VELOCIDADES.indexOf(this.velocidad) + 1) % VELOCIDADES.length];
    if (e.pulsada("ordenes")) this.alternarPanel(this.panelOrdenes);
    // si muere el que se sigue, al cabo de un momento se pasa a su compañero o a otro
    const f = this.competidores[this.seguido];
    if (!f?.vivo) {
      if ((this.tSinSeguido += dt) > 2.5) {
        this.tSinSeguido = 0;
        const sig = this.competidores.find((c) => c.vivo && f && c.aliado(f)) ?? (this.yo.vivo ? this.yo : this.seguibles()[0]);
        if (sig) { this.seguido = sig.id; this.tSeguido = 0; }
      }
    } else this.tSinSeguido = 0;
    if (this.camCoach === "auto") this.elegirAccion(dt);
    const [mx, my] = e.raton();
    if (this.camCoach === "libre") {
      const adelante = (e.mantenida("adelante") ? 1 : 0) - (e.mantenida("atras") ? 1 : 0);
      const derecha = (e.mantenida("derecha") ? 1 : 0) - (e.mantenida("izquierda") ? 1 : 0);
      this.camLibre.girar(mx, my);
      this.camLibre.mover(adelante, derecha, (e.mantenida("subir") ? 1 : 0) - (e.mantenida("bajar") ? 1 : 0), e.mantenida("sprint"), dt);
    } else this.camTP.girar(mx, my);
  }

  private alternarPanel(p: PanelOrdenes | PanelClasificacion) {
    const abrir = !p.abierto;
    this.cerrarPaneles(false);
    if (abrir) { p.abrir(); this.entrada.capturar(false); }
  }

  private cerrarPaneles(capturar: boolean) {
    this.panelOrdenes.cerrar();
    this.panelClasif.cerrar();
    if (capturar) this.entrada.capturar(true);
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
    const e = this.entrada, sim = this.sim;

    // con el menú abierto la partida está parada (solo se dibuja)
    if (this.pausada) {
      e.raton();
      this.dibujar(dt, this.acumulado / DT, false, "");
      e.finFrame();
      return;
    }
    if (e.pulsada("menu")) { this.abrirMenu(); e.finFrame(); return; }
    // teclas de partida (en los dos modos)
    if (e.pulsada("camaraLibre") && !this.coach) {
      this.libre = !this.libre;
      if (this.libre) {
        this.camLibre.pos.copy(this.esc.camara.position);
        this.camLibre.yaw = this.camTP.yaw; this.camLibre.pitch = this.camTP.pitch;
      }
    }
    if (e.pulsada("controles")) { e.capturar(false); this.cerrarPaneles(false); this.panelControles.abrir(); }
    // si se vuelve a capturar el ratón con un panel abierto (clic en el juego), se cierra
    if (e.bloqueado && this.panelControles.abierto) this.panelControles.cerrar();
    if (e.bloqueado && (this.panelOrdenes.abierto || this.panelClasif.abierto)) this.cerrarPaneles(false);
    if (e.pulsada("depuracion")) this.hud.alternarDepuracion();
    if (e.pulsada("reiniciar")) this.nuevaPartida();
    if (e.pulsada("torneo")) {
      const orden = Object.keys(TORNEOS) as IdTorneo[];
      this.aplicarConfig({ ...this.config, torneo: orden[(orden.indexOf(this.torneo) + 1) % orden.length] });
      this.hudInv.aviso(`${TORNEOS[this.torneo].nombre}: ${TORNEOS[this.torneo].descripcion}`);
    }
    if (e.pulsada("formato")) {
      this.aplicarConfig({ ...this.config, duos: !this.duos });
      this.hudInv.aviso(this.duos ? "Dúos: " + (this.coach ? this.yo.nombre + " va" : "vas") + " con " + this.yo.companero!.nombre : "Solos");
    }
    if (e.pulsada("coach")) this.cambiarModo();
    if (e.pulsada("clasificacion")) this.alternarPanel(this.panelClasif);
    if (e.pulsada("minimapa")) this.minimapa.alternar();

    const enTierra = !this.coach && !this.aBordo && this.jugador.aire === "no" && this.jugador.vivo;
    let aviso = "";
    if (this.coach) this.entradaCoach(dt);
    else aviso = this.entradaJugador(dt, enTierra);

    // simulación con paso fijo (en el modo coach, a x1, x2 o x4)
    const vel = this.coach ? this.velocidad : 1;
    this.acumulado += dt * vel;
    let n = 0;
    const max = 6 * vel;
    while (this.acumulado >= DT && n < max) {
      sim.tick(this.coach ? undefined : this.ganchosHumano(enTierra, n === 0));
      for (const r of sim.ruidos) if (r.radio === PERCEPCION.disparo && r.t >= sim.tiempo - DT * 1.5) this.ultimoDisparo.set(r.autor, r.t);
      this.acumulado -= DT;
      n++;
    }
    if (n === max) this.acumulado = 0;
    const alfa = this.acumulado / DT;
    this.dibujar(dt, alfa, enTierra, aviso);
    e.finFrame();
  }

  /** Avisos de cambio de fase y de surge (arriba en el centro). */
  private avisosFase() {
    const t = this.sim.tormenta, s = this.sim.surge;
    const fase = Math.min(t.fase + 1, FASES.length);
    if (t.estado !== this.estadoVisto || t.fase !== this.faseVista) {
      if (this.estadoVisto !== "") {
        if (t.estado === "cierre") this.hud.anuncio(`La tormenta se está cerrando<small>Fase ${fase} de ${FASES.length}</small>`);
        else if (t.estado === "espera") this.hud.anuncio(`Fase ${fase}: nueva zona segura<small>Se cierra en ${Math.ceil(t.restante)} s · daño ${t.dano}/s</small>`);
        else if (t.estado === "final") this.hud.anuncio(`La tormenta se ha cerrado del todo`);
      }
      this.estadoVisto = t.estado; this.faseVista = t.fase;
    }
    if (s.estado !== this.surgeVisto) {
      if (s.estado === "aviso") this.hud.anuncio(`AVISO DE SURGE<small>Límite: ${s.limite} jugadores · los que menos daño lleven sufrirán el surge</small>`);
      else if (s.estado === "activo") this.hud.anuncio(`<span class="rojo">SURGE ACTIVO</span><small>Por encima de ${s.limite} vivos: 25 de daño cada 5 s a los de abajo</small>`);
      this.surgeVisto = s.estado;
    }
  }

  private dibujar(dt: number, alfa: number, enTierra: boolean, aviso: string) {
    const sim = this.sim, cam = this.esc.camara, foco = this.foco, fp = foco.p;
    // modelos de todos los competidores
    for (const c of this.competidores) {
      const v = this.vistas[c.id], q = c.p;
      const humano = c.id === 0 && !this.coach;
      const ver = c.enJuego && (humano || Math.hypot(q.pos.x - cam.position.x, q.pos.z - cam.position.z) < 220);
      v.modelo.raiz.visible = ver;
      v.paracaidas.visible = ver && q.aire === "planeo";
      if (!ver) continue;
      const pos = interpolar(q, alfa), pv = new THREE.Vector3(pos.x, pos.y, pos.z);
      v.modelo.actualizar(q, pv, dt);
      v.modelo.sostener(humano ? (enTierra && this.modo === "armas" ? (this.inv.actual ?? "pico") : null) : q.aire === "no" ? (c.inv.actual ?? "pico") : null);
      // en caída libre el cuerpo va tumbado hacia delante; con el paracaídas, de pie y con la vela encima
      v.modelo.raiz.rotation.order = "YXZ";
      v.modelo.raiz.rotation.x = q.aire === "caida" ? -1.25 : 0;
      v.paracaidas.position.copy(pv);
      v.paracaidas.rotation.y = v.modelo.raiz.rotation.y;
    }
    // dirigible
    const tr = sim.transporte, b = tr.posicion();
    this.dirigible.visible = tr.t < tr.duracion + 8;
    this.dirigible.position.set(b.x + tr.vx * Math.max(0, tr.t - tr.duracion), b.y + 1, b.z + tr.vz * Math.max(0, tr.t - tr.duracion));
    this.dirigible.rotation.y = tr.yaw;
    for (const h of this.dirigible.userData.helices as THREE.Object3D[]) h.rotation.z += dt * 12;

    // cámara
    const fq = interpolar(fp, alfa), fv = new THREE.Vector3(fq.x, fq.y, fq.z);
    if (this.coach) {
      this.fov += (75 - this.fov) * Math.min(1, dt * 8);
      if (Math.abs(cam.fov - this.fov) > 0.01) { cam.fov = this.fov; cam.updateProjectionMatrix(); }
      if (this.camCoach === "libre") this.camLibre.colocar(cam);
      else if (this.camCoach === "aerea") {
        const alto = foco.aBordo ? 160 : 95;
        const x = foco.aBordo ? b.x : fv.x, z = foco.aBordo ? b.z : fv.z, y = foco.aBordo ? b.y : fv.y;
        cam.position.lerp(new THREE.Vector3(x + Math.sin(this.camTP.yaw) * 20, y + alto, z + Math.cos(this.camTP.yaw) * 20), Math.min(1, dt * 4));
        cam.rotation.set(-1.35, this.camTP.yaw, 0, "YXZ");
      } else {
        this.camTP.distancia = foco.aBordo ? 34 : fp.aire !== "no" ? 8 : 5;
        this.camTP.colocar(cam, foco.aBordo ? new THREE.Vector3(b.x, b.y - 2, b.z) : fv, fp.alturaOjos, this.mundo.colision, dt);
      }
      this.fantasma.mostrar(null, false);
      this.hudInv.mira("nada", 0, this.fov, window.innerHeight, dt);
    } else {
      const j = this.jugador;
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
        const f = !this.yo.vivo && comp?.enJuego ? (() => { const q = interpolar(comp.p, alfa); return new THREE.Vector3(q.x, q.y, q.z); })() : fv;
        this.camTP.colocar(cam, this.aBordo ? new THREE.Vector3(b.x, b.y - 2, b.z) : f, this.jugador.alturaOjos, this.mundo.colision, dt);
      }
    }
    const libreAhora = this.libre || (this.coach && (this.camCoach === "libre" || this.camCoach === "aerea"));
    this.esc.seguirSombras(libreAhora ? cam.position.clone().add(new THREE.Vector3(0, 0, -40).applyEuler(cam.rotation)) : fv);
    this.agua.actualizar(this.tiempo);
    uViento.value = this.tiempo;
    actualizarNaturaleza(cam.position.x, cam.position.z);
    this.muro.actualizar(sim.tormenta, this.tiempo);
    this.anillo.actualizar(sim.tormenta);
    for (const n of sim.destruccion.rotasNaturales) ocultarNatural(n.x, n.z);
    sim.destruccion.rotasNaturales.length = 0;
    if (sim.destruccion.rotas.length) { this.roturas.ocultar(sim.destruccion.rotas); sim.destruccion.rotas.length = 0; }
    this.vistaBotin!.actualizar(this.tiempo, cam);
    this.vistaReboot.actualizar(this.tiempo);
    this.vistaProy.actualizar();
    this.esc.dibujar(cam);
    this.hudInv.actualizar(dt, cam, window.innerWidth, window.innerHeight);
    // vida de las construcciones dañadas cerca del que se mira
    const barras: { x: number; y: number; z: number; vida: number; max: number }[] = [];
    for (const d of sim.destruccion.danadas.values())
      if (Math.hypot(d.x - fp.pos.x, d.y - fp.pos.y, d.z - fp.pos.z) < 9) barras.push(d);
    for (const p of sim.obra.piezas.values()) {
      if (p.progreso >= 1 && p.dano <= 0) continue;
      const c = cajaHueco(p.hueco), x = (c[0] + c[3]) / 2, y = (c[1] + c[4]) / 2, z = (c[2] + c[5]) / 2;
      if (Math.hypot(x - fp.pos.x, y - fp.pos.y, z - fp.pos.z) < 9) barras.push({ x, y, z, vida: Math.max(0, vidaPieza(p)), max: p.vidaMax });
    }
    if (sim.obra.rotas.length) { for (const r of sim.obra.rotas) this.sonido.tocar("rotura", Math.hypot(r.x - cam.position.x, r.z - cam.position.z)); sim.obra.rotas.length = 0; }
    // botón "G Editar" sobre la pieza propia apuntada (y se ilumina, para saber cuál se va a editar)
    let editable: { x: number; y: number; z: number } | null = null;
    this.vistaObra.resaltada = -1;
    if (enTierra && !this.libre && this.modo !== "editar" && sim.obra.piezas.size) {
      const { p, punto } = this.piezaApuntada();
      if (p && p.dueno === 0) {
        const c = cajaHueco(p.hueco);
        editable = { x: (c[0] + c[3]) / 2, y: (c[1] + c[4]) / 2, z: (c[2] + c[5]) / 2 };
        if (p.hueco.tipo !== "muro") editable = { x: punto.x, y: punto.y + 0.6, z: punto.z };
        this.vistaObra.resaltada = p.id;
      }
    }
    this.hudInv.editable(editable, cam, innerWidth, innerHeight);
    this.vistaObra.actualizar();
    this.hudInv.obra(!this.coach && this.modo === "construir" ? this.piezaSel : !this.coach && this.modo === "editar" ? "editar" : null, this.coach ? foco.materialSel : this.materialSel, dt);
    this.hudInv.estructuras(barras, cam, window.innerWidth, window.innerHeight);
    this.dibujarHud(dt, aviso);
  }

  private dibujarHud(dt: number, aviso: string) {
    const sim = this.sim, e = this.entrada, cam = this.esc.camara, foco = this.foco, fp = foco.p;
    this.hud.coach = this.coach;
    this.hud.actualizar(dt, fp, this.libre, this.mundo, e.bloqueado || this.hudInv.abierto, this.esc.renderer.info.render);
    this.avisosFase();
    const vivos = this.competidores.filter((c) => c.vivo).length;
    // surge (solo si hay aviso o está activo): límite y above / below del que se mira
    const surge = sim.surge.estado !== "no" && foco.vivo
      ? { estado: sim.surge.estado, limite: sim.surge.limite, margen: margenSurge(this.competidores.map((c) => c.p), fp, sim.surge.limite) } : null;
    this.hud.partida(fp, sim.tormenta, cam.position.x, cam.position.z, vivos, foco.kills, surge);
    // PTS en directo: los del torneo y lo que se lleva en esta partida
    const miEquipo = this.nombreMiEquipo();
    const enPartida = this.ultimoResultado ? 0 : sim.puntosEquipo(this.yo.equipo);
    const total = this.clasif.puntosDe(miEquipo) + enPartida;
    const tabla = this.clasif.tabla();
    // puesto provisional en el torneo contando la partida en curso
    const provisional = tabla.filter((f) => f.equipo !== miEquipo).filter((f) => f.pts > total).length + 1;
    this.hud.pts(`<span class="etq">PTS</span><b>${total}</b>${enPartida ? `<span class="mas">+${enPartida}</span>` : ""}<span class="puesto" title="Puesto en el torneo">${provisional}º</span>`);
    // equipo arriba a la izquierda: en el modo jugador, tu compañero; en el coach, tu equipo entero
    const estado = (c: Competidor) => c.vivo ? (c.aBordo ? "en el dirigible" : c.tarjeta ? "lleva una tarjeta" : "") : sim.reboot.tarjetas.some((k) => k.de === c) ? "tarjeta en el suelo" : c.puesto ? "eliminado" : "esperando reboot";
    const miembros = this.competidores.filter((c) => c.aliado(this.yo) && (this.coach || c !== this.yo));
    this.hud.miembros(miembros.map((c) => ({ nombre: c.nombre, vida: c.vivo ? c.p.vida : 0, escudo: c.vivo ? c.p.escudo : 0, kills: c.kills, estado: estado(c), seguido: this.coach && c === foco })));
    // final de partida
    const comp = this.yo.companero;
    const ganamos = sim.ganador !== null && sim.ganador.aliado(this.yo);
    const sig = `pulsa <b>${this.t("reiniciar")}</b> para la siguiente partida · <b>${this.t("clasificacion")}</b> clasificación`;
    if (this.coach) {
      this.hud.resultado(sim.ganador ? `<b>${ganamos ? "¡Victoria de " + this.yo.nombre + "!" : "Gana " + sim.ganador.nombre + (this.duos && sim.ganador.companero ? " / " + sim.ganador.companero.nombre : "")}</b><span>${this.yo.nombre}: puesto #${this.yo.puesto} · ${this.yo.kills} eliminaciones · ${sig}</span>` : null);
      this.hud.indicacion("");
    } else {
      const esperando = !this.yo.vivo && !this.yo.puesto && !!comp?.vivo;
      this.hud.resultado(ganamos ? `<b>¡Victoria!</b><span>${this.duos ? "Habéis" : "Has"} ganado la partida · ${sig}</span>`
        : esperando ? `<b>Has sido eliminado</b><span>${sim.reboot.tarjetas.some((k) => k.de === this.yo) ? "Tu tarjeta está en el suelo: " + comp!.nombre + " puede recogerla" : comp!.tarjeta === this.yo ? comp!.nombre + " lleva tu tarjeta a una furgoneta" : "Sin tarjeta: sigues a " + comp!.nombre}</span>`
        : !this.yo.vivo ? `<b>Has sido eliminado</b><span>Puesto #${this.yo.puesto} · ${this.yo.kills} eliminaciones · ${sig}</span>` : null);
      const j = this.jugador;
      this.hud.indicacion(this.aBordo
        ? (sim.transporte.puedeSaltar ? `Pulsa <b>${this.t("saltar")}</b> para saltar del dirigible` : "Preparando el salto…")
        : j.aire === "caida" ? `Pulsa <b>${this.t("saltar")}</b> para abrir el paracaídas · mira hacia abajo y avanza para caer en picado` : aviso);
    }
    // barra del coach
    this.barraCoach.mostrar(this.coach ? `<span class="etq">COACH</span><b>${foco.nombre}</b> · ${NOMBRE_CAMARA[this.camCoach]} · <b>x${this.velocidad}</b>` : null);
    // minimapa: tu equipo siempre; en el coach, todos
    const marcas: MarcasMapa = {
      tormenta: sim.tormenta, transporte: sim.transporte, competidores: this.competidores, equipo: this.yo.equipo, todos: this.coach,
      seguido: this.coach ? foco : null, camara: { x: cam.position.x, z: cam.position.z, yaw: this.coach && this.camCoach === "libre" ? this.camLibre.yaw : this.libre ? this.camLibre.yaw : this.camTP.yaw },
      caida: this.coach ? this.ordenes.caida : null, nombres: this.coach && this.camCoach === "aerea",
      foco: foco.enJuego ? { x: fp.pos.x, z: fp.pos.z } : null,
    };
    this.minimapa.actualizar(dt, marcas);
    // paneles
    if (this.panelOrdenes.abierto) {
      const equipo = this.competidores.filter((c) => c.aliado(this.yo) && c.esBot);
      this.panelOrdenes.actualizar(dt, this.ordenes, equipo.map((c) => ({
        nombre: c.nombre, disciplina: c.disciplina, personalidad: PERSONALIDADES[c.personalidad].nombre, obedece: c.obedece,
        prob: Object.fromEntries(CLAVES_ORDEN.map((k) => [k, probObedecer(c, k, this.ordenes[k])])) as Record<ClaveOrden, number>,
      })), marcas);
    }
    if (this.panelClasif.abierto) {
      const r = this.ultimoResultado;
      const filas = this.competidores.map((c) => ({
        nombre: c.nombre, equipo: c.equipo, puesto: r ? c.puesto || 1 : c.puesto, kills: c.kills, dano: Math.round(c.marcador.dano), danoSurge: c.marcador.danoSurge,
        materiales: c.marcador.materiales, puntos: c.kills * PUNTOS.eliminacion + (c.puesto ? puntosPuesto(this.duos, c.puesto) : 0),
        equipoNombre: this.competidores.filter((d) => d.equipo === c.equipo).map((d) => d.nombre).join(" / "), vivo: c.vivo,
      })).sort((a, b) => (a.puesto || 0) - (b.puesto || 0) || b.kills - a.kills);
      this.panelClasif.actualizar(dt, {
        titulo: `${TORNEOS[this.torneo].nombre} · ${this.duos ? "dúos" : "solos"}${this.coach ? " · modo coach" : ""}`,
        jugadas: this.clasif.jugadas, total: this.clasif.total, tabla, mio: miEquipo, terminado: this.clasif.terminado,
        partida: { titulo: r ? "Última partida (terminada)" : `Partida en curso · ${vivos} vivos`, filas },
        estadisticas: estadisticas(),
        simulando: this.avanceSim ? { texto: this.avanceSim.texto, fraccion: this.avanceSim.fraccion } : null,
      });
    }
  }
}

