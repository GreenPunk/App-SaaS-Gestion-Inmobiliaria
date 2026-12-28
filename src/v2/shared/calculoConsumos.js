// ─── Motor de cálculo — reparto de "Consumo Fijo" por ocupación ──────────────
//
// Reemplaza el criterio viejo del Excel (partes fijas /3 o /4 entre las
// unidades) por un reparto proporcional a los DÍAS que cada unidad estuvo
// ocupada dentro del período facturado. Si una unidad cambia de estado
// (se ocupa o se desocupa) a mitad del período, su parte se prorratea por
// día en vez de contarse como "una parte completa" o "cero".
//
// El caso viejo del Excel (reparto fijo entre las unidades ocupadas) es un
// CASO PARTICULAR de este cálculo: si todas las unidades estuvieron
// ocupadas el 100% del período, el resultado es idéntico a dividir en
// partes iguales entre ellas.
//
// Formato esperado de `historialOcupacion` — una entrada por unidad, con
// una fila por cada cambio de estado (nunca se pisa la anterior, así se
// puede reconstruir el reparto de cualquier mes pasado). Sale directo de
// `serv_ocupacion.data`, agrupado por código de unidad:
//
//   {
//     P1:  [{ desde: "2023-01-01", estado: "ocupado" }],
//     PB2: [{ desde: "2023-01-01", estado: "desocupado" },
//           { desde: "2025-03-15", estado: "ocupado" }],
//     ...
//   }

const MS_DIA = 24 * 60 * 60 * 1000;

function aFechaUTC(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

function diasEntre(inicioMs, finMs) {
  return Math.round((finMs - inicioMs) / MS_DIA);
}

/**
 * Días ocupados de UNA unidad dentro de un período [periodoInicio, periodoFin).
 * `periodoFin` es EXCLUSIVO (ej: pasale el primer día del mes siguiente),
 * para que un mes de 30 días dé exactamente 30 días-posibles.
 *
 * `defaultEstadoInicial`: estado a asumir si no hay ningún registro de
 * ocupación previo al inicio del período (por defecto "ocupado", para no
 * romper el cálculo de meses ya migrados mientras se carga el histórico
 * real de ocupación).
 */
export function diasOcupadosEnPeriodo(historial, periodoInicioIso, periodoFinIso, defaultEstadoInicial = "ocupado") {
  const inicioMs = aFechaUTC(periodoInicioIso);
  const finMs = aFechaUTC(periodoFinIso);
  const totalDias = diasEntre(inicioMs, finMs);
  if (totalDias <= 0) return 0;

  const historialOrdenado = [...(historial || [])]
    .map(h => ({ ...h, desdeMs: aFechaUTC(h.desde) }))
    .sort((a, b) => a.desdeMs - b.desdeMs);

  // Estado vigente al arrancar el período: el último cambio con desde <= inicio,
  // o el default si no hay ningún registro anterior al período.
  let estadoAlInicio = defaultEstadoInicial;
  for (const h of historialOrdenado) {
    if (h.desdeMs <= inicioMs) estadoAlInicio = h.estado;
    else break;
  }

  // Cambios que caen DENTRO del período — son los cortes de los segmentos.
  const cambiosEnPeriodo = historialOrdenado.filter(h => h.desdeMs > inicioMs && h.desdeMs < finMs);

  const cortes  = [inicioMs, ...cambiosEnPeriodo.map(h => h.desdeMs), finMs];
  const estados = [estadoAlInicio, ...cambiosEnPeriodo.map(h => h.estado)];

  let diasOcupado = 0;
  for (let i = 0; i < cortes.length - 1; i++) {
    const dias = diasEntre(cortes[i], cortes[i + 1]);
    if (estados[i] === "ocupado") diasOcupado += dias;
  }
  return diasOcupado;
}

/**
 * Reparte `montoTotal` (el consumo fijo del período) entre las unidades,
 * proporcional a sus días-ocupado dentro del período.
 *
 * @param {number} montoTotal
 * @param {Object<string, Array>} historialOcupacion - historial por unidad (código → cambios).
 * @param {string} periodoInicioIso - "YYYY-MM-DD", inclusive.
 * @param {string} periodoFinIso   - "YYYY-MM-DD", exclusivo.
 * @param {string} [defaultEstadoInicial="ocupado"]
 * @returns {{ porUnidad: Object<string, number>, diasOcupado: Object<string, number>, totalDiasPeriodo: number }}
 */
export function repartoConsumoFijoPorOcupacion(montoTotal, historialOcupacion, periodoInicioIso, periodoFinIso, defaultEstadoInicial = "ocupado") {
  const unidades = Object.keys(historialOcupacion || {});
  const totalDiasPeriodo = diasEntre(aFechaUTC(periodoInicioIso), aFechaUTC(periodoFinIso));

  const diasOcupado = {};
  let sumaFracciones = 0;
  for (const unidad of unidades) {
    const dias = diasOcupadosEnPeriodo(historialOcupacion[unidad], periodoInicioIso, periodoFinIso, defaultEstadoInicial);
    diasOcupado[unidad] = dias;
    sumaFracciones += dias / totalDiasPeriodo;
  }

  const porUnidad = {};
  for (const unidad of unidades) {
    const fraccion = diasOcupado[unidad] / totalDiasPeriodo;
    porUnidad[unidad] = sumaFracciones > 0
      ? Math.round((montoTotal * fraccion / sumaFracciones) * 100) / 100
      : 0;
  }

  return { porUnidad, diasOcupado, totalDiasPeriodo };
}

/**
 * Devuelve el estado ("ocupado"/"desocupado") vigente de una unidad en una
 * fecha puntual — útil para mostrar el estado actual en la pantalla de
 * Ocupación sin tener que pasar por el cálculo de reparto.
 */
export function estadoEnFecha(historial, fechaIso, defaultEstadoInicial = "ocupado") {
  const fechaMs = aFechaUTC(fechaIso);
  const historialOrdenado = [...(historial || [])]
    .map(h => ({ ...h, desdeMs: aFechaUTC(h.desde) }))
    .sort((a, b) => a.desdeMs - b.desdeMs);

  let estado = defaultEstadoInicial;
  for (const h of historialOrdenado) {
    if (h.desdeMs <= fechaMs) estado = h.estado;
    else break;
  }
  return estado;
}

// ─── Ejemplo (queda comentado, referencia del caso del punto 5 del plan) ─────
// const ejemplo = repartoConsumoFijoPorOcupacion(
//   40000,
//   {
//     P1:  [{ desde: "2026-01-01", estado: "ocupado" }],
//     P2:  [{ desde: "2026-01-01", estado: "ocupado" }],
//     P3:  [{ desde: "2026-01-01", estado: "ocupado" }],
//     Local: [{ desde: "2026-01-01", estado: "desocupado" }, { desde: "2026-01-20", estado: "ocupado" }],
//   },
//   "2026-01-01", "2026-01-31" // período de 30 días
// );
// → Local tiene 11/30 días ocupado, P1/P2/P3 tienen 30/30 — sus partes se
//   recalculan para que la suma dé exactamente $40.000.
