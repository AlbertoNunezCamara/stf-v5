// Constantes de movimiento y simulación. Todo en metros, segundos y m/s.

export const TICKS_POR_SEGUNDO = 60;
export const DT = 1 / TICKS_POR_SEGUNDO;

export const PERSONAJE = {
  radio: 0.42,
  alto: 1.85,
  altoAgachado: 1.25,
  alturaOjos: 1.6,
  alturaOjosAgachado: 1.05,
  paso: 0.55,               // escalón máximo que se sube andando
  velocidad: 5.4,           // correr normal (por defecto)
  velocidadSprint: 6.9,
  velocidadAgachado: 2.7,
  factorAtras: 0.85,
  velocidadNado: 3.0,
  aceleracionSuelo: 60,
  aceleracionAire: 9,
  friccion: 14,
  gravedad: 24,
  impulsoSalto: 7.9,        // ≈ 1,3 m de salto
  pendienteMaxima: 1.15,    // tan(49°): más inclinado no se puede subir andando
  profundidadNado: 1.25,
};

export const MAPA = {
  tamano: 440,   // se sobrescribe al cargar el mapa
  nivelMar: 0,
};

/** Caída libre y paracaídas. */
export const AIRE = {
  caidaNormal: 20,        // m/s hacia abajo en caída libre
  caidaPicado: 32,        // mirando hacia abajo (picado)
  horizontalCaida: 11,    // m/s de desplazamiento máximo en caída libre
  aceleracionCaida: 14,
  alturaAperturaAuto: 30, // m sobre el suelo: el paracaídas se abre solo
  descensoPlaneo: 4.5,    // m/s hacia abajo con el paracaídas
  horizontalPlaneo: 10,
  aceleracionPlaneo: 8,
};
