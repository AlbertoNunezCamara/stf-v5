// Arranque: carga el mapa, monta el mundo y empieza la partida de pruebas del Hito 1.

import { cargarMapa } from "./world/datosMapa";
import { construirMundo } from "./world/mundo";
import { crearEscena } from "./render/escena";
import { crearTerreno, crearAgua } from "./render/terreno";
import { crearMallasPiezas } from "./render/piezas";
import { crearVegetacion } from "./render/vegetacion";
import { cargarNaturaleza } from "./render/naturaleza";
import { crearMallasModelos } from "./render/modelos";
import { Entrada } from "./game/entrada";
import { Partida } from "./game/partida";
import { Hud } from "./hud/hud";

const texto = document.getElementById("carga-texto")!;
const barra = document.getElementById("carga-barra")!;
const paso = async (msg: string, pct: number) => {
  texto.textContent = msg;
  barra.style.width = pct + "%";
  await new Promise((r) => setTimeout(r, 16));   // deja que se pinte la pantalla de carga
};

async function arrancar() {
  const lienzo = document.getElementById("lienzo") as HTMLCanvasElement;
  await paso("Cargando el mapa…", 5);
  const datos = await cargarMapa();
  await paso("Montando los spots…", 20);
  const mundo = construirMundo(datos);
  await paso("Preparando la escena…", 35);
  const esc = crearEscena(lienzo);
  await paso("Generando el terreno y sus texturas…", 50);
  esc.escena.add(crearTerreno(datos));
  const agua = crearAgua(datos, esc.dirSol);
  esc.escena.add(agua.grupo);
  await paso("Construyendo edificios…", 70);
  const mallasPiezas = crearMallasPiezas(mundo.piezas);
  esc.escena.add(mallasPiezas.grupo);
  const mallasModelos = await crearMallasModelos(mundo.piezas);
  esc.escena.add(mallasModelos.grupo);
  await paso("Plantando árboles…", 85);
  esc.escena.add(crearVegetacion(datos));
  esc.escena.add(await cargarNaturaleza(datos));
  if (import.meta.env.DEV) (window as unknown as { __esc: unknown }).__esc = esc;
  await paso("¡Listo!", 100);

  const entrada = new Entrada(lienzo);
  const hud = new Hud(document.getElementById("hud")!);
  const partida = new Partida(mundo, esc, agua, entrada, hud, { piezas: mallasPiezas, modelos: mallasModelos });
  window.addEventListener("resize", () => esc.ajustarTamano());
  esc.renderer.compile(esc.escena, esc.camara);
  if (import.meta.env.DEV) (window as unknown as { __partida: unknown }).__partida = partida;
  partida.iniciar();
  const carga = document.getElementById("carga")!;
  carga.style.opacity = "0";
  setTimeout(() => carga.remove(), 500);
  // acceso para pruebas desde la consola
  (window as unknown as Record<string, unknown>).stf = { mundo, esc, partida };
}

arrancar().catch((e) => {
  texto.textContent = "Error al cargar: " + (e instanceof Error ? e.message : String(e));
  console.error(e);
});
