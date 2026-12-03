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
  private relojTormenta = 0;   // acumula tiempo para el daño, que se aplica una vez por segundo
  private tiempoPartida = 0;
  private transporte!: Transporte;
  /** true mientras el jugador va dentro del dirigible. */
  private aBordo = true;
  private dirigible = crearDirigible();
  private paracaidas = crearParacaidas();

  constructor(private mundo: Mundo, private esc: Escena, private agua: Agua, private entrada: Entrada, private hud: Hud) {
    const j = mundo.datos.json;
    this.destinos = j.spots.map((s) => ({ nombre: s.nombre, x: s.x, z: s.z }));
    const inicio = this.destinos[1] ?? { x: 300, z: 300 };
    this.jugador = new Personaje(inicio.x, 0, inicio.z);
    this.soltarEn(inicio.x + 4, inicio.z + 4);
    this.camTP.yaw = Math.PI * 0.75;
    esc.escena.add(this.modelo.raiz);
    const ter = mundo.datos.terreno;
    // el anillo sigue el terreno y el agua
    this.anillo = new AnilloZona((x, z) => Math.max(ter.altura(x, z), ter.nivelAgua(x, z), 0));
    esc.escena.add(this.muro.malla, this.anillo.malla, this.dirigible, this.paracaidas);
    this.nuevaPartida();
  }

  /** Nueva partida: dirigible con ruta nueva, tormenta en espera hasta que todos hayan caído, vida al máximo. */
  private nuevaPartida() {
    const semilla = (Math.random() * 1e9) | 0;
    this.transporte = new Transporte(semilla);
    this.aBordo = true;
    this.jugador.aire = "no";
    // la tormenta no empieza hasta que acaba la ruta y da tiempo a aterrizar
    this.tormenta = new Tormenta(semilla ^ 0x5bd1e995, this.transporte.duracion + 12);
    this.camTP.yaw = this.transporte.yaw + Math.PI / 2;
    this.camTP.pitch = -0.35;
    this.relojTormenta = 0;
    this.tiempoPartida = 0;
    this.jugador.vida = 100;
    this.jugador.escudo = 0;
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
    if (e.pulsada("depuracion")) this.hud.alternarDepuracion();
    if (e.pulsada("reiniciar")) this.nuevaPartida();
    if (e.pulsada("teletransporte") && !this.libre) {
      this.aBordo = false;
      this.jugador.aire = "no";
      this.indiceSpot = (this.indiceSpot + 1) % this.destinos.length;
      const d = this.destinos[this.indiceSpot];
      this.soltarEn(d.x + 3, d.z + 3);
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
      this.camTP.girar(mx, my);
      this.mando = {
        adelante, derecha, saltar: e.mantenida("saltar"), sprint: e.mantenida("sprint"), agachar: e.mantenida("agachar"),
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
      } else this.jugador.paso(this.mando, this.mundo.colision, DT);
      this.tormenta.paso(DT);
      this.tiempoPartida += DT;
      // daño de la tormenta: una vez por segundo mientras se esté fuera del círculo
      if (this.jugador.vivo && this.tormenta.fuera(this.jugador.pos.x, this.jugador.pos.z)) {
        this.relojTormenta += DT;
        if (this.relojTormenta >= 1) { this.relojTormenta -= 1; this.jugador.danar(this.tormenta.dano, true); this.hud.golpe(this.tormenta.dano); }
      } else this.relojTormenta = 0;   // el primer daño llega tras 1 s dentro de la tormenta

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
    this.camTP.distancia = this.aBordo ? 34 : j.aire !== "no" ? 7 : 3.1;
    if (this.libre) this.camLibre.colocar(cam);
    else this.camTP.colocar(cam, this.aBordo ? new THREE.Vector3(b.x, b.y - 2, b.z) : pv, this.jugador.alturaOjos, this.mundo.colision, dt);
    this.esc.seguirSombras(this.libre ? cam.position.clone().add(new THREE.Vector3(0, 0, -40).applyEuler(cam.rotation)) : pv);
    this.agua.actualizar(this.tiempo);
    uViento.value = this.tiempo;
    actualizarNaturaleza(cam.position.x, cam.position.z);
    this.muro.actualizar(this.tormenta, this.tiempo);
    this.anillo.actualizar(this.tormenta);
    this.esc.dibujar(cam);

    this.hud.actualizar(dt, this.jugador, this.libre, this.mundo, e.bloqueado, this.esc.renderer.info.render);
    this.hud.partida(this.jugador, this.tormenta, this.tiempoPartida, cam.position.x, cam.position.z);
    this.hud.indicacion(this.aBordo
      ? (this.transporte.puedeSaltar ? "Pulsa <b>Espacio</b> para saltar del dirigible" : "Preparando el salto…")
      : j.aire === "caida" ? "Pulsa <b>Espacio</b> para abrir el paracaídas · mira hacia abajo y avanza para caer en picado" : "");
    e.finFrame();
  }
}
