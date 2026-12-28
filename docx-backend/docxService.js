/**
 * ─────────────────────────────────────────────────────────────
 *  docxService.js — Integración frontend con el backend .docx
 * ─────────────────────────────────────────────────────────────
 *
 *  Pegá este archivo junto a tu App JSX y llamá las funciones
 *  desde los botones existentes en la app.
 *
 *  REQUISITO: el backend debe estar corriendo en localhost:4000
 *             (o cambiar BACKEND_URL a tu URL de producción)
 * ─────────────────────────────────────────────────────────────
 */

const BACKEND_URL = "http://localhost:4000";

// ── Utilidad base ─────────────────────────────────────────────

/**
 * Llama al backend para generar un .docx relleno y lo descarga.
 *
 * @param {File}   plantillaFile  - Objeto File del input type="file"
 * @param {Object} datos          - Datos a reemplazar (tags)
 * @param {string} nombreArchivo  - Nombre del archivo descargado
 */
async function generarDocxDesdeBackend(plantillaFile, datos, nombreArchivo) {
  const formData = new FormData();
  formData.append("plantilla", plantillaFile);
  formData.append("datos", JSON.stringify(datos));
  formData.append("nombre", nombreArchivo);

  const res = await fetch(`${BACKEND_URL}/api/generar-docx`, {
    method: "POST",
    body: formData,
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: "Error desconocido" }));
    throw new Error(err.error || `HTTP ${res.status}`);
  }

  // Descarga el archivo automáticamente
  const blob = await res.blob();
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement("a");
  a.href     = url;
  a.download = nombreArchivo;
  a.click();
  URL.revokeObjectURL(url);
}

// ── Verificar backend disponible ──────────────────────────────

async function backendDisponible() {
  try {
    const res = await fetch(`${BACKEND_URL}/api/health`, { signal: AbortSignal.timeout(2000) });
    return res.ok;
  } catch {
    return false;
  }
}

// ── Generadores específicos ───────────────────────────────────

/**
 * Genera el .docx de una TASACIÓN.
 *
 * Llamada desde el botón "Generar PDF" de tasaciones:
 *   await generarDocxTasacion(plantillaFile, tasData, agent, contacto)
 */
async function generarDocxTasacion(plantillaFile, tasData, agentData, contactoData) {
  const subj = tasData.subj || {};
  const res  = tasData.res  || {};

  const datos = {
    DIRECCION:        subj.direccion        || "—",
    BARRIO:           subj.barrio           || "—",
    TIPOLOGIA:        subj.tipologia        || "—",
    SUP_CUBIERTA:     subj.supCubierta      || "—",
    SUP_SEMICUBIERTA: subj.supSemicubierta  || "—",
    SUP_DESCUBIERTA:  subj.supDescubierta   || "—",
    SUP_BALCON:       subj.supBalcon        || "—",
    DORMITORIOS:      subj.dormitorios      || "—",
    BANOS:            subj.banos            || "—",
    COCHERAS:         subj.estacionamiento  || "—",
    VALOR_CALCULADO:  _fmtUSD(res.vCalc),
    VALOR_PCT1:       _fmtUSD(res.v110),
    VALOR_PCT2:       _fmtUSD(res.v120),
    PCT1:             String(res.pct1 || 10),
    PCT2:             String(res.pct2 || 20),
    VALOR_AGENTE:     tasData.valorManual ? _fmtUSD(parseFloat(tasData.valorManual)) : "—",
    FECHA_TASACION:   _today(),
    AGENTE_NOMBRE:    agentData?.name       || "—",
    AGENTE_TELEFONO:  agentData?.telefono   || "—",
    INMOBILIARIA:     contactoData?.inmobiliaria || "—",
    INMOB_TELEFONO:   contactoData?.telefono    || "—",
    INMOB_EMAIL:      contactoData?.email       || "—",
    INMOB_WEB:        contactoData?.web         || "—",
  };

  const nombre = `Tasacion_${subj.barrio || "prop"}_${new Date().toISOString().slice(0,10)}.docx`;
  await generarDocxDesdeBackend(plantillaFile, datos, nombre);
}

/**
 * Genera el .docx de un CONTRATO.
 */
