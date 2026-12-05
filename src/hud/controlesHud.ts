// Panel para cambiar los controles: cada acción tiene una tecla principal y otra secundaria.
// Clic en una y pulsar la nueva (teclado, cualquier botón del ratón o la rueda). Se guarda en el navegador.

import { Entrada, Accion, NOMBRE_ACCION, RANURAS, nombreTecla, SENSIBILIDAD_POR_DEFECTO } from "../game/entrada";

const GRUPOS: { titulo: string; acciones: Accion[] }[] = [
  { titulo: "Movimiento", acciones: ["adelante", "atras", "izquierda", "derecha", "saltar", "agachar", "sprint"] },
  { titulo: "Combate e inventario", acciones: ["disparar", "apuntar", "recargar", "interactuar", "pico", "casilla1", "casilla2", "casilla3", "casilla4", "casilla5", "siguiente", "anterior", "inventario"] },
  { titulo: "Construcción", acciones: ["muro", "suelo", "rampa", "cono", "editar"] },
  { titulo: "Partida y pruebas", acciones: ["menu", "controles", "clasificacion", "minimapa", "formato", "torneo", "reiniciar", "teletransporte", "camaraLibre", "subir", "bajar", "depuracion"] },
  { titulo: "Modo coach", acciones: ["coach", "ordenes", "vistaCoach", "jugadorSiguiente", "jugadorAnterior", "velocidad"] },
];

export class PanelControles {
  private raiz: HTMLDivElement;
  private lista: HTMLDivElement;
  private nota: HTMLDivElement;
  private sens: HTMLInputElement;
  private sensTexto: HTMLSpanElement;
  abierto = false;
  /** Acción y ranura que se está cambiando. */
  private cambiando: { a: Accion; r: number } | null = null;

  constructor(contenedor: HTMLElement, private e: Entrada, private alCerrar: () => void) {
    this.raiz = document.createElement("div");
    this.raiz.className = "panel-controles";
    this.raiz.style.display = "none";
    this.raiz.innerHTML =
      `<div class="cabecera"><h2>Controles</h2><button data-b="cerrar" title="Cerrar">✕</button></div>` +
      `<div class="sens">Sensibilidad del ratón <input type="range" min="0.4" max="2.5" step="0.05"><span></span></div>` +
      `<div class="lista"></div>` +
      `<div class="nota"></div>` +
      `<div class="pie"><button data-b="restablecer">Restablecer todo</button><button data-b="cerrar" class="principal">Listo</button></div>`;
    contenedor.appendChild(this.raiz);
    this.lista = this.raiz.querySelector(".lista")!;
    this.nota = this.raiz.querySelector(".nota")!;
    this.sens = this.raiz.querySelector("input")!;
    this.sensTexto = this.raiz.querySelector(".sens span")!;
    this.sens.addEventListener("input", () => {
      this.e.sensibilidad = SENSIBILIDAD_POR_DEFECTO * Number(this.sens.value);
      this.sensTexto.textContent = "×" + Number(this.sens.value).toFixed(2);
    });
    this.sens.addEventListener("change", () => this.e.guardar());
    this.raiz.addEventListener("click", (ev) => {
      const b = (ev.target as HTMLElement).closest("button");
      if (!b) return;
      if (b.dataset.b === "cerrar") this.cerrar();
      else if (b.dataset.b === "restablecer") { this.e.cancelarEspera(); this.cambiando = null; this.e.restablecer(); this.avisar("Controles restablecidos"); this.pintar(); }
      else if (b.dataset.a) this.empezar(b.dataset.a as Accion, Number(b.dataset.r));
    });
    // Esc cierra el panel (si no se está esperando una tecla)
    window.addEventListener("keydown", (ev) => {
      if (this.abierto && ev.code === "Escape" && !this.cambiando && !ev.defaultPrevented) this.cerrar();
    });
  }

  alternar() { if (this.abierto) this.cerrar(); else this.abrir(); }

  abrir() {
    this.abierto = true;
    this.e.pausada = true;
    this.raiz.style.display = "";
    this.avisar("Clic en una tecla para cambiarla");
    this.pintar();
  }

  cerrar() {
    this.e.cancelarEspera();
    this.cambiando = null;
    this.abierto = false;
    this.e.pausada = false;
    this.raiz.style.display = "none";
    this.alCerrar();
  }

  private avisar(html: string) { this.nota.innerHTML = html; }

  private empezar(a: Accion, r: number) {
    this.cambiando = { a, r };
    this.avisar(`<b>${NOMBRE_ACCION[a]}</b>: pulsa una tecla, un botón del ratón o gira la rueda · <b>Supr</b> la quita · <b>Esc</b> cancela`);
    this.pintar();
    // se arma en el siguiente ciclo para que este clic no cuente como la tecla nueva
    setTimeout(() => this.e.esperar((codigo, borrar) => {
      const c = this.cambiando;
      this.cambiando = null;
      if (!c) return;
      if (codigo === "Escape" || (!codigo && !borrar)) this.avisar("Cancelado");
      else {
        const otra = this.e.asignar(c.a, c.r, codigo);
        this.avisar(!codigo ? `Quitada la tecla de <b>${NOMBRE_ACCION[c.a]}</b>`
          : otra ? `<b>${nombreTecla(codigo)}</b> estaba en <b>${NOMBRE_ACCION[otra]}</b>: se han intercambiado`
          : `<b>${NOMBRE_ACCION[c.a]}</b>: <b>${nombreTecla(codigo)}</b>`);
      }
      this.pintar();
    }), 0);
  }

  private pintar() {
    const v = this.e.sensibilidad / SENSIBILIDAD_POR_DEFECTO;
    this.sens.value = String(v);
    this.sensTexto.textContent = "×" + v.toFixed(2);
    let h = "";
    for (const g of GRUPOS) {
      h += `<h3>${g.titulo}</h3>`;
      for (const a of g.acciones) {
        const teclas = this.e.controles[a];
        h += `<div class="fila-control${teclas.length ? "" : " sin"}"><span>${NOMBRE_ACCION[a]}</span>`;
        for (let r = 0; r < RANURAS; r++) {
          const activa = this.cambiando?.a === a && this.cambiando.r === r;
          const t = teclas[r];
          // la secundaria solo se puede poner si hay principal
          const r2 = Math.min(r, teclas.length);
          h += `<button data-a="${a}" data-r="${r2}" class="${activa ? "esperando" : t ? "" : "vacia"}">${activa ? "…" : t ? nombreTecla(t) : "+"}</button>`;
        }
        h += `</div>`;
      }
    }
    this.lista.innerHTML = h;
  }
}
