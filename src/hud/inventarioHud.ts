// HUD del inventario: barra de casillas (pico + 5), munición y materiales, barra de uso,
// panel del inventario (Tab) para reordenar y soltar, y números de daño en el mundo.

import * as THREE from "three";
import { Inventario, CASILLAS } from "../sim/inventario";
import type { Accion } from "../game/entrada";
import { ARMAS, CURAS, MUNICIONES, MATERIALES, imagenObjeto, nombreObjeto, colorObjeto, rutaImagen, IdMaterial, IdMunicion, Objeto } from "../data/objetos";

export type TipoNumero = "cuerpo" | "cabeza" | "escudo" | "material";

export interface AccionesInventario {
  soltarCasilla(i: number): void;
  soltarMunicion(m: IdMunicion, n: number): void;
  soltarMaterial(m: IdMaterial, n: number): void;
}

export class HudInventario {
  private barra: HTMLDivElement;
  private recursos: HTMLDivElement;
  private uso: HTMLDivElement;
  private usoRelleno: HTMLDivElement;
  private usoTexto: HTMLSpanElement;
  private panel: HTMLDivElement;
  private numeros: HTMLDivElement;
  private marca: HTMLDivElement;
  private lista: { el: HTMLDivElement; pos: THREE.Vector3; t: number; dx: number }[] = [];
  private firma = "";
  private elegida = -1;   // casilla elegida en el panel para intercambiar
  abierto = false;
  private v = new THREE.Vector3();