async function generarDocxContrato(plantillaFile, contrato, propietario, inquilino, propiedad, agentData, contactoData) {
  const pmap = { "1":"mensual","2":"bimestral","3":"trimestral","4":"cuatrimestral","6":"semestral","12":"anual" };
  const hon  = (parseFloat(contrato.montoInicial)||0) * (parseFloat(contrato.pctHonorarios)||9) / 100;

  const datos = {
    DOC_ID:          contrato.docId         || "—",
    ESTADO:          contrato.estado        || "Borrador",
    PROPIETARIO:     propietario?.nombre    || "—",
    DNI_PROPIETARIO: propietario?.dni       || "—",
    INQUILINO:       inquilino?.nombre      || "—",
    DNI_INQUILINO:   inquilino?.dni         || "—",
    GARANTE:         inquilino?.garanteNombre || "—",
    PROPIEDAD:       propiedad ? `${propiedad.tipo||""} en ${propiedad.direccion}${propiedad.piso?", "+propiedad.piso:""}` : "—",
    MONTO_INICIAL:   _fmtPesos(parseFloat(contrato.montoInicial)),
    MONTO_ACTUAL:    _fmtPesos(parseFloat(contrato.montoActual||contrato.montoInicial)),
    DEPOSITO:        _fmtPesos(parseFloat(contrato.deposito)||0),
    HONORARIOS_PCT:  String(contrato.pctHonorarios||9),
    HONORARIOS_MTO:  _fmtPesos(hon),
    DIA_VENCIMIENTO: String(contrato.diaVencimiento||10),
    FECHA_INICIO:    _fmtDate(contrato.fechaInicio),
    FECHA_FIN:       _fmtDate(contrato.fechaFin),
    INDICE:          contrato.indice        || "ICL",
    PERIODO_ACT:     pmap[contrato.periodoActualizacion] || "trimestral",
    CLAUSULAS_EXTRA: contrato.clausulasExtra || "",
    AGENTE_NOMBRE:   agentData?.name        || "—",
    INMOBILIARIA:    contactoData?.inmobiliaria || "Álvarez Inmobiliaria",
    INMOB_EMAIL:     contactoData?.email    || "—",
    FECHA_HOY:       _today(),
  };

  const nombre = `Contrato_${contrato.docId||"nuevo"}.docx`;
  await generarDocxDesdeBackend(plantillaFile, datos, nombre);
}

/**
 * Genera el .docx de un RECIBO.
 */
async function generarDocxRecibo(plantillaFile, pago, contrato, inquilino, propiedad, agentData, contactoData) {
  const datos = {
    DOC_ID:          pago.docId             || "—",
    PERIODO:         pago.periodo           || "—",
    MONTO_ALQUILER:  _fmtPesos(parseFloat(pago.monto)),
    MORA:            pago.mora > 0 ? _fmtPesos(pago.mora) : "Sin mora",
    TOTAL_COBRADO:   _fmtPesos(parseFloat(pago.totalCobrado)),
    FECHA_PAGO:      _fmtDate(pago.fechaRegistro),
    INQUILINO:       inquilino?.nombre      || "—",
    DNI_INQUILINO:   inquilino?.dni         || "—",
    PROPIEDAD:       propiedad ? `${propiedad.direccion}${propiedad.piso?", "+propiedad.piso:""}` : "—",
    DOC_CONTRATO:    contrato?.docId        || "—",
    AGENTE_NOMBRE:   agentData?.name        || "—",
    INMOBILIARIA:    contactoData?.inmobiliaria || "Álvarez Inmobiliaria",
    INMOB_EMAIL:     contactoData?.email    || "—",
    FECHA_HOY:       _today(),
  };

  const nombre = `Recibo_${pago.docId||"nuevo"}.docx`;
  await generarDocxDesdeBackend(plantillaFile, datos, nombre);
}

/**
 * Genera el .docx de una LIQUIDACIÓN.
 */
async function generarDocxLiquidacion(plantillaFile, liquidacion, propietario, inquilino, propiedad, contrato, agentData, contactoData) {
  const datos = {
    DOC_ID:          liquidacion.docId      || "—",
    PERIODO:         liquidacion.periodo    || "—",
    FECHA_LIQ:       _fmtDate(liquidacion.fecha),
    PROPIETARIO:     propietario?.nombre    || "—",
    CBU_PROPIETARIO: propietario?.cbu       || "—",
    INQUILINO:       inquilino?.nombre      || "—",
    PROPIEDAD:       propiedad ? `${propiedad.direccion}${propiedad.piso?", "+propiedad.piso:""}` : "—",
    TOTAL_COBRADO:   _fmtPesos(liquidacion.totalCobrado),
    HONORARIOS:      _fmtPesos(liquidacion.honorarios),
    HONORARIOS_PCT:  String(contrato?.pctHonorarios||9),
    NETO:            _fmtPesos(liquidacion.neto),
    GENERADO_POR:    liquidacion.generadoPor || "—",
    AGENTE_NOMBRE:   agentData?.name        || "—",
    INMOBILIARIA:    contactoData?.inmobiliaria || "Álvarez Inmobiliaria",
    INMOB_EMAIL:     contactoData?.email    || "—",
    FECHA_HOY:       _today(),
  };

  const nombre = `Liquidacion_${liquidacion.docId||"nueva"}.docx`;
  await generarDocxDesdeBackend(plantillaFile, datos, nombre);
}

// ── Privados ──────────────────────────────────────────────────
const _fmtPesos = n => n == null || isNaN(n) ? "—" : "$ " + new Intl.NumberFormat("es-AR").format(Math.round(n));
const _fmtUSD   = n => n == null || isNaN(n) ? "—" : "USD " + new Intl.NumberFormat("es-AR").format(Math.round(n));
const _fmtDate  = d => d ? new Date(d + "T00:00:00").toLocaleDateString("es-AR", { day: "2-digit", month: "long", year: "numeric" }) : "—";
const _today    = () => new Date().toLocaleDateString("es-AR", { day: "2-digit", month: "long", year: "numeric" });

// Export para usar en la app React (si usás modules)
// Si tu JSX es un solo archivo, copiá las funciones directamente.
export {
  backendDisponible,
  generarDocxTasacion,
  generarDocxContrato,
  generarDocxRecibo,
  generarDocxLiquidacion,
};