  constructor(raiz: HTMLElement, private inv: () => Inventario, private acciones: AccionesInventario) {
    const div = (cls: string, html = "") => { const d = document.createElement("div"); d.className = cls; d.innerHTML = html; raiz.appendChild(d); return d; };
    this.numeros = div("numeros-dano");
    this.marca = div("marca-impacto");
    this.miraEl = div("mira2", `<i class="t a"></i><i class="t b"></i><i class="t c"></i><i class="t d"></i><i class="aro"></i><i class="punto"></i>`);
    this.barra = div("barra-inv");
    this.barraObra = div("barra-obra");
    this.avisoEl = div("aviso-obra");
    this.editarEl = div("boton-editar", `<span class="tecla">G</span>Editar`);
    this.editarEl.style.display = "none";
    this.numeros.appendChild(this.editarEl);
    this.recursos = div("recursos");
    this.uso = div("uso", `<div class="uso-barra"><div class="uso-relleno"></div></div><span></span>`);
    this.usoRelleno = this.uso.querySelector(".uso-relleno")!;
    this.usoTexto = this.uso.querySelector("span")!;
    this.panel = div("panel-inv");
    this.panel.addEventListener("contextmenu", (e) => e.preventDefault());
    this.panel.addEventListener("mousedown", (e) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>("[data-accion]");
      if (!el) return;
      e.stopPropagation();
      const a = el.dataset.accion!, k = el.dataset.k!;
      const inv = this.inv();
      if (a === "casilla") {
        const i = Number(k);
        if (e.button === 2) { this.acciones.soltarCasilla(i); this.elegida = -1; }
        else if (this.elegida < 0) this.elegida = inv.casillas[i] ? i : -1;
        else { inv.intercambiar(this.elegida, i); this.elegida = -1; }
      } else if (a === "municion") this.acciones.soltarMunicion(k as IdMunicion, e.button === 2 ? Infinity : MUNICIONES[k as IdMunicion].caja);
      else if (a === "material") this.acciones.soltarMaterial(k as IdMaterial, e.button === 2 ? Infinity : 30);
      this.firma = "";
    });
    this.panel.style.display = "none";
  }

  private barrasEstr: HTMLDivElement[] = [];
  private barraObra: HTMLDivElement;
  private avisoEl: HTMLDivElement;
  private tAviso = 0;
  private editarEl: HTMLDivElement;

  /** Botón "G Editar" sobre la pieza propia apuntada (null = ocultarlo). */
  editable(p: { x: number; y: number; z: number } | null, camara: THREE.Camera, ancho: number, alto: number) {
    if (p) this.v.set(p.x, p.y, p.z).project(camara);
    if (!p || this.v.z > 1 || Math.abs(this.v.x) > 1.1 || Math.abs(this.v.y) > 1.1) { this.editarEl.style.display = "none"; return; }
    this.editarEl.style.display = "";
    this.editarEl.style.transform = `translate(${(this.v.x * 0.5 + 0.5) * ancho}px, ${(-this.v.y * 0.5 + 0.5) * alto}px) translate(-50%, -50%)`;
  }
  private firmaObra = "";
  /** Tecla (corta) asignada a cada acción, para las etiquetas. */
  private tecla: (a: Accion) => string = (a) => a;

  /** Cambian los controles: rehacer las etiquetas de teclas. */
  teclas(t: (a: Accion) => string) {
    this.tecla = t;
    this.firma = this.firmaObra = "";
    this.editarEl.innerHTML = `<span class="tecla">${t("editar")}</span>Editar`;
  }

  /** Mensaje breve en el centro (ediciones no válidas, sin materiales...). */
  aviso(texto: string) { this.avisoEl.textContent = texto; this.tAviso = 1.8; }

  /** Barra de construcción: las 4 piezas con su tecla y el material elegido. modo: null = no se está construyendo. */
  obra(modo: "muro" | "suelo" | "rampa" | "cono" | "editar" | null, material: IdMaterial, dt: number) {
    this.tAviso -= dt;
    this.avisoEl.style.opacity = this.tAviso > 0 ? "1" : "0";
    const firma = modo + material + JSON.stringify(this.inv().materiales);
    if (firma === this.firmaObra) return;
    this.firmaObra = firma;
    this.barraObra.style.display = modo ? "" : "none";
    this.barra.style.opacity = modo ? "0.45" : "1";
    if (!modo) return;
    const ICONO: Record<string, string> = {
      muro: `<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="1"/></svg>`,
      suelo: `<svg viewBox="0 0 24 24"><path d="M2 15 L12 10 L22 15 L12 20 Z"/></svg>`,
      rampa: `<svg viewBox="0 0 24 24"><path d="M3 20 L21 6 L21 20 Z"/></svg>`,
      cono: `<svg viewBox="0 0 24 24"><path d="M3 18 L12 5 L21 18 Z"/></svg>`,
    };
    let h = "";
    for (const t of ["muro", "suelo", "rampa", "cono"] as const) h += `<div class="pieza-obra${modo === t ? " sel" : ""}"><span class="tecla">${this.tecla(t)}</span>${ICONO[t]}</div>`;
    const n = this.inv().materiales[material];
    h += `<div class="material-obra"><img src="${rutaImagen(MATERIALES[material].img)}"><b>${n}</b><small>${modo === "editar" ? "Editando" : this.tecla("apuntar") + ": material"}</small></div>`;
    this.barraObra.innerHTML = h;
  }
  private miraEl: HTMLDivElement;
  private radioSuave = 10;

  /** Mira según lo que se lleva: punto (curas), aro (pico), cruz (fusil) o círculo (escopeta). El tamaño sigue a la dispersión. */
  mira(tipo: "pico" | "fusil" | "escopeta" | "cura" | "nada", dispersion: number, fovGrados: number, alto: number, dt: number) {
    this.miraEl.className = "mira2 " + tipo;
    const r = Math.tan(dispersion) / Math.tan((fovGrados * Math.PI) / 360) * alto / 2;
    this.radioSuave += (Math.max(3, r) - this.radioSuave) * Math.min(1, dt * 18);
    this.miraEl.style.setProperty("--r", this.radioSuave.toFixed(1) + "px");
  }

  /** Barras de vida de las construcciones dañadas cercanas, sobre la pieza. */
  estructuras(lista: { x: number; y: number; z: number; vida: number; max: number }[], camara: THREE.Camera, ancho: number, alto: number) {
    while (this.barrasEstr.length < lista.length) {
      const d = document.createElement("div");
      d.className = "vida-estructura";
      d.innerHTML = `<div class="ve-barra"><div class="ve-relleno"></div></div><span></span>`;
      this.numeros.appendChild(d);
      this.barrasEstr.push(d);
    }
    this.barrasEstr.forEach((el, i) => {
      const e = lista[i];
      if (!e) { el.style.display = "none"; return; }
      this.v.set(e.x, e.y, e.z).project(camara);
      if (this.v.z > 1 || Math.abs(this.v.x) > 1.1 || Math.abs(this.v.y) > 1.1) { el.style.display = "none"; return; }
      el.style.display = "";
      el.style.transform = `translate(${(this.v.x * 0.5 + 0.5) * ancho}px, ${(-this.v.y * 0.5 + 0.5) * alto}px) translate(-50%, -50%)`;
      (el.firstElementChild!.firstElementChild as HTMLDivElement).style.width = (100 * e.vida / e.max).toFixed(1) + "%";
      el.lastElementChild!.textContent = `${Math.ceil(e.vida)} / ${e.max}`;
    });
  }

  alternarPanel(): boolean {
    this.abierto = !this.abierto;
    this.panel.style.display = this.abierto ? "" : "none";
    this.elegida = -1;
    this.firma = "";
    return this.abierto;
  }

  /** Número de daño que sale del punto de impacto. */
  numero(x: number, y: number, z: number, n: number, tipo: TipoNumero, html?: string) {
    const el = document.createElement("div");
    el.className = "num-dano " + tipo;
    if (html) el.innerHTML = html; else el.textContent = String(Math.round(n));
    this.numeros.appendChild(el);
    this.lista.push({ el, pos: new THREE.Vector3(x, y, z), t: 0, dx: (Math.random() - 0.5) * 40 });
    if (tipo === "material") return;
    this.marca.classList.remove("activa"); void this.marca.offsetWidth; this.marca.classList.add("activa");
    if (tipo === "cabeza") this.marca.classList.add("cabeza"); else this.marca.classList.remove("cabeza");
  }

  private casillaHtml(o: Objeto | null, i: number, sel: boolean, panel: boolean): string {
    const cls = `casilla${sel ? " sel" : ""}${panel && this.elegida === i ? " elegida" : ""}`;
    const tc = this.tecla(("casilla" + (i + 1)) as Accion);
    if (!o) return `<div class="${cls}" data-accion="${panel ? "casilla" : ""}" data-k="${i}"><span class="tecla">${tc}</span></div>`;
    let cuenta = "";
    if (o.tipo === "arma") cuenta = `${o.balas}<small>/${this.inv().municion[ARMAS[o.arma].municion]}</small>`;
    else if (o.tipo === "cura") cuenta = String(o.cantidad);
    return `<div class="${cls}" style="--rareza:${colorObjeto(o)}" data-accion="${panel ? "casilla" : ""}" data-k="${i}" title="${nombreObjeto(o)}">` +
      `<img src="${imagenObjeto(o)}"><span class="tecla">${tc}</span><span class="cuenta">${cuenta}</span></div>`;
  }

  actualizar(dt: number, camara: THREE.Camera, ancho: number, alto: number) {
    const inv = this.inv();
    // barra de casillas y recursos (solo se rehace cuando cambia algo)
    const firma = JSON.stringify([inv.casillas, inv.sel, inv.municion, inv.materiales, this.elegida, this.abierto]);
    if (firma !== this.firma) {
      this.firma = firma;
      let h = `<div class="casilla pico${inv.sel < 0 ? " sel" : ""}"><span class="tecla">${this.tecla("pico")}</span><span class="icono-pico">⛏</span></div>`;
      for (let i = 0; i < CASILLAS; i++) h += this.casillaHtml(inv.casillas[i], i, inv.sel === i, false);
      this.barra.innerHTML = h;
      const rec = (img: string, n: number) => `<div class="recurso"><img src="${rutaImagen(img)}"><b>${n}</b></div>`;
      this.recursos.innerHTML = (["madera", "piedra", "metal"] as IdMaterial[]).map((m) => rec(MATERIALES[m].img, inv.materiales[m])).join("");
      if (this.abierto) {
        let p = `<h2>Inventario</h2><div class="fila">`;
        for (let i = 0; i < CASILLAS; i++) p += this.casillaHtml(inv.casillas[i], i, false, true);
        p += `</div><p class="ayuda-panel">Clic en dos casillas para intercambiarlas · clic derecho para soltar</p><div class="fila recursos-panel">`;
        for (const m of ["madera", "piedra", "metal"] as IdMaterial[])
          p += `<div class="recurso boton" data-accion="material" data-k="${m}" title="Clic: soltar 30 · clic derecho: soltar todo"><img src="${rutaImagen(MATERIALES[m].img)}"><b>${inv.materiales[m]}</b></div>`;
        for (const m of ["cartuchos", "mediana"] as IdMunicion[])
          p += `<div class="recurso boton" data-accion="municion" data-k="${m}" title="Clic: soltar una caja · clic derecho: soltar todo"><img src="${rutaImagen(MUNICIONES[m].img)}"><b>${inv.municion[m]}</b></div>`;
        p += `</div><p class="ayuda-panel">Materiales y munición: clic para soltar una parte, clic derecho para soltarlo todo · <b>${this.tecla("inventario")}</b> cierra</p>`;
        this.panel.innerHTML = p;
      }
    }
    // barra de uso (recargar / curarse)
    const o = inv.actual;
    let frac = -1, texto = "";
    if (inv.recargando > 0 && o?.tipo === "arma") { frac = 1 - inv.recargando / ARMAS[o.arma].recarga[o.rareza]; texto = "Recargando"; }
    else if (inv.curando > 0 && o?.tipo === "cura") { frac = 1 - inv.curando / CURAS[o.cura].tiempo; texto = CURAS[o.cura].nombre + ` · ${inv.curando.toFixed(1)} s`; }
    this.uso.style.display = frac >= 0 ? "" : "none";
    if (frac >= 0) { this.usoRelleno.style.width = (frac * 100).toFixed(1) + "%"; this.usoTexto.textContent = texto; }

    // números de daño: proyectar al mundo
    for (let i = this.lista.length - 1; i >= 0; i--) {
      const n = this.lista[i];
      n.t += dt;
      if (n.t > 0.9) { n.el.remove(); this.lista.splice(i, 1); continue; }
      this.v.copy(n.pos).project(camara);
      if (this.v.z > 1) { n.el.style.display = "none"; continue; }
      n.el.style.display = "";
      const x = (this.v.x * 0.5 + 0.5) * ancho + n.dx * n.t, y = (-this.v.y * 0.5 + 0.5) * alto - 60 * n.t;
      n.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${n.t < 0.1 ? 1.4 : 1})`;
      n.el.style.opacity = String(Math.min(1, (0.9 - n.t) * 4));
    }
  }
}
