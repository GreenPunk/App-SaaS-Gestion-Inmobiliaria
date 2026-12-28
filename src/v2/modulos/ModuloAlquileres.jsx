import { useState, useEffect, useRef, useMemo } from "react";
import { createPortal } from "react-dom";
// Nuevo (sesión CONTRATOS-EXPORT-02): necesario para el Excel real (.xlsx,
// múltiples hojas) del resumen de contratos — instalar con `npm install xlsx`.
import * as XLSX from "xlsx";
import { sbFetch, DB, DBAlq, rowsToObj, SB_URL, SB_KEY, Auth } from "../shared/supabase.js";
import { PanelPagosInformados, ModalAprobarParcial, ModalRechazarInforme, saldoCuota, COBRABLES } from "./PagosInformados.jsx";
import { C, Logo, Badge, PageHeader, injectGlobalStyles } from "../shared/ui.jsx";
import RecordatoriosPanel from "../shared/RecordatoriosPanel.jsx";

// Inyectar estilos globales (idempotente)
injectGlobalStyles();

// Nota: ALQ_INDICES (tabla hardcodeada de ICL/IPC) se eliminó — PLAN_icl_arquilerapi.
// El ICL ahora se cachea en Supabase (alq_icl_mensual) vía el backend, que lo
// trae de ARquilerAPI. Ver iclEstado/iclMesesCache más abajo en el componente.

// Nota: fmtPesos, fmtDate, genId, DBAlq, RenderBackend, BACKEND_URL_GLOBAL,
// shareViaWhatsApp y shareViaMail se declaran localmente más abajo (código original del monolito).
// No se importan desde shared para evitar colisión de nombres en módulo ESM.

const fmtPesos = n => n == null || isNaN(n) ? "-" : "$\u00a0" + new Intl.NumberFormat("es-AR").format(Math.round(n));
const fmtDate  = d => d ? new Date(d + "T00:00:00").toLocaleDateString("es-AR",{day:"2-digit",month:"2-digit",year:"numeric"}) : "-";
const genId    = (prefix, seq) => `ALV-${prefix}-${new Date().getFullYear()}-${String(seq).padStart(4,"0")}-${Math.random().toString(36).substr(2,4).toUpperCase()}`;

// Pedido de Ale (sesión CONTRATOS-EXPORT-03): dirección completa de una
// propiedad, SIEMPRE incluyendo el detalle de unidad/depto si el dato existe
// en el contrato/propiedad — cubre tanto `piso` (propiedades sueltas, ej.
// "3° B") como `unidadEdificio` (unidades dentro de un edificio, ej. "PB 2").
// Es un helper de módulo (no depende del estado de AlquileresApp) para poder
// usarlo también desde DocViewerAlq, generateAlqPDF y cualquier otro
// componente del archivo que reciba un objeto `propiedad`, y así asegurar que
// el dato aparezca en TODAS las pantallas, mensajes y documentos generados,
// no solo en los que pasan por AlquileresApp.
const dirCompleta = p => {
  if (!p) return "—";
  let s = p.direccion || "";
  if (p.piso) s += " " + p.piso;
  if (p.unidadEdificio && p.unidadEdificio !== p.piso) s += ` (${p.unidadEdificio})`;
  return s || "—";
};

// Helpers para el selector de período (año + mes por separado) de la
// pantalla "Actualización de valores" — PLAN_icl_arquilerapi, esta sesión.
const MESES_NOMBRES = ["Enero","Febrero","Marzo","Abril","Mayo","Junio","Julio","Agosto","Septiembre","Octubre","Noviembre","Diciembre"];
const aniosDisponibles = () => {
  const actual = new Date().getFullYear();
  const arr = [];
  for (let y = actual - 3; y <= actual + 2; y++) arr.push(y);
  return arr;
};

// ═══════════════════════════════════════════════════════════════
// ConfigPlantillas — Componente compartido Tasaciones + Alquileres
// ═══════════════════════════════════════════════════════════════
const BACKEND_URL_GLOBAL = "https://app-gestion-backend-zhsr.onrender.com";

// ─── RENDER BACKEND MONITOR ──────────────────────────────────
// Estado global compartido entre módulos (fuera de React)
const RenderBackend = {
  status: "unknown",      // "unknown" | "online" | "offline"
  lastCallTs: 0,          // timestamp del último llamado exitoso
  _listeners: new Set(),  // componentes suscritos

  notify() {
    this._listeners.forEach(fn => fn({ status: this.status, lastCallTs: this.lastCallTs }));
  },
  subscribe(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  },
  setOnline() {
    this.status = "online";
    this.lastCallTs = Date.now();
    this.notify();
  },
  setOffline() {
    this.status = "offline";
    this.notify();
  },
  isCold() {
    // Considera frío si nunca llamó o pasaron más de 30s desde el último éxito
    return this.lastCallTs === 0 || (Date.now() - this.lastCallTs) > 30000;
  },

  // Warm-up silencioso — cualquier respuesta HTTP = online
  async warmup(agentName, logFn) {
    try {
      const r = await fetch(BACKEND_URL_GLOBAL + "/", {
        signal: AbortSignal.timeout(60000),
      });
      this.setOnline();
      if (logFn) logFn({ nivel: "info", categoria: "backend", mensaje: "Warm-up Render exitoso al login", detalle: `HTTP ${r.status}`, agente: agentName });
    } catch(e) {
      this.setOffline();
      if (logFn) logFn({ nivel: "error", categoria: "backend", mensaje: "Warm-up Render falló al login", detalle: e.message, agente: agentName });
    }
  },
};

// Hook React para suscribirse al estado del backend
function useRenderBackend() {
  const [state, setState] = useState({ status: RenderBackend.status, lastCallTs: RenderBackend.lastCallTs });
  useEffect(() => {
    setState({ status: RenderBackend.status, lastCallTs: RenderBackend.lastCallTs });
    return RenderBackend.subscribe(setState);
  }, []);
  return state;
}

// Componente: indicador de estado (circulito)
function BackendStatusDot() {
  const { status } = useRenderBackend();
  const color = status === "online" ? "#1A7A4A" : status === "offline" ? "#7A0C0C" : "#A8A29E";
  const label = status === "online" ? "Servidor conectado" : status === "offline" ? "Servidor offline — informar al administrador" : "Estado del servidor desconocido";
  return (
    <div title={label} style={{ width: 8, height: 8, borderRadius: "50%", background: color, flexShrink: 0, boxShadow: status === "online" ? "0 0 0 2px rgba(26,122,74,0.2)" : "none", transition: "background 0.4s" }} />
  );
}

// Componente: toast de backend frío (banner no bloqueante)
function ColdStartToast({ onClose }) {
  useEffect(() => { const t = setTimeout(onClose, 6000); return () => clearTimeout(t); }, [onClose]);
  return (
    <div style={{ position: "fixed", bottom: 24, left: "50%", transform: "translateX(-50%)", background: "#FFF3D6", border: "1.5px solid #C9A84C", borderRadius: 10, padding: "12px 20px", zIndex: 9999, display: "flex", alignItems: "center", gap: 12, boxShadow: "0 4px 20px rgba(0,0,0,0.12)", maxWidth: 420, width: "calc(100% - 32px)" }}>
      <span style={{ fontSize: 18 }}>⏳</span>
      <div style={{ flex: 1 }}>
        <div style={{ fontSize: 13, fontWeight: 600, color: "#8A5A00" }}>El servidor está iniciando</div>
        <div style={{ fontSize: 12, color: "#8A5A00", marginTop: 2 }}>Esperá unos segundos y volvé a presionar el botón para exportar.</div>
      </div>
      <button onClick={onClose} style={{ background: "none", border: "none", cursor: "pointer", fontSize: 16, color: "#8A5A00", padding: "0 4px" }}>✕</button>
    </div>
  );
}

// Componente: modal de backend offline (bloqueante)
function OfflineModal({ onClose }) {
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", zIndex: 9999, display: "flex", alignItems: "center", justifyContent: "center", padding: "1rem" }}>
      <div style={{ background: "#fff", borderRadius: 14, padding: "2rem", maxWidth: 400, width: "100%", border: "1.5px solid rgba(122,12,12,0.2)", boxShadow: "0 8px 40px rgba(0,0,0,0.15)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 16 }}>
          <div style={{ width: 40, height: 40, borderRadius: "50%", background: "#FCEAEA", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
            <span style={{ fontSize: 20 }}>⚠️</span>
          </div>
          <div>
            <div style={{ fontSize: 15, fontWeight: 700, color: "#7A0C0C" }}>Servidor no disponible</div>
            <div style={{ fontSize: 12, color: "#78716C", marginTop: 2 }}>No se pudo conectar con el servidor</div>
          </div>
        </div>
        <p style={{ fontSize: 13, color: "#44403C", lineHeight: 1.6, margin: "0 0 20px" }}>
          No es posible generar el documento en este momento.<br/>
          Por favor <strong>informale al administrador</strong> para que verifique el estado del servidor.
        </p>
        <button onClick={onClose} style={{ width: "100%", background: "#7A0C0C", color: "white", border: "none", borderRadius: 8, padding: "10px", fontSize: 14, fontWeight: 600, cursor: "pointer" }}>Entendido</button>
      </div>
    </div>
  );
}

const PLANTILLAS_CONFIG = [
  {
    key: "tasacion", icon: "📋", label: "Tasación",
    color: "#7A0C0C", bg: "#F9F0F0", border: "rgba(122,12,12,0.2)",
    tags: [
      ["{{DIRECCION}}","Dirección"],["{{BARRIO}}","Barrio"],["{{TIPOLOGIA}}","Tipología"],
      ["{{SUP_CUBIERTA}}","Sup. cubierta m²"],["{{SUP_SEMICUBIERTA}}","Sup. semicubierta m²"],
      ["{{SUP_DESCUBIERTA}}","Sup. descubierta m²"],["{{SUP_BALCON}}","Balcón m²"],["{{SUP_TOTAL}}","Sup. total m²"],
      ["{{DORMITORIOS}}","Dormitorios"],["{{BANOS}}","Baños"],["{{COCHERAS}}","Cocheras"],
      ["{{VALOR_CALCULADO}}","Valor tasado"],["{{VALOR_PCT1}}","Valor + % publicación"],
      ["{{VALOR_PCT2}}","Valor + % negociación"],["{{PCT1}}","% 1"],["{{PCT2}}","% 2"],
      ["{{VALOR_AGENTE}}","Valor sugerido agente"],["{{FECHA_TASACION}}","Fecha"],
      ["{{AGENTE_NOMBRE}}","Agente"],["{{AGENTE_TELEFONO}}","Tel. agente"],
      ["{{INMOBILIARIA}}","Inmobiliaria"],["{{INMOB_TELEFONO}}","Tel. inmobiliaria"],
      ["{{INMOB_EMAIL}}","Email"],["{{INMOB_WEB}}","Web"],
    ]
  },
  {
    key: "contrato", icon: "📑", label: "Contrato de alquiler",
    color: "#1a4a8a", bg: "#e8f0fa", border: "#a3c0e8",
    tags: [
      // Contrato
      ["{{DOC_ID}}","ID contrato"],["{{ESTADO}}","Estado"],["{{FECHA_FIRMA}}","Fecha de firma"],
      ["{{LUGAR_FIRMA}}","Lugar de firma"],["{{FECHA_HOY}}","Fecha emisión"],
      // Propietario
      ["{{PROPIETARIO}}","Propietario"],["{{DNI_PROPIETARIO}}","DNI propietario"],
      ["{{CUIT_PROPIETARIO}}","CUIT propietario"],["{{DOM_PROPIETARIO}}","Domicilio propietario"],
      ["{{CBU_PROPIETARIO}}","CBU propietario"],
      // Inquilino
      ["{{INQUILINO}}","Inquilino"],["{{DNI_INQUILINO}}","DNI inquilino"],
      ["{{CUIL_INQUILINO}}","CUIL inquilino"],["{{DOM_INQUILINO}}","Domicilio inquilino"],
      ["{{TEL_INQUILINO}}","Teléfono inquilino"],["{{EMAIL_INQUILINO}}","Email inquilino"],
      ["{{CANAL_COMUNICACION}}","Canal preferido (WA/Mail/Ambos)"],["{{CONTACTO_INQUILINO}}","Contacto (tel y/o email)"],
      // Garante
      ["{{GARANTE}}","Garante"],["{{DNI_GARANTE}}","DNI garante"],["{{DOM_GARANTE}}","Domicilio garante"],
      // Propiedad
      ["{{PROPIEDAD}}","Propiedad completa"],["{{DIR_PROPIEDAD}}","Dirección"],
      ["{{PISO_PROPIEDAD}}","Piso / depto"],["{{BARRIO_PROPIEDAD}}","Barrio"],
      ["{{LOCALIDAD_PROPIEDAD}}","Localidad"],["{{NOMENCLATURA}}","Nomenclatura catastral"],
      ["{{EDIFICIO_PADRE}}","Edificio padre"],["{{EXPENSAS}}","Expensas"],
      ["{{EXPENSAS_CARGO}}","Expensas a cargo de"],
      // Económicos
      ["{{MONTO_INICIAL}}","Alquiler inicial"],["{{MONTO_ACTUAL}}","Alquiler actual"],
      ["{{DEPOSITO}}","Depósito"],["{{HONORARIOS_PCT}}","% honorarios"],
      ["{{HONORARIOS_MTO}}","Monto honorarios"],["{{DIA_VENCIMIENTO}}","Día vencimiento"],
      // Plazos
      ["{{FECHA_INICIO}}","Inicio"],["{{FECHA_FIN}}","Fin"],
      ["{{INDICE}}","Índice (ICL/IPC)"],["{{PERIODO_ACT}}","Período actualización"],
      // Testigos
      ["{{TESTIGO1_NOMBRE}}","Testigo 1 nombre"],["{{TESTIGO1_DNI}}","Testigo 1 DNI"],
      ["{{TESTIGO2_NOMBRE}}","Testigo 2 nombre"],["{{TESTIGO2_DNI}}","Testigo 2 DNI"],
      // Extra
      ["{{CLAUSULAS_EXTRA}}","Cláusulas adicionales"],["{{OBSERVACIONES}}","Observaciones"],
      ["{{AGENTE_NOMBRE}}","Agente"],["{{INMOBILIARIA}}","Inmobiliaria"],
      ["{{INMOB_TELEFONO}}","Tel. inmobiliaria"],["{{INMOB_EMAIL}}","Email inmobiliaria"],
    ]
  },
  {
    key: "recibo", icon: "🧾", label: "Recibo de pago",
    color: "#1a7a4a", bg: "#e6f5ee", border: "#a3d9b8",
    tags: [
      ["{{DOC_ID}}","ID recibo"],["{{PERIODO}}","Período (AAAA-MM)"],
      ["{{MONTO_ALQUILER}}","Alquiler del período"],["{{MORA}}","Mora aplicada"],
      ["{{TOTAL_COBRADO}}","Total cobrado"],["{{FECHA_PAGO}}","Fecha de pago"],
      ["{{ESTADO_PAGO}}","Estado"],["{{REGISTRADO_POR}}","Registrado por"],
      ["{{INQUILINO}}","Inquilino"],["{{DNI_INQUILINO}}","DNI inquilino"],
      ["{{PROPIEDAD}}","Propiedad"],["{{DOC_CONTRATO}}","ID contrato"],
      ["{{DIA_VENCIMIENTO}}","Día vencimiento"],["{{AGENTE_NOMBRE}}","Agente"],
      ["{{INMOBILIARIA}}","Inmobiliaria"],["{{FECHA_HOY}}","Fecha emisión"],
    ]
  },
  {
    key: "liquidacion", icon: "📊", label: "Liquidación",
    color: "#8a5a00", bg: "#fff3d6", border: "#d4a84c",
    tags: [
      ["{{DOC_ID}}","ID liquidación"],["{{PERIODO}}","Período"],["{{FECHA_LIQ}}","Fecha"],
      ["{{PROPIETARIO}}","Propietario"],["{{CBU_PROPIETARIO}}","CBU"],
      ["{{BANCO_PROP}}","Banco"],["{{EMAIL_PROP}}","Email propietario"],
      ["{{INQUILINO}}","Inquilino"],["{{PROPIEDAD}}","Propiedad"],
      ["{{TOTAL_COBRADO}}","Total cobrado"],["{{HONORARIOS}}","Honorarios"],
      ["{{HONORARIOS_PCT}}","% honorarios"],["{{NETO}}","Neto al propietario"],
      ["{{GENERADO_POR}}","Generado por"],["{{AGENTE_NOMBRE}}","Agente"],
      ["{{INMOBILIARIA}}","Inmobiliaria"],["{{FECHA_HOY}}","Fecha emisión"],
    ]
  },
];

function ConfigPlantillas({ plantillas, setPlantillas, plantillasUrls, setPlantillasUrls, docFormats, setDocFormats, notify, qualFactors, setQualFactors, DEFAULT_FACTORS, mostrarFactores = false, tenantId = null }) {
  const [expandedTags, setExpandedTags] = useState(null);
  const [backendStatus, setBackendStatus] = useState(null);
  const [uploading, setUploading] = useState({});

  const handleUploadPlantilla = async (key, label, file) => {
    setUploading(p => ({ ...p, [key]: true }));
    try {
      const publicUrl = await DB.uploadPlantilla(key, file, tenantId);
      // Actualizar URLs en Supabase config
      const newUrls = { ...(plantillasUrls || {}), [key]: publicUrl };
      await DB.setConfig("plantillasUrls", newUrls, tenantId);
      setPlantillasUrls(newUrls);
      // Guardar File en memoria para uso inmediato
      setPlantillas(prev => ({ ...prev, [key]: file }));
      notify("✅ " + label + ": " + file.name + " guardada en la nube");
    } catch(e) {
      notify("❌ Error al subir: " + e.message, "error");
    }
    setUploading(p => ({ ...p, [key]: false }));
  };

  const handleDeletePlantilla = async (key, label) => {
    try {
      await DB.deletePlantilla(key, tenantId);
      const newUrls = { ...(plantillasUrls || {}), [key]: null };
      await DB.setConfig("plantillasUrls", newUrls, tenantId);
      setPlantillasUrls(newUrls);
      setPlantillas(prev => ({ ...prev, [key]: null }));
      notify("Plantilla " + label + " eliminada");
    } catch(e) {
      notify("Error al eliminar: " + e.message, "error");
    }
  };

  const handleToggleFormat = async (key, format) => {
    const newFormats = { ...(docFormats || {}), [key]: format };
    setDocFormats(newFormats);
    await DB.setConfig("docFormats", newFormats, tenantId);
  };

  const checkBackend = async () => {
    setBackendStatus(null);
    try {
      const r = await fetch(BACKEND_URL_GLOBAL + "/", { signal: AbortSignal.timeout(4000) });
      if (r.ok) { setBackendStatus("ok"); notify("✅ Backend conectado y operativo"); }
      else { setBackendStatus("error"); notify("⚠️ Backend respondió con error", "error"); }
    } catch {
      setBackendStatus("error");
      notify("❌ Backend no disponible", "error");
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ background: "#fff", border: "0.5px solid var(--color-border-tertiary)", borderRadius: 12, padding: "14px 16px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
          <div>
            <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 3 }}>🔌 Backend de documentos Word</div>
            <div style={{ fontSize: 12, color: "var(--color-text-secondary)", lineHeight: 1.6 }}>
              Con el backend activo los botones 📄 descargan el .docx con tu plantilla y los datos reales. Podés elegir <strong>Word</strong> o <strong>PDF</strong> por defecto para cada tipo de documento. Si elegís Word pero no hay plantilla cargada, usa el PDF interno.
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            {backendStatus === "ok" && <span style={{ fontSize: 11, color: "#1a7a4a", background: "#e6f5ee", padding: "3px 8px", borderRadius: 10, border: "0.5px solid #a3d9b8" }}>● Conectado</span>}
            {backendStatus === "error" && <span style={{ fontSize: 11, color: "#7a0c0c", background: "#fceaea", padding: "3px 8px", borderRadius: 10, border: "0.5px solid rgba(122,12,12,0.2)" }}>● Sin conexión</span>}
            <button onClick={checkBackend} style={{ fontSize: 12, padding: "6px 14px", background: "#7A0C0C", color: "white", border: "none", borderRadius: 7, cursor: "pointer", fontWeight: 500 }}>
              Probar conexión
            </button>
          </div>
        </div>
      </div>

      <div style={{ background: "#fff", border: "0.5px solid var(--color-border-tertiary)", borderRadius: 12, padding: "16px" }}>
        <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 4 }}>📄 Plantillas Word personalizadas</div>
        <p style={{ fontSize: 12, color: "var(--color-text-secondary)", margin: "0 0 14px", lineHeight: 1.6 }}>
          Subí una plantilla <code style={{ background: "#F9F0F0", padding: "1px 5px", borderRadius: 3, color: "#7A0C0C", fontSize: 11 }}>.docx</code> por cada tipo de documento.
          Usá los tags <code style={{ background: "#F9F0F0", padding: "1px 5px", borderRadius: 3, color: "#7A0C0C", fontSize: 11 }}>{"{{TAG}}"}</code> en Word donde quieras que aparezca cada dato.
        </p>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))", gap: 10 }}>
          {PLANTILLAS_CONFIG.map(({ key, icon, label, color, bg, border, tags }) => {
            const file = plantillas?.[key];
            const urlGuardada = plantillasUrls?.[key];
            const tieneTemplate = !!(file || urlGuardada);
            const isExpanded = expandedTags === key;
            const formato = docFormats?.[key] || "word";
            const isUploading = uploading[key];
            return (
              <div key={key} style={{ border: "1px solid " + (tieneTemplate ? color : "var(--color-border-tertiary)"), borderRadius: 9, overflow: "hidden" }}>
                <div style={{ padding: "10px 12px", background: tieneTemplate ? bg : "var(--color-background-secondary)", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span style={{ fontSize: 16 }}>{icon}</span>
                    <div>
                      <div style={{ fontSize: 12, fontWeight: 600, color: tieneTemplate ? color : "var(--color-text-primary)" }}>{label}</div>
                      {tieneTemplate
                        ? <div style={{ fontSize: 10, color: color, opacity: 0.85 }}>
                            ☁ {file ? file.name : "Plantilla guardada en la nube"}
                          </div>
                        : <div style={{ fontSize: 10, color: "var(--color-text-tertiary)" }}>Sin plantilla — usa PDF interno</div>
                      }
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 5, flexShrink: 0, flexWrap: "wrap", alignItems: "center" }}>
                    {/* Toggle Word / PDF */}
                    <div style={{ display: "flex", border: "0.5px solid " + color, borderRadius: 5, overflow: "hidden", fontSize: 10 }}>
                      <button onClick={() => handleToggleFormat(key, "word")}
                        style={{ padding: "3px 7px", background: formato === "word" ? color : "transparent", color: formato === "word" ? "white" : color, border: "none", cursor: "pointer", fontWeight: formato === "word" ? 600 : 400 }}>
                        Word
                      </button>
                      <button onClick={() => handleToggleFormat(key, "pdf")}
                        style={{ padding: "3px 7px", background: formato === "pdf" ? color : "transparent", color: formato === "pdf" ? "white" : color, border: "none", cursor: "pointer", fontWeight: formato === "pdf" ? 600 : 400 }}>
                        PDF
                      </button>
                    </div>
                    <button onClick={() => setExpandedTags(isExpanded ? null : key)}
                      style={{ fontSize: 10, padding: "3px 7px", borderRadius: 5, border: "0.5px solid var(--color-border-tertiary)", background: "transparent", cursor: "pointer", color: "var(--color-text-secondary)" }}>
                      {isExpanded ? "▲ Tags" : "▼ Tags"}
                    </button>
                    <label style={{ fontSize: 10, padding: "3px 8px", borderRadius: 5, border: "0.5px solid " + color, background: bg, cursor: isUploading ? "default" : "pointer", color: color, fontWeight: 500, whiteSpace: "nowrap", opacity: isUploading ? 0.6 : 1 }}>
                      {isUploading ? "Subiendo…" : (tieneTemplate ? "Cambiar" : "Subir")}
                      <input type="file" accept=".docx" style={{ display: "none" }} disabled={isUploading} onChange={e => {
                        const f = e.target.files?.[0];
                        if (f) { handleUploadPlantilla(key, label, f); e.target.value = ""; }
                      }} />
                    </label>
                    {tieneTemplate && (
                      <button onClick={() => handleDeletePlantilla(key, label)}
                        style={{ fontSize: 10, padding: "3px 6px", borderRadius: 5, border: "0.5px solid rgba(122,12,12,0.2)", background: "#fceaea", cursor: "pointer", color: "#7a0c0c" }}>✕</button>
                    )}
                  </div>
                </div>
                {isExpanded && (
                  <div style={{ background: "#1C0505", padding: "10px 12px", maxHeight: 200, overflowY: "auto" }}>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "2px 8px", fontSize: 10, fontFamily: "monospace" }}>
                      {tags.map(([tag, desc]) => (
                        <div key={tag} style={{ display: "flex", gap: 4, padding: "2px 0", borderBottom: "0.5px solid rgba(255,255,255,0.04)" }}>
                          <span style={{ color: "#c4a84c", minWidth: 140, flexShrink: 0 }}>{tag}</span>
                          <span style={{ color: "rgba(255,255,255,0.4)", fontFamily: "sans-serif" }}>{desc}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <div style={{ marginTop: 12, padding: "9px 12px", background: "#F9F0F0", borderRadius: 7, fontSize: 11, color: "#7A0C0C", lineHeight: 1.7, border: "0.5px solid rgba(122,12,12,0.15)" }}>
          💡 <strong>Cómo usar:</strong> Abrí Word → diseñá el documento → donde va un dato escribí el tag exacto (ej: <code>{"{{INQUILINO}}"}</code>) → guardá como .docx → subilo acá. Hacé clic en "▼ Tags" para ver todos los disponibles.
        </div>
      </div>

      <div style={{ background: C.primaryBg, border: `0.5px solid ${C.primaryBorder}`, borderRadius: 12, padding: "10px 14px" }}>
        <p style={{ fontSize: 12, color: C.primary, margin: 0 }}>
          ⚙️ Los factores de calificación y pesos por variable se configuran en <strong>Admin → Valuación</strong>.
        </p>
      </div>
    </div>
  );
}

function AlqSidebar({ agent, onNav, screen, onExit, logoUrl, mobileOpen, onClose, cobrosAtrasadosCount, reclamosPortalCount = 0, informesCount = 0 }) {
  const isAdmin = agent?.role === "admin" || agent?.role === "superadmin";
  const [connStatus, setConnStatus] = useState(null); // null | "testing" | "ok" | "error"
  const testConexion = async () => {
    setConnStatus("testing");
    try {
      const r = await fetch(BACKEND_URL_GLOBAL + "/", { signal: AbortSignal.timeout(8000) });
      setConnStatus(r.ok ? "ok" : "error");
    } catch { setConnStatus("error"); }
  };

  const groups = [
    {
      label: "Gestión",
      items: [
        { id: "alq_dashboard",    label: "Panel general" },
        { id: "alq_contratos",    label: "Contratos" },
        { id: "alq_cobros",       label: "Cobros" },
        { id: "alq_reclamos",     label: "🔧 Reclamos" },
      ],
    },
    {
      label: "Referencia",
      items: [
        { id: "alq_indices",      label: "Actualización de valores" },
        { id: "alq_docs",         label: "Documentos" },
        { id: "alq_reportes",     label: "Reportes" },
      ],
    },
    ...(isAdmin ? [{
      label: "Partes",
      items: [
        { id: "alq_config",     label: "Configuración" },
      ],
    }] : []),
  ];

  const NavItem = ({ id, label }) => {
    const active = screen === id;
    const badgeCount = id === "alq_cobros" ? cobrosAtrasadosCount : id === "alq_reclamos" ? reclamosPortalCount : 0;
    const showBadge = badgeCount > 0;
    const infCount = id === "alq_cobros" ? informesCount : 0;
    return (
      <button
        onClick={() => { onNav(id); onClose && onClose(); }}
        style={{
          display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", textAlign: "left",
          padding: "9px 14px", border: "none", borderRadius: 7,
          fontSize: 13, fontWeight: active ? 600 : 400,
          background: active ? C.primary : "transparent",
          color: active ? "white" : "rgba(255,255,255,0.62)",
          cursor: "pointer", transition: "all 0.12s", letterSpacing: active ? "-0.2px" : 0,
        }}
      >
        <span>{label}</span>
        {(showBadge || infCount > 0) && (
          <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
            {infCount > 0 && (
              <span title="Pagos informados por inquilinos para revisar" style={{
                fontSize: 10, fontWeight: 700, minWidth: 16, height: 16, padding: "0 5px",
                borderRadius: 8, background: active ? "rgba(255,255,255,0.28)" : "#E6B34D",
                color: active ? "white" : "#5A3A00", display: "flex", alignItems: "center", justifyContent: "center",
              }}>📥 {infCount}</span>
            )}
            {showBadge && (
              <span style={{
                fontSize: 10, fontWeight: 700, minWidth: 16, height: 16, padding: "0 4px",
                borderRadius: 8, background: active ? "rgba(255,255,255,0.28)" : "#c9483c",
                color: "white", display: "flex", alignItems: "center", justifyContent: "center",
              }}>{badgeCount}</span>
            )}
          </span>
        )}
      </button>
    );
  };

  const sidebarContent = (
    <div style={{
      width: 200, minWidth: 200, background: "#1C0505",
      display: "flex", flexDirection: "column",
      height: "100%", overflowY: "auto",
    }}>
      {/* Logo */}
      <div style={{ padding: "18px 14px 14px", borderBottom: "1px solid rgba(255,255,255,0.07)" }}>
        <div
          onClick={() => { onNav("alq_dashboard"); onClose && onClose(); }}
          style={{ cursor: "pointer", display: "flex", alignItems: "center", gap: 9 }}
        >
          <div style={{ background: C.primary, borderRadius: 8, padding: "8px 10px", flex: 1 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: "white", letterSpacing: "1.5px", textTransform: "uppercase" }}>Alquileres</div>
            <div style={{ fontSize: 9, color: "rgba(255,255,255,0.4)", letterSpacing: "0.8px", marginTop: 1 }}>Gestión de contratos</div>
          </div>
        </div>
      </div>

      {/* Nav groups */}
      <div style={{ flex: 1, padding: "10px 8px" }}>
        {groups.map(g => (
          <div key={g.label} style={{ marginBottom: 18 }}>
            <div style={{ fontSize: 9, letterSpacing: "1.8px", textTransform: "uppercase", color: "rgba(255,255,255,0.28)", padding: "0 8px", marginBottom: 4, fontWeight: 600 }}>
              {g.label}
            </div>
            {g.items.map(i => <NavItem key={i.id} {...i} />)}
          </div>
        ))}
      </div>

      {/* Footer */}
      <div style={{ padding: "12px 8px", borderTop: "1px solid rgba(255,255,255,0.07)" }}>
        {!isAdmin && (
          <div style={{ marginBottom: 10 }}>
            <button
              onClick={testConexion}
              disabled={connStatus === "testing"}
              style={{
                display: "flex", alignItems: "center", justifyContent: "space-between",
                width: "100%", padding: "8px 12px", border: "none", borderRadius: 7,
                fontSize: 12, cursor: connStatus === "testing" ? "default" : "pointer",
                background: connStatus === "ok" ? "rgba(26,122,74,0.25)"
                          : connStatus === "error" ? "rgba(180,30,30,0.2)"
                          : "rgba(255,255,255,0.08)",
                color: connStatus === "ok" ? "#7de0a8"
                     : connStatus === "error" ? "#f09090"
                     : "rgba(255,255,255,0.55)",
                transition: "all 0.2s",
              }}
            >
              <span>
                {connStatus === "testing" ? "Probando…"
                 : connStatus === "ok"    ? "✔ Conectado"
                 : connStatus === "error" ? "✕ Sin conexión"
                 : "🔌 Probar conexión"}
              </span>
              {connStatus === "testing" && (
                <span style={{ width: 10, height: 10, border: "2px solid rgba(255,255,255,0.2)", borderTopColor: "rgba(255,255,255,0.6)", borderRadius: "50%", display: "inline-block", animation: "spin 0.8s linear infinite" }}/>
              )}
              {connStatus === "ok" && <span style={{ fontSize: 10, opacity: 0.6 }}>backend</span>}
            </button>
            {connStatus === "error" && (
              <p style={{ fontSize: 10, color: "rgba(255,100,100,0.7)", margin: "4px 4px 0", lineHeight: 1.4 }}>
                No se pudo conectar. Avisá al administrador.
              </p>
            )}
          </div>
        )}
        <button
          onClick={() => { onExit(); onClose && onClose(); }}
          style={{
            display: "block", width: "100%", textAlign: "left",
            padding: "9px 14px", border: "none", borderRadius: 7,
            fontSize: 12, fontWeight: 400,
            background: "transparent",
            color: "rgba(255,255,255,0.45)",
            cursor: "pointer", marginBottom: 8,
          }}
        >
          ← Volver a módulos
        </button>
        <div style={{ display: "flex", alignItems: "center", gap: 9, padding: "8px 10px", background: "rgba(255,255,255,0.06)", borderRadius: 8 }}>
          <div style={{ width: 28, height: 28, background: C.primary, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: "white" }}>
              {agent?.name?.split(" ").map(w => w[0]).slice(0, 2).join("").toUpperCase()}
            </span>
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 12, color: "rgba(255,255,255,0.85)", fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{agent?.name?.split(" ")[0]}</div>
            <div style={{ fontSize: 10, color: "rgba(255,255,255,0.35)", marginTop: 1 }}>{agent?.role === "admin" ? "Administrador" : "Agente"}</div>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop sidebar — fijo */}
      <div className="alq-sidebar-desktop">{sidebarContent}</div>

      {/* Mobile overlay */}
      {mobileOpen && (
        <div
          onClick={onClose}
          style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", zIndex: 299 }}
        />
      )}
      <div className={`alq-sidebar-mobile${mobileOpen ? " open" : ""}`}>
        {sidebarContent}
      </div>
    </>
  );
}

/* Topbar móvil para hamburguesa */
function AlqTopBar({ onMenuOpen, screen, logoUrl, onAgenda, recPendientesHoy = 0 }) {
  const labels = {
    alq_dashboard: "Panel general", alq_contratos: "Contratos",
    alq_cobros: "Cobros",
    alq_indices: "Actualización de valores", alq_docs: "Documentos",
    alq_reportes: "Reportes", alq_inquilinos: "Inquilinos",
    alq_propietarios: "Propietarios", alq_config: "Configuración",
  };
  return (
    <div className="alq-topbar-mobile" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 1rem", height: 52, background: "white", borderBottom: `2px solid ${C.primary}`, position: "sticky", top: 0, zIndex: 100 }}>
      <button onClick={onMenuOpen} style={{ background: "none", border: "none", cursor: "pointer", padding: "6px 8px", display: "flex", flexDirection: "column", gap: 4 }}>
        <span style={{ display: "block", width: 20, height: 2, background: C.primary, borderRadius: 2 }} />
        <span style={{ display: "block", width: 14, height: 2, background: C.primary, borderRadius: 2 }} />
        <span style={{ display: "block", width: 20, height: 2, background: C.primary, borderRadius: 2 }} />
      </button>
      <span style={{ fontSize: 14, fontWeight: 600, color: C.primary }}>{labels[screen] || "Alquileres"}</span>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <BackendStatusDot />
        {/* Botón Agenda */}
        <button
          onClick={onAgenda}
          title="Agenda y recordatorios"
          style={{ position: "relative", background: "none", border: `1px solid ${C.primaryBorder}`, borderRadius: 16, padding: "4px 10px", cursor: "pointer", fontSize: 11, color: C.primary, fontWeight: 600, display: "flex", alignItems: "center", gap: 4 }}
        >
          🔔
          {recPendientesHoy > 0 && (
            <span style={{ position: "absolute", top: -4, right: -4, background: "#ef4444", color: "white", borderRadius: "50%", fontSize: 9, fontWeight: 800, width: 15, height: 15, display: "flex", alignItems: "center", justifyContent: "center" }}>{recPendientesHoy}</span>
          )}
        </button>
      </div>
    </div>
  );
}

function AlqKPI({label,value,sub,badge,badgeColor,borderColor,progress}) {
  const bc = borderColor||C.primary;
  return (
    <div style={{background:"var(--color-background-primary)",border:"0.5px solid var(--color-border-tertiary)",borderRadius:12,padding:"14px 16px",borderTop:`3px solid ${bc}`}}>
      <div style={{fontSize:10,color:"var(--color-text-tertiary)",letterSpacing:"0.5px",textTransform:"uppercase",marginBottom:5}}>{label}</div>
      <div style={{fontSize:21,fontWeight:600,color:"var(--color-text-primary)",letterSpacing:"-0.5px"}}>{value}</div>
      {sub   && <div style={{fontSize:11,color:"var(--color-text-tertiary)",marginTop:3}}>{sub}</div>}
      {badge && <span style={{display:"inline-block",marginTop:5,fontSize:10,fontWeight:600,padding:"2px 7px",borderRadius:4,background:badgeColor==="success"?"#e6f5ee":badgeColor==="warn"?"#fff3d6":badgeColor==="blue"?"#e8f0fa":"#fceaea",color:badgeColor==="success"?"#1a7a4a":badgeColor==="warn"?"#8a5a00":badgeColor==="blue"?"#1a4a8a":C.primary}}>{badge}</span>}
      {progress!=null && (
        <div style={{marginTop:8,height:4,borderRadius:2,background:"var(--color-background-tertiary,#EDE4D3)",overflow:"hidden"}}>
          <div style={{height:"100%",width:`${Math.max(0,Math.min(100,progress))}%`,background:bc,borderRadius:2,transition:"width 0.3s"}}/>
        </div>
      )}
    </div>
  );
}

function AlqPill({status}) {
  const map={
    "Pagado":{bg:"#e6f5ee",color:"#1a7a4a"},"Vigente":{bg:"#e6f5ee",color:"#1a7a4a"},
    "Al día":{bg:"#e6f5ee",color:"#1a7a4a"},"Pendiente":{bg:"#fff3d6",color:"#8a5a00"},"Saldo pendiente":{bg:"#fff3d6",color:"#8a5a00"},
    "Moroso":{bg:"#fceaea",color:"#7a0c0c"},"Vence 60d":{bg:"#e8f0fa",color:"#1a4a8a"},
    "Vencido":{bg:"#fceaea",color:"#7a0c0c"},"Rescindido":{bg:"#EDE4D3",color:"#44403C"},
    "Borrador":{bg:"#EDE4D3",color:"#44403C"},
    // DIAG-20/ALQ-BUG-08: cuota vencida detectada automáticamente, sin gestión
    // manual del agente todavía — mismo tono de alerta que "Moroso" pero un poco
    // más claro para distinguir "recién detectada" de "mora ya confirmada".
    "Atrasado":{bg:"#fde3d3",color:"#a13d00"},
    // ALQ-RESCISION-01: cuota futura dada de baja porque el contrato se
    // rescindió antes de esa fecha — no se elimina, se marca para no perder
    // el registro (auditoría / historial), pero deja de "pesar" en Cobros.
    "Cancelada":{bg:"#EDE4D3",color:"#78716C"},
  };
  const s=map[status]||{bg:"#EDE4D3",color:"#44403C"};
  return (<span style={{display:"inline-flex",alignItems:"center",gap:4,fontSize:10,fontWeight:600,padding:"3px 8px",borderRadius:20,background:s.bg,color:s.color,whiteSpace:"nowrap",flexShrink:0}}>
    <span style={{width:5,height:5,borderRadius:"50%",background:s.color,flexShrink:0}}/>
    {status}
  </span>);
}

// ALQ-MEJ-14: menú compacto de acciones (kebab "⋮") — reemplaza filas de
// muchos botones sueltos (que con flexWrap se apilaban en varias líneas y
// hacían crecer mucho la altura de cada fila en pantallas angostas) por un
// único botón que despliega las acciones en un popover, sin afectar la
// altura de la fila. Recibe items:[{label, onClick?, href?, style?}] — los
// falsy (condicionales) se descartan solos. Cierra al hacer click afuera.
function AccionesMenu({items, title="Acciones"}) {
  const [open,setOpen]=useState(false);
  const [pos,setPos]=useState(null); // {top,left,openUp}
  const btnRef=useRef(null);
  const popRef=useRef(null);

  const calcPos=()=>{
    const r=btnRef.current?.getBoundingClientRect();
    if(!r) return;
    const spacioAbajo=window.innerHeight-r.bottom;
    const openUp=spacioAbajo<220 && r.top>spacioAbajo;
    setPos({
      top: openUp ? undefined : r.bottom+4,
      bottom: openUp ? (window.innerHeight-r.top+4) : undefined,
      right: Math.max(8, window.innerWidth-r.right),
      openUp,
    });
  };

  useEffect(()=>{
    if(!open) return;
    calcPos();
    const close=()=>setOpen(false);
    const onDoc=e=>{
      if(btnRef.current?.contains(e.target)) return;
      if(popRef.current?.contains(e.target)) return;
      setOpen(false);
    };
    // Scroll/resize invalidan la posición calculada (la tabla puede tener
    // su propio scroll horizontal) — se cierra en vez de reposicionar para
    // no arrastrar el popover mal alineado.
    document.addEventListener("mousedown",onDoc);
    window.addEventListener("scroll",close,true);
    window.addEventListener("resize",close);
    return ()=>{
      document.removeEventListener("mousedown",onDoc);
      window.removeEventListener("scroll",close,true);
      window.removeEventListener("resize",close);
    };
  },[open]);

  const visibles=(items||[]).filter(Boolean);
  if(visibles.length===0) return null;

  return (
    <>
      <button
        ref={btnRef}
        onClick={e=>{e.stopPropagation(); setOpen(v=>!v);}}
        title={title}
        style={{fontSize:15,padding:"3px 9px",cursor:"pointer",borderRadius:5,lineHeight:1,background:open?"var(--color-background-secondary)":"transparent",border:`0.5px solid ${open?"#A8A29E":"#EDE4D3"}`,color:"var(--color-text-secondary)"}}
      >⋮</button>
      {open&&pos&&createPortal(
        <div
          ref={popRef}
          onClick={e=>e.stopPropagation()}
          style={{position:"fixed",top:pos.top,bottom:pos.bottom,right:pos.right,zIndex:9999,background:"var(--color-background-primary)",border:"0.5px solid var(--color-border-tertiary)",borderRadius:8,boxShadow:"0 6px 24px rgba(0,0,0,0.2)",padding:5,display:"flex",flexDirection:"column",gap:3,minWidth:170,maxWidth:240,maxHeight:"70vh",overflowY:"auto"}}
        >
          {visibles.map((it,i)=> it.href ? (
            <a key={i} href={it.href} target="_blank" rel="noopener noreferrer" onClick={()=>setOpen(false)}
              style={{fontSize:12,padding:"8px 10px",borderRadius:5,textDecoration:"none",whiteSpace:"nowrap",display:"flex",alignItems:"center",gap:6,cursor:"pointer",...(it.style||{})}}
            >{it.label}</a>
          ) : (
            <button key={i} onClick={()=>{setOpen(false); it.onClick&&it.onClick();}}
              style={{fontSize:12,padding:"8px 10px",cursor:"pointer",borderRadius:5,textAlign:"left",whiteSpace:"nowrap",border:"none",display:"flex",alignItems:"center",gap:6,...(it.style||{})}}
            >{it.label}</button>
          ))}
        </div>,
        document.body
      )}
    </>
  );
}

function AlqNotif({notif}) {
  if (!notif) return null;
  return <div style={{position:"fixed",top:58,right:12,background:notif.type==="error"?"var(--color-background-danger)":"var(--color-background-success)",border:`0.5px solid ${notif.type==="error"?"var(--color-border-danger)":"var(--color-border-success)"}`,borderRadius:8,padding:"9px 14px",fontSize:13,color:notif.type==="error"?"var(--color-text-danger)":"var(--color-text-success)",zIndex:200,maxWidth:300}}>{notif.msg}</div>;
}

function AlqModal({title,onClose,children,wide}) {
  // Prevent body scroll when modal is open
  useEffect(() => {
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = ""; };
  }, []);
  return (
    <div className="alq-modal-overlay" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`alq-modal-box${wide?" wide":""}`}>
        <div className="alq-modal-header">
          <h3 className="alq-modal-title">{title}</h3>
          <button className="alq-modal-close" onClick={onClose}>×</button>
        </div>
        <div>{children}</div>
      </div>
    </div>
  );
}

function AlqField({label,children,required,hint}) {
  return (
    <div style={{marginBottom:12}}>
      <label style={{fontSize:12,color:"var(--color-text-secondary)",display:"block",marginBottom:4,fontWeight:500}}>
        {label}{required&&<span style={{color:C.primary}}> *</span>}
      </label>
      {children}
      {hint&&<p style={{fontSize:11,color:"var(--color-text-tertiary)",margin:"3px 0 0"}}>{hint}</p>}
    </div>
  );
}

// ─── PDF ALQUILERES ────────────────────────────────────────────
const generateAlqPDF = (tipo, data, extra={}) => {
  const fecha = new Date().toLocaleDateString("es-AR",{day:"2-digit",month:"long",year:"numeric"});
  let titulo = "", cuerpo = "";

  if (tipo === "contrato") {
    titulo = `CONTRATO DE LOCACIÓN — ${data.docId||""}`;
    // Canal de comunicación con contacto real del inquilino
    const canalLabel = extra.canalComunicacion || data.canalComunicacion || "—";
    const telInq = extra.telInquilino || "";
    const emailInq = extra.emailInquilino || "";
    let contactoInq = "";
    if (canalLabel === "WhatsApp" || canalLabel === "Ambos") contactoInq += telInq ? `Tel/WA: ${telInq}` : "";
    if (canalLabel === "Email" || canalLabel === "Ambos") contactoInq += (contactoInq ? " · " : "") + (emailInq ? `Email: ${emailInq}` : "");
    if (!contactoInq) contactoInq = telInq || emailInq || "—";
    cuerpo = `
      <div class="section-title">Partes</div>
      <table><tbody>
        <tr><td class="label-cell">Propietario</td><td>${extra.propietario||"—"}</td></tr>
        <tr><td class="label-cell">Inquilino</td><td>${extra.inquilino||"—"}</td></tr>
        <tr><td class="label-cell">Propiedad</td><td>${extra.propiedad||"—"}</td></tr>
      </tbody></table>
      <div class="section-title">Condiciones económicas</div>
      <table><tbody>
        <tr><td class="label-cell">Monto inicial</td><td><strong style="color:#7A0C0C">${fmtPesos(parseFloat(data.montoInicial||0))}</strong></td></tr>
        <tr><td class="label-cell">Depósito</td><td>${fmtPesos(parseFloat(data.deposito||0))}</td></tr>
        <tr><td class="label-cell">Inicio</td><td>${fmtDate(data.fechaInicio)}</td></tr>
        <tr><td class="label-cell">Fin</td><td>${fmtDate(data.fechaFin)}</td></tr>
        <tr><td class="label-cell">Índice de actualización</td><td>${data.indice||"—"}${data.indice==="MANUAL"&&data.indiceManual?" ("+data.indiceManual+")":""}</td></tr>
        <tr><td class="label-cell">Período de actualización</td><td>${data.periodoActualizacion||"—"} meses</td></tr>
        <tr><td class="label-cell">Impuestos inmobiliarios</td><td>${data.pagaImpuestos?"A cargo del inquilino":"A cargo del propietario"}</td></tr>
        <tr><td class="label-cell">Creado por</td><td>${data.creadoPor||"—"}</td></tr>
      </tbody></table>
      <div class="section-title">Contacto preferido</div>
      <table><tbody>
        <tr><td class="label-cell">Canal</td><td>${canalLabel}</td></tr>
        <tr><td class="label-cell">Datos de contacto</td><td>${contactoInq}</td></tr>
      </tbody></table>
      ${data.observaciones?`<div class="section-title">Observaciones</div><p style="font-size:13px;color:#444;line-height:1.7;white-space:pre-wrap">${data.observaciones}</p>`:""}
      ${data.clausulasExtra?`<div class="section-title">Cláusulas adicionales</div><p style="font-size:13px;color:#444;line-height:1.7;white-space:pre-wrap">${data.clausulasExtra}</p>`:""}
    `;
  } else if (tipo === "cobro" || tipo === "recibo") {
    titulo = `RECIBO DE PAGO — ${data.docId||""}`;
    cuerpo = `
      <div class="section-title">Detalle del pago</div>
      <table><tbody>
        <tr><td class="label-cell">Inquilino</td><td>${extra.inquilino||"—"}</td></tr>
        <tr><td class="label-cell">Propiedad</td><td>${extra.propiedad||"—"}</td></tr>
        <tr><td class="label-cell">Período</td><td>${data.periodo||"—"}</td></tr>
        <tr><td class="label-cell">Monto alquiler</td><td>${fmtPesos(parseFloat(data.monto||0))}</td></tr>
        <tr><td class="label-cell">Mora</td><td>${data.mora>0?fmtPesos(data.mora):"Sin mora"}</td></tr>
        ${parseFloat(data.impuestos)>0?`<tr><td class="label-cell">Impuestos inmobiliarios</td><td>${fmtPesos(parseFloat(data.impuestos))}</td></tr>`:""}
        ${data.indiceAplicado?`<tr><td class="label-cell">Índice aplicado</td><td>${data.indiceAplicado}${data.pctAplicado?` (+${data.pctAplicado}%)`:""}</td></tr>`:""}
        ${data.periodoIndice?`<tr><td class="label-cell">Período del aumento</td><td>${data.periodoIndice}</td></tr>`:""}
        <tr><td class="label-cell">Total cobrado</td><td><strong style="color:#7A0C0C">${fmtPesos(parseFloat(data.totalCobrado||0))}</strong></td></tr>
        <tr><td class="label-cell">Fecha de pago</td><td>${fmtDate(data.fechaRegistro)}</td></tr>
        <tr><td class="label-cell">Registrado por</td><td>${data.registradoPor||"—"}</td></tr>
        <tr><td class="label-cell">Estado</td><td>${data.estado||"—"}</td></tr>
        ${data.diferencia && Math.abs(data.diferencia)>1 ? `<tr style="background:${data.diferenciaTipo==='favor'?'#e6f5ee':'#FCEAEA'}"><td class="label-cell" style="color:${data.diferenciaTipo==='favor'?'#1a7a4a':'#7A0C0C'};font-weight:700">${data.diferenciaTipo==='favor'?'✅ Saldo a favor del inquilino':'⚠ Saldo en contra del inquilino'}</td><td style="font-weight:700;color:${data.diferenciaTipo==='favor'?'#1a7a4a':'#7A0C0C'}">${data.diferenciaTipo==='favor'?'+':''}${fmtPesos(data.diferencia)}</td></tr>` : ""}
      </tbody></table>
      ${data.observaciones?`<div class="section-title">Observaciones</div><p style="font-size:13px;color:#444;line-height:1.7;white-space:pre-wrap">${data.observaciones}</p>`:""}
    `;
  } else if (tipo === "liquidacion") {
    titulo = `LIQUIDACIÓN — ${data.docId||""}`;
    cuerpo = `
      <div class="section-title">Liquidación a propietario</div>
      <table><tbody>
        <tr><td class="label-cell">Propietario</td><td>${extra.propietario||"—"}</td></tr>
        <tr><td class="label-cell">Inquilino</td><td>${extra.inquilino||"—"}</td></tr>
        <tr><td class="label-cell">Propiedad</td><td>${extra.propiedad||"—"}</td></tr>
        <tr><td class="label-cell">Período</td><td>${data.periodo||"—"}</td></tr>
        <tr><td class="label-cell">Total cobrado</td><td>${fmtPesos(data.totalCobrado)}</td></tr>
        <tr><td class="label-cell">Honorarios (${extra.pct||9}%)</td><td style="color:#7A0C0C">− ${fmtPesos(data.honorarios)}</td></tr>
        <tr><td class="label-cell">Neto a transferir</td><td><strong style="font-size:18px;color:#1A7A4A">${fmtPesos(data.neto)}</strong></td></tr>
        <tr><td class="label-cell">Generado por</td><td>${data.generadoPor||"—"}</td></tr>
        <tr><td class="label-cell">Fecha</td><td>${fmtDate(data.fecha)}</td></tr>
        ${data.diferencia && Math.abs(data.diferencia)>1 ? `<tr style="background:${data.diferenciaTipo==='favor'?'#e6f5ee':'#FCEAEA'}"><td class="label-cell" style="color:${data.diferenciaTipo==='favor'?'#1a7a4a':'#7A0C0C'};font-weight:700">${data.diferenciaTipo==='favor'?'✅ Saldo a favor del inquilino':'⚠ Saldo en contra del inquilino'}</td><td style="font-weight:700;color:${data.diferenciaTipo==='favor'?'#1a7a4a':'#7A0C0C'}">${data.diferenciaTipo==='favor'?'+':''}${fmtPesos(data.diferencia)}</td></tr>` : ""}
      </tbody></table>
      ${data.observaciones?`<div class="section-title">Observaciones</div><p style="font-size:13px;color:#444;line-height:1.7;white-space:pre-wrap">${data.observaciones}</p>`:""}
    `;
  } else if (tipo === "liquidaciones_lote") {
    // ALQ-MEJ-11: PDF con varias liquidaciones seleccionadas, en formato tabla.
    // `data.rows` ya viene con los nombres resueltos (propietario/propiedad/
    // inquilino/contrato), porque esta función no tiene acceso directo a los
    // arrays de propietarios/inquilinos/etc. de AlquileresApp.
    const rows = data.rows || [];
    titulo = `LIQUIDACIONES — ${rows.length} período${rows.length!==1?"s":""}`;
    const totCobrado = rows.reduce((a,r)=>a+(parseFloat(r.totalCobrado)||0),0);
    const totHon = rows.reduce((a,r)=>a+(parseFloat(r.honorarios)||0),0);
    const totNeto = rows.reduce((a,r)=>a+(parseFloat(r.neto)||0),0);
    cuerpo = `
      <div class="section-title">Detalle de liquidaciones (${rows.length})</div>
      <table style="font-size:11px"><thead><tr>
        <th style="text-align:left;padding:8px 8px;border-bottom:2px solid #7A0C0C;color:#7A0C0C;font-size:10px;text-transform:uppercase">Propietario</th>
        <th style="text-align:left;padding:8px 8px;border-bottom:2px solid #7A0C0C;color:#7A0C0C;font-size:10px;text-transform:uppercase">Propiedad</th>
        <th style="text-align:left;padding:8px 8px;border-bottom:2px solid #7A0C0C;color:#7A0C0C;font-size:10px;text-transform:uppercase">Contrato</th>
        <th style="text-align:left;padding:8px 8px;border-bottom:2px solid #7A0C0C;color:#7A0C0C;font-size:10px;text-transform:uppercase">Inquilino</th>
        <th style="text-align:left;padding:8px 8px;border-bottom:2px solid #7A0C0C;color:#7A0C0C;font-size:10px;text-transform:uppercase">Período</th>
        <th style="text-align:right;padding:8px 8px;border-bottom:2px solid #7A0C0C;color:#7A0C0C;font-size:10px;text-transform:uppercase">Cobrado</th>
        <th style="text-align:right;padding:8px 8px;border-bottom:2px solid #7A0C0C;color:#7A0C0C;font-size:10px;text-transform:uppercase">Honorarios</th>
        <th style="text-align:right;padding:8px 8px;border-bottom:2px solid #7A0C0C;color:#7A0C0C;font-size:10px;text-transform:uppercase">Neto</th>
      </tr></thead><tbody>
        ${rows.map((r,i)=>`
        <tr style="background:${i%2?'#FAFAFA':'#FFFFFF'}">
          <td style="padding:7px 8px;border-bottom:1px solid rgba(0,0,0,0.06)">${r.propietario||"—"}</td>
          <td style="padding:7px 8px;border-bottom:1px solid rgba(0,0,0,0.06)">${r.propiedad||"—"}</td>
          <td style="padding:7px 8px;border-bottom:1px solid rgba(0,0,0,0.06)">${r.contrato||"—"}</td>
          <td style="padding:7px 8px;border-bottom:1px solid rgba(0,0,0,0.06)">${r.inquilino||"—"}</td>
          <td style="padding:7px 8px;border-bottom:1px solid rgba(0,0,0,0.06)">${r.periodo||"—"}</td>
          <td style="padding:7px 8px;border-bottom:1px solid rgba(0,0,0,0.06);text-align:right">${fmtPesos(r.totalCobrado)}</td>
          <td style="padding:7px 8px;border-bottom:1px solid rgba(0,0,0,0.06);text-align:right;color:#7A0C0C">− ${fmtPesos(r.honorarios)}</td>
          <td style="padding:7px 8px;border-bottom:1px solid rgba(0,0,0,0.06);text-align:right;font-weight:700;color:#1A7A4A">${fmtPesos(r.neto)}</td>
        </tr>`).join("")}
      </tbody>
      <tfoot><tr style="background:#F9F0F0">
        <td colspan="5" style="padding:9px 8px;font-weight:700;color:#7A0C0C;font-size:11px;text-transform:uppercase">Totales</td>
        <td style="padding:9px 8px;text-align:right;font-weight:700">${fmtPesos(totCobrado)}</td>
        <td style="padding:9px 8px;text-align:right;font-weight:700;color:#7A0C0C">− ${fmtPesos(totHon)}</td>
        <td style="padding:9px 8px;text-align:right;font-weight:700;color:#1A7A4A;font-size:13px">${fmtPesos(totNeto)}</td>
      </tr></tfoot>
      </table>
    `;
  } else if (tipo === "contratos_lote") {
    // ALQ-MEJ-13: PDF con varios contratos seleccionados, en formato tabla.
    // `data.rows` ya viene con los nombres resueltos (mismo criterio que
    // liquidaciones_lote, generateAlqPDF no tiene acceso directo a los
    // arrays de propietarios/inquilinos/propiedades de AlquileresApp).
    const rows = data.rows || [];
    titulo = `CONTRATOS — ${rows.length} seleccionado${rows.length!==1?"s":""}`;
    const totMonto = rows.reduce((a,r)=>a+(parseFloat(r.monto)||0),0);
    cuerpo = `
      <div class="section-title">Detalle de contratos (${rows.length})</div>
      <table style="font-size:11px"><thead><tr>
        <th style="text-align:left;padding:8px 8px;border-bottom:2px solid #7A0C0C;color:#7A0C0C;font-size:10px;text-transform:uppercase">Contrato</th>
        <th style="text-align:left;padding:8px 8px;border-bottom:2px solid #7A0C0C;color:#7A0C0C;font-size:10px;text-transform:uppercase">Propietario</th>
        <th style="text-align:left;padding:8px 8px;border-bottom:2px solid #7A0C0C;color:#7A0C0C;font-size:10px;text-transform:uppercase">Inquilino</th>
        <th style="text-align:left;padding:8px 8px;border-bottom:2px solid #7A0C0C;color:#7A0C0C;font-size:10px;text-transform:uppercase">Propiedad</th>
        <th style="text-align:left;padding:8px 8px;border-bottom:2px solid #7A0C0C;color:#7A0C0C;font-size:10px;text-transform:uppercase">Vigencia</th>
        <th style="text-align:right;padding:8px 8px;border-bottom:2px solid #7A0C0C;color:#7A0C0C;font-size:10px;text-transform:uppercase">Monto actual</th>
        <th style="text-align:left;padding:8px 8px;border-bottom:2px solid #7A0C0C;color:#7A0C0C;font-size:10px;text-transform:uppercase">Estado</th>
        <th style="text-align:left;padding:8px 8px;border-bottom:2px solid #7A0C0C;color:#7A0C0C;font-size:10px;text-transform:uppercase">Índice</th>
      </tr></thead><tbody>
        ${rows.map((r,i)=>`
        <tr style="background:${i%2?'#FAFAFA':'#FFFFFF'}">
          <td style="padding:7px 8px;border-bottom:1px solid rgba(0,0,0,0.06);font-family:monospace;font-size:10px">${r.docId||"—"}</td>
          <td style="padding:7px 8px;border-bottom:1px solid rgba(0,0,0,0.06)">${r.propietario||"—"}</td>
          <td style="padding:7px 8px;border-bottom:1px solid rgba(0,0,0,0.06)">${r.inquilino||"—"}</td>
          <td style="padding:7px 8px;border-bottom:1px solid rgba(0,0,0,0.06)">${r.propiedad||"—"}</td>
          <td style="padding:7px 8px;border-bottom:1px solid rgba(0,0,0,0.06)">${r.inicio||"—"} → ${r.fin||"—"}</td>
          <td style="padding:7px 8px;border-bottom:1px solid rgba(0,0,0,0.06);text-align:right;font-weight:600">${fmtPesos(r.monto)}</td>
          <td style="padding:7px 8px;border-bottom:1px solid rgba(0,0,0,0.06)">${r.estado||"—"}</td>
          <td style="padding:7px 8px;border-bottom:1px solid rgba(0,0,0,0.06)">${r.indice||"—"}</td>
        </tr>`).join("")}
      </tbody>
      <tfoot><tr style="background:#F9F0F0">
        <td colspan="5" style="padding:9px 8px;font-weight:700;color:#7A0C0C;font-size:11px;text-transform:uppercase">Total</td>
        <td style="padding:9px 8px;text-align:right;font-weight:700;color:#1A7A4A;font-size:13px">${fmtPesos(totMonto)}</td>
        <td colspan="2"></td>
      </tr></tfoot>
      </table>
    ` + (() => {
      // Pedido de Ale (sesión CONTRATOS-EXPORT-02): historial de pagos con los
      // aumentos aplicados en el período que corresponde, agrupado por
      // contrato para que se entienda a cuál pertenece cada bloque — se
      // agrega DEBAJO de la tabla principal, que queda sin cambios.
      const conHistorial = rows.filter(r=>(r.pagosHistorial||[]).length>0);
      if (!conHistorial.length) return "";
      return `
        <div class="section-title" style="margin-top:26px">Historial de pagos y aumentos aplicados</div>
        ${conHistorial.map(r=>`
          <div style="margin-bottom:16px;page-break-inside:avoid">
            <div style="font-size:12px;font-weight:700;color:#1A1A1A;margin-bottom:5px">${r.docId||"—"} · ${r.inquilino||"—"} — ${r.propiedad||"—"}</div>
            <table style="font-size:10.5px;margin-bottom:4px"><thead><tr>
              <th style="text-align:left;padding:5px 8px;border-bottom:1.5px solid #7A0C0C;color:#7A0C0C;font-size:9px;text-transform:uppercase">Período</th>
              <th style="text-align:right;padding:5px 8px;border-bottom:1.5px solid #7A0C0C;color:#7A0C0C;font-size:9px;text-transform:uppercase">Monto</th>
              <th style="text-align:left;padding:5px 8px;border-bottom:1.5px solid #7A0C0C;color:#7A0C0C;font-size:9px;text-transform:uppercase">Aumento aplicado</th>
              <th style="text-align:left;padding:5px 8px;border-bottom:1.5px solid #7A0C0C;color:#7A0C0C;font-size:9px;text-transform:uppercase">Estado</th>
            </tr></thead><tbody>
              ${r.pagosHistorial.map((p,i)=>`
              <tr style="background:${i%2?'#FAFAFA':'#FFFFFF'}">
                <td style="padding:4px 8px;border-bottom:1px solid rgba(0,0,0,0.06)">${p.periodo}</td>
                <td style="padding:4px 8px;border-bottom:1px solid rgba(0,0,0,0.06);text-align:right">${fmtPesos(p.monto)}</td>
                <td style="padding:4px 8px;border-bottom:1px solid rgba(0,0,0,0.06)">${p.pctAplicado!=null?`+${p.pctAplicado}% (${p.indiceAplicado||"—"})`:"—"}</td>
                <td style="padding:4px 8px;border-bottom:1px solid rgba(0,0,0,0.06)">${p.estado}</td>
              </tr>`).join("")}
            </tbody></table>
          </div>
        `).join("")}
      `;
    })();
  }

  const html = `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"/>
  <style>
    @import url('https://fonts.googleapis.com/css2?family=Raleway:wght@300;400;500;600;700&family=DM+Serif+Display&display=swap');
    *{box-sizing:border-box;margin:0;padding:0}
    body{font-family:'Raleway',sans-serif;color:#1A1A1A;background:white}
    .page{max-width:${(tipo==="liquidaciones_lote"||tipo==="contratos_lote")?"1000":"800"}px;margin:0 auto;padding:40px 48px}
    .header{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:32px;padding-bottom:18px;border-bottom:2px solid #7A0C0C}
    .logo-area h1{font-family:'DM Serif Display',serif;font-size:24px;color:#7A0C0C}
    .logo-area p{font-size:10px;color:#9B9B9B;letter-spacing:2px;text-transform:uppercase;margin-top:3px}
    .doc-info{text-align:right;font-size:12px;color:#6B6B6B}
    .doc-info strong{display:block;font-size:13px;color:#1A1A1A;margin-bottom:2px}
    .doc-title{font-size:15px;font-weight:700;color:#7A0C0C;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:20px;padding:12px 16px;background:#F9F0F0;border-radius:8px}
    .section-title{font-size:10px;letter-spacing:2px;text-transform:uppercase;color:#7A0C0C;font-weight:600;margin:22px 0 8px;padding-bottom:5px;border-bottom:1px solid rgba(122,12,12,0.15)}
    table{width:100%;border-collapse:collapse;margin-bottom:16px;font-size:13px}
    .label-cell{padding:9px 12px;color:#6B6B6B;width:38%;border-bottom:1px solid rgba(0,0,0,0.06);font-weight:500}
    td{padding:9px 12px;border-bottom:1px solid rgba(0,0,0,0.06)}
    .footer{margin-top:32px;padding-top:14px;border-top:1px solid #e8e8e8;display:flex;justify-content:space-between;font-size:11px;color:#9B9B9B}
    @media print{body{padding:0}.page{padding:24px 32px}}
    ${(tipo==="liquidaciones_lote"||tipo==="contratos_lote")?"@page{size:landscape}":""}
  </style></head><body>
  <div class="page">
    <div class="header">
      <div class="logo-area">
        <h1>${extra.inmobiliaria||"Álvarez Inmobiliaria"}</h1>
        <p>Gestión de alquileres</p>
      </div>
      <div class="doc-info">
        <strong>${titulo}</strong>
        ${fecha}<br/>Agente: ${extra.agente||"—"}
      </div>
    </div>
    <div class="doc-title">${titulo}</div>
    ${cuerpo}
    <div class="footer">
      <div>${extra.inmobiliaria||""} · ${extra.emailInmob||""}</div>
      <div>Generado: ${fecha}</div>
    </div>
  </div>
  <script>window.onload=()=>window.print();</script>
  </body></html>`;

  const win = window.open("", "_blank");
  if (win) { win.document.write(html); win.document.close(); }
  else { alert("Bloqueaste las ventanas emergentes. Permitilas para generar el PDF."); }
};

// ─── COMPARTIR VÍA MAIL / WHATSAPP ─────────────────────────────
const shareViaWhatsApp = (texto, telefono) => {
  const encoded = encodeURIComponent(texto);
  const url = telefono
    ? `https://wa.me/${telefono.replace(/\D/g,"")}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`;
  window.open(url, "_blank");
};

const shareViaMail = (asunto, cuerpo, email) => {
  const url = `mailto:${email||""}?subject=${encodeURIComponent(asunto)}&body=${encodeURIComponent(cuerpo)}`;
  window.location.href = url;
};

// Normaliza cualquier teléfono guardado (con o sin código de país) al
// formato que espera wa.me. Los campos "telefonoWA" ya suelen venir con
// "54" adelante (son para el bot); los campos "telefono" comunes son
// locales (ej. "11-1234-5678") — a esos se les antepone "54".
const normTelWA = (raw) => {
  const d = (raw || "").replace(/\D/g, "");
  if (!d) return "";
  return d.startsWith("54") ? d : "54" + d;
};

// Ícono de WhatsApp (SVG inline, igual al usado en Leads Emprendimientos) —
// reemplaza los badges de texto "WA" para que se identifique de un vistazo.
function WhatsAppIcon({ size = 15, style }) {
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} style={{ display: "block", flexShrink: 0, ...style }} aria-label="WhatsApp">
      <path fill="#25D366" d="M16 0C7.163 0 0 7.163 0 16c0 2.82.737 5.468 2.026 7.762L0 32l8.44-2.213A15.93 15.93 0 0 0 16 32c8.837 0 16-7.163 16-16S24.837 0 16 0Z" />
      <path fill="#fff" d="M23.3 19.13c-.39-.196-2.28-1.126-2.634-1.254-.353-.128-.61-.196-.867.196-.256.392-.995 1.254-1.22 1.51-.225.257-.45.29-.84.098-.39-.196-1.645-.606-3.134-1.934-1.159-1.034-1.942-2.31-2.168-2.702-.226-.392-.024-.604.17-.798.174-.174.39-.45.585-.676.194-.225.259-.386.389-.643.13-.257.065-.482-.032-.677-.098-.196-.868-2.093-1.19-2.867-.313-.755-.632-.653-.868-.665l-.74-.013c-.257 0-.673.098-1.025.482-.353.385-1.347 1.317-1.347 3.212 0 1.896 1.379 3.728 1.572 3.985.193.257 2.716 4.15 6.582 5.82.92.398 1.638.635 2.198.812.923.294 1.763.252 2.428.153.74-.111 2.28-.933 2.6-1.834.322-.9.322-1.671.226-1.834-.097-.163-.353-.257-.74-.451Z" />
    </svg>
  );
}

// Botón compacto reutilizable para las tarjetas: ícono de WhatsApp que abre
// el modal de composición en vez de salir directo a wa.me.
function WABtn({ onClick, disabled, title }) {
  return (
    <button
      onClick={e => { e.stopPropagation(); if (!disabled) onClick(); }}
      disabled={disabled}
      title={title || (disabled ? "Sin teléfono cargado" : "Enviar WhatsApp")}
      style={{
        display: "inline-flex", alignItems: "center", justifyContent: "center",
        width: 24, height: 24, padding: 0, borderRadius: 6,
        background: disabled ? "var(--color-background-secondary)" : "#e6f5ee",
        border: `0.5px solid ${disabled ? "#EDE4D3" : "#a3d9b8"}`,
        cursor: disabled ? "default" : "pointer", opacity: disabled ? 0.4 : 1, flexShrink: 0,
      }}
    ><WhatsAppIcon size={13} /></button>
  );
}

// ─── Modal de composición de WhatsApp ───────────────────────────
// Popup compartido: se abre al tocar el ícono de WhatsApp en cualquier
// tarjeta (propietario, inquilino, contrato, liquidación, reclamo), muestra
// a quién se le escribe y deja editar el mensaje antes de salir a wa.me —
// mismo criterio que el módulo de Leads Emprendimientos.
function WhatsAppComposeModal({ data, onClose }) {
  const [mensaje, setMensaje] = useState(data.mensaje || "");
  const inp = { width: "100%", boxSizing: "border-box", fontSize: 13, padding: "7px 10px", border: "0.5px solid var(--color-border-secondary)", borderRadius: 6, background: "var(--color-background-primary)", color: "var(--color-text-primary)" };
  const enviar = () => {
    const url = `https://wa.me/${data.telefono}${mensaje.trim() ? `?text=${encodeURIComponent(mensaje.trim())}` : ""}`;
    window.open(url, "_blank");
    onClose();
  };
  return (
    <AlqModal title="Enviar WhatsApp" onClose={onClose}>
      <div style={{ display: "flex", flexDirection: "column", gap: 2, marginBottom: 12, padding: "9px 12px", background: "var(--color-background-secondary)", borderRadius: 8 }}>
        <span style={{ fontSize: 13, fontWeight: 700, color: "var(--color-text-primary)" }}>{data.nombre || "(sin nombre)"}</span>
        <span style={{ fontSize: 12, color: "var(--color-text-secondary)" }}>+{data.telefono}</span>
      </div>
      <AlqField label="Mensaje">
        <textarea
          style={{ ...inp, minHeight: 110, resize: "vertical", fontFamily: "inherit" }}
          value={mensaje}
          onChange={e => setMensaje(e.target.value)}
          placeholder="Escribí el mensaje..."
          autoFocus
        />
      </AlqField>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
        <button onClick={onClose} style={{ fontSize: 12, padding: "7px 14px", borderRadius: 6, border: "0.5px solid var(--color-border-tertiary)", background: "transparent", cursor: "pointer" }}>Cancelar</button>
        <button onClick={enviar} style={{ fontSize: 12, padding: "7px 14px", borderRadius: 6, border: "none", background: "#25D366", color: "white", cursor: "pointer", fontWeight: 600, display: "inline-flex", alignItems: "center", gap: 6 }}>
          <WhatsAppIcon size={13} style={{ filter: "brightness(0) invert(1)" }} /> Abrir WhatsApp
        </button>
      </div>
    </AlqModal>
  );
}

// ═══════════════════════════════════════════════════════════════
// Formularios de Alquileres — Componentes externos (fuera de AlquileresApp
// para cumplir con las reglas de hooks de React y evitar el error #310)
// ═══════════════════════════════════════════════════════════════

const ALQ_INP = {width:"100%",boxSizing:"border-box",fontSize:13,padding:"8px 11px",border:"1.5px solid #C8B8B8",borderRadius:7,background:"var(--color-background-primary)",color:"var(--color-text-primary)",outline:"none",transition:"border-color 0.15s",boxShadow:"inset 0 1px 3px rgba(0,0,0,0.04)"};
const ALQ_SEL = {...ALQ_INP,cursor:"pointer"};
const ALQ_GRID2 = {display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(220px,1fr))",gap:12};
const ALQ_GRID3 = {display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(160px,1fr))",gap:12};
const ALQ_BTN  = {background:C.primary,color:"white",border:"none",padding:"8px 16px",borderRadius:7,cursor:"pointer",fontSize:12,fontWeight:500};
const ALQ_BTNG = {fontSize:12,padding:"6px 12px",cursor:"pointer",borderRadius:6};

// ── Storage helper para documentos de propietarios ──────────────────
const uploadPropietarioDoc = async (propietarioId, file) => {
  const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  const path = `alq-docs/propietarios/${propietarioId}/${Date.now()}_${safe}`;
  const res  = await fetch(`${SB_URL}/storage/v1/object/${path}`, {
    method: "POST",
    headers: { "apikey": SB_KEY, "Authorization": `Bearer ${SB_KEY}`, "Content-Type": file.type || "application/octet-stream", "x-upsert": "true" },
    body: file,
  });
  if (!res.ok) { const e = await res.text(); throw new Error(e); }
  return { url: `${SB_URL}/storage/v1/object/public/${path}`, nombre: file.name, path };
};

const deletePropietarioDoc = async (path) => {
  await fetch(`${SB_URL}/storage/v1/object/${path}`, {
    method: "DELETE",
    headers: { "apikey": SB_KEY, "Authorization": `Bearer ${SB_KEY}` },
  });
};

function AdjuntosPropietario({ propietarioId, archivos, onChange }) {
  const [uploading, setUploading] = useState(false);
  const [uploadErr, setUploadErr] = useState("");
  const [tipoSel,  setTipoSel]   = useState("Escritura");
  const fileRef = useRef();
  const TIPOS_DOC = ["Escritura","Reglamento de copropiedad","Planos","Habilitación","Poder notarial","Otro"];

  const handleFile = async (ev) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    const allowed = ["application/pdf","image/jpeg","image/png","image/jpg"];
    if (!allowed.includes(file.type)) { setUploadErr("Solo PDF, JPG o PNG"); return; }
    if (file.size > 10 * 1024 * 1024) { setUploadErr("El archivo supera 10 MB"); return; }
    setUploadErr("");
    setUploading(true);
    try {
      const id = propietarioId || ("nuevo_" + Date.now());
      const { url, nombre, path } = await uploadPropietarioDoc(id, file);
      const nuevo = { nombre, url, path, tipo: tipoSel, fecha: new Date().toISOString().slice(0,10) };
      onChange([...(archivos||[]), nuevo]);
    } catch(err) { setUploadErr("Error al subir: " + err.message); }
    finally { setUploading(false); if (fileRef.current) fileRef.current.value = ""; }
  };

  const handleDelete = async (idx) => {
    const doc = archivos[idx];
    if (!window.confirm(`¿Eliminar "${doc.nombre}"?`)) return;
    try { if (doc.path) await deletePropietarioDoc(doc.path); } catch {}
    onChange(archivos.filter((_,i)=>i!==idx));
  };

  const iconByTipo = (t) => {
    if (t?.includes("Escritura") || t?.includes("Reglamento")) return "📜";
    if (t?.includes("Plano")) return "📐";
    if (t?.includes("Habilitación")) return "✅";
    if (t?.includes("Poder")) return "⚖️";
    return "📎";
  };

  return (
    <div style={{marginTop:4}}>
      <div style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap",marginBottom:10}}>
        <select value={tipoSel} onChange={ev=>setTipoSel(ev.target.value)} style={{...ALQ_SEL,width:"auto",flex:"1",minWidth:160}}>
          {TIPOS_DOC.map(t=><option key={t}>{t}</option>)}
        </select>
        <input ref={fileRef} type="file" accept=".pdf,.jpg,.jpeg,.png" style={{display:"none"}} onChange={handleFile}/>
        <button
          onClick={()=>fileRef.current?.click()}
          disabled={uploading}
          style={{...ALQ_BTN,display:"flex",alignItems:"center",gap:6,opacity:uploading?0.6:1,whiteSpace:"nowrap"}}
        >
          {uploading
            ? <><span style={{width:12,height:12,border:"2px solid rgba(255,255,255,0.4)",borderTopColor:"white",borderRadius:"50%",display:"inline-block",animation:"spin 0.8s linear infinite"}}/>Subiendo…</>
            : <>⬆ Subir documento</>
          }
        </button>
      </div>
      {uploadErr && <p style={{fontSize:11,color:C.primary,margin:"0 0 8px"}}>{uploadErr}</p>}
      {archivos && archivos.length > 0 ? (
        <div style={{display:"flex",flexDirection:"column",gap:6}}>
          {archivos.map((doc,i)=>(
            <div key={i} style={{display:"flex",alignItems:"center",gap:8,background:"#FDFAF6",borderRadius:7,padding:"7px 10px",border:"0.5px solid #EDE4D3"}}>
              <span style={{fontSize:16,flexShrink:0}}>{iconByTipo(doc.tipo)}</span>
              <div style={{flex:1,minWidth:0}}>
                <div style={{fontSize:12,fontWeight:500,color:"var(--color-text-primary)",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{doc.nombre}</div>
                <div style={{fontSize:11,color:"var(--color-text-tertiary)"}}>{doc.tipo} · {doc.fecha}</div>
              </div>
              <a href={doc.url} target="_blank" rel="noreferrer"
                style={{fontSize:11,color:"var(--blue)",textDecoration:"none",padding:"3px 8px",border:"0.5px solid var(--blue)",borderRadius:5,flexShrink:0}}>
                ↓ Ver
              </a>
              <button onClick={()=>handleDelete(i)}
                style={{background:"none",border:"none",cursor:"pointer",color:"var(--text-muted)",fontSize:15,padding:"2px 4px",flexShrink:0,lineHeight:1}}
                title="Eliminar">
                ×
              </button>
            </div>
          ))}
        </div>
      ) : (
        <p style={{fontSize:12,color:"var(--color-text-tertiary)",margin:0,fontStyle:"italic"}}>Sin archivos adjuntos aún.</p>
      )}
    </div>
  );
}

function FormPropietario({ modal, onClose, onSave }) {
  const e = modal?.editing;
  const defF = {
    // — campos originales —
    nombre:"", dni:"", cuit:"", domicilio:"", telefono:"", email:"",
    cbu:"", banco:"", condAfip:"Monotributista", observaciones:"",
    // — campos nuevos —
    telefonoWA:"", alias:"", porcentajeRetencion:"0",
    preferenciaComunicacion:"WhatsApp", recibeResumenMensual:false,
    notasInternas:"", archivos:[],
  };
  const [f, setF] = useState(e ? { ...defF, ...e, archivos: e.archivos||[] } : defF);
  const u = (k,v) => setF(p=>({...p,[k]:v}));

  const handleSave = () => {
    if (!f.nombre.trim()) { alert("El nombre es obligatorio"); return; }
    onSave(f);
  };

  return (
    <AlqModal title={e?"Editar propietario":"Nuevo propietario"} onClose={onClose} wide>

      {/* ── 1. Datos personales ───────────────────────────────── */}
      <SeccionInq label="Datos del propietario"/>
      <div style={ALQ_GRID2}>
        <AlqField label="Apellido y nombre" required>
          <input value={f.nombre} onChange={ev=>u("nombre",ev.target.value)} style={ALQ_INP} placeholder="Apellido, Nombre"/>
        </AlqField>
        <AlqField label="DNI">
          <input value={f.dni} onChange={ev=>u("dni",ev.target.value)} style={ALQ_INP}/>
        </AlqField>
        <AlqField label="CUIT">
          <input value={f.cuit} onChange={ev=>u("cuit",ev.target.value)} style={ALQ_INP} placeholder="20-28441887-3"/>
        </AlqField>
        <AlqField label="Condición AFIP">
          <select value={f.condAfip} onChange={ev=>u("condAfip",ev.target.value)} style={ALQ_SEL}>
            {["Monotributista","Responsable Inscripto","Consumidor Final","Exento"].map(o=><option key={o}>{o}</option>)}
          </select>
        </AlqField>
        <AlqField label="Domicilio real" required>
          <input value={f.domicilio} onChange={ev=>u("domicilio",ev.target.value)} style={ALQ_INP}/>
        </AlqField>
        <AlqField label="% Retención AFIP" hint="Ingresar 0 si no aplica">
          <input type="number" min="0" max="100" step="0.1" value={f.porcentajeRetencion} onChange={ev=>u("porcentajeRetencion",ev.target.value)} style={ALQ_INP} placeholder="0"/>
        </AlqField>
      </div>

      {/* ── 2. Contacto y comunicación ────────────────────────── */}
      <SeccionInq label="Contacto y comunicación"/>
      <div style={ALQ_GRID2}>
        <AlqField label="Teléfono / WhatsApp">
          <input value={f.telefono} onChange={ev=>u("telefono",ev.target.value)} style={ALQ_INP} placeholder="11-1234-5678"/>
        </AlqField>
        <AlqField label="WhatsApp (bot)" hint="Para liquidaciones y avisos automáticos. Código país incluido.">
          <input value={f.telefonoWA} onChange={ev=>u("telefonoWA",ev.target.value)} style={ALQ_INP} placeholder="5491112345678"/>
        </AlqField>
        <AlqField label="Email">
          <input type="email" value={f.email} onChange={ev=>u("email",ev.target.value)} style={ALQ_INP}/>
        </AlqField>
        <AlqField label="Preferencia de contacto">
          <select value={f.preferenciaComunicacion} onChange={ev=>u("preferenciaComunicacion",ev.target.value)} style={ALQ_SEL}>
            {["WhatsApp","Email","Ambos"].map(o=><option key={o}>{o}</option>)}
          </select>
        </AlqField>
      </div>
      <div style={{marginBottom:14}}>
        <label style={{display:"flex",alignItems:"center",gap:8,cursor:"pointer",fontSize:13,fontWeight:500,color:"var(--color-text-primary)"}}>
          <input
            type="checkbox"
            checked={!!f.recibeResumenMensual}
            onChange={ev=>u("recibeResumenMensual",ev.target.checked)}
            style={{width:16,height:16,accentColor:C.primary,cursor:"pointer"}}
          />
          Activar resumen mensual automático
        </label>
        <p style={{fontSize:11,color:"var(--color-text-tertiary)",margin:"4px 0 0 24px"}}>
          Se enviará un resumen de cobros y estado de la cartera por el canal preferido.
        </p>
      </div>

      {/* ── 3. Datos bancarios ───────────────────────────────── */}
      <SeccionInq label="Datos bancarios"/>
      <div style={ALQ_GRID2}>
        <AlqField label="CBU">
          <input value={f.cbu} onChange={ev=>u("cbu",ev.target.value)} style={ALQ_INP} placeholder="000-0000000000000000-0"/>
        </AlqField>
        <AlqField label="Alias bancario" hint="Alternativo al CBU">
          <input value={f.alias} onChange={ev=>u("alias",ev.target.value)} style={ALQ_INP} placeholder="alias.banco.ejemplo"/>
        </AlqField>
        <AlqField label="Banco">
          <input value={f.banco} onChange={ev=>u("banco",ev.target.value)} style={ALQ_INP}/>
        </AlqField>
        <AlqField label="Observaciones">
          <input value={f.observaciones} onChange={ev=>u("observaciones",ev.target.value)} style={ALQ_INP}/>
        </AlqField>
      </div>

      {/* ── 4. Notas internas ────────────────────────────────── */}
      <SeccionInq label="Notas internas (privadas)"/>
      <AlqField label="Notas del agente" hint="No se incluyen en ningún documento generado">
        <textarea
          value={f.notasInternas}
          onChange={ev=>u("notasInternas",ev.target.value)}
          rows={3}
          style={{...ALQ_INP,resize:"vertical"}}
          placeholder="Notas privadas: preferencias, acuerdos verbales, recordatorios…"
        />
      </AlqField>

      {/* ── 5. Adjuntos ──────────────────────────────────────── */}
      <SeccionInq label="Adjuntos del propietario"/>
      <AdjuntosPropietario
        propietarioId={f._sbId || f.id}
        archivos={f.archivos}
        onChange={newArchivos => u("archivos", newArchivos)}
      />

      {/* ── Acciones ─────────────────────────────────────────── */}
      <div style={{display:"flex",gap:10,justifyContent:"flex-end",marginTop:20,borderTop:"1px solid var(--border)",paddingTop:14}}>
        <button onClick={onClose} style={ALQ_BTNG}>Cancelar</button>
        <button onClick={handleSave} style={ALQ_BTN}>{e?"Guardar cambios":"Crear propietario"}</button>
      </div>
    </AlqModal>
  );
}

// ── Storage helper para documentos de inquilinos ─────────────────
const uploadInquilinoDoc = async (inquilinoId, file) => {
  const ext  = file.name.split(".").pop();
  const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  const path = `alq-docs/inquilinos/${inquilinoId}/${Date.now()}_${safe}`;
  const res  = await fetch(`${SB_URL}/storage/v1/object/${path}`, {
    method: "POST",
    headers: { "apikey": SB_KEY, "Authorization": `Bearer ${SB_KEY}`, "Content-Type": file.type || "application/octet-stream", "x-upsert": "true" },
    body: file,
  });
  if (!res.ok) { const e = await res.text(); throw new Error(e); }
  return { url: `${SB_URL}/storage/v1/object/public/${path}`, nombre: file.name, path };
};

const deleteInquilinoDoc = async (path) => {
  await fetch(`${SB_URL}/storage/v1/object/${path}`, {
    method: "DELETE",
    headers: { "apikey": SB_KEY, "Authorization": `Bearer ${SB_KEY}` },
  });
};

// ─── Sección de adjuntos ──────────────────────────────────────────
function AdjuntosInquilino({ inquilinoId, archivos, onChange }) {
  const [uploading, setUploading] = useState(false);
  const [uploadErr, setUploadErr] = useState("");
  const [tipoSel,  setTipoSel]   = useState("DNI (frente)");
  const fileRef = useRef();
  const TIPOS_DOC = ["DNI (frente)","DNI (dorso)","Recibo de sueldo","Garantía","Contrato","Otro"];

  const handleFile = async (ev) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    const allowed = ["application/pdf","image/jpeg","image/png","image/jpg"];
    if (!allowed.includes(file.type)) { setUploadErr("Solo PDF, JPG o PNG"); return; }
    if (file.size > 10 * 1024 * 1024) { setUploadErr("El archivo supera 10 MB"); return; }
    setUploadErr("");
    setUploading(true);
    try {
      // Si es nuevo inquilino usamos timestamp como ID provisorio
      const id = inquilinoId || ("nuevo_" + Date.now());
      const { url, nombre, path } = await uploadInquilinoDoc(id, file);
      const nuevo = { nombre, url, path, tipo: tipoSel, fecha: new Date().toISOString().slice(0,10) };
      onChange([...(archivos||[]), nuevo]);
    } catch(err) { setUploadErr("Error al subir: " + err.message); }
    finally { setUploading(false); if (fileRef.current) fileRef.current.value = ""; }
  };

  const handleDelete = async (idx) => {
    const doc = archivos[idx];
    if (!window.confirm(`¿Eliminar "${doc.nombre}"?`)) return;
    try { if (doc.path) await deleteInquilinoDoc(doc.path); } catch {}
    onChange(archivos.filter((_,i)=>i!==idx));
  };

  const iconByTipo = (t) => {
    if (t?.includes("PDF") || t?.toLowerCase().includes("recibo") || t?.toLowerCase().includes("contrato") || t?.toLowerCase().includes("garantía")) return "📄";
    if (t?.includes("DNI")) return "🪪";
    return "📎";
  };

  return (
    <div style={{marginTop:4}}>
      {/* Subir */}
      <div style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap",marginBottom:10}}>
        <select value={tipoSel} onChange={ev=>setTipoSel(ev.target.value)} style={{...ALQ_SEL,width:"auto",flex:"1",minWidth:150}}>
          {TIPOS_DOC.map(t=><option key={t}>{t}</option>)}
        </select>
        <input ref={fileRef} type="file" accept=".pdf,.jpg,.jpeg,.png" style={{display:"none"}} onChange={handleFile}/>
        <button
          onClick={()=>fileRef.current?.click()}
          disabled={uploading}
          style={{...ALQ_BTN,display:"flex",alignItems:"center",gap:6,opacity:uploading?0.6:1,whiteSpace:"nowrap"}}
        >
          {uploading
            ? <><span style={{width:12,height:12,border:"2px solid rgba(255,255,255,0.4)",borderTopColor:"white",borderRadius:"50%",display:"inline-block",animation:"spin 0.8s linear infinite"}}/>Subiendo…</>
            : <>⬆ Subir documento</>
          }
        </button>
      </div>
      {uploadErr && <p style={{fontSize:11,color:C.primary,margin:"0 0 8px"}}>{uploadErr}</p>}

      {/* Lista */}
      {archivos && archivos.length > 0 ? (
        <div style={{display:"flex",flexDirection:"column",gap:6}}>
          {archivos.map((doc,i)=>(
            <div key={i} style={{display:"flex",alignItems:"center",gap:8,background:"#FDFAF6",borderRadius:7,padding:"7px 10px",border:"0.5px solid #EDE4D3"}}>
              <span style={{fontSize:16,flexShrink:0}}>{iconByTipo(doc.tipo)}</span>
              <div style={{flex:1,minWidth:0}}>
                <div style={{fontSize:12,fontWeight:500,color:"var(--color-text-primary)",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{doc.nombre}</div>
                <div style={{fontSize:11,color:"var(--color-text-tertiary)"}}>{doc.tipo} · {doc.fecha}</div>
              </div>
              <a href={doc.url} target="_blank" rel="noreferrer"
                style={{fontSize:11,color:"var(--blue)",textDecoration:"none",padding:"3px 8px",border:"0.5px solid var(--blue)",borderRadius:5,flexShrink:0}}>
                ↓ Ver
              </a>
              <button onClick={()=>handleDelete(i)}
                style={{background:"none",border:"none",cursor:"pointer",color:"var(--text-muted)",fontSize:15,padding:"2px 4px",flexShrink:0,lineHeight:1}}
                title="Eliminar">
                ×
              </button>
            </div>
          ))}
        </div>
      ) : (
        <p style={{fontSize:12,color:"var(--color-text-tertiary)",margin:0,fontStyle:"italic"}}>Sin archivos adjuntos aún.</p>
      )}
    </div>
  );
}

// ── Storage helpers para documentos de contratos ─────────────────
const uploadContratoFirmado = async (docId, file) => {
  const path = `alq-docs/contratos/${docId}/contrato-firmado.pdf`;
  const res = await fetch(`${SB_URL}/storage/v1/object/${path}`, {
    method: "POST",
    headers: { "apikey": SB_KEY, "Authorization": `Bearer ${SB_KEY}`, "Content-Type": "application/pdf", "x-upsert": "true" },
    body: file,
  });
  if (!res.ok) { const e = await res.text(); throw new Error(e); }
  return `${SB_URL}/storage/v1/object/public/${path}`;
};

const uploadContratoAdjunto = async (docId, file) => {
  const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  const path = `alq-docs/contratos/${docId}/adjuntos/${Date.now()}_${safe}`;
  const res = await fetch(`${SB_URL}/storage/v1/object/${path}`, {
    method: "POST",
    headers: { "apikey": SB_KEY, "Authorization": `Bearer ${SB_KEY}`, "Content-Type": file.type || "application/octet-stream", "x-upsert": "true" },
    body: file,
  });
  if (!res.ok) { const e = await res.text(); throw new Error(e); }
  return { url: `${SB_URL}/storage/v1/object/public/${path}`, nombre: file.name, path };
};

const deleteContratoAdjunto = async (path) => {
  await fetch(`${SB_URL}/storage/v1/object/${path}`, {
    method: "DELETE",
    headers: { "apikey": SB_KEY, "Authorization": `Bearer ${SB_KEY}` },
  });
};

// ── Storage helpers para adjuntos de reclamos ─────────────────────
const uploadReclamoAdjunto = async (reclamoId, file) => {
  const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  const path = `alq-docs/reclamos/${reclamoId}/adjuntos/${Date.now()}_${safe}`;
  const res = await fetch(`${SB_URL}/storage/v1/object/${path}`, {
    method: "POST",
    headers: { "apikey": SB_KEY, "Authorization": `Bearer ${SB_KEY}`, "Content-Type": file.type || "application/octet-stream", "x-upsert": "true" },
    body: file,
  });
  if (!res.ok) { const e = await res.text(); throw new Error(e); }
  return { url: `${SB_URL}/storage/v1/object/public/${path}`, nombre: file.name, path, tipo: file.type };
};

const deleteReclamoAdjunto = async (path) => {
  await fetch(`${SB_URL}/storage/v1/object/${path}`, {
    method: "DELETE",
    headers: { "apikey": SB_KEY, "Authorization": `Bearer ${SB_KEY}` },
  });
};

// ── Storage helper para comprobantes de pago ──────────────────────
const uploadComprobantePago = async (pagoId, file) => {
  const ext  = file.name.split(".").pop();
  const safe = `comprobante.${ext}`;
  const path = `alq-docs/pagos/${pagoId}/${safe}`;
  const res  = await fetch(`${SB_URL}/storage/v1/object/${path}`, {
    method: "POST",
    headers: { "apikey": SB_KEY, "Authorization": `Bearer ${SB_KEY}`, "Content-Type": file.type || "application/octet-stream", "x-upsert": "true" },
    body: file,
  });
  if (!res.ok) { const e = await res.text(); throw new Error(e); }
  return `${SB_URL}/storage/v1/object/public/${path}`;
};

// ─── Adjuntos del contrato ────────────────────────────────────────
function AdjuntosContrato({ docId, archivos, onChange }) {
  const [uploading, setUploading] = useState(false);
  const [uploadErr, setUploadErr] = useState("");
  const [tipoSel, setTipoSel] = useState("Foto de ingreso");
  const fileRef = useRef();
  const TIPOS = ["Foto de ingreso","Boleta de servicio","Acta de estado","Reglamento","Inventario","Otro"];

  const handleFile = async (ev) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    const allowed = ["application/pdf","image/jpeg","image/png","image/jpg"];
    if (!allowed.includes(file.type)) { setUploadErr("Solo PDF, JPG o PNG"); return; }
    if (file.size > 15 * 1024 * 1024) { setUploadErr("El archivo supera 15 MB"); return; }
    setUploadErr("");
    setUploading(true);
    try {
      const id = docId || ("nuevo_" + Date.now());
      const { url, nombre, path } = await uploadContratoAdjunto(id, file);
      const nuevo = { nombre, url, path, tipo: tipoSel, fecha: new Date().toISOString().slice(0,10) };
      onChange([...(archivos||[]), nuevo]);
    } catch(err) { setUploadErr("Error al subir: " + err.message); }
    finally { setUploading(false); if (fileRef.current) fileRef.current.value = ""; }
  };

  const handleDelete = async (idx) => {
    const doc = archivos[idx];
    if (!window.confirm(`¿Eliminar "${doc.nombre}"?`)) return;
    try { if (doc.path) await deleteContratoAdjunto(doc.path); } catch {}
    onChange(archivos.filter((_,i) => i !== idx));
  };

  const iconByTipo = (t) => {
    if (t?.toLowerCase().includes("foto") || t?.toLowerCase().includes("ingreso")) return "📷";
    if (t?.toLowerCase().includes("boleta") || t?.toLowerCase().includes("servicio")) return "🧾";
    if (t?.toLowerCase().includes("acta")) return "📋";
    if (t?.toLowerCase().includes("reglamento")) return "📜";
    if (t?.toLowerCase().includes("inventario")) return "📦";
    return "📎";
  };

  return (
    <div style={{marginTop:4}}>
      <div style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap",marginBottom:10}}>
        <select value={tipoSel} onChange={ev=>setTipoSel(ev.target.value)} style={{...ALQ_SEL,width:"auto",flex:"1",minWidth:150}}>
          {TIPOS.map(t=><option key={t}>{t}</option>)}
        </select>
        <input ref={fileRef} type="file" accept=".pdf,.jpg,.jpeg,.png" style={{display:"none"}} onChange={handleFile}/>
        <button
          onClick={()=>fileRef.current?.click()}
          disabled={uploading}
          style={{...ALQ_BTN,display:"flex",alignItems:"center",gap:6,opacity:uploading?0.6:1,whiteSpace:"nowrap"}}
        >
          {uploading
            ? <><span style={{width:12,height:12,border:"2px solid rgba(255,255,255,0.4)",borderTopColor:"white",borderRadius:"50%",display:"inline-block",animation:"spin 0.8s linear infinite"}}/>Subiendo…</>
            : <>📎 Subir adjunto</>
          }
        </button>
      </div>
      {uploadErr && <p style={{fontSize:11,color:C.primary,margin:"0 0 8px"}}>{uploadErr}</p>}
      {archivos && archivos.length > 0 ? (
        <div style={{display:"flex",flexDirection:"column",gap:6}}>
          {archivos.map((doc,i)=>(
            <div key={i} style={{display:"flex",alignItems:"center",gap:8,background:"#FDFAF6",borderRadius:7,padding:"7px 10px",border:"0.5px solid #EDE4D3"}}>
              <span style={{fontSize:16,flexShrink:0}}>{iconByTipo(doc.tipo)}</span>
              <div style={{flex:1,minWidth:0}}>
                <div style={{fontSize:12,fontWeight:500,color:"var(--color-text-primary)",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{doc.nombre}</div>
                <div style={{fontSize:11,color:"var(--color-text-tertiary)"}}>{doc.tipo} · {doc.fecha}</div>
              </div>
              <a href={doc.url} target="_blank" rel="noreferrer"
                style={{fontSize:11,color:"var(--blue)",textDecoration:"none",padding:"3px 8px",border:"0.5px solid var(--blue)",borderRadius:5,flexShrink:0}}>
                ↓ Ver
              </a>
              <button onClick={()=>handleDelete(i)}
                style={{background:"none",border:"none",cursor:"pointer",color:"var(--text-muted)",fontSize:15,padding:"2px 4px",flexShrink:0,lineHeight:1}}
                title="Eliminar">×</button>
            </div>
          ))}
        </div>
      ) : (
        <p style={{fontSize:12,color:"var(--color-text-tertiary)",margin:0,fontStyle:"italic"}}>Sin adjuntos aún.</p>
      )}
    </div>
  );
}

// ─── Separador de sección ─────────────────────────────────────────
function SeccionInq({ label }) {
  return (
    <p style={{fontSize:11,color:"var(--color-text-tertiary)",margin:"18px 0 12px",fontWeight:700,textTransform:"uppercase",letterSpacing:"0.6px",display:"flex",alignItems:"center",gap:8}}>
      <span style={{flex:1,height:1,background:"var(--bordo-border)",display:"inline-block"}}/>
      {label}
      <span style={{flex:1,height:1,background:"var(--bordo-border)",display:"inline-block"}}/>
    </p>
  );
}

function FormInquilino({ modal, onClose, onSave }) {
  const e = modal?.editing;
  const defF = {
    // — campos originales —
    nombre:"", dni:"", cuil:"", domicilio:"", ocupacion:"", empleador:"",
    telefono:"", email:"",
    garanteNombre:"", garanteDni:"", garanteDomicilio:"", garanteTelefono:"",
    garanteRelacion:"", observaciones:"",
    // — campos nuevos —
    telefonoWA:"", fechaNacimiento:"", nacionalidad:"Argentina",
    estadoCivil:"Soltero/a", cantPersonas:"", mascota:false,
    descripcionMascota:"", documentosPendientes:"",
    archivos:[],
  };
  const [f, setF] = useState(e ? { ...defF, ...e, archivos: e.archivos||[] } : defF);
  const u = (k,v) => setF(p=>({...p,[k]:v}));

  const handleSave = () => {
    if (!f.nombre.trim()) { alert("El nombre es obligatorio"); return; }
    onSave(f);
  };

  return (
    <AlqModal title={e?"Editar inquilino":"Nuevo inquilino"} onClose={onClose} wide>

      {/* ── 1. Datos personales ─────────────────────────────── */}
      <SeccionInq label="Datos del inquilino"/>
      <div style={ALQ_GRID2}>
        <AlqField label="Apellido y nombre" required>
          <input value={f.nombre} onChange={ev=>u("nombre",ev.target.value)} style={ALQ_INP}/>
        </AlqField>
        <AlqField label="DNI" required>
          <input value={f.dni} onChange={ev=>u("dni",ev.target.value)} style={ALQ_INP}/>
        </AlqField>
        <AlqField label="CUIL">
          <input value={f.cuil} onChange={ev=>u("cuil",ev.target.value)} style={ALQ_INP}/>
        </AlqField>
        <AlqField label="Fecha de nacimiento">
          <input type="date" value={f.fechaNacimiento} onChange={ev=>u("fechaNacimiento",ev.target.value)} style={ALQ_INP}/>
        </AlqField>
        <AlqField label="Nacionalidad">
          <input value={f.nacionalidad} onChange={ev=>u("nacionalidad",ev.target.value)} style={ALQ_INP} placeholder="Argentina"/>
        </AlqField>
        <AlqField label="Estado civil">
          <select value={f.estadoCivil} onChange={ev=>u("estadoCivil",ev.target.value)} style={ALQ_SEL}>
            {["Soltero/a","Casado/a","Divorciado/a","Viudo/a","Otro"].map(o=><option key={o}>{o}</option>)}
          </select>
        </AlqField>
        <AlqField label="Domicilio real">
          <input value={f.domicilio} onChange={ev=>u("domicilio",ev.target.value)} style={ALQ_INP}/>
        </AlqField>
        <AlqField label="Cant. personas que habitarán">
          <input type="number" min="1" max="20" value={f.cantPersonas} onChange={ev=>u("cantPersonas",ev.target.value)} style={ALQ_INP} placeholder="Ej: 3"/>
        </AlqField>
        <AlqField label="Ocupación">
          <input value={f.ocupacion} onChange={ev=>u("ocupacion",ev.target.value)} style={ALQ_INP}/>
        </AlqField>
        <AlqField label="Empleador">
          <input value={f.empleador} onChange={ev=>u("empleador",ev.target.value)} style={ALQ_INP}/>
        </AlqField>
      </div>

      {/* ── 2. Contacto ─────────────────────────────────────── */}
      <SeccionInq label="Contacto"/>
      <div style={ALQ_GRID2}>
        <AlqField label="Teléfono / WhatsApp" required>
          <input value={f.telefono} onChange={ev=>u("telefono",ev.target.value)} style={ALQ_INP}/>
        </AlqField>
        <AlqField label="Número WhatsApp (bot)" hint="Número vinculado al bot WhatsApp. Incluir código de país (ej: 549..)">
          <input value={f.telefonoWA} onChange={ev=>u("telefonoWA",ev.target.value)} style={ALQ_INP} placeholder="54911…"/>
        </AlqField>
        <AlqField label="Email">
          <input type="email" value={f.email} onChange={ev=>u("email",ev.target.value)} style={ALQ_INP}/>
        </AlqField>
      </div>

      {/* ── 3. Mascotas ─────────────────────────────────────── */}
      <SeccionInq label="Mascotas"/>
      <div style={{marginBottom:12}}>
        <label style={{display:"flex",alignItems:"center",gap:8,cursor:"pointer",fontSize:13,fontWeight:500,color:"var(--color-text-primary)"}}>
          <input
            type="checkbox"
            checked={!!f.mascota}
            onChange={ev=>u("mascota",ev.target.checked)}
            style={{width:16,height:16,accentColor:C.primary,cursor:"pointer"}}
          />
          ¿Tiene mascotas?
        </label>
        {f.mascota && (
          <div style={{marginTop:10}}>
            <AlqField label="Descripción de mascotas" hint="Tipo, cantidad, raza…">
              <input value={f.descripcionMascota} onChange={ev=>u("descripcionMascota",ev.target.value)} style={ALQ_INP} placeholder="Ej: 1 perro mediano, raza labrador"/>
            </AlqField>
          </div>
        )}
      </div>

      {/* ── 4. Garante ──────────────────────────────────────── */}
      <SeccionInq label="Datos del garante"/>
      <div style={ALQ_GRID2}>
        <AlqField label="Nombre del garante">
          <input value={f.garanteNombre} onChange={ev=>u("garanteNombre",ev.target.value)} style={ALQ_INP}/>
        </AlqField>
        <AlqField label="DNI garante">
          <input value={f.garanteDni} onChange={ev=>u("garanteDni",ev.target.value)} style={ALQ_INP}/>
        </AlqField>
        <AlqField label="Domicilio garante">
          <input value={f.garanteDomicilio} onChange={ev=>u("garanteDomicilio",ev.target.value)} style={ALQ_INP}/>
        </AlqField>
        <AlqField label="Teléfono garante">
          <input value={f.garanteTelefono} onChange={ev=>u("garanteTelefono",ev.target.value)} style={ALQ_INP}/>
        </AlqField>
        <AlqField label="Relación con inquilino">
          <input value={f.garanteRelacion} onChange={ev=>u("garanteRelacion",ev.target.value)} style={ALQ_INP} placeholder="Padre, cónyuge…"/>
        </AlqField>
        <AlqField label="Observaciones">
          <input value={f.observaciones} onChange={ev=>u("observaciones",ev.target.value)} style={ALQ_INP}/>
        </AlqField>
      </div>

      {/* ── 5. Documentos pendientes ─────────────────────────── */}
      <SeccionInq label="Documentos pendientes"/>
      <AlqField label="Lista de documentos que faltan adjuntar" hint="Uno por línea o separados por comas">
        <textarea
          value={f.documentosPendientes}
          onChange={ev=>u("documentosPendientes",ev.target.value)}
          rows={3}
          style={{...ALQ_INP,resize:"vertical"}}
          placeholder="Ej: Recibo de sueldo marzo, DNI dorso, Garantía firmada…"
        />
      </AlqField>

      {/* ── 6. Adjuntos ─────────────────────────────────────── */}
      <SeccionInq label="Adjuntos del inquilino"/>
      <AdjuntosInquilino
        inquilinoId={f._sbId || f.id}
        archivos={f.archivos}
        onChange={newArchivos => u("archivos", newArchivos)}
      />

      {/* ── Acciones ─────────────────────────────────────────── */}
      <div style={{display:"flex",gap:10,justifyContent:"flex-end",marginTop:20,borderTop:"1px solid var(--border)",paddingTop:14}}>
        <button onClick={onClose} style={ALQ_BTNG}>Cancelar</button>
        <button onClick={handleSave} style={ALQ_BTN}>{e?"Guardar cambios":"Crear inquilino"}</button>
      </div>
    </AlqModal>
  );
}

// ─── DEPTO DEFAULTS ──────────────────────────────────────────────
const defDepto = () => ({
  _key: Math.random().toString(36).slice(2),
  unidadEdificio:"", tipo:"Departamento",
  supCubierta:"", supTotal:"",
  expensas:"", expensasACargo:"Inquilino",
  estadoHabitabilidad:"Habitable",
  servicios:"", observaciones:"", codigoCerradura:"",
});

function FormPropiedad({ modal, onClose, onSave, propietarios, propiedades }) {
  const e = modal?.editing;
  const esEdicion = !!e?._sbId || !!e?.id;

  const defF = {
    // — campos originales —
    propietarioId:"", direccion:"", piso:"", barrio:"", localidad:"",
    partido:"", tipo:"Departamento", supCubierta:"", supTotal:"",
    nomenclatura:"", servicios:"", observaciones:"",
    // — campos nuevos —
    esEdificio:false, cantidadUnidades:"",
    unidadEdificio:"", edificioId:"",
    expensas:"", expensasACargo:"Inquilino",
    administracion:"", codigoCerradura:"",
    estadoHabitabilidad:"Habitable", fechaUltimaRefaccion:"",
    linkFotosFachada:"",
  };

  // Normalizar propietarioId y edificioId a String para que coincida con las options del select
  const normalizeIds = (obj) => {
    if (!obj) return obj;
    const r = { ...obj };
    if (r.propietarioId != null) r.propietarioId = String(r.propietarioId);
    if (r.edificioId != null)    r.edificioId    = String(r.edificioId);
    return r;
  };

  const [f, setF] = useState(e ? { ...defF, ...normalizeIds(e) } : defF);
  const u = (k,v) => setF(p=>({...p,[k]:v}));

  // ── Unidades en lote ──────────────────────────────────────────
  // Al crear un edificio nuevo: arranca con un depto vacío.
  // Al editar un edificio existente: carga las unidades ya guardadas (solo lectura en este form).
  const hijasExistentes = esEdicion && e?.esEdificio
    ? (propiedades||[]).filter(p=>!p.esEdificio && String(p.edificioId)===String(e.id))
    : [];
  const [deptos, setDeptos] = useState([defDepto()]);
  const uDepto = (key,field,val) => setDeptos(prev=>prev.map(d=>d._key===key?{...d,[field]:val}:d));
  const addDepto = () => setDeptos(prev=>[...prev, defDepto()]);
  const removeDepto = (key) => setDeptos(prev=>prev.length>1?prev.filter(d=>d._key!==key):prev);

  // Edificios disponibles para selector de padre (excluye la propiedad en edición)
  const edificiosPadre = (propiedades||[]).filter(p=>p.esEdificio && String(p.id)!==String(e?.id));

  const handleSave = () => {
    if (!f.direccion.trim()) { alert("La dirección es obligatoria"); return; }
    if (f.esEdificio && !esEdicion) {
      // CREACIÓN: guardar edificio padre + unidades hijas en lote
      const unidadesValidas = deptos.filter(d=>d.unidadEdificio.trim());
      if (unidadesValidas.length===0) { alert("Agregá al menos una unidad con identificación"); return; }
      const dataEdificio = {...f, edificioId:"", unidadEdificio:""};
      onSave(dataEdificio, unidadesValidas);
    } else {
      // EDICIÓN (o propiedad simple): guardar solo los datos del form, sin tocar unidades hijas
      const data = {...f};
      if (data.esEdificio) { data.edificioId = ""; data.unidadEdificio = ""; }
      onSave(data);
    }
  };

  return (
    <AlqModal title={e?"Editar propiedad":"Nueva propiedad"} onClose={onClose} wide>

      {/* ── 1. Identificación ─────────────────────────────────── */}
      <SeccionInq label="Identificación"/>
      <div style={ALQ_GRID2}>
        <AlqField label="Propietario" required>
          <select value={f.propietarioId} onChange={ev=>u("propietarioId",ev.target.value)} style={ALQ_SEL}>
            <option value="">— Seleccionar —</option>
            {propietarios.map(p=><option key={p.id} value={String(p.id)}>{p.nombre}</option>)}
          </select>
        </AlqField>
        <AlqField label="Tipo">
          <select value={f.tipo} onChange={ev=>u("tipo",ev.target.value)} style={ALQ_SEL}>
            {["Departamento","Casa","PH","Local","Oficina","Cochera","Terreno","Otro"].map(o=><option key={o}>{o}</option>)}
          </select>
        </AlqField>
        <AlqField label="Dirección" required>
          <input value={f.direccion} onChange={ev=>u("direccion",ev.target.value)} style={ALQ_INP} placeholder="Av. Corrientes 1420"/>
        </AlqField>
        <AlqField label="Piso / Depto">
          <input value={f.piso} onChange={ev=>u("piso",ev.target.value)} style={ALQ_INP} placeholder="3° B"/>
        </AlqField>
        <AlqField label="Barrio">
          <input value={f.barrio} onChange={ev=>u("barrio",ev.target.value)} style={ALQ_INP}/>
        </AlqField>
        <AlqField label="Localidad">
          <input value={f.localidad} onChange={ev=>u("localidad",ev.target.value)} style={ALQ_INP}/>
        </AlqField>
        <AlqField label="Partido">
          <input value={f.partido} onChange={ev=>u("partido",ev.target.value)} style={ALQ_INP}/>
        </AlqField>
        <AlqField label="Nomenclatura catastral">
          <input value={f.nomenclatura} onChange={ev=>u("nomenclatura",ev.target.value)} style={ALQ_INP}/>
        </AlqField>
      </div>

      {/* ── 2. Edificio / Complejo ────────────────────────────── */}
      <SeccionInq label="Edificio y jerarquía"/>
      <div style={{marginBottom:14,padding:"12px 14px",background:"#FDFAF6",borderRadius:8,border:"0.5px solid #EDE4D3"}}>
        <label style={{display:"flex",alignItems:"center",gap:10,cursor:"pointer",fontSize:13,fontWeight:600,color:"var(--color-text-primary)"}}>
          <input
            type="checkbox"
            checked={!!f.esEdificio}
            onChange={ev=>u("esEdificio",ev.target.checked)}
            style={{width:18,height:18,accentColor:C.primary,cursor:"pointer",flexShrink:0}}
          />
          ¿Es un edificio con varios departamentos?
        </label>
        <p style={{fontSize:11,color:"var(--color-text-tertiary)",margin:"6px 0 0 28px"}}>
          Activá esta opción si esta propiedad es el edificio padre. Los datos de arriba (dirección, barrio, propietario) se heredan a todas las unidades.
        </p>
      </div>

      {f.esEdificio && (
        <>
          <div style={{...ALQ_GRID2, marginBottom:14}}>
            <AlqField label="Cantidad de unidades totales">
              <input type="number" min="1" value={f.cantidadUnidades} onChange={ev=>u("cantidadUnidades",ev.target.value)} style={ALQ_INP} placeholder="Ej: 12"/>
            </AlqField>
            <AlqField label="Administración del edificio" hint="Nombre y/o teléfono del administrador">
              <input value={f.administracion} onChange={ev=>u("administracion",ev.target.value)} style={ALQ_INP} placeholder="Ej: Admin. González 11-5555-1234"/>
            </AlqField>
          </div>

          {/* ── Carga de unidades en lote ─────────────────────── */}
          {esEdicion ? (
            /* MODO EDICIÓN: mostrar unidades existentes como referencia (solo lectura) */
            <div style={{background:"#F0F4FF",border:"0.5px solid #C8D4F0",borderRadius:12,padding:"14px 16px",marginBottom:16}}>
              <div style={{fontSize:13,fontWeight:700,color:"#1a2f6e",marginBottom:6}}>🏠 Unidades vinculadas ({hijasExistentes.length})</div>
              <div style={{fontSize:11,color:"#4a5a8e",marginBottom:10}}>Las unidades ya creadas se editan individualmente desde la vista "Por edificio". Acá solo se actualizan los datos del edificio padre.</div>
              {hijasExistentes.length === 0 ? (
                <div style={{fontSize:12,color:"#78716C",fontStyle:"italic"}}>Sin unidades vinculadas aún.</div>
              ) : (
                <div style={{display:"flex",flexDirection:"column",gap:6}}>
                  {hijasExistentes.map(u=>(
                    <div key={u.id} style={{display:"flex",gap:10,alignItems:"center",background:"white",borderRadius:7,padding:"6px 12px",border:"0.5px solid #D0D8F0",fontSize:12}}>
                      <span style={{fontWeight:600,color:"#1a2f6e",minWidth:60}}>{u.unidadEdificio||u.piso||"—"}</span>
                      <span style={{color:"#78716C"}}>{u.tipo||"—"}</span>
                      {u.expensas&&<span style={{color:"#78716C",marginLeft:"auto"}}>{fmtPesos(parseFloat(u.expensas))}</span>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
          <div style={{background:"#F0F4FF",border:"0.5px solid #C8D4F0",borderRadius:12,padding:"14px 16px",marginBottom:16}}>
            <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:12}}>
              <div>
                <div style={{fontSize:13,fontWeight:700,color:"#1a2f6e"}}>🏠 Unidades / Departamentos</div>
                <div style={{fontSize:11,color:"#4a5a8e",marginTop:2}}>Cargá todas las unidades del edificio de una vez. Heredan dirección, barrio, localidad y propietario.</div>
              </div>
              <button
                onClick={addDepto}
                style={{background:"#1a2f6e",color:"white",border:"none",padding:"6px 14px",borderRadius:7,cursor:"pointer",fontSize:12,fontWeight:500,whiteSpace:"nowrap"}}
              >+ Agregar unidad</button>
            </div>

            {deptos.map((d,idx)=>(
              <div key={d._key} style={{background:"white",border:"0.5px solid #D0D8F0",borderRadius:8,padding:"12px 14px",marginBottom:10,position:"relative"}}>
                {/* Encabezado fila */}
                <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:10}}>
                  <span style={{fontSize:12,fontWeight:700,color:"#1a2f6e"}}>Unidad {idx+1}</span>
                  {deptos.length>1&&(
                    <button onClick={()=>removeDepto(d._key)} style={{background:"#FCEAEA",color:C.primary,border:`0.5px solid ${C.primaryBorder}`,borderRadius:5,padding:"2px 8px",cursor:"pointer",fontSize:11}}>✕ Quitar</button>
                  )}
                </div>

                {/* Fila principal: identificación + tipo */}
                <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(200px,1fr))",gap:10,marginBottom:10}}>
                  <AlqField label="Identificación de unidad" required>
                    <input
                      value={d.unidadEdificio}
                      onChange={ev=>uDepto(d._key,"unidadEdificio",ev.target.value)}
                      style={ALQ_INP}
                      placeholder="Ej: Depto 3B, Local 2, Cochera 7"
                    />
                  </AlqField>
                  <AlqField label="Tipo">
                    <select value={d.tipo} onChange={ev=>uDepto(d._key,"tipo",ev.target.value)} style={ALQ_SEL}>
                      {["Departamento","Local","Oficina","Cochera","PH","Otro"].map(o=><option key={o}>{o}</option>)}
                    </select>
                  </AlqField>
                </div>

                {/* Fila secundaria: superficies + expensas */}
                <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(110px,1fr))",gap:10,marginBottom:10}}>
                  <AlqField label="Sup. cubierta m²">
                    <input type="number" value={d.supCubierta} onChange={ev=>uDepto(d._key,"supCubierta",ev.target.value)} style={ALQ_INP} placeholder="0"/>
                  </AlqField>
                  <AlqField label="Sup. total m²">
                    <input type="number" value={d.supTotal} onChange={ev=>uDepto(d._key,"supTotal",ev.target.value)} style={ALQ_INP} placeholder="0"/>
                  </AlqField>
                  <AlqField label="Expensas ($)">
                    <input type="number" value={d.expensas} onChange={ev=>uDepto(d._key,"expensas",ev.target.value)} style={ALQ_INP} placeholder="0"/>
                  </AlqField>
                  <AlqField label="Expensas a cargo">
                    <select value={d.expensasACargo} onChange={ev=>uDepto(d._key,"expensasACargo",ev.target.value)} style={ALQ_SEL}>
                      {["Inquilino","Propietario","Compartidas"].map(o=><option key={o}>{o}</option>)}
                    </select>
                  </AlqField>
                </div>

                {/* Fila terciaria: estado + código cerradura */}
                <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(140px,1fr))",gap:10}}>
                  <AlqField label="Estado habitabilidad">
                    <select value={d.estadoHabitabilidad} onChange={ev=>uDepto(d._key,"estadoHabitabilidad",ev.target.value)} style={ALQ_SEL}>
                      {["Habitable","En refacción","Sin servicios","Inhabitable"].map(o=><option key={o}>{o}</option>)}
                    </select>
                  </AlqField>
                  <AlqField label="Servicios">
                    <input value={d.servicios} onChange={ev=>uDepto(d._key,"servicios",ev.target.value)} style={ALQ_INP} placeholder="Gas, agua…"/>
                  </AlqField>
                  <AlqField label="Cód. cerradura" hint="Privado">
                    <input value={d.codigoCerradura} onChange={ev=>uDepto(d._key,"codigoCerradura",ev.target.value)} style={ALQ_INP} placeholder="Ej: 4521"/>
                  </AlqField>
                </div>
              </div>
            ))}

            {/* Resumen */}
            <div style={{fontSize:11,color:"#4a5a8e",marginTop:4,textAlign:"right"}}>
              {deptos.filter(d=>d.unidadEdificio.trim()).length} de {deptos.length} unidades con identificación completa
            </div>
          </div>
          )} {/* fin ternario edición/creación */}
        </>
      )}

      {!f.esEdificio && (
        <div style={ALQ_GRID2}>
          <AlqField label="Pertenece a edificio" hint="Si esta unidad forma parte de un edificio registrado">
            <select value={f.edificioId} onChange={ev=>u("edificioId",ev.target.value)} style={ALQ_SEL}>
              <option value="">— Sin edificio padre —</option>
              {edificiosPadre.map(p=><option key={p.id} value={String(p.id)}>{p.direccion}{p.barrio?" — "+p.barrio:""}</option>)}
            </select>
          </AlqField>
          <AlqField label="Identificación de unidad" hint="Ej: Depto 3B, Local 2, Cochera 7">
            <input value={f.unidadEdificio} onChange={ev=>u("unidadEdificio",ev.target.value)} style={ALQ_INP} placeholder="Depto 3B"/>
          </AlqField>
        </div>
      )}

      {/* ── 3. Superficies y expensas ─────────────────────────── */}
      <SeccionInq label="Superficies y expensas"/>
      <div style={ALQ_GRID2}>
        <AlqField label="Sup. cubierta m²">
          <input type="number" value={f.supCubierta} onChange={ev=>u("supCubierta",ev.target.value)} style={ALQ_INP}/>
        </AlqField>
        <AlqField label="Sup. total m²">
          <input type="number" value={f.supTotal} onChange={ev=>u("supTotal",ev.target.value)} style={ALQ_INP}/>
        </AlqField>
        <AlqField label="Expensas mensuales ($)">
          <input type="number" value={f.expensas} onChange={ev=>u("expensas",ev.target.value)} style={ALQ_INP} placeholder="0"/>
        </AlqField>
        <AlqField label="Expensas a cargo de">
          <select value={f.expensasACargo} onChange={ev=>u("expensasACargo",ev.target.value)} style={ALQ_SEL}>
            {["Inquilino","Propietario","Compartidas"].map(o=><option key={o}>{o}</option>)}
          </select>
        </AlqField>
      </div>

      {/* ── 4. Estado y habitabilidad ─────────────────────────── */}
      <SeccionInq label="Estado y habitabilidad"/>
      <div style={ALQ_GRID2}>
        <AlqField label="Estado de habitabilidad">
          <select value={f.estadoHabitabilidad} onChange={ev=>u("estadoHabitabilidad",ev.target.value)} style={ALQ_SEL}>
            {["Habitable","En refacción","Sin servicios","Inhabitable"].map(o=><option key={o}>{o}</option>)}
          </select>
        </AlqField>
        <AlqField label="Fecha última refacción">
          <input type="date" value={f.fechaUltimaRefaccion} onChange={ev=>u("fechaUltimaRefaccion",ev.target.value)} style={ALQ_INP}/>
        </AlqField>
        <AlqField label="Servicios">
          <input value={f.servicios} onChange={ev=>u("servicios",ev.target.value)} style={ALQ_INP} placeholder="Gas, agua, cloaca…"/>
        </AlqField>
        <AlqField label="Código cerradura / caja de llaves" hint="Campo privado — no aparece en documentos">
          <input value={f.codigoCerradura} onChange={ev=>u("codigoCerradura",ev.target.value)} style={ALQ_INP} placeholder="Ej: 4521 · Caja naranja portería"/>
        </AlqField>
        <AlqField label="Link fotos / fachada" hint="URL de Google Drive, Photos u otro">
          <input value={f.linkFotosFachada} onChange={ev=>u("linkFotosFachada",ev.target.value)} style={ALQ_INP} placeholder="https://drive.google.com/…"/>
        </AlqField>
        <AlqField label="Observaciones">
          <input value={f.observaciones} onChange={ev=>u("observaciones",ev.target.value)} style={ALQ_INP}/>
        </AlqField>
      </div>

      {/* ── Acciones ─────────────────────────────────────────── */}
      <div style={{display:"flex",gap:10,justifyContent:"flex-end",marginTop:20,borderTop:"1px solid var(--border)",paddingTop:14}}>
        <button onClick={onClose} style={ALQ_BTNG}>Cancelar</button>
        <button onClick={handleSave} style={ALQ_BTN}>{e?"Guardar cambios":"Crear propiedad"}</button>
      </div>
    </AlqModal>
  );
}

function FormContrato({ modal, onClose, onSave, propietarios, propiedades, inquilinos }) {
  const e = modal?.editing;
  const defF = {
    // — campos originales —
    propietarioId:"", propiedadId:"", inquilinoId:"",
    fechaInicio:"", fechaFin:"", duracionValor:"", duracionUnidad:"meses", montoInicial:"", deposito:"",
    pctHonorarios:"9", indice:"ICL", indiceManual:"", periodoActualizacion:"3",
    tipoMora:"diario", pctMora:"0.1", diasGracia:"10", montoMora:"",
    montoMultaRescision:"",
    clausulasExtra:"", diaVencimiento:"10", pagaImpuestos:false,
    // — campos Módulo 4 —
    fechaFirma:"", lugarFirma:"",
    testigo1Nombre:"", testigo1Dni:"",
    testigo2Nombre:"", testigo2Dni:"",
    urlContratoFirmado:"", urlBoleto:"", urlReglamento:"",
    notasInternas:"",
    canalComunicacion:"WhatsApp",
    adjuntos:[],
  };
  const normalizeContractIds = (obj) => {
    if (!obj) return obj;
    const r = { ...obj };
    if (r.propietarioId != null) r.propietarioId = String(r.propietarioId);
    if (r.propiedadId   != null) r.propiedadId   = String(r.propiedadId);
    if (r.inquilinoId   != null) r.inquilinoId   = String(r.inquilinoId);
    return r;
  };
  const [f, setF] = useState(e ? { ...defF, ...normalizeContractIds(e), adjuntos: e.adjuntos||[] } : defF);
  const u = (k,v) => setF(p=>({...p,[k]:v}));
  const pflt = f.propietarioId ? propiedades.filter(p=>String(p.propietarioId)===String(f.propietarioId)) : propiedades;

  // ── ALQ-MEJ-14: validación fechaFin > fechaInicio ──
  const fechasInvalidas = !!(f.fechaInicio && f.fechaFin && f.fechaFin <= f.fechaInicio);

  // ── Duración del contrato → sugiere fecha de finalización ──
  const sumarDuracion = (fechaISO, valor, unidad) => {
    const n = parseInt(valor);
    if (!fechaISO || !n || n<=0) return "";
    const d = new Date(fechaISO+"T00:00:00");
    if (unidad==="dias") d.setDate(d.getDate()+n);
    else if (unidad==="anios") d.setFullYear(d.getFullYear()+n);
    else d.setMonth(d.getMonth()+n); // meses (default)
    return d.toISOString().slice(0,10);
  };
  useEffect(() => {
    if (f.fechaInicio && f.duracionValor) {
      const sugerida = sumarDuracion(f.fechaInicio, f.duracionValor, f.duracionUnidad);
      if (sugerida) u("fechaFin", sugerida);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f.duracionValor, f.duracionUnidad, f.fechaInicio]);

  // Upload contrato firmado
  const [uploadingFirmado, setUploadingFirmado] = useState(false);
  const [uploadErrFirmado, setUploadErrFirmado] = useState("");
  const firmadoRef = useRef();

  const handleContratoFirmado = async (ev) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    if (file.type !== "application/pdf") { setUploadErrFirmado("Solo PDF"); return; }
    if (file.size > 20 * 1024 * 1024) { setUploadErrFirmado("Supera 20 MB"); return; }
    setUploadErrFirmado("");
    setUploadingFirmado(true);
    try {
      const id = f.docId || e?.docId || ("nuevo_" + Date.now());
      const url = await uploadContratoFirmado(id, file);
      u("urlContratoFirmado", url);
    } catch(err) { setUploadErrFirmado("Error: " + err.message); }
    finally { setUploadingFirmado(false); if (firmadoRef.current) firmadoRef.current.value = ""; }
  };

  return (
    <AlqModal title={e?"Editar contrato":"Nuevo contrato"} onClose={onClose} wide>

      {/* ── 1. Partes ───────────────────────────────────────────── */}
      <SeccionInq label="Partes"/>
      <div style={ALQ_GRID3}>
        <AlqField label="Propietario" required>
          <select value={f.propietarioId} onChange={ev=>u("propietarioId",ev.target.value)} style={ALQ_SEL}>
            <option value="">— Seleccionar —</option>
            {propietarios.map(p=><option key={p.id} value={String(p.id)}>{p.nombre}</option>)}
          </select>
        </AlqField>
        <AlqField label="Propiedad" required>
          <select value={f.propiedadId} onChange={ev=>u("propiedadId",ev.target.value)} style={ALQ_SEL}>
            <option value="">— Seleccionar —</option>
            {pflt.filter(p=>!p.esEdificio).map(p=><option key={p.id} value={String(p.id)}>{dirCompleta(p)}</option>)}
          </select>
        </AlqField>
        <AlqField label="Inquilino" required>
          <select value={f.inquilinoId} onChange={ev=>u("inquilinoId",ev.target.value)} style={ALQ_SEL}>
            <option value="">— Seleccionar —</option>
            {inquilinos.map(i=><option key={i.id} value={String(i.id)}>{i.nombre}</option>)}
          </select>
        </AlqField>
      </div>

      {/* ── 2. Plazos y montos ──────────────────────────────────── */}
      <SeccionInq label="Plazos y montos"/>
      <div style={ALQ_GRID3}>
        <AlqField label="Fecha inicio" required><input type="date" value={f.fechaInicio} onChange={ev=>u("fechaInicio",ev.target.value)} style={ALQ_INP}/></AlqField>
        <AlqField label="Duración del contrato" hint="Sugiere la fecha de finalización a partir de la fecha de inicio">
          <div style={{display:"flex",gap:6}}>
            <input type="number" min="1" value={f.duracionValor} onChange={ev=>u("duracionValor",ev.target.value)} style={{...ALQ_INP,flex:1}} placeholder="Ej: 24"/>
            <select value={f.duracionUnidad} onChange={ev=>u("duracionUnidad",ev.target.value)} style={{...ALQ_SEL,flex:1}}>
              <option value="dias">Días</option>
              <option value="meses">Meses</option>
              <option value="anios">Años</option>
            </select>
          </div>
        </AlqField>
        <AlqField label="Fecha finalización" required>
          <input type="date" value={f.fechaFin} onChange={ev=>u("fechaFin",ev.target.value)} style={{...ALQ_INP,...(fechasInvalidas?{border:"1.5px solid #c0392b"}:{})}}/>
          {fechasInvalidas&&<div style={{fontSize:11,color:"#c0392b",marginTop:4}}>La fecha de finalización debe ser posterior a la fecha de inicio.</div>}
        </AlqField>
        <AlqField label="Día vencimiento"><input type="number" min="1" max="28" value={f.diaVencimiento} onChange={ev=>u("diaVencimiento",ev.target.value)} style={ALQ_INP}/></AlqField>
        <AlqField label="Monto inicial ($)" required><input type="number" value={f.montoInicial} onChange={ev=>u("montoInicial",ev.target.value)} style={ALQ_INP} placeholder="320000"/></AlqField>
        <AlqField label="Depósito ($)"><input type="number" value={f.deposito} onChange={ev=>u("deposito",ev.target.value)} style={ALQ_INP}/></AlqField>
        <AlqField label="Honorarios (%)"><input type="number" value={f.pctHonorarios} onChange={ev=>u("pctHonorarios",ev.target.value)} style={ALQ_INP}/></AlqField>
        <AlqField label="Multa por rescisión anticipada ($)" hint="Monto pactado si el contrato se corta antes de la fecha de fin (opcional, puede o no aplicarse)"><input type="number" value={f.montoMultaRescision} onChange={ev=>u("montoMultaRescision",ev.target.value)} style={ALQ_INP} placeholder="Ej: 320000"/></AlqField>
      </div>
      <div style={{display:"flex",alignItems:"center",gap:8,margin:"10px 0",padding:"10px 12px",background:"#FDFAF6",borderRadius:7,border:"1px solid #EDE4D3"}}>
        <input type="checkbox" id="pagaImp" checked={!!f.pagaImpuestos} onChange={ev=>u("pagaImpuestos",ev.target.checked)} style={{width:16,height:16,cursor:"pointer"}}/>
        <label htmlFor="pagaImp" style={{fontSize:13,cursor:"pointer",fontWeight:500}}>El inquilino paga los impuestos inmobiliarios (ABL / Inmobiliario)</label>
      </div>

      {/* ── 3. Actualización ────────────────────────────────────── */}
      <SeccionInq label="Actualización"/>
      <div style={ALQ_GRID3}>
        <AlqField label="Índice">
          <select value={f.indice} onChange={ev=>u("indice",ev.target.value)} style={ALQ_SEL}>
            <option value="ICL">ICL — Banco Central</option>
            <option value="IPC">IPC — INDEC</option>
            <option value="MANUAL">Manual / Otra fuente</option>
          </select>
        </AlqField>
        {f.indice==="MANUAL"&&<AlqField label="Fuente y % de ajuste" hint="Ej: CAC 4.5%"><input value={f.indiceManual} onChange={ev=>u("indiceManual",ev.target.value)} style={ALQ_INP} placeholder="Ej: CAC 4.5%"/></AlqField>}
        <AlqField label="Periodicidad">
          <select value={f.periodoActualizacion} onChange={ev=>u("periodoActualizacion",ev.target.value)} style={ALQ_SEL}>
            <option value="1">Mensual</option><option value="2">Bimestral</option><option value="3">Trimestral</option>
            <option value="4">Cuatrimestral</option><option value="6">Semestral</option><option value="12">Anual</option>
          </select>
        </AlqField>
      </div>

      {/* ── 4. Mora ─────────────────────────────────────────────── */}
      <SeccionInq label="Mora"/>
      <div style={ALQ_GRID3}>
        <AlqField label="Tipo de mora">
          <select value={f.tipoMora} onChange={ev=>u("tipoMora",ev.target.value)} style={ALQ_SEL}>
            <option value="diario">% diario sobre deuda</option><option value="mensual">% mensual fijo</option>
            <option value="fijo">Monto fijo</option><option value="ninguna">Sin penalización</option>
          </select>
        </AlqField>
        {f.tipoMora==="diario"&&<AlqField label="% por día"><input type="number" step="0.01" value={f.pctMora} onChange={ev=>u("pctMora",ev.target.value)} style={ALQ_INP} placeholder="0.1"/></AlqField>}
        {f.tipoMora==="mensual"&&<><AlqField label="% mensual"><input type="number" value={f.pctMora} onChange={ev=>u("pctMora",ev.target.value)} style={ALQ_INP}/></AlqField><AlqField label="Días de gracia"><input type="number" value={f.diasGracia} onChange={ev=>u("diasGracia",ev.target.value)} style={ALQ_INP}/></AlqField></>}
        {f.tipoMora==="fijo"&&<AlqField label="Monto fijo ($)"><input type="number" value={f.montoMora} onChange={ev=>u("montoMora",ev.target.value)} style={ALQ_INP}/></AlqField>}
      </div>

      {/* ── 5. Firma y testigos ─────────────────────────────────── */}
      <SeccionInq label="Firma y formalización"/>
      <div style={ALQ_GRID2}>
        <AlqField label="Fecha de firma real" hint="Fecha en que se firmó el contrato físico">
          <input type="date" value={f.fechaFirma} onChange={ev=>u("fechaFirma",ev.target.value)} style={ALQ_INP}/>
        </AlqField>
        <AlqField label="Lugar de firma" hint="Ciudad o localidad donde se firmó">
          <input value={f.lugarFirma} onChange={ev=>u("lugarFirma",ev.target.value)} style={ALQ_INP} placeholder="Ej: Tigre, Buenos Aires"/>
        </AlqField>
        <AlqField label="Canal de comunicación preferido">
          <select value={f.canalComunicacion} onChange={ev=>u("canalComunicacion",ev.target.value)} style={ALQ_SEL}>
            {["WhatsApp","Email","Ambos"].map(o=><option key={o}>{o}</option>)}
          </select>
        </AlqField>
      </div>

      {/* Testigos */}
      <div style={{background:"#FDFAF6",border:"0.5px solid #EDE4D3",borderRadius:8,padding:"10px 14px",marginBottom:12}}>
        <div style={{fontSize:11,fontWeight:700,color:"var(--color-text-tertiary)",textTransform:"uppercase",letterSpacing:"0.5px",marginBottom:10}}>
          Testigos (opcionales)
        </div>
        <div style={ALQ_GRID2}>
          <AlqField label="Testigo 1 — Nombre"><input value={f.testigo1Nombre} onChange={ev=>u("testigo1Nombre",ev.target.value)} style={ALQ_INP} placeholder="Apellido, Nombre"/></AlqField>
          <AlqField label="Testigo 1 — DNI"><input value={f.testigo1Dni} onChange={ev=>u("testigo1Dni",ev.target.value)} style={ALQ_INP}/></AlqField>
          <AlqField label="Testigo 2 — Nombre"><input value={f.testigo2Nombre} onChange={ev=>u("testigo2Nombre",ev.target.value)} style={ALQ_INP} placeholder="Apellido, Nombre"/></AlqField>
          <AlqField label="Testigo 2 — DNI"><input value={f.testigo2Dni} onChange={ev=>u("testigo2Dni",ev.target.value)} style={ALQ_INP}/></AlqField>
        </div>
      </div>

      {/* ── 6. Documentos vinculados ─────────────────────────────── */}
      <SeccionInq label="Documentos vinculados"/>

      {/* Contrato firmado */}
      <div style={{background:"#F9F0F0",border:`0.5px solid ${C.primaryBorder}`,borderRadius:8,padding:"12px 14px",marginBottom:12}}>
        <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",flexWrap:"wrap",gap:8,marginBottom:8}}>
          <div>
            <div style={{fontSize:12,fontWeight:600,color:C.primary}}>📄 Contrato firmado (PDF)</div>
            <div style={{fontSize:11,color:"var(--color-text-tertiary)"}}>Bucket: alq-docs/contratos/{f.docId||"[id]"}/contrato-firmado.pdf</div>
          </div>
          <div style={{display:"flex",gap:8,alignItems:"center"}}>
            {f.urlContratoFirmado && (
              <a href={f.urlContratoFirmado} target="_blank" rel="noreferrer"
                style={{fontSize:12,color:C.primary,padding:"4px 10px",border:`0.5px solid ${C.primaryBorder}`,borderRadius:6,textDecoration:"none"}}>
                ↓ Ver PDF
              </a>
            )}
            <input ref={firmadoRef} type="file" accept=".pdf" style={{display:"none"}} onChange={handleContratoFirmado}/>
            <button
              onClick={()=>firmadoRef.current?.click()}
              disabled={uploadingFirmado}
              style={{...ALQ_BTN,display:"flex",alignItems:"center",gap:6,fontSize:12,opacity:uploadingFirmado?0.6:1}}
            >
              {uploadingFirmado
                ? <><span style={{width:11,height:11,border:"2px solid rgba(255,255,255,0.4)",borderTopColor:"white",borderRadius:"50%",display:"inline-block",animation:"spin 0.8s linear infinite"}}/>Subiendo…</>
                : <>{f.urlContratoFirmado?"↺ Reemplazar PDF":"⬆ Subir contrato firmado"}</>
              }
            </button>
          </div>
        </div>
        {uploadErrFirmado && <p style={{fontSize:11,color:C.primary,margin:"4px 0 0"}}>{uploadErrFirmado}</p>}
        {f.urlContratoFirmado && (
          <div style={{display:"flex",alignItems:"center",gap:6,marginTop:4}}>
            <span style={{fontSize:11,color:"#1a7a4a"}}>✔ PDF cargado</span>
            <button onClick={()=>u("urlContratoFirmado","")} style={{fontSize:11,background:"none",border:"none",color:"var(--text-muted)",cursor:"pointer"}}>× Quitar</button>
          </div>
        )}
      </div>

      <div style={ALQ_GRID2}>
        <AlqField label="URL del boleto (si aplica)" hint="Link al boleto de compraventa o reserva">
          <input value={f.urlBoleto} onChange={ev=>u("urlBoleto",ev.target.value)} style={ALQ_INP} placeholder="https://drive.google.com/…"/>
        </AlqField>
        <AlqField label="URL del reglamento de copropiedad" hint="Reglamento interno del edificio">
          <input value={f.urlReglamento} onChange={ev=>u("urlReglamento",ev.target.value)} style={ALQ_INP} placeholder="https://drive.google.com/…"/>
        </AlqField>
      </div>

      {/* ── 7. Cláusulas y notas ────────────────────────────────── */}
      <SeccionInq label="Cláusulas y notas"/>
      <AlqField label="Cláusulas adicionales" hint="Se agregarán al final del contrato generado">
        <textarea value={f.clausulasExtra} onChange={ev=>u("clausulasExtra",ev.target.value)} rows={3} style={{...ALQ_INP,resize:"vertical",lineHeight:1.5}} placeholder="Ej: Las mascotas deben ser declaradas al propietario…"/>
      </AlqField>
      <AlqField label="Notas internas del agente" hint="⚠ Privadas — NO se incluyen en ningún documento generado">
        <textarea
          value={f.notasInternas}
          onChange={ev=>u("notasInternas",ev.target.value)}
          rows={3}
          style={{...ALQ_INP,resize:"vertical",lineHeight:1.5,border:"1.5px dashed #e0b0b0",background:"#FFF8F8"}}
          placeholder="Notas privadas del agente: acuerdos verbales, observaciones internas, recordatorios…"
        />
      </AlqField>

      {/* ── 8. Adjuntos ─────────────────────────────────────────── */}
      <SeccionInq label="Adjuntos del contrato"/>
      <p style={{fontSize:11,color:"var(--color-text-tertiary)",margin:"-6px 0 10px"}}>
        Fotos de ingreso, boletas, actas, inventarios. · Bucket: alq-docs/contratos/{f.docId||"[id]"}/adjuntos/
      </p>
      <AdjuntosContrato
        docId={f.docId || e?.docId}
        archivos={f.adjuntos}
        onChange={newAdj => u("adjuntos", newAdj)}
      />

      {/* ── Acciones ─────────────────────────────────────────────── */}
      <div style={{display:"flex",gap:10,justifyContent:"flex-end",marginTop:20,borderTop:"1px solid var(--border)",paddingTop:14}}>
        <button onClick={onClose} style={ALQ_BTNG}>Cancelar</button>
        <button onClick={()=>{ if(fechasInvalidas){ alert("La fecha de finalización debe ser posterior a la fecha de inicio."); return; } onSave(f); }} style={{...ALQ_BTN,...(fechasInvalidas?{opacity:.5,cursor:"not-allowed"}:{})}}>{e?"Guardar cambios":"Crear contrato (Borrador)"}</button>
      </div>
    </AlqModal>
  );
}

// ─── MÓDULO 8: ADJUNTOS RECLAMO ──────────────────────────────────
function AdjuntosReclamo({ reclamoId, archivos, onChange }) {
  const [uploading, setUploading] = useState(false);
  const [uploadErr, setUploadErr] = useState("");
  const fileRef = useRef();
  const TIPOS_ADJ = ["Foto del problema","Presupuesto","Factura","Comprobante de pago","Otro"];
  const [tipoSel, setTipoSel] = useState("Foto del problema");

  const handleFile = async (ev) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    const allowed = ["application/pdf","image/jpeg","image/png","image/jpg","image/webp"];
    if (!allowed.includes(file.type)) { setUploadErr("Solo PDF, JPG, PNG o WEBP"); return; }
    if (file.size > 15 * 1024 * 1024) { setUploadErr("El archivo supera 15 MB"); return; }
    setUploadErr("");
    setUploading(true);
    try {
      const id = reclamoId || ("nuevo_" + Date.now());
      const { url, nombre, path, tipo: mimeType } = await uploadReclamoAdjunto(id, file);
      const nuevo = { nombre, url, path, tipo: tipoSel, mimeType, fecha: new Date().toISOString().slice(0,10) };
      onChange([...(archivos||[]), nuevo]);
    } catch(err) { setUploadErr("Error al subir: " + err.message); }
    finally { setUploading(false); if (fileRef.current) fileRef.current.value = ""; }
  };

  const handleDelete = async (idx) => {
    const doc = archivos[idx];
    if (!window.confirm(`¿Eliminar "${doc.nombre}"?`)) return;
    try { if (doc.path) await deleteReclamoAdjunto(doc.path); } catch {}
    onChange(archivos.filter((_,i) => i !== idx));
  };

  const iconByTipo = (t) => {
    if (t?.toLowerCase().includes("foto")) return "📷";
    if (t?.toLowerCase().includes("presupuesto")) return "📋";
    if (t?.toLowerCase().includes("factura")) return "🧾";
    if (t?.toLowerCase().includes("comprobante")) return "✅";
    return "📎";
  };

  return (
    <div style={{marginTop:4}}>
      <div style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap",marginBottom:10}}>
        <select value={tipoSel} onChange={ev=>setTipoSel(ev.target.value)} style={{...ALQ_SEL,width:"auto",flex:"1",minWidth:150}}>
          {TIPOS_ADJ.map(t=><option key={t}>{t}</option>)}
        </select>
        <input ref={fileRef} type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" style={{display:"none"}} onChange={handleFile}/>
        <button
          onClick={()=>fileRef.current?.click()}
          disabled={uploading}
          style={{...ALQ_BTN,display:"flex",alignItems:"center",gap:6,opacity:uploading?0.6:1,whiteSpace:"nowrap"}}
        >
          {uploading
            ? <><span style={{width:12,height:12,border:"2px solid rgba(255,255,255,0.4)",borderTopColor:"white",borderRadius:"50%",display:"inline-block",animation:"spin 0.8s linear infinite"}}/>Subiendo…</>
            : <>📎 Adjuntar archivo</>
          }
        </button>
      </div>
      {uploadErr && <p style={{fontSize:11,color:C.primary,margin:"0 0 8px"}}>{uploadErr}</p>}
      {archivos && archivos.length > 0 ? (
        <div style={{display:"flex",flexDirection:"column",gap:6}}>
          {archivos.map((doc,i)=>(
            <div key={i} style={{display:"flex",alignItems:"center",gap:8,background:"#FDFAF6",borderRadius:7,padding:"7px 10px",border:"0.5px solid #EDE4D3"}}>
              <span style={{fontSize:16,flexShrink:0}}>{iconByTipo(doc.tipo)}</span>
              <div style={{flex:1,minWidth:0}}>
                <div style={{fontSize:12,fontWeight:500,color:"var(--color-text-primary)",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{doc.nombre}</div>
                <div style={{fontSize:11,color:"var(--color-text-tertiary)"}}>{doc.tipo} · {doc.fecha}</div>
              </div>
              <a href={doc.url} target="_blank" rel="noreferrer"
                style={{fontSize:11,color:"var(--blue)",textDecoration:"none",padding:"3px 8px",border:"0.5px solid var(--blue)",borderRadius:5,flexShrink:0}}>
                ↓ Ver
              </a>
              <button onClick={()=>handleDelete(i)}
                style={{background:"none",border:"none",cursor:"pointer",color:"var(--text-muted)",fontSize:15,padding:"2px 4px",flexShrink:0,lineHeight:1}}
                title="Eliminar">×</button>
            </div>
          ))}
        </div>
      ) : (
        <p style={{fontSize:12,color:"var(--color-text-tertiary)",margin:0,fontStyle:"italic"}}>Sin adjuntos aún.</p>
      )}
    </div>
  );
}

// ─── MÓDULO 8: FORM RECLAMO ──────────────────────────────────────
function FormReclamo({ modal, onClose, onSave, contratos, inquilinos, propiedades, getInquilinoNombre, getPropiedadDir, agent }) {
  const e = modal?.editing;
  const [f, setF] = useState({
    contratoId: e?.contratoId||"",
    inquilinoId: e?.inquilinoId||"",
    propiedadId: e?.propiedadId||"",
    tipo: e?.tipo||"Otro",
    descripcion: e?.descripcion||"",
    estado: e?.estado||"Nuevo",
    prioridad: e?.prioridad||"Normal",
    asignadoA: e?.asignadoA||"",
    notas: e?.notas||"",
    respuestaAgente: e?.respuestaAgente||"",
    origen: e?.origen||undefined,
    portalUsuario: e?.portalUsuario||undefined,
    creadoEn: e?.creadoEn||undefined,
    creadoPor: e?.creadoPor||(agent?.name||""),
    fechaResolucion: e?.fechaResolucion||"",
    archivos: e?.archivos||[],
    _sbId: e?._sbId||undefined,
    id: e?.id||undefined,
  });
  const u = (k,v) => setF(p=>({...p,[k]:v}));

  // Autocompletar inquilino y propiedad desde contrato
  const onContratoChange = (cid) => {
    u("contratoId",cid);
    const ct = contratos.find(c=>String(c.id)===String(cid));
    if (ct) { u("inquilinoId",ct.inquilinoId||""); u("propiedadId",ct.propiedadId||""); }
  };

  const TIPOS = ["Filtración","Plomería","Gas","Electricidad","Estructura","Administración","Otro"];
  const ESTADOS = ["Nuevo","En gestión","Resuelto","Cerrado"];
  const PRIOR = ["Urgente","Alta","Normal","Baja"];

  return (
    <AlqModal title={e?"Editar reclamo":"Nuevo reclamo"} onClose={onClose}>
      {/* Contrato (opcional — autocompleta inquilino y propiedad) */}
      <AlqField label="Contrato asociado" hint="Opcional — autocompleta inquilino y propiedad">
        <select value={f.contratoId} onChange={ev=>onContratoChange(ev.target.value)} style={ALQ_SEL}>
          <option value="">— Sin contrato específico —</option>
          {contratos.map(ct=>(
            <option key={ct.id} value={ct.id}>{getInquilinoNombre(ct.inquilinoId)} — {getPropiedadDir(ct.propiedadId)}</option>
          ))}
        </select>
      </AlqField>

      {/* Inquilino y Propiedad */}
      <div style={ALQ_GRID2}>
        <AlqField label="Inquilino">
          <select value={f.inquilinoId} onChange={ev=>u("inquilinoId",ev.target.value)} style={ALQ_SEL}>
            <option value="">— Seleccionar —</option>
            {inquilinos.map(i=><option key={i.id} value={i.id}>{i.nombre}</option>)}
          </select>
        </AlqField>
        <AlqField label="Propiedad">
          <select value={f.propiedadId} onChange={ev=>u("propiedadId",ev.target.value)} style={ALQ_SEL}>
            <option value="">— Seleccionar —</option>
            {propiedades.map(p=><option key={p.id} value={p.id}>{dirCompleta(p)}</option>)}
          </select>
        </AlqField>
      </div>

      {/* Tipo + Prioridad */}
      <div style={ALQ_GRID2}>
        <AlqField label="Tipo de reclamo" required>
          <select value={f.tipo} onChange={ev=>u("tipo",ev.target.value)} style={ALQ_SEL}>
            {TIPOS.map(t=><option key={t}>{t}</option>)}
          </select>
        </AlqField>
        <AlqField label="Prioridad">
          <select value={f.prioridad} onChange={ev=>u("prioridad",ev.target.value)} style={ALQ_SEL}>
            {PRIOR.map(p=><option key={p}>{p}</option>)}
          </select>
        </AlqField>
      </div>

      {/* Descripción */}
      <AlqField label="Descripción del problema" required>
        <textarea value={f.descripcion} onChange={ev=>u("descripcion",ev.target.value)} rows={3} style={{...ALQ_INP,resize:"vertical"}} placeholder="Describa el problema en detalle…"/>
      </AlqField>

      {/* Estado + Asignado a */}
      <div style={ALQ_GRID2}>
        <AlqField label="Estado">
          <select value={f.estado} onChange={ev=>u("estado",ev.target.value)} style={ALQ_SEL}>
            {ESTADOS.map(s=><option key={s}>{s}</option>)}
          </select>
        </AlqField>
        <AlqField label="Asignado a" hint="Nombre del agente o técnico">
          <input value={f.asignadoA} onChange={ev=>u("asignadoA",ev.target.value)} style={ALQ_INP} placeholder="Ej: Juan Pérez"/>
        </AlqField>
      </div>

      {/* Respuesta visible para el inquilino / propietario en el portal */}
      <AlqField label="Respuesta para el inquilino o propietario" hint="La ve en el portal, en su reclamo. No escribas datos internos acá.">
        <textarea value={f.respuestaAgente} onChange={ev=>u("respuestaAgente",ev.target.value)} rows={2} style={{...ALQ_INP,resize:"vertical"}} placeholder="Ej: Ya enviamos al gasista, va a pasar el jueves por la mañana."/>
      </AlqField>

      {/* Notas internas */}
      <AlqField label="Notas internas" hint="Solo las ve la inmobiliaria">
        <textarea value={f.notas} onChange={ev=>u("notas",ev.target.value)} rows={2} style={{...ALQ_INP,resize:"vertical"}} placeholder="Observaciones, acciones tomadas…"/>
      </AlqField>

      {/* Creado por (editable para registrar origen: Bot WA, etc.) */}
      <AlqField label="Creado por" hint="Ej: 'Bot WA' si viene del bot de WhatsApp">
        <input value={f.creadoPor} onChange={ev=>u("creadoPor",ev.target.value)} style={ALQ_INP}/>
      </AlqField>

      {/* Adjuntos (fotos, presupuestos, facturas) */}
      <AlqField label="Adjuntos" hint="Fotos del problema, presupuestos, facturas, comprobantes — PDF, JPG o PNG">
        <AdjuntosReclamo
          reclamoId={f._sbId||f.id}
          archivos={f.archivos}
          onChange={newArchivos => u("archivos", newArchivos)}
        />
      </AlqField>

      <div style={{display:"flex",gap:10,justifyContent:"flex-end",marginTop:14}}>
        <button onClick={onClose} style={ALQ_BTNG}>Cancelar</button>
        <button onClick={()=>onSave(f)} style={ALQ_BTN}>{e?"Guardar cambios":"Registrar reclamo"}</button>
      </div>
    </AlqModal>
  );
}

function FormPago({ modal, onClose, onSave, contratos, pagos=[], calcMora, getInquilinoNombre, getPropiedadDir, onIrAActualizarValor, onVerComprobante }) {
  const preload = modal?.contrato;
  const pagoExistente = modal?.pagoExistente; // pago en estado Pendiente que se está cobrando
  const informe = modal?.informe; // informe de pago del portal que se está aprobando como cobro
  const hoy = new Date().toISOString().slice(0,10);
  // Días de mora sugeridos para un informe: fecha en que pagó el inquilino vs vencimiento de la cuota (el agente lo confirma)
  const diasMoraInicial = (() => {
    const fv = pagoExistente?.fechaVencimientoCuota;
    if (!informe || !fv || !informe.fechaPagoInformada) return "0";
    const d = Math.round((new Date(informe.fechaPagoInformada+"T00:00:00") - new Date(fv+"T00:00:00"))/86400000);
    return String(Number.isFinite(d) ? Math.max(0,d) : 0);
  })();
  const [f, setF] = useState({
    contratoId: preload?.id||"", monto: informe ? String(informe.montoInformado ?? "") : (preload?.montoActual||""),
    periodo: pagoExistente?.periodo || hoy.slice(0,7),
    fechaPago: informe?.fechaPagoInformada || hoy, diasMora: diasMoraInicial,
    metodoPago: "Transferencia", impuestos: "",
    observaciones: informe ? ("Pago informado por el inquilino desde el portal" + (informe.comentario ? ` — "${informe.comentario}"` : "")) : "",
    // — campos Módulo 5 —
    medioDePagoDetalle: "",
    indiceAplicadoManual: "", pctAplicadoManual: "", periodoIndiceManual: "",
    urlComprobante: "",
    // ID del pago pendiente que origina este cobro (si aplica)
    pagoOrigenId: pagoExistente?.id || "",
    ...(informe ? { informeId: informe._sbId, comprobantePath: informe.comprobantePath || "" } : {}),
  });
  const u = (k,v) => setF(p=>({...p,[k]:v}));
  const c = contratos.find(ct=>String(ct.id)===String(f.contratoId||preload?.id));
  const mora = calcMora(c, parseInt(f.diasMora)||0);
  const ctPagaImp = c?.pagaImpuestos;

  // ALQ-BUG-12: cuotas pendientes/atrasadas/morosas del contrato seleccionado,
  // para elegir cuál se está cobrando en vez de tipear el período a mano.
  // Evita que "+ Registrar pago" genere una fila nueva en alq_pagos para un
  // período que ya tiene una cuota generada (duplicación real de datos).
  // No se muestra si el modal ya vino con una cuota puntual (pagoExistente,
  // flujo "✔ Cobrar"), donde la cuota ya está fijada de antemano.
  const cuotasDelContrato = pagoExistente ? [] : pagos
    .filter(p=>String(p.contratoId)===String(f.contratoId) && (p.estado==="Pendiente"||p.estado==="Moroso"||p.estado==="Saldo pendiente"))
    .sort((a,b)=>(a.periodo||"").localeCompare(b.periodo||""));

  const seleccionarCuota = (pagoOrigenId) => {
    if (!pagoOrigenId) {
      // "Pago nuevo (sin cuota generada)" — vuelve al comportamiento libre
      u("pagoOrigenId","");
      u("periodo", hoy.slice(0,7));
      return;
    }
    const cuota = pagos.find(p=>String(p.id)===String(pagoOrigenId));
    if (!cuota) return;
    setF(prev=>({...prev, pagoOrigenId: cuota.id, periodo: cuota.periodo, monto: cuota.estado==="Saldo pendiente" ? (cuota.saldoPendiente || prev.monto) : (cuota.monto || prev.monto)}));
  };

  // Monto del contrato vigente
  const montoContrato = parseFloat(c?.montoActual||c?.montoInicial||0);
  // Si la cuota ya tiene pagos parciales (Saldo pendiente), el alquiler cobrado es lo de antes + este pago
  const cuotaSel = pagoExistente || (f.pagoOrigenId ? pagos.find(p=>String(p.id)===String(f.pagoOrigenId)) : null);
  const previo = cuotaSel?.estado==="Saldo pendiente" ? (parseFloat(cuotaSel.montoPagadoParcial)||0) : 0;
  const montoPago = parseFloat(f.monto||0) + previo;
  const montosDifieren = montoContrato > 0 && Math.abs(montoPago - montoContrato) > 1;

  // Diferencia a favor / en contra
  const totalSinDif = montoPago + mora + (parseFloat(f.impuestos)||0);
  const diferencia = montoContrato > 0 ? (montoPago - montoContrato) : 0;
  const tieneDiferencia = montoContrato > 0 && Math.abs(diferencia) > 1;
  const diferenciaTipo = diferencia > 0 ? "favor" : diferencia < 0 ? "contra" : null;

  // Upload comprobante
  const [uploadingComp, setUploadingComp] = useState(false);
  const [uploadErrComp, setUploadErrComp] = useState("");
  const compRef = useRef();

  const handleComprobante = async (ev) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    const allowed = ["application/pdf","image/jpeg","image/png","image/jpg"];
    if (!allowed.includes(file.type)) { setUploadErrComp("Solo PDF, JPG o PNG"); return; }
    if (file.size > 10 * 1024 * 1024) { setUploadErrComp("Supera 10 MB"); return; }
    setUploadErrComp("");
    setUploadingComp(true);
    try {
      const tmpId = "tmp_" + Date.now();
      const url = await uploadComprobantePago(tmpId, file);
      u("urlComprobante", url);
    } catch(err) { setUploadErrComp("Error: " + err.message); }
    finally { setUploadingComp(false); if (compRef.current) compRef.current.value = ""; }
  };

  return (
    <AlqModal title={informe ? "Aprobar pago informado" : pagoExistente ? "Cobrar pago pendiente" : "Registrar pago"} onClose={onClose}>
      {/* Banner informativo si viene de un pago pendiente */}
      {pagoExistente && (
        <div style={{background:"#fff3d6",border:"1px solid #e6c87a",borderRadius:7,padding:"10px 14px",marginBottom:12,fontSize:12}}>
          <strong style={{color:"#8a5a00"}}>⚠ Cobro de pago pendiente</strong>
          <div style={{color:"#8a5a00",marginTop:3}}>Período {pagoExistente.periodo} · Registrado por: {pagoExistente.registradoPor||"—"}</div>
        </div>
      )}
      {informe && (
        <div style={{background:"#e8f0fa",border:"1px solid #a3c0e8",borderRadius:7,padding:"10px 14px",marginBottom:12,fontSize:12,color:"#1a4a8a"}}>
          <strong>📥 Pago informado por el inquilino desde el portal</strong>
          <div style={{marginTop:3}}>Informó {fmtPesos(parseFloat(informe.montoInformado))} el {fmtDate(informe.fechaPagoInformada)}. Revisá el monto, la mora y los impuestos antes de confirmar.</div>
        </div>
      )}
      {pagoExistente?.estado==="Saldo pendiente" && (()=>{ const sc=saldoCuota(pagoExistente); return (
        <div style={{background:"#fff3d6",border:"1px solid #e6c87a",borderRadius:7,padding:"10px 14px",marginBottom:12,fontSize:12,color:"#8a5a00"}}>
          <strong>Cuota con saldo pendiente</strong>
          <div style={{marginTop:3}}>Total {fmtPesos(sc.total)} · Pagado {fmtPesos(sc.pagado)} · <strong>Pendiente {fmtPesos(sc.pendiente)}</strong></div>
        </div>
      ); })()}

      {/* Contrato */}
      <AlqField label="Contrato" required>
        <select value={f.contratoId} onChange={ev=>{
          u("contratoId",ev.target.value);
          u("pagoOrigenId","");
          const ct = contratos.find(c=>String(c.id)===String(ev.target.value));
          if (ct) {
            u("monto", ct.montoActual||ct.montoInicial||"");
            if (ct.diaVencimiento) {
              const hoyD = new Date();
              const diaVenc = parseInt(ct.diaVencimiento) || 10;
              const venc = new Date(hoyD.getFullYear(), hoyD.getMonth(), diaVenc);
              u("diasMora", hoyD > venc ? String(Math.round((hoyD-venc)/86400000)) : "0");
            }
          }
        }} style={ALQ_SEL}>
          <option value="">— Seleccionar —</option>
          {contratos.filter(ct=>{const e=ct.estado;return e==="Vigente"||e==="Vence 60d"||e==="Moroso";}).map(ct=>(
            <option key={ct.id} value={ct.id}>{getInquilinoNombre(ct.inquilinoId)} — {getPropiedadDir(ct.propiedadId)}</option>
          ))}
        </select>
      </AlqField>

      {/* Cuota a cobrar — evita duplicar una fila ya generada para el período */}
      {!pagoExistente && f.contratoId && cuotasDelContrato.length>0 && (
        <AlqField label="Cuota a cobrar" hint="Elegí la cuota pendiente/atrasada/morosa correspondiente para no duplicar el registro del período">
          <select value={f.pagoOrigenId} onChange={ev=>seleccionarCuota(ev.target.value)} style={ALQ_SEL}>
            <option value="">— Pago nuevo (sin cuota generada) —</option>
            {cuotasDelContrato.map(p=>(
              <option key={p.id} value={p.id}>
                {p.periodo} · {fmtPesos(parseFloat(p.monto))} · {p.estado==="Moroso"?"Moroso":p.estado==="Saldo pendiente"?`Saldo pendiente (falta ${fmtPesos(saldoCuota(p).pendiente)})`:"Pendiente"}
              </option>
            ))}
          </select>
        </AlqField>
      )}

      {/* Período y fechas */}
      <div style={ALQ_GRID2}>
        <AlqField label="Período (AAAA-MM)">
          <input value={f.periodo} onChange={ev=>u("periodo",ev.target.value)} style={ALQ_INP} placeholder="2025-04" disabled={!!f.pagoOrigenId}/>
        </AlqField>
        <AlqField label="Fecha de pago"><input type="date" value={f.fechaPago} onChange={ev=>u("fechaPago",ev.target.value)} style={ALQ_INP}/></AlqField>
      </div>


      {/* Monto y mora */}
      <div style={ALQ_GRID2}>
        <AlqField label="Monto cobrado ($)" required>
          <input type="number" value={f.monto} onChange={ev=>u("monto",ev.target.value)} style={ALQ_INP}/>
          {montoContrato>0&&(
            <div style={{fontSize:10,color:"var(--color-text-tertiary)",marginTop:2}}>
              Alquiler vigente del contrato: <strong>{fmtPesos(montoContrato)}</strong>
            </div>
          )}
          {previo>0&&<div style={{fontSize:10,color:"#8a5a00",marginTop:2}}>Ya cobrado antes en esta cuota: <strong>{fmtPesos(previo)}</strong> · el alquiler cobrado total queda en <strong>{fmtPesos(montoPago)}</strong></div>}
        </AlqField>
        <AlqField label="Días de mora"><input type="number" min="0" value={f.diasMora} onChange={ev=>u("diasMora",ev.target.value)} style={ALQ_INP}/></AlqField>
      </div>

      {/* Diferencia a favor / en contra */}
      {tieneDiferencia && (
        <div style={{
          background: diferenciaTipo==="favor" ? "#e6f5ee" : "#FCEAEA",
          border: `1px solid ${diferenciaTipo==="favor" ? "#a3d9b8" : "#e8a0a0"}`,
          borderRadius:7, padding:"10px 14px", margin:"6px 0",
        }}>
          <div style={{fontSize:12,fontWeight:700,color:diferenciaTipo==="favor"?"#1a7a4a":C.primary}}>
            {diferenciaTipo==="favor"
              ? `✅ Diferencia a FAVOR del inquilino: ${fmtPesos(Math.abs(diferencia))}`
              : `⚠ Diferencia en CONTRA del inquilino: ${fmtPesos(Math.abs(diferencia))}`}
          </div>
          <div style={{fontSize:11,color:"var(--color-text-secondary)",marginTop:3}}>
            {diferenciaTipo==="favor"
              ? "El inquilino pagó más de lo estipulado. Este saldo quedará informado en el recibo y la liquidación."
              : "El inquilino pagó menos de lo estipulado. Este saldo quedará informado en el recibo y la liquidación como deuda pendiente."}
          </div>
        </div>
      )}

      {/* Método de pago y referencia */}
      <div style={ALQ_GRID2}>
        <AlqField label="Método de pago">
          <select value={f.metodoPago} onChange={ev=>u("metodoPago",ev.target.value)} style={ALQ_SEL}>
            {["Transferencia","Efectivo","Cheque","Débito automático"].map(o=><option key={o}>{o}</option>)}
          </select>
        </AlqField>
        <AlqField label="N° de transferencia / referencia" hint="CBU origen, código de operación, etc.">
          <input value={f.medioDePagoDetalle} onChange={ev=>u("medioDePagoDetalle",ev.target.value)} style={ALQ_INP} placeholder="Ej: 123456789012"/>
        </AlqField>
      </div>

      {/* ALQ-MEJ-15: antes había acá un mini-formulario para cargar "a mano"
          índice/%/período cuando el monto difería del contrato. Se sacó porque
          solo quedaba anotado en el recibo (no actualizaba nada realmente) y
          generaba confusión — parecía que desde este form se podía aplicar el
          aumento. Ahora se dirige a Actualización de valores, que es el único
          lugar que efectivamente actualiza el contrato. */}
      {montosDifieren && (
        <div style={{background:"#F5EDD5",border:"1px solid #d4a84c",borderRadius:7,padding:"10px 14px",margin:"8px 0",display:"flex",alignItems:"center",justifyContent:"space-between",flexWrap:"wrap",gap:10}}>
          <div style={{fontSize:12,color:"#8A5A00"}}>
            📈 El monto cobrado difiere del alquiler vigente del contrato ({fmtPesos(montoContrato)}).
          </div>
          <button type="button" onClick={()=>onIrAActualizarValor?.(c)} style={{fontSize:11,padding:"6px 12px",cursor:"pointer",borderRadius:6,background:"#fff8ec",color:"#8A5A00",border:"0.5px solid #e8cf9a",fontWeight:600,whiteSpace:"nowrap"}}>
            Si querés actualizar el valor, hacé clic acá →
          </button>
        </div>
      )}

      {/* Impuestos */}
      {ctPagaImp && (
        <div style={{background:"#e8f0fa",border:"1px solid #a3c0e8",borderRadius:7,padding:"10px 14px",margin:"8px 0"}}>
          <div style={{fontSize:12,fontWeight:600,color:"#1a4a8a",marginBottom:5}}>💼 Impuestos inmobiliarios (inquilino a cargo)</div>
          <AlqField label="Monto impuestos ($) — dejar en 0 si no aplica este período">
            <input type="number" value={f.impuestos} onChange={ev=>u("impuestos",ev.target.value)} style={ALQ_INP} placeholder="0"/>
          </AlqField>
          {parseFloat(f.impuestos)>0&&<div style={{fontSize:11,color:"#1a4a8a",marginTop:4}}>Total incluyendo impuestos: {fmtPesos((parseFloat(f.monto)||0)+(parseFloat(f.impuestos)||0)+mora)}</div>}
        </div>
      )}

      {/* Mora */}
      {mora>0&&<div style={{background:"#fff3d6",border:"0.5px solid #e6c87a",borderRadius:7,padding:"10px 14px",margin:"10px 0",fontSize:12}}>
        <strong style={{color:"#8a5a00"}}>Mora calculada: {fmtPesos(mora)}</strong>
        <div style={{color:"#8a5a00",marginTop:2}}>Total a cobrar: {fmtPesos((parseFloat(f.monto)||0)+mora)}</div>
      </div>}

      {/* Resumen total */}
      {c && montoPago > 0 && (
        <div style={{background:"#f0f7ff",border:"1px solid #a3c0e8",borderRadius:8,padding:"12px 16px",margin:"10px 0"}}>
          <div style={{fontSize:11,fontWeight:700,color:"#1a4a8a",textTransform:"uppercase",letterSpacing:"0.5px",marginBottom:8}}>Resumen del cobro</div>
          <div style={{display:"flex",flexDirection:"column",gap:4,fontSize:12}}>
            <div style={{display:"flex",justifyContent:"space-between"}}>
              <span style={{color:"#44403C"}}>Alquiler cobrado{previo>0&&<span style={{fontSize:10,color:"#8a5a00"}}> (incluye {fmtPesos(previo)} de pagos parciales anteriores)</span>}</span>
              <span style={{fontWeight:500}}>{fmtPesos(montoPago)}</span>
            </div>
            {mora > 0 && <div style={{display:"flex",justifyContent:"space-between"}}>
              <span style={{color:"#8a5a00"}}>+ Mora</span>
              <span style={{fontWeight:500,color:"#8a5a00"}}>{fmtPesos(mora)}</span>
            </div>}
            {parseFloat(f.impuestos) > 0 && <div style={{display:"flex",justifyContent:"space-between"}}>
              <span style={{color:"#1a4a8a"}}>+ Impuestos</span>
              <span style={{fontWeight:500,color:"#1a4a8a"}}>{fmtPesos(parseFloat(f.impuestos))}</span>
            </div>}
            <div style={{display:"flex",justifyContent:"space-between",borderTop:"1px solid #c0d4f0",paddingTop:6,marginTop:2}}>
              <span style={{fontWeight:700,color:"#1a4a8a"}}>Total cobrado</span>
              <span style={{fontWeight:700,fontSize:14,color:"#1a4a8a"}}>{fmtPesos(totalSinDif)}</span>
            </div>
            {tieneDiferencia && (
              <div style={{display:"flex",justifyContent:"space-between",paddingTop:4,borderTop:"1px dashed #c0d4f0",marginTop:2}}>
                <span style={{color: diferenciaTipo==="favor"?"#1a7a4a":C.primary, fontWeight:600}}>
                  {diferenciaTipo==="favor" ? "✅ Saldo a favor del inquilino" : "⚠ Saldo en contra del inquilino"}
                </span>
                <span style={{fontWeight:700,color: diferenciaTipo==="favor"?"#1a7a4a":C.primary}}>
                  {diferenciaTipo==="favor" ? "+" : ""}{fmtPesos(diferencia)}
                </span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Comprobante */}
      {informe?.comprobantePath&&(
        <div style={{background:"#e8f0fa",border:"1px solid #a3c0e8",borderRadius:8,padding:"10px 14px",marginTop:8,display:"flex",alignItems:"center",justifyContent:"space-between",gap:8,flexWrap:"wrap"}}>
          <span style={{fontSize:12,color:"#1a4a8a"}}>🧾 Comprobante informado por el inquilino (se guarda con el pago)</span>
          <button type="button" onClick={()=>onVerComprobante?.(informe.comprobantePath)} style={{...ALQ_BTN,fontSize:11,padding:"4px 10px"}}>Ver comprobante</button>
        </div>
      )}
      <div style={{background:"#FDFAF6",border:"0.5px solid #EDE4D3",borderRadius:8,padding:"10px 14px",marginTop:8}}>
        <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",flexWrap:"wrap",gap:8,marginBottom:6}}>
          <div style={{fontSize:12,fontWeight:600,color:"var(--color-text-primary)"}}>🧾 Comprobante de pago</div>
          <div style={{display:"flex",gap:8,alignItems:"center"}}>
            {f.urlComprobante&&(
              <a href={f.urlComprobante} target="_blank" rel="noreferrer"
                style={{fontSize:11,color:"var(--blue)",padding:"3px 8px",border:"0.5px solid var(--blue)",borderRadius:5,textDecoration:"none"}}>
                ↓ Ver
              </a>
            )}
            <input ref={compRef} type="file" accept=".pdf,.jpg,.jpeg,.png" style={{display:"none"}} onChange={handleComprobante}/>
            <button onClick={()=>compRef.current?.click()} disabled={uploadingComp}
              style={{...ALQ_BTN,fontSize:11,padding:"4px 10px",display:"flex",alignItems:"center",gap:5,opacity:uploadingComp?0.6:1}}>
              {uploadingComp
                ? <><span style={{width:10,height:10,border:"2px solid rgba(255,255,255,0.4)",borderTopColor:"white",borderRadius:"50%",display:"inline-block",animation:"spin 0.8s linear infinite"}}/>Subiendo…</>
                : <>{f.urlComprobante?"↺ Reemplazar":"⬆ Subir comprobante"}</>
              }
            </button>
          </div>
        </div>
        {uploadErrComp&&<p style={{fontSize:11,color:C.primary,margin:"2px 0 0"}}>{uploadErrComp}</p>}
        {f.urlComprobante
          ? <div style={{display:"flex",alignItems:"center",gap:6}}>
              <span style={{fontSize:11,color:"#1a7a4a"}}>✔ Comprobante cargado</span>
              <button onClick={()=>u("urlComprobante","")} style={{fontSize:11,background:"none",border:"none",color:"var(--text-muted)",cursor:"pointer"}}>× Quitar</button>
            </div>
          : <p style={{fontSize:11,color:"var(--color-text-tertiary)",margin:"2px 0 0",fontStyle:"italic"}}>Sin comprobante — Bucket: alq-docs/pagos/[id]/comprobante.*</p>
        }
      </div>

      {/* Observaciones */}
      <div style={{marginTop:10}}>
        <AlqField label="Observaciones">
          <input value={f.observaciones} onChange={ev=>u("observaciones",ev.target.value)} style={ALQ_INP}/>
        </AlqField>
      </div>

      <div style={{display:"flex",gap:10,justifyContent:"flex-end",marginTop:14}}>
        <button onClick={onClose} style={ALQ_BTNG}>Cancelar</button>
        <button onClick={()=>onSave({
          ...f,
          diferencia: tieneDiferencia ? diferencia : 0,
          diferenciaTipo: tieneDiferencia ? diferenciaTipo : null,
        })} style={ALQ_BTN}>{informe ? "Aprobar y registrar cobro" : pagoExistente ? "Confirmar cobro" : "Registrar pago"}</button>
      </div>
    </AlqModal>
  );
}

// ─── MODAL FIRMAR CONTRATO ────────────────────────────────────────────────────
// Muestra resumen del contrato y permite confirmar ciudad/provincia antes de firmar
// ─── MODAL LIQUIDAR — elegir período(s) ──────────────────────────────────────
// ALQ-MEJ-10: cuando un contrato tiene más de un período cobrado sin liquidar
// (pagos anteriores incluidos), este modal deja elegir cuáles liquidar en vez
// de limitar "Liquidar" al mes en curso.
function ModalLiquidarPeriodos({ modal, onClose, onGenerar, getInquilinoNombre, getPropiedadDir }) {
  const { contrato: c, periodos } = modal;
  const [seleccion, setSeleccion] = useState(new Set(periodos));
  const [generando, setGenerando] = useState(false);

  const toggle = (periodo) => {
    setSeleccion(prev => {
      const next = new Set(prev);
      next.has(periodo) ? next.delete(periodo) : next.add(periodo);
      return next;
    });
  };

  const handleGenerar = async () => {
    if (!seleccion.size) return;
    setGenerando(true);
    // Orden cronológico ascendente al generar, más allá del orden de la lista
    const ordenados = [...seleccion].sort((a,b)=>a.localeCompare(b));
    await onGenerar(c.id, ordenados);
    setGenerando(false);
  };

  return (
    <AlqModal title={`Liquidar — ${getInquilinoNombre(c.inquilinoId)}`} onClose={onClose}>
      <p style={{fontSize:12,color:"var(--color-text-secondary)",margin:"0 0 12px"}}>
        {getPropiedadDir(c.propiedadId)} · Este contrato tiene {periodos.length} período{periodos.length!==1?"s":""} cobrado{periodos.length!==1?"s":""} sin liquidar. Elegí cuáles liquidar ahora.
      </p>
      <div style={{display:"flex",flexDirection:"column",gap:6,marginBottom:14}}>
        {periodos.map(periodo=>(
          <label key={periodo} style={{display:"flex",alignItems:"center",gap:8,fontSize:13,padding:"6px 10px",border:"0.5px solid var(--color-border-tertiary)",borderRadius:6,cursor:"pointer"}}>
            <input type="checkbox" checked={seleccion.has(periodo)} onChange={()=>toggle(periodo)} style={{width:14,height:14,cursor:"pointer"}}/>
            {periodo}
          </label>
        ))}
      </div>
      <div style={{display:"flex",gap:10,justifyContent:"flex-end"}}>
        <button onClick={onClose} style={ALQ_BTNG}>Cancelar</button>
        <button onClick={handleGenerar} disabled={!seleccion.size||generando} style={{...ALQ_BTN,opacity:(!seleccion.size||generando)?0.6:1}}>
          {generando?"Generando…":`Liquidar ${seleccion.size} período${seleccion.size!==1?"s":""}`}
        </button>
      </div>
    </AlqModal>
  );
}

function ModalFirmarContrato({ contrato: c, contacto, onClose, onConfirmar, getInquilinoNombre, getPropiedadDir }) {
  const [ciudad,    setCiudad]    = useState(c.ciudadFirma    || contacto?.ciudad    || "");
  const [provincia, setProvincia] = useState(c.provinciaFirma || contacto?.provincia || "");
  const [saving,    setSaving]    = useState(false);

  const handleConfirmar = async () => {
    if (!ciudad.trim()) { alert("Ingresá la ciudad de firma."); return; }
    setSaving(true);
    await onConfirmar(c, ciudad.trim(), provincia.trim());
    setSaving(false);
  };

  const fmtD = d => d ? new Date(d+"T00:00:00").toLocaleDateString("es-AR",{day:"2-digit",month:"2-digit",year:"numeric"}) : "—";
  const fmtP = n => n==null||isNaN(n) ? "—" : "$\u00a0"+new Intl.NumberFormat("es-AR").format(Math.round(n));

  const rowStyle = { display:"flex", justifyContent:"space-between", padding:"6px 0", borderBottom:"0.5px solid var(--color-border-tertiary)", fontSize:12 };
  const labelStyle = { color:"var(--color-text-secondary)", flexShrink:0, marginRight:12 };
  const valueStyle = { fontWeight:500, textAlign:"right" };

  return (
    <AlqModal title="Confirmar firma del contrato" onClose={onClose}>
      {/* Aviso */}
      <div style={{background:"#FFF8E6",border:"1px solid #C9A84C",borderRadius:8,padding:"10px 14px",marginBottom:16,display:"flex",gap:10,alignItems:"flex-start"}}>
        <span style={{fontSize:16,flexShrink:0}}>⚠️</span>
        <div style={{fontSize:12,color:"#7A5500",lineHeight:1.6}}>
          Al confirmar, el contrato pasará a estado <strong>Vigente</strong> y quedará bloqueado para edición.
          Verificá los datos antes de continuar.
        </div>
      </div>

      {/* Resumen del contrato */}
      <div style={{background:"var(--color-background-secondary)",borderRadius:8,padding:"12px 14px",marginBottom:16}}>
        <div style={{fontSize:11,fontWeight:700,letterSpacing:"0.8px",textTransform:"uppercase",color:"var(--color-text-tertiary)",marginBottom:10}}>Resumen del contrato</div>
        <div style={rowStyle}><span style={labelStyle}>ID</span><span style={{...valueStyle,fontFamily:"monospace",color:"var(--color-primary)"}}>{c.docId}</span></div>
        <div style={rowStyle}><span style={labelStyle}>Inquilino</span><span style={valueStyle}>{getInquilinoNombre(c.inquilinoId)}</span></div>
        <div style={rowStyle}><span style={labelStyle}>Propiedad</span><span style={valueStyle}>{getPropiedadDir(c.propiedadId)}</span></div>
        <div style={rowStyle}><span style={labelStyle}>Período</span><span style={valueStyle}>{fmtD(c.fechaInicio)} → {fmtD(c.fechaFin)}</span></div>
        <div style={rowStyle}><span style={labelStyle}>Monto inicial</span><span style={valueStyle}>{fmtP(parseFloat(c.montoInicial)||0)}</span></div>
        <div style={{...rowStyle,borderBottom:"none"}}><span style={labelStyle}>Intermediaria</span><span style={{...valueStyle,color:"var(--color-primary)"}}>{contacto?.inmobiliaria||"—"}</span></div>
      </div>

      {/* Ciudad y provincia de firma */}
      <div style={{fontSize:11,fontWeight:700,letterSpacing:"0.8px",textTransform:"uppercase",color:"var(--color-text-tertiary)",marginBottom:10}}>Lugar de celebración del contrato</div>
      <div style={{fontSize:11,color:"var(--color-text-secondary)",marginBottom:12,lineHeight:1.6}}>
        Estos datos aparecerán en el encabezado del contrato:<br/>
        <em>"En la ciudad de <strong>{ciudad||"…"}</strong>{provincia?", "+provincia:""}, a los …"</em>
      </div>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(160px,1fr))",gap:12,marginBottom:20}}>
        <div>
          <label style={{fontSize:11,display:"block",marginBottom:4,fontWeight:500}}>Ciudad <span style={{color:"var(--color-primary)"}}>*</span></label>
          <input
            value={ciudad}
            onChange={e=>setCiudad(e.target.value)}
            style={{width:"100%",boxSizing:"border-box",fontSize:13,padding:"7px 10px",border:`1.5px solid ${ciudad?"var(--color-border-secondary)":"#C9A84C"}`,borderRadius:6,background:"var(--color-background-primary)",color:"var(--color-text-primary)"}}
            placeholder="Ej: Tigre"
            autoFocus
          />
        </div>
        <div>
          <label style={{fontSize:11,display:"block",marginBottom:4,fontWeight:500}}>Provincia</label>
          <input
            value={provincia}
            onChange={e=>setProvincia(e.target.value)}
            style={{width:"100%",boxSizing:"border-box",fontSize:13,padding:"7px 10px",border:"0.5px solid var(--color-border-secondary)",borderRadius:6,background:"var(--color-background-primary)",color:"var(--color-text-primary)"}}
            placeholder="Ej: Buenos Aires"
          />
        </div>
      </div>

      <div style={{display:"flex",gap:10,justifyContent:"flex-end",borderTop:"1px solid var(--color-border-tertiary)",paddingTop:14}}>
        <button onClick={onClose} style={{fontSize:12,padding:"7px 16px",cursor:"pointer",borderRadius:6,border:"0.5px solid var(--color-border-secondary)",background:"var(--color-background-secondary)",color:"var(--color-text-primary)"}}>Cancelar</button>
        <button
          onClick={handleConfirmar}
          disabled={saving||!ciudad.trim()}
          style={{background:"#1a7a4a",color:"white",border:"none",padding:"7px 18px",borderRadius:7,cursor:saving||!ciudad.trim()?"not-allowed":"pointer",fontSize:12,fontWeight:600,opacity:saving||!ciudad.trim()?0.6:1,display:"flex",alignItems:"center",gap:6}}
        >
          {saving
            ? <><span style={{width:11,height:11,border:"2px solid rgba(255,255,255,0.4)",borderTopColor:"white",borderRadius:"50%",display:"inline-block",animation:"spin 0.8s linear infinite"}}/>Firmando…</>
            : "✔ Confirmar firma"
          }
        </button>
      </div>
    </AlqModal>
  );
}

// ── VERIF-IMPORT-01 — Panel de verificación de datos importados ──────────
// Pedido de Alex: los contratos/propiedades cargados masivamente desde
// Excel no pasaron por el flujo normal de firma, así que quedaron en
// "Borrador" sin que nadie sepa si en la realidad ya están firmados. Este
// panel junta en un solo lugar (1) esos contratos en Borrador, para
// confirmarlos en lote una vez corroborados, y (2) las propiedades cuyo
// campo `estado` guardado no coincide con la ocupación real calculada a
// partir de los contratos — para poder corregirlas sin ir una por una.
function PanelVerificacionImportados({
  contratos, propiedades, inquilinos,
  getEstadoEfectivo, getInquilinoNombre, getPropiedadDir, getPropietarioNombre,
  fmtDate, dirCompleta,
  onConfirmarLote, onSincronizarPropiedades, onClose,
}) {
  const borradores = contratos.filter(c=>c.estado==="Borrador");
  const [sel, setSel] = useState(()=>new Set(borradores.map(c=>c.id)));
  const [ciudad, setCiudad] = useState("");
  const [provincia, setProvincia] = useState("");
  const [usarFechaInicio, setUsarFechaInicio] = useState(true);
  const [aplicando, setAplicando] = useState(false);
  const [sincronizando, setSincronizando] = useState(false);

  // Estilos locales — este componente vive fuera del scope de AlquileresApp,
  // así que no puede reusar sus constantes th/td/btn/etc.
  const th  = {fontSize:10,fontWeight:600,letterSpacing:"0.8px",textTransform:"uppercase",color:"var(--color-text-tertiary)",padding:"8px 10px",textAlign:"left",borderBottom:"1px solid var(--color-border-tertiary)"};
  const td  = {padding:"8px 10px",fontSize:12,color:"var(--color-text-primary)",borderBottom:"0.5px solid var(--color-border-tertiary)"};
  const btn = {background:"#1a7a4a",color:"white",border:"none",padding:"8px 16px",borderRadius:7,cursor:"pointer",fontSize:12,fontWeight:600};
  const inp = {width:"100%",boxSizing:"border-box",fontSize:13,padding:"7px 10px",border:"0.5px solid var(--color-border-secondary)",borderRadius:6,background:"var(--color-background-primary)",color:"var(--color-text-primary)"};

  const toggle = (id) => setSel(prev=>{const n=new Set(prev); n.has(id)?n.delete(id):n.add(id); return n;});
  const toggleTodos = () => setSel(prev=>prev.size===borradores.length?new Set():new Set(borradores.map(c=>c.id)));

  const inconsistencias = propiedades.filter(p=>!p.esEdificio).map(p=>{
    const activos = contratos.filter(c=>String(c.propiedadId)===String(p.id)&&["Vigente","Vence 60d","Moroso"].includes(getEstadoEfectivo(c)));
    const real = activos.length>0 ? "Alquilada" : "Libre";
    return {prop:p, guardado:p.estado||"Libre", real};
  }).filter(x=>x.guardado!==x.real);

  const handleConfirmar = async () => {
    if (sel.size===0) return;
    if (!ciudad.trim() && !window.confirm("No cargaste ciudad de firma — los documentos que se generen a partir de estos contratos van a quedar con ese dato vacío hasta que lo completes. ¿Confirmar igual?")) return;
    setAplicando(true);
    await onConfirmarLote([...sel], {ciudad: ciudad.trim(), provincia: provincia.trim(), usarFechaInicio});
    setAplicando(false);
  };

  const handleSincronizar = async () => {
    setSincronizando(true);
    await onSincronizarPropiedades();
    setSincronizando(false);
  };

  return (
    <AlqModal title="Verificación de datos importados" onClose={onClose} wide>
      <div style={{background:"#f0f7ff",border:"0.5px solid #a3c0e8",borderRadius:8,padding:"10px 14px",marginBottom:16,fontSize:12,color:"#1a4a8a",lineHeight:1.6}}>
        Los contratos cargados por fuera del flujo normal (carga masiva) quedan en <strong>Borrador</strong> hasta confirmarlos, y mientras tanto no cuentan como "ocupando" la propiedad ni aparecen como activos en Actualización de valores. Revisá la lista y confirmá los que ya sabés que están firmados en la realidad.
      </div>

      <div style={{fontSize:12,fontWeight:700,textTransform:"uppercase",letterSpacing:"0.5px",color:"var(--color-text-tertiary)",marginBottom:8}}>
        Contratos en Borrador ({borradores.length})
      </div>
      {borradores.length===0?(
        <p style={{fontSize:12,color:"var(--color-text-secondary)",fontStyle:"italic",marginBottom:16}}>No hay contratos en Borrador — no queda nada pendiente de confirmar.</p>
      ):(<>
        <div style={{overflowX:"auto",marginBottom:12,border:"0.5px solid #EDE4D3",borderRadius:8}}>
          <table style={{width:"100%",borderCollapse:"collapse"}}>
            <thead><tr>
              <th style={{...th,width:26}}><input type="checkbox" checked={sel.size===borradores.length} onChange={toggleTodos} style={{cursor:"pointer"}}/></th>
              <th style={th}>Inquilino</th><th style={th}>Propiedad</th><th style={th}>Propietario</th><th style={th}>Inicio</th><th style={th}>Fin</th>
            </tr></thead>
            <tbody>
              {borradores.map(c=>(
                <tr key={c.id} style={{background:sel.has(c.id)?"#fff8ec":"transparent",cursor:"pointer"}} onClick={()=>toggle(c.id)}>
                  <td style={{...td,textAlign:"center"}}><input type="checkbox" checked={sel.has(c.id)} onChange={()=>toggle(c.id)} onClick={e=>e.stopPropagation()} style={{cursor:"pointer"}}/></td>
                  <td style={td}>{getInquilinoNombre(c.inquilinoId)}</td>
                  <td style={{...td,fontSize:11}}>{getPropiedadDir(c.propiedadId)}</td>
                  <td style={{...td,fontSize:11}}>{getPropietarioNombre(c.propietarioId)}</td>
                  <td style={{...td,fontSize:11}}>{fmtDate(c.fechaInicio)}</td>
                  <td style={{...td,fontSize:11}}>{fmtDate(c.fechaFin)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div style={{display:"flex",gap:10,flexWrap:"wrap",alignItems:"flex-end",background:"var(--color-background-secondary)",borderRadius:8,padding:"10px 12px",marginBottom:16}}>
          <div><label style={{fontSize:10,display:"block",marginBottom:2}}>Ciudad de firma (para los {sel.size} seleccionados)</label><input value={ciudad} onChange={e=>setCiudad(e.target.value)} style={{...inp,width:150}} placeholder="Ej: Garín"/></div>
          <div><label style={{fontSize:10,display:"block",marginBottom:2}}>Provincia</label><input value={provincia} onChange={e=>setProvincia(e.target.value)} style={{...inp,width:150}} placeholder="Buenos Aires"/></div>
          <label style={{display:"flex",alignItems:"center",gap:6,fontSize:11,cursor:"pointer",marginBottom:2}}>
            <input type="checkbox" checked={usarFechaInicio} onChange={e=>setUsarFechaInicio(e.target.checked)} style={{cursor:"pointer"}}/>
            Usar la fecha de inicio del contrato como fecha de firma
          </label>
          <button onClick={handleConfirmar} disabled={sel.size===0||aplicando} style={{...btn,opacity:(sel.size===0||aplicando)?0.6:1}}>
            {aplicando?"Confirmando…":`✔ Confirmar ${sel.size} como Vigente`}
          </button>
        </div>
      </>)}

      <div style={{fontSize:12,fontWeight:700,textTransform:"uppercase",letterSpacing:"0.5px",color:"var(--color-text-tertiary)",marginBottom:8}}>
        Propiedades con estado desincronizado ({inconsistencias.length})
      </div>
      {inconsistencias.length===0?(
        <p style={{fontSize:12,color:"var(--color-text-secondary)",fontStyle:"italic"}}>No se encontraron inconsistencias entre el estado guardado y la ocupación real.</p>
      ):(<>
        <div style={{overflowX:"auto",marginBottom:10,border:"0.5px solid #EDE4D3",borderRadius:8}}>
          <table style={{width:"100%",borderCollapse:"collapse"}}>
            <thead><tr><th style={th}>Propiedad</th><th style={th}>Guardado</th><th style={th}>Real (según contratos)</th></tr></thead>
            <tbody>
              {inconsistencias.map(({prop,guardado,real})=>(
                <tr key={prop.id}>
                  <td style={{...td,fontSize:11}}>{dirCompleta(prop)}</td>
                  <td style={{...td,fontSize:11}}>{guardado}</td>
                  <td style={{...td,fontSize:11,fontWeight:600,color:"#1a7a4a"}}>{real}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <button onClick={handleSincronizar} disabled={sincronizando} style={{...btn,opacity:sincronizando?0.6:1}}>
          {sincronizando?"Sincronizando…":`🔄 Sincronizar ${inconsistencias.length} propiedad(es)`}
        </button>
      </>)}
    </AlqModal>
  );
}

// ── ALQ-RESCISION-01 — Modal de rescisión anticipada de contrato ─────────
// Captura fecha efectiva, monto final de multa (prefiltrado desde la
// cláusula pactada en el contrato, pero editable — puede terminar cobrándose
// un monto distinto al pactado) y motivo. No borra nada: el contrato pasa a
// estado "Rescindido" y las cuotas futuras pendientes se cancelan (no se
// eliminan) para conservar el historial.
function ModalRescindirContrato({ contrato: c, cuotasFuturas, onClose, onConfirmar, getInquilinoNombre, getPropiedadDir }) {
  const hoy = new Date().toISOString().slice(0,10);
  const [fecha,  setFecha]  = useState(hoy);
  const [monto,  setMonto]  = useState(c.montoMultaRescision || "");
  const [motivo, setMotivo] = useState("");
  const [saving, setSaving] = useState(false);

  const fmtD = d => d ? new Date(d+"T00:00:00").toLocaleDateString("es-AR",{day:"2-digit",month:"2-digit",year:"numeric"}) : "—";
  const fmtP = n => n==null||isNaN(n) ? "—" : "$\u00a0"+new Intl.NumberFormat("es-AR").format(Math.round(n));

  const handleConfirmar = async () => {
    if (!fecha) { alert("Ingresá la fecha de rescisión."); return; }
    setSaving(true);
    await onConfirmar(c, { fechaRescision: fecha, montoRescisionFinal: monto?parseFloat(monto):null, motivoRescision: motivo.trim() });
    setSaving(false);
  };

  return (
    <AlqModal title="Rescindir contrato" onClose={onClose}>
      <div style={{background:"#fceaea",border:"1px solid #e0a0a0",borderRadius:8,padding:"10px 14px",marginBottom:16,display:"flex",gap:10,alignItems:"flex-start"}}>
        <span style={{fontSize:16,flexShrink:0}}>⚠️</span>
        <div style={{fontSize:12,color:"#7a0c0c",lineHeight:1.6}}>
          Al confirmar, el contrato pasará a estado <strong>Rescindido</strong> y la propiedad quedará <strong>Libre</strong>.
          {cuotasFuturas.length>0 && <> Las <strong>{cuotasFuturas.length}</strong> cuota{cuotasFuturas.length!==1?"s":""} pendiente{cuotasFuturas.length!==1?"s":""} posteriores a la fecha de rescisión se marcarán como <strong>Canceladas</strong> (no se borran).</>}
        </div>
      </div>

      <div style={{background:"var(--color-background-secondary)",borderRadius:8,padding:"12px 14px",marginBottom:16}}>
        <div style={{fontSize:11,fontWeight:700,letterSpacing:"0.8px",textTransform:"uppercase",color:"var(--color-text-tertiary)",marginBottom:10}}>Contrato</div>
        <div style={{fontSize:12,marginBottom:4}}><strong>{getInquilinoNombre(c.inquilinoId)}</strong> — {getPropiedadDir(c.propiedadId)}</div>
        <div style={{fontSize:11,color:"var(--color-text-secondary)"}}>Vigente desde {fmtD(c.fechaInicio)} hasta {fmtD(c.fechaFin)}</div>
      </div>

      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(160px,1fr))",gap:12,marginBottom:16}}>
        <div>
          <label style={{fontSize:11,display:"block",marginBottom:4,fontWeight:500}}>Fecha de rescisión <span style={{color:"var(--color-primary)"}}>*</span></label>
          <input type="date" value={fecha} onChange={e=>setFecha(e.target.value)} style={{width:"100%",boxSizing:"border-box",fontSize:13,padding:"7px 10px",border:"0.5px solid var(--color-border-secondary)",borderRadius:6,background:"var(--color-background-primary)",color:"var(--color-text-primary)"}} autoFocus/>
        </div>
        <div>
          <label style={{fontSize:11,display:"block",marginBottom:4,fontWeight:500}}>Multa cobrada ($) {c.montoMultaRescision?<span style={{fontWeight:400,color:"var(--color-text-tertiary)"}}>— pactada: {fmtP(parseFloat(c.montoMultaRescision))}</span>:null}</label>
          <input type="number" value={monto} onChange={e=>setMonto(e.target.value)} style={{width:"100%",boxSizing:"border-box",fontSize:13,padding:"7px 10px",border:"0.5px solid var(--color-border-secondary)",borderRadius:6,background:"var(--color-background-primary)",color:"var(--color-text-primary)"}} placeholder="Dejar vacío si no aplica"/>
        </div>
      </div>
      <div style={{marginBottom:20}}>
        <label style={{fontSize:11,display:"block",marginBottom:4,fontWeight:500}}>Motivo (opcional)</label>
        <input value={motivo} onChange={e=>setMotivo(e.target.value)} style={{width:"100%",boxSizing:"border-box",fontSize:13,padding:"7px 10px",border:"0.5px solid var(--color-border-secondary)",borderRadius:6,background:"var(--color-background-primary)",color:"var(--color-text-primary)"}} placeholder="Ej: acuerdo entre partes, incumplimiento, etc."/>
      </div>

      <div style={{display:"flex",gap:10,justifyContent:"flex-end",borderTop:"1px solid var(--color-border-tertiary)",paddingTop:14}}>
        <button onClick={onClose} style={{fontSize:12,padding:"7px 16px",cursor:"pointer",borderRadius:6,border:"0.5px solid var(--color-border-secondary)",background:"var(--color-background-secondary)",color:"var(--color-text-primary)"}}>Cancelar</button>
        <button
          onClick={handleConfirmar}
          disabled={saving||!fecha}
          style={{background:"#7A0C0C",color:"white",border:"none",padding:"7px 18px",borderRadius:7,cursor:saving||!fecha?"not-allowed":"pointer",fontSize:12,fontWeight:600,opacity:saving||!fecha?0.6:1,display:"flex",alignItems:"center",gap:6}}
        >
          {saving
            ? <><span style={{width:11,height:11,border:"2px solid rgba(255,255,255,0.4)",borderTopColor:"white",borderRadius:"50%",display:"inline-block",animation:"spin 0.8s linear infinite"}}/>Rescindiendo…</>
            : "🛑 Confirmar rescisión"
          }
        </button>
      </div>
    </AlqModal>
  );
}

function DocViewerAlq({ modal, onClose, propietarios, inquilinos, propiedades, contacto }) {
  const {tipo, data:doc} = modal;
  const hoy = new Date().toLocaleDateString("es-AR");
  let contenido = null;
  if (tipo==="contrato") {
    const prop=propietarios.find(p=>String(p.id)===String(doc.propietarioId));
    const inq=inquilinos.find(i=>String(i.id)===String(doc.inquilinoId));
    const propi=propiedades.find(p=>String(p.id)===String(doc.propiedadId));
    const hon=(parseFloat(doc.montoInicial)||0)*(parseFloat(doc.pctHonorarios)||9)/100;
    const pmap={"1":"mensual","2":"bimestral","3":"trimestral","4":"cuatrimestral","6":"semestral","12":"anual"};
    contenido=(
      <div style={{fontFamily:"serif",fontSize:13,lineHeight:1.8,color:"#1a1a1a"}}>
        <div style={{textAlign:"center",marginBottom:24}}>
          <div style={{fontSize:18,fontWeight:700,color:C.primary,letterSpacing:2}}>{contacto?.inmobiliaria||"INMOBILIARIA ÁLVAREZ"}</div>
          <div style={{fontSize:11,color:"#555",letterSpacing:1}}>MATRÍCULA CMZC 486</div>
          <div style={{fontSize:16,fontWeight:700,marginTop:12,borderTop:"2px solid "+C.primary,borderBottom:"2px solid "+C.primary,padding:"6px 0"}}>CONTRATO DE LOCACIÓN DE INMUEBLE</div>
          <div style={{fontSize:11,color:"#777",marginTop:6}}>ID: <strong style={{fontFamily:"monospace",color:C.primary}}>{doc.docId}</strong> · Generado: {hoy}</div>
        </div>
        <p>En la ciudad de {doc.ciudadFirma||"Buenos Aires"}{doc.provinciaFirma?", "+doc.provinciaFirma:""}, a los {fmtDate(doc.fechaInicio)}, entre las partes que se detallan a continuación, se celebra el presente contrato de locación con la intermediación de <strong>{contacto?.inmobiliaria||"Inmobiliaria Álvarez"}</strong>:</p>
        <p><strong>LOCADOR (Propietario):</strong> {prop?.nombre||"—"}, DNI {prop?.dni||"—"}, CUIT {prop?.cuit||"—"}, con domicilio en {prop?.domicilio||"—"}.</p>
        <p><strong>LOCATARIO (Inquilino):</strong> {inq?.nombre||"—"}, DNI {inq?.dni||"—"}, con domicilio en {inq?.domicilio||"—"}.</p>
        {inq?.garanteNombre&&<p><strong>FIADOR SOLIDARIO:</strong> {inq.garanteNombre}, DNI {inq.garanteDni||"—"}, domicilio en {inq.garanteDomicilio||"—"} ({inq.garanteRelacion||"garante"}).</p>}
        <p><strong>INMUEBLE:</strong> {propi?`${propi.tipo} en ${dirCompleta(propi)}, ${propi.barrio||""}, ${propi.localidad||""}`:"-"}. Nomenclatura: {propi?.nomenclatura||"—"}.</p>
        <p><strong>DESTINO:</strong> Exclusivamente habitacional.</p>
        <p><strong>PLAZO:</strong> Desde el {fmtDate(doc.fechaInicio)} hasta el {fmtDate(doc.fechaFin)}. Vencimiento: día {doc.diaVencimiento||"10"} de cada mes.</p>
        <p><strong>PRECIO:</strong> <strong>{fmtPesos(parseFloat(doc.montoInicial))}</strong> mensuales al inicio del contrato.</p>
        <p><strong>ACTUALIZACIÓN:</strong> En forma <strong>{pmap[doc.periodoActualizacion]||"trimestral"}</strong> según índice <strong>{doc.indice||"ICL"}</strong> ({doc.indice==="IPC"?"INDEC":"Banco Central de la República Argentina"}).</p>
        <p><strong>DEPÓSITO:</strong> {fmtPesos(parseFloat(doc.deposito)||0)}.</p>
        <p><strong>HONORARIOS:</strong> {doc.pctHonorarios||9}% mensual sobre el monto cobrado ({fmtPesos(hon)}/mes al valor inicial).</p>
        {doc.tipoMora!=="ninguna"&&<p><strong>MORA:</strong> {doc.tipoMora==="diario"?`${doc.pctMora}% diario sobre el saldo adeudado`:doc.tipoMora==="mensual"?`${doc.pctMora}% mensual, a partir del día siguiente al vencimiento`:`Monto fijo de ${fmtPesos(parseFloat(doc.montoMora))}`}.</p>}
        {doc.clausulasExtra&&<><p><strong>CLÁUSULAS ADICIONALES:</strong></p><p style={{whiteSpace:"pre-wrap"}}>{doc.clausulasExtra}</p></>}
        <div style={{marginTop:40,display:"grid",gridTemplateColumns:"1fr 1fr 1fr",gap:20,textAlign:"center"}}>
          {["LOCADOR","LOCATARIO","INMOBILIARIA"].map(p=>(
            <div key={p}><div style={{borderTop:"1px solid #333",paddingTop:6,fontSize:11,color:"#555"}}>{p}</div></div>
          ))}
        </div>
        <div style={{marginTop:24,padding:"8px 12px",background:"#f5f5f5",borderRadius:4,fontSize:10,color:"#888",textAlign:"center"}}>
          Documento verificable — ID: {doc.docId}
        </div>
      </div>
    );
  } else if (tipo==="liquidacion") {
    const prop=propietarios.find(p=>String(p.id)===String(doc.propietarioId));
    const inq=inquilinos.find(i=>String(i.id)===String(doc.inquilinoId));
    const propi=propiedades.find(p=>String(p.id)===String(doc.propiedadId));
    contenido=(
      <div style={{fontFamily:"sans-serif",fontSize:13,lineHeight:1.7,color:"#1a1a1a"}}>
        <div style={{textAlign:"center",marginBottom:20}}>
          <div style={{fontSize:15,fontWeight:700,color:C.primary}}>{contacto?.inmobiliaria||"INMOBILIARIA ÁLVAREZ"}</div>
          <div style={{fontSize:14,fontWeight:600,marginTop:8}}>LIQUIDACIÓN DE ALQUILER</div>
          <div style={{fontSize:11,color:"#777"}}>ID: <span style={{fontFamily:"monospace",color:C.primary}}>{doc.docId}</span> · {fmtDate(doc.fecha)}</div>
        </div>
        <div style={{overflowX:"auto"}}>
        <table style={{width:"100%",borderCollapse:"collapse",fontSize:12,marginBottom:16}}>
          <tbody>
            <tr><td style={{padding:"4px 8px",color:"#777"}}>Propietario</td><td style={{padding:"4px 8px",fontWeight:500}}>{prop?.nombre||"—"}</td></tr>
            <tr><td style={{padding:"4px 8px",color:"#777"}}>Inquilino</td><td style={{padding:"4px 8px",fontWeight:500}}>{inq?.nombre||"—"}</td></tr>
            <tr><td style={{padding:"4px 8px",color:"#777"}}>Propiedad</td><td style={{padding:"4px 8px",fontWeight:500}}>{dirCompleta(propi)}</td></tr>
            <tr><td style={{padding:"4px 8px",color:"#777"}}>Período</td><td style={{padding:"4px 8px",fontWeight:500}}>{doc.periodo}</td></tr>
          </tbody>
        </table>
        </div>
        <div style={{overflowX:"auto"}}>
        <table style={{width:"100%",borderCollapse:"collapse",fontSize:13}}>
          <tbody>
            <tr style={{borderBottom:"0.5px solid #ddd"}}><td style={{padding:"8px",color:"#555"}}>Alquiler cobrado</td><td style={{padding:"8px",textAlign:"right",fontWeight:500,color:"#1a7a4a"}}>{fmtPesos(doc.totalCobrado)}</td></tr>
            <tr style={{borderBottom:"0.5px solid #ddd"}}><td style={{padding:"8px",color:"#555"}}>Honorarios administración</td><td style={{padding:"8px",textAlign:"right",color:C.primary}}>− {fmtPesos(doc.honorarios)}</td></tr>
            <tr style={{background:"#f9f0f0",borderTop:"2px solid "+C.primary}}><td style={{padding:"10px 8px",fontWeight:700,color:C.primary}}>NETO AL PROPIETARIO</td><td style={{padding:"10px 8px",textAlign:"right",fontWeight:700,fontSize:15,color:C.primary}}>{fmtPesos(doc.neto)}</td></tr>
          </tbody>
        </table>
        </div>
        <p style={{fontSize:11,color:"#aaa",textAlign:"center",marginTop:20}}>ID: {doc.docId}</p>
      </div>
    );
  }
  return (<AlqModal title="Vista previa del documento" onClose={onClose} wide>
    <div style={{border:"0.5px solid var(--color-border-tertiary)",borderRadius:8,padding:"1.5rem",background:"white",maxHeight:520,overflowY:"auto"}}>{contenido}</div>
    <div style={{display:"flex",gap:10,justifyContent:"flex-end",marginTop:14}}>
      <button onClick={()=>window.print()} style={{fontSize:12,padding:"6px 12px",cursor:"pointer",borderRadius:6,color:C.primary,border:`0.5px solid ${C.primaryBorder}`}}>Imprimir / Guardar PDF</button>
      <button onClick={onClose} style={ALQ_BTN}>Cerrar</button>
    </div>
  </AlqModal>);
}

// ═══════════════════════════════════════════════════════════════
// AlquileresApp — Componente principal

// ─── BotConfigSection ─────────────────────────────────────────────────────────
// Componente compartido entre Alquileres (alq_config) y Tasaciones (admin/chatbot)
// Lee y escribe bot_config en Supabase. Un solo lugar de verdad.
function BotConfigSection({ botConfig, setBotConfig, savingBot, setSavingBot, agents, notify, C, card, btn, BOT_CFG_DEF }) {
  const DIAS = ["Lunes","Martes","Miércoles","Jueves","Viernes","Sábado","Domingo"];
  const ub = (k,v) => setBotConfig(p=>({...p,[k]:v}));
  const toggleDia = (d) => setBotConfig(p=>({...p,diasHabiles:p.diasHabiles.includes(d)?p.diasHabiles.filter(x=>x!==d):[...p.diasHabiles,d]}));
  const saveBotConfig = async () => {
    setSavingBot(true);
    try {
      await DB.setConfig("bot_config", botConfig, tenantId);
      notify("Configuración del bot guardada");
    } catch(e) { notify("Error: "+e.message,"error"); }
    setSavingBot(false);
  };
  const agentesWA = (agents||[]).filter(a => a.telefono);
  const ALQ_INP = {width:"100%",boxSizing:"border-box"};

  return (
    <div style={{marginTop:14}}>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:"1rem",flexWrap:"wrap",gap:10}}>
        <div>
          <h2 style={{fontSize:15,fontWeight:600,margin:0,color:C.primary}}>⚡ Bot WhatsApp — Álva</h2>
          <p style={{fontSize:11,color:"var(--color-text-tertiary)",margin:"3px 0 0"}}>Configuración compartida entre módulos. Los cambios afectan a toda la app.</p>
        </div>
        <div style={{display:"flex",gap:8,alignItems:"center"}}>
          <div style={{display:"flex",alignItems:"center",gap:8,padding:"6px 12px",background:botConfig.botActivo?"#e6f5ee":"#FDFAF6",borderRadius:7,border:`0.5px solid ${botConfig.botActivo?"#a3d9b8":"#EDE4D3"}`}}>
            <span style={{fontSize:12,color:botConfig.botActivo?"#1a7a4a":"#78716C"}}>Bot {botConfig.botActivo?"activo":"inactivo"}</span>
            <div onClick={()=>ub("botActivo",!botConfig.botActivo)} style={{width:38,height:20,borderRadius:10,background:botConfig.botActivo?C.primary:"#EDE4D3",cursor:"pointer",position:"relative",transition:"background 0.2s"}}>
              <div style={{position:"absolute",top:2,left:botConfig.botActivo?18:2,width:16,height:16,borderRadius:"50%",background:"white",transition:"left 0.2s",boxShadow:"0 1px 3px rgba(0,0,0,0.3)"}}/>
            </div>
          </div>
          <button onClick={saveBotConfig} disabled={savingBot} style={{...btn,opacity:savingBot?0.6:1}}>
            {savingBot?"Guardando…":"💾 Guardar"}
          </button>
        </div>
      </div>

      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(300px,1fr))",gap:14}}>
        <div style={{display:"flex",flexDirection:"column",gap:14}}>
          <div style={card}>
            <div style={{fontSize:13,fontWeight:600,marginBottom:12,color:C.primary}}>🤖 Identidad</div>
            <div style={{display:"flex",flexDirection:"column",gap:10}}>
              <div>
                <label style={{fontSize:11,color:"var(--color-text-secondary)",display:"block",marginBottom:3}}>Nombre del bot</label>
                <input value={botConfig.botNombre} onChange={e=>ub("botNombre",e.target.value)} style={ALQ_INP} placeholder="Álva"/>
              </div>
              <div>
                <label style={{fontSize:11,color:"var(--color-text-secondary)",display:"block",marginBottom:3}}>Número WA del bot <span style={{color:"#A8A29E"}}>(5491112345678)</span></label>
                <input value={botConfig.botNumeroWA} onChange={e=>ub("botNumeroWA",e.target.value)} style={ALQ_INP} placeholder="5491112345678"/>
              </div>
              <div>
                <label style={{fontSize:11,color:"var(--color-text-secondary)",display:"block",marginBottom:3}}>Código de acceso para agentes</label>
                <input value={botConfig.codigoAgente} onChange={e=>ub("codigoAgente",e.target.value)} style={ALQ_INP} placeholder="p.ej: ALV2025"/>
              </div>
              <div>
                <label style={{fontSize:11,color:"var(--color-text-secondary)",display:"block",marginBottom:3}}>Email para resumen diario</label>
                <input type="email" value={botConfig.emailInmobiliaria} onChange={e=>ub("emailInmobiliaria",e.target.value)} style={ALQ_INP} placeholder="admin@inmobiliaria.com"/>
                <p style={{fontSize:10,color:"var(--color-text-tertiary)",margin:"3px 0 0"}}>El bot envía el resumen de conversaciones a este email a las 20:00 hs</p>
              </div>
            </div>
          </div>

          <div style={card}>
            <div style={{fontSize:13,fontWeight:600,marginBottom:12,color:C.primary}}>🕐 Horario de atención</div>
            <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(110px,1fr))",gap:10,marginBottom:12}}>
              <div>
                <label style={{fontSize:11,color:"var(--color-text-secondary)",display:"block",marginBottom:3}}>Desde</label>
                <input type="time" value={botConfig.horaDesde} onChange={e=>ub("horaDesde",e.target.value)} style={ALQ_INP}/>
              </div>
              <div>
                <label style={{fontSize:11,color:"var(--color-text-secondary)",display:"block",marginBottom:3}}>Hasta</label>
                <input type="time" value={botConfig.horaHasta} onChange={e=>ub("horaHasta",e.target.value)} style={ALQ_INP}/>
              </div>
            </div>
            <div style={{fontSize:11,color:"var(--color-text-secondary)",marginBottom:8}}>Días hábiles:</div>
            <div style={{display:"flex",gap:6,flexWrap:"wrap"}}>
              {DIAS.map(d=>(
                <button key={d} onClick={()=>toggleDia(d)}
                  style={{fontSize:11,padding:"4px 10px",borderRadius:5,cursor:"pointer",fontFamily:"inherit",
                    background:botConfig.diasHabiles.includes(d)?C.primary:"var(--color-background-secondary)",
                    color:botConfig.diasHabiles.includes(d)?"white":"var(--color-text-secondary)",
                    border:`0.5px solid ${botConfig.diasHabiles.includes(d)?C.primaryBorder:"#EDE4D3"}`}}>
                  {d.slice(0,3)}
                </button>
              ))}
            </div>
          </div>


        </div>

        {/* Columna derecha */}
        <div style={{display:"flex",flexDirection:"column",gap:14}}>
          <div style={card}>
            <div style={{fontSize:13,fontWeight:600,marginBottom:12,color:C.primary}}>💬 Mensajes</div>
            <div style={{display:"flex",flexDirection:"column",gap:12}}>
              <div>
                <label style={{fontSize:11,color:"var(--color-text-secondary)",display:"block",marginBottom:3}}>Bienvenida</label>
                <textarea value={botConfig.mensajeBienvenida} onChange={e=>ub("mensajeBienvenida",e.target.value)} rows={3} style={{...ALQ_INP,resize:"vertical"}}/>
              </div>
              <div>
                <label style={{fontSize:11,color:"var(--color-text-secondary)",display:"block",marginBottom:3}}>Fuera de horario</label>
                <textarea value={botConfig.mensajeHorasHabiles} onChange={e=>ub("mensajeHorasHabiles",e.target.value)} rows={3} style={{...ALQ_INP,resize:"vertical"}}/>
              </div>
              <div>
                <label style={{fontSize:11,color:"var(--color-text-secondary)",display:"block",marginBottom:3}}>Instrucciones para reclamos</label>
                <textarea value={botConfig.mensajesReclamo} onChange={e=>ub("mensajesReclamo",e.target.value)} rows={3} style={{...ALQ_INP,resize:"vertical"}}/>
              </div>
            </div>
          </div>

          {/* Agentes autorizados */}
          <div style={card}>
            <div style={{fontSize:13,fontWeight:600,marginBottom:8,color:C.primary}}>👥 Agentes autorizados</div>
            <p style={{fontSize:11,color:"var(--color-text-secondary)",margin:"0 0 10px",lineHeight:1.6}}>
              Agentes con teléfono WA registrado. Editá los datos en la sección <strong>Agentes</strong>.
            </p>
            {agentesWA.length === 0 ? (
              <div style={{fontSize:12,color:"var(--color-text-tertiary)",padding:"8px 0"}}>
                Ningún agente tiene teléfono WhatsApp registrado.
              </div>
            ) : (
              <div style={{display:"flex",flexDirection:"column",gap:6}}>
                {agentesWA.map(a=>(
                  <div key={a.id||a.email} style={{display:"flex",alignItems:"center",justifyContent:"space-between",padding:"8px 12px",background:"var(--color-background-secondary)",borderRadius:7,border:"0.5px solid var(--color-border-tertiary)"}}>
                    <div>
                      <span style={{fontSize:13,fontWeight:500}}>{a.name}</span>
                      <span style={{fontSize:11,color:"var(--color-text-secondary)",marginLeft:8}}>{a.telefono}</span>
                    </div>
                    <span style={{fontSize:10,padding:"2px 7px",borderRadius:3,background:a.role==="admin"?C.primaryBg:"#FDFAF6",color:a.role==="admin"?C.primary:"#78716C",border:`0.5px solid ${a.role==="admin"?C.primaryBorder:"#EDE4D3"}`}}>
                      {a.role==="admin"?"Admin":"Agente"}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Vista previa */}
          <div style={{...card,background:"#1a2232",border:"none"}}>
            <div style={{fontSize:11,color:"rgba(255,255,255,0.4)",letterSpacing:"1px",textTransform:"uppercase",marginBottom:10}}>Vista previa — bienvenida</div>
            <div style={{background:"#25D366",borderRadius:"12px 12px 0 12px",padding:"10px 14px",maxWidth:"85%",fontSize:12,color:"white",lineHeight:1.6,whiteSpace:"pre-wrap",marginBottom:6}}>
              {botConfig.mensajeBienvenida||"(sin mensaje)"}
            </div>
            <div style={{fontSize:10,color:"rgba(255,255,255,0.3)",textAlign:"right"}}>
              {botConfig.botNombre||"Bot"} · ahora
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════
function AlquileresApp({ agent, onExit, logoUrl, isAdmin: isAdminProp, contacto: contactoProp, plantillas, setPlantillas, plantillasUrls, setPlantillasUrls, docFormats, setDocFormats, whatsappHabilitado = true, sharedState = {}, onEvent = () => {}, tenantId = null }) {
  const [agendaOpen, setAgendaOpen] = useState(false);
  const isAdmin = isAdminProp ?? (agent?.role === "admin" || agent?.role === "superadmin");
  const contacto = contactoProp || { inmobiliaria: "", telefono: "", email: "", web: "" };
  const [screen,        setScreen]        = useState("alq_dashboard");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notif,         setNotif]         = useState(null);
  const [loading,       setLoading]       = useState(true);
  const [coldToast,     setColdToast]     = useState(false);
  const [offlineModal,  setOfflineModal]  = useState(false);
  const [propietarios,  setPropietarios]  = useState([]);
  const [propiedades,   setPropiedades]   = useState([]);
  const [inquilinos,    setInquilinos]    = useState([]);
  const [contratos,     setContratos]     = useState([]);
  const [pagos,         setPagos]         = useState([]);
  const [informes,      setInformes]      = useState([]);   // pagos informados por inquilinos desde el portal (alq_pagos_informados)
  const [modalInforme,  setModalInforme]  = useState(null); // { tipo:"parcial"|"rechazar", informe, cuota? }
  const [liquidaciones, setLiquidaciones] = useState([]);
  const [modalPropietario, setModalPropietario] = useState(null);
  const [modalInquilino,   setModalInquilino]   = useState(null);
  const [modalPropiedad,   setModalPropiedad]   = useState(null);
  const [modalContrato,    setModalContrato]    = useState(null);
  const [modalPago,        setModalPago]        = useState(null);
  const [modalDocViewer,   setModalDocViewer]   = useState(null);
  // ALQ-MEJ-10: modal para elegir qué período(s) liquidar cuando un contrato
  // tiene más de un período cobrado y sin liquidar (antes "Liquidar" solo
  // podía liquidar el mes en curso, quedando ciego a pagos anteriores).
  const [modalLiquidar,    setModalLiquidar]    = useState(null); // {contrato, periodos}
  // ALQ-BUG-13: modal de confirmación propio (en vez de window.confirm) para el
  // paso de "liquidación con monto parcial" — window.confirm puede quedar
  // bloqueado/auto-rechazado en algunos entornos embebidos (ej. iframe de
  // preview de Vercel), lo que hacía que "Liquidar" pareciera no reaccionar
  // en períodos donde el monto cobrado difiere del alquiler vigente actual
  // (típico en pagos anteriores, ya que el alquiler se va actualizando).
  const [confirmDialog,    setConfirmDialog]    = useState(null); // {message, resolve}
  const askConfirm = (message) => new Promise(resolve => setConfirmDialog({message, resolve}));
  const [filtLiq,    setFiltLiq]    = useState({propietario:"",inquilino:"",propiedad:"",periodo:""});
  // ALQ-MEJ-11: liquidaciones seleccionadas (checkbox) para exportar juntas a un único PDF.
  const [selLiq,     setSelLiq]     = useState(new Set());
  // ALQ-MEJ-12: grupos colapsados (por propietario u otro criterio) en cada
  // lista agrupable. Cada Set guarda las claves de grupo que están CERRADAS
  // (por defecto todo abierto, igual que el comportamiento previo).
  const [colContr,   setColContr]   = useState(new Set());
  const [colCobros,  setColCobros]  = useState(new Set());
  const [colLiq,     setColLiq]     = useState(new Set());
  // ALQ-MEJ-12 (parte 2): secciones colapsables del Panel general (dashboard).
  // Mismo criterio que los grupos anteriores — el Set guarda las claves de
  // sección que están CERRADAS, todo abierto por defecto.
  const [colDash,    setColDash]    = useState(new Set());
  const [liqAgrupada, setLiqAgrupada] = useState(false); // agrupar Liquidaciones por propietario
  const [filtRep,    setFiltRep]    = useState({desde:"",hasta:"",propietario:"",inquilino:"",propiedad:""});
  // Por defecto muestra los últimos 3 meses (mes actual + 2 anteriores) —
  // así no hay que ir a buscarlos cada vez que se entra a la pantalla.
  const [filtIndice, setFiltIndice] = useState(()=>{
    const hoyD=new Date();
    const haceD=new Date(hoyD.getFullYear(),hoyD.getMonth()-2,1);
    return {desde:haceD.toISOString().slice(0,7),hasta:hoyD.toISOString().slice(0,7)};
  });
  const [filtContr,  setFiltContr]  = useState({estado:"",propietario:"",inquilino:""});
  const [filtCobros, setFiltCobros] = useState({estado:"todos"});
  const [propViewMode,   setPropViewMode]   = useState("propietarios"); // "propietarios" | "edificios"
  const [filtDir,        setFiltDir]        = useState("");
  const [filtOwner,      setFiltOwner]      = useState("");
  const [expandedKey,    setExpandedKey]    = useState(null);
  const [expandedHistAum,setExpandedHistAum]= useState(null); // key = contrato.id para historial de aumentos colapsable
  // PASO 15 / PROMPT-CONTRATOS-UNIFICADO: selección jerárquica (Set de contrato.id)
  // y sub-pestaña de la vista unificada "Contratos" ("contratos" | "propiedades").
  const [selectedContracts, setSelectedContracts] = useState(new Set());
  const [contratosSubTab,   setContratosSubTab]   = useState("contratos");
  // PASO 15 / PROMPT-COBROS-UNIFICADO: selección jerárquica a 3 niveles
  // (Propietario → Contrato → Cuota, Set de pago.id) y sub-pestaña de la vista
  // unificada "Cobros" ("cobros" | "liquidaciones").
  const [selectedCuotas,   setSelectedCuotas]   = useState(new Set());
  const [cobrosSubTab,     setCobrosSubTab]     = useState("cobros");
  // PLAN_icl_arquilerapi: cache de ICL vía ARquilerAPI (Supabase alq_icl_mensual)
  // reemplaza a ALQ_INDICES.ICL hardcodeado. iclEstado viene de GET /api/icl/estado
  // (último mes cacheado + cupo de uso de la API), iclMesesCache viene de
  // GET /api/icl/meses?desde&hasta (detalle mes a mes para el acumulado).
  const [iclEstado,        setIclEstado]        =useState(null);
  const [dolarOficial,     setDolarOficial]      =useState(null); // {compra,venta,fechaActualizacion} — dólar oficial BCRA, widget del Panel general
  const [iclMesesCache,    setIclMesesCache]     =useState([]);
  const [iclLoadingMeses,  setIclLoadingMeses]   =useState(false);
  const [iclActualizando,  setIclActualizando]   =useState(false);
  // "Otro valor": carga manual de un % con índice/fuente libre, contrato por
  // contrato — reemplaza al viejo selector BCRA/IPC/UVA/CER, que se elimina.
  // No afecta el cálculo automático de ICL.
  const [otroValorContrato,setOtroValorContrato] =useState(null); // id del contrato con el form abierto, o null
  const [otroValorEntry,   setOtroValorEntry]    =useState({indice:"",pct:"",nota:""});
  const [selContratos,     setSelContratos]     =useState([]);
  // Filtro por propietario/propiedad en la tabla de "Contratos activos" de
  // Actualización de valores — pedido de Alex: con muchos contratos cargados
  // (carga masiva) cuesta encontrar uno puntual sin poder filtrar.
  const [filtIndiceProp,   setFiltIndiceProp]   =useState({propietario:"",propiedad:""});
  // Panel "Verificación de datos importados": contratos que se cargaron por
  // fuera del flujo normal (carga masiva desde Excel) y quedaron en estado
  // "Borrador" porque nadie pasó por "Confirmar firma" — sin saber si en la
  // realidad ya están firmados o no. Permite revisarlos y confirmarlos en
  // lote, y corregir el campo `estado` de propiedades que haya quedado
  // desincronizado de los contratos reales.
  const [modalVerificacion,setModalVerificacion] =useState(false);

  // ── MÓDULO 8: RECLAMOS ────────────────────────────────────────
  const [reclamos,         setReclamos]         = useState([]);
  const [modalReclamo,     setModalReclamo]     = useState(null); // null | {} | {editing:r}
  const [modalFirma,       setModalFirma]       = useState(null); // null | contrato a firmar
  const [modalRescision,   setModalRescision]   = useState(null); // null | contrato a rescindir
  const [filtReclamos,     setFiltReclamos]     = useState({estado:"",prioridad:"",asignado:"",propiedad:"",origen:""});

  // ALQ-BUG-07: protección global anti-doble-click en todos los handlers de guardado
  const savingRef = useRef(false);

  // DIAG-20/ALQ-BUG-08: protección anti-duplicado de la generación automática de cuotas
  // (evita que se dispare más de una vez por montaje del módulo)
  const cuotasGeneradasRef = useRef(false);

  // ── MÓDULO 7: BOT CONFIG ──────────────────────────────────────
  const BOT_CFG_DEF = {
    botActivo:false, botNombre:"Álva", botNumeroWA:"",
    emailInmobiliaria:"",
    mensajeBienvenida:"¡Hola! Soy Álva, el asistente virtual de la inmobiliaria. ¿En qué te puedo ayudar?",
    mensajeHorasHabiles:"Nuestro horario de atención es de lunes a viernes de 9 a 18hs. Te responderemos a la brevedad.",
    horaDesde:"09:00", horaHasta:"18:00",
    diasHabiles:["Lunes","Martes","Miércoles","Jueves","Viernes"],
    escaladoAutomatico:true, numeroAgentePrincipal:"",
    mensajesReclamo:"Podés reportar cualquier problema con tu inmueble aquí y lo derivaremos al equipo técnico.",
    codigoAgente:"",
  };
  const [botConfig,        setBotConfig]        = useState(BOT_CFG_DEF);
  const [savingBot,        setSavingBot]        = useState(false);

  // ── Plantillas Word: vienen como prop desde App principal ──────

  // ── Helper para registrar eventos de backend en logs ──────────
  const logBackend = (nivel, mensaje, detalle = "") => {
    const entry = { ts: new Date().toISOString(), nivel, categoria: "backend", mensaje, detalle, agente: agent?.name || "Sistema" };
    DB.insertLog(entry).catch(() => {});
  };

  // ── Backend ──────────────────────────────────────────────────
  const generarDocxBackend = async (tipo, datos, nombreArchivo) => {
    // Si el admin eligió PDF por defecto para este tipo, no usar Word
    if (docFormats?.[tipo] === "pdf") return false;

    // Guard: backend offline
    if (RenderBackend.status === "offline") {
      setOfflineModal(true);
      logBackend("error", "Backend offline al intentar exportar", nombreArchivo);
      return false;
    }

    // Guard: cold start (más de 30s sin llamado exitoso)
    if (RenderBackend.isCold()) {
      setColdToast(true);
      logBackend("warn", "Intento de llamado con backend frío", nombreArchivo);
      // Disparar warm-up para que el próximo intento sea más rápido
      RenderBackend.warmup(agent?.name || "Sistema", (e) => { DB.insertLog({ ts: new Date().toISOString(), ...e }).catch(() => {}); });
      return false;
    }

    // Resolver plantilla: File en memoria → URL en estado → recarga fresca desde Supabase
    let plantillaFile = plantillas?.[tipo] || null;
    let url = plantillasUrls?.[tipo];
    if (!plantillaFile && !url) {
      try {
        const freshUrls = await DB.getConfig("plantillasUrls", {}, tenantId);
        url = freshUrls?.[tipo] || null;
        if (url) setPlantillasUrls(prev => ({ ...prev, [tipo]: url }));
      } catch(e) { console.warn("No se pudo recargar plantillasUrls:", e.message); }
    }
    if (!plantillaFile && url) {
      try { plantillaFile = await DB.downloadPlantillaAsFile(url, tipo + ".docx"); }
      catch(e) { console.warn("No se pudo descargar plantilla:", e.message); }
    }
    if (!plantillaFile) return false;
    try {
      const fd = new FormData();
      fd.append("plantilla", plantillaFile);
      fd.append("datos", JSON.stringify(datos));
      fd.append("nombre", nombreArchivo);
      const res = await fetch(`${BACKEND_URL_GLOBAL}/api/generar-docx`, { method:"POST", body:fd });
      if (!res.ok) {
        const e = await res.json().catch(()=>({}));
        RenderBackend.setOffline();
        logBackend("error", `Error al generar docx: HTTP ${res.status}`, e.error || nombreArchivo);
        throw new Error(e.error||`HTTP ${res.status}`);
      }
      RenderBackend.setOnline();
      logBackend("info", `Documento generado OK`, nombreArchivo);
      const url  = URL.createObjectURL(blob);
      const a    = document.createElement("a");
      a.href=url; a.download=nombreArchivo; a.click();
      URL.revokeObjectURL(url);
      return true;
    } catch(e) {
      RenderBackend.setOffline();
      logBackend("error", `Excepción al llamar backend`, e.message);
      notify(`Error backend: ${e.message}. Generando PDF interno…`,"error");
      return false;
    }
  };

  const generarDocContrato = async (c, inq, prop, own) => {
    const pmap={"1":"mensual","2":"bimestral","3":"trimestral","4":"cuatrimestral","6":"semestral","12":"anual"};
    const hon=(parseFloat(c.montoInicial)||0)*(parseFloat(c.pctHonorarios)||9)/100;
    const hoy=new Date().toLocaleDateString("es-AR",{day:"2-digit",month:"long",year:"numeric"});
    const fd=d=>d?new Date(d+"T00:00:00").toLocaleDateString("es-AR",{day:"2-digit",month:"long",year:"numeric"}):"—";
    // Canal de comunicación con datos reales del inquilino
    const canal = c.canalComunicacion || inq?.preferenciaComunicacion || "WhatsApp";
    const telInq = inq?.telefonoWA || inq?.telefono || "";
    const emailInq = inq?.email || "";
    let contactoInq = "";
    if (canal==="WhatsApp"||canal==="Ambos") contactoInq += telInq ? `Tel/WA: ${telInq}` : "";
    if (canal==="Email"||canal==="Ambos") contactoInq += (contactoInq?", ":"") + (emailInq ? `Email: ${emailInq}` : "");
    if (!contactoInq) contactoInq = telInq || emailInq || "—";
    // Edificio padre
    const edificioPadre = prop?.edificioId ? (propiedades.find(p=>String(p.id)===String(prop.edificioId))?.direccion||"—") : "—";
    const datos={
      DOC_ID:c.docId||"—", ESTADO:c.estado||"Borrador",
      PROPIETARIO:own?.nombre||"—", DNI_PROPIETARIO:own?.dni||"—", CUIT_PROPIETARIO:own?.cuit||"—",
      DOM_PROPIETARIO:own?.domicilio||"—", CBU_PROPIETARIO:own?.cbu||"—",
      INQUILINO:inq?.nombre||"—", DNI_INQUILINO:inq?.dni||"—", CUIL_INQUILINO:inq?.cuil||"—",
      DOM_INQUILINO:inq?.domicilio||"—", GARANTE:inq?.garanteNombre||"—",
      DNI_GARANTE:inq?.garanteDni||"—", DOM_GARANTE:inq?.garanteDomicilio||"—",
      TEL_INQUILINO:telInq||"—", EMAIL_INQUILINO:emailInq||"—",
      CANAL_COMUNICACION:canal, CONTACTO_INQUILINO:contactoInq,
      PROPIEDAD:prop?`${prop.tipo||""} en ${dirCompleta(prop)}`:"-",
      DIR_PROPIEDAD:prop?.direccion||"—", PISO_PROPIEDAD:prop?.piso||prop?.unidadEdificio||"—",
      BARRIO_PROPIEDAD:prop?.barrio||"—", LOCALIDAD_PROPIEDAD:prop?.localidad||"—",
      NOMENCLATURA:prop?.nomenclatura||"—", EDIFICIO_PADRE:edificioPadre,
      EXPENSAS:prop?.expensas?fmtPesos(parseFloat(prop.expensas)):"—",
      EXPENSAS_CARGO:prop?.expensasACargo||"—",
      MONTO_INICIAL:fmtPesos(parseFloat(c.montoInicial)), MONTO_ACTUAL:fmtPesos(parseFloat(c.montoActual||c.montoInicial)),
      DEPOSITO:fmtPesos(parseFloat(c.deposito)||0), HONORARIOS_PCT:String(c.pctHonorarios||9),
      HONORARIOS_MTO:fmtPesos(hon), DIA_VENCIMIENTO:String(c.diaVencimiento||10),
      FECHA_INICIO:fd(c.fechaInicio), FECHA_FIN:fd(c.fechaFin), FECHA_FIRMA:fd(c.fechaFirma),
      LUGAR_FIRMA:c.lugarFirma||"—",
      TESTIGO1_NOMBRE:c.testigo1Nombre||"—", TESTIGO1_DNI:c.testigo1Dni||"—",
      TESTIGO2_NOMBRE:c.testigo2Nombre||"—", TESTIGO2_DNI:c.testigo2Dni||"—",
      INDICE:c.indice||"ICL", PERIODO_ACT:pmap[c.periodoActualizacion]||"trimestral",
      CLAUSULAS_EXTRA:c.clausulasExtra||"", OBSERVACIONES:c.observaciones||"",
      AGENTE_NOMBRE:agent?.name||"—", INMOBILIARIA:contacto?.inmobiliaria||"—",
      INMOB_TELEFONO:contacto?.telefono||"—", INMOB_EMAIL:contacto?.email||"—", FECHA_HOY:hoy,
    };
    const ok = await generarDocxBackend("contrato", datos, `Contrato_${c.docId||"nuevo"}.docx`);
    if (!ok) generateAlqPDF("contrato",c,{
      inquilino:inq?.nombre, propiedad:dirCompleta(prop), propietario:own?.nombre,
      agente:agent?.name, inmobiliaria:contacto?.inmobiliaria, emailInmob:contacto?.email,
      canalComunicacion:canal, telInquilino:telInq, emailInquilino:emailInq,
    });
  };

  const generarDocRecibo = async (p, ct, inq, prop) => {
    const hoy=new Date().toLocaleDateString("es-AR",{day:"2-digit",month:"long",year:"numeric"});
    const fd=d=>d?new Date(d+"T00:00:00").toLocaleDateString("es-AR",{day:"2-digit",month:"long",year:"numeric"}):"—";
    const datos={
      DOC_ID:p.docId||"—", PERIODO:p.periodo||"—",
      MONTO_ALQUILER:fmtPesos(parseFloat(p.monto)), MORA:p.mora>0?fmtPesos(p.mora):"Sin mora",
      TOTAL_COBRADO:fmtPesos(parseFloat(p.totalCobrado)), FECHA_PAGO:fd(p.fechaRegistro),
      ESTADO_PAGO:p.estado||"—", REGISTRADO_POR:p.registradoPor||"—",
      INQUILINO:inq?.nombre||"—", DNI_INQUILINO:inq?.dni||"—",
      PROPIEDAD:dirCompleta(prop),
      DOC_CONTRATO:ct?.docId||"—", DIA_VENCIMIENTO:String(ct?.diaVencimiento||10),
      AGENTE_NOMBRE:agent?.name||"—", INMOBILIARIA:contacto?.inmobiliaria||"—",
      INMOB_EMAIL:contacto?.email||"—", FECHA_HOY:hoy,
    };
    const ok = await generarDocxBackend("recibo", datos, `Recibo_${p.docId||"nuevo"}.docx`);
    if (!ok) generateAlqPDF("recibo",p,{inquilino:inq?.nombre,propiedad:dirCompleta(prop),agente:agent?.name,inmobiliaria:contacto?.inmobiliaria,emailInmob:contacto?.email});
  };

  const generarDocLiquidacion = async (l, own, inq, prop, ct) => {
    const hoy=new Date().toLocaleDateString("es-AR",{day:"2-digit",month:"long",year:"numeric"});
    const fd=d=>d?new Date(d+"T00:00:00").toLocaleDateString("es-AR",{day:"2-digit",month:"long",year:"numeric"}):"—";
    const datos={
      DOC_ID:l.docId||"—", PERIODO:l.periodo||"—", FECHA_LIQ:fd(l.fecha),
      PROPIETARIO:own?.nombre||"—", CBU_PROPIETARIO:own?.cbu||"—",
      BANCO_PROP:own?.banco||"—", EMAIL_PROP:own?.email||"—",
      INQUILINO:inq?.nombre||"—",
      PROPIEDAD:dirCompleta(prop),
      TOTAL_COBRADO:fmtPesos(l.totalCobrado), HONORARIOS:fmtPesos(l.honorarios),
      HONORARIOS_PCT:String(ct?.pctHonorarios||9), NETO:fmtPesos(l.neto),
      GENERADO_POR:l.generadoPor||"—", AGENTE_NOMBRE:agent?.name||"—",
      INMOBILIARIA:contacto?.inmobiliaria||"—",
      INMOB_EMAIL:contacto?.email||"—", FECHA_HOY:hoy,
    };
    const ok = await generarDocxBackend("liquidacion", datos, `Liquidacion_${l.docId||"nueva"}.docx`);
    if (!ok) generateAlqPDF("liquidacion",l,{propietario:own?.nombre,inquilino:inq?.nombre,propiedad:dirCompleta(prop),agente:agent?.name,pct:ct?.pctHonorarios||9,inmobiliaria:contacto?.inmobiliaria,emailInmob:contacto?.email});
  };

  // ALQ-MEJ-11: genera un único PDF (formato tabla) con varias liquidaciones
  // seleccionadas — propietario, propiedad, contrato, inquilino, montos y
  // períodos. Recibe la lista de liquidaciones ya filtradas por el llamador.
  const generarLiquidacionesLotePDF = (liqs) => {
    if (!liqs.length) { notify("Seleccioná al menos una liquidación","error"); return; }
    const rows = liqs
      .slice()
      .sort((a,b)=>getPropietarioNombre(a.propietarioId).localeCompare(getPropietarioNombre(b.propietarioId))||(a.periodo||"").localeCompare(b.periodo||""))
      .map(l=>{
        const ct = contratos.find(c=>String(c.id)===String(l.contratoId));
        return {
          propietario: getPropietarioNombre(l.propietarioId),
          propiedad: getPropiedadDir(l.propiedadId),
          contrato: ct?.docId || "—",
          inquilino: getInquilinoNombre(l.inquilinoId),
          periodo: l.periodo,
          totalCobrado: l.totalCobrado,
          honorarios: l.honorarios,
          neto: l.neto,
        };
      });
    generateAlqPDF("liquidaciones_lote", {rows}, {agente:agent?.name, inmobiliaria:contacto?.inmobiliaria, emailInmob:contacto?.email});
  };

  // ALQ-MEJ-13: resumen de contratos en PDF y/o CSV (Excel), con selección
  // múltiple. Reutiliza el mismo mecanismo de selección que ya existía para
  // "Enviar recordatorio de vencimiento" (`selectedContracts`).
  const contratoRowsParaExport = (cts) => cts
    .slice()
    .sort((a,b)=>getPropietarioNombre(a.propietarioId).localeCompare(getPropietarioNombre(b.propietarioId))||(a.docId||"").localeCompare(b.docId||""))
    .map(c=>{
      const pctHon = parseFloat(c.pctHonorarios)||9;
      // Historial de pagos del contrato, ordenado por período (AAAA-MM) — cada
      // pago ya trae guardado el % de aumento e índice vigente al momento de
      // cobrarlo (pctAplicado/indiceAplicado en registrarPago), así que el
      // aumento queda naturalmente atado al período que corresponde y no al
      // período en que se generó el aumento en el contrato.
      const pagosHistorial = pagos
        .filter(p=>String(p.contratoId)===String(c.id))
        .slice()
        .sort((a,b)=>(a.periodo||"").localeCompare(b.periodo||""))
        .map(p=>{
          const totalCobrado = parseFloat(p.totalCobrado)||0;
          return {
            periodo: p.periodo || "—",
            fechaPago: p.fechaPago || "",
            monto: parseFloat(p.monto)||0,
            mora: parseFloat(p.mora)||0,
            totalCobrado,
            indiceAplicado: p.indiceAplicado || "—",
            pctAplicado: p.pctAplicado!=null && p.pctAplicado!=="" ? parseFloat(p.pctAplicado) : null,
            estado: p.estado || "—",
            honorarios: totalCobrado * (pctHon/100),
          };
        });
      return {
        docId: c.docId,
        contratoId: c.id,
        propietario: getPropietarioNombre(c.propietarioId),
        inquilino: getInquilinoNombre(c.inquilinoId),
        propiedad: getPropiedadDir(c.propiedadId),
        propiedadDepto: getPropiedadDepto(c.propiedadId),
        inicio: fmtDate(c.fechaInicio),
        fin: fmtDate(c.fechaFin),
        monto: parseFloat(c.montoActual||c.montoInicial)||0,
        estado: getEstadoEfectivo(c, pagos),
        indice: c.indice||"—",
        pctHonorarios: pctHon,
        pagosHistorial,
      };
    });

  const generarContratosLotePDF = (cts) => {
    if (!cts.length) { notify("Seleccioná al menos un contrato","error"); return; }
    generateAlqPDF("contratos_lote", {rows:contratoRowsParaExport(cts)}, {agente:agent?.name, inmobiliaria:contacto?.inmobiliaria, emailInmob:contacto?.email});
  };

  // Nuevo (sesión CONTRATOS-EXPORT-03): resumen de contratos en Excel real
  // (.xlsx, 3 hojas) — a diferencia de un CSV, acá sí hace falta un archivo con
  // múltiples hojas, así que se suma la librería `xlsx` (SheetJS).
  //   Hoja 1 "Contratos": mismo resumen que antes se exportaba a CSV.
  //   Hoja 2 "Historial de pagos": un pago por fila, referenciando siempre
  //     inquilino + propiedad (incluye el depto/unidad, ALQ-MEJ-13 ext.).
  //   Hoja 3 "Honorarios por mes": una fila por contrato, una columna por
  //     cada período (AAAA-MM) presente en los pagos seleccionados — el
  //     importe de cada pago se ubica SIEMPRE en la columna de su propio
  //     campo `periodo` (el mes de alquiler al que corresponde), nunca en la
  //     fecha de registro/cobro, para que un contrato que arranca en enero
  //     caiga en la columna de enero y no en otra.
  const exportarContratosExcel = (cts) => {
    if (!cts.length) { notify("Seleccioná al menos un contrato","error"); return; }
    const rows = contratoRowsParaExport(cts);

    const hoja1 = rows.map(r=>({
      "Contrato": r.docId, "Propietario": r.propietario, "Inquilino": r.inquilino,
      "Propiedad": r.propiedad, "Inicio": r.inicio, "Fin": r.fin,
      "Monto actual": r.monto, "Estado": r.estado, "Índice": r.indice,
    }));

    const hoja2 = [];
    rows.forEach(r=>{
      r.pagosHistorial.forEach(p=>{
        hoja2.push({
          "Inquilino": r.inquilino,
          "Propiedad": r.propiedad,
          "Depto/Unidad": r.propiedadDepto || "—",
          "Contrato": r.docId,
          "Período": p.periodo,
          "Fecha de pago": fmtDate(p.fechaPago),
          "Monto": p.monto,
          "Mora": p.mora,
          "Total cobrado": p.totalCobrado,
          "Índice aplicado": p.indiceAplicado,
          "% Aumento aplicado": p.pctAplicado!=null?p.pctAplicado:"",
          "Estado": p.estado,
        });
      });
    });
    hoja2.sort((a,b)=>a["Inquilino"].localeCompare(b["Inquilino"])||String(a["Período"]).localeCompare(String(b["Período"])));

    const MESES = ["ene","feb","mar","abr","may","jun","jul","ago","sep","oct","nov","dic"];
    const mesLabel = per => { const [y,m]=String(per).split("-"); return `${MESES[(parseInt(m,10)||1)-1]}-${y}`; };
    const periodosOrdenados = [...new Set(
      rows.flatMap(r=>r.pagosHistorial.map(p=>p.periodo)).filter(p=>p && p!=="—")
    )].sort();

    const hoja3 = rows.map(r=>{
      const fila = { "Contrato": r.docId, "Propietario": r.propietario, "Inquilino": r.inquilino, "Propiedad": r.propiedad };
      let total = 0;
      periodosOrdenados.forEach(per=>{
        const pago = r.pagosHistorial.find(p=>p.periodo===per);
        fila[mesLabel(per)] = pago ? Math.round(pago.honorarios) : "";
        if (pago) total += pago.honorarios;
      });
      fila["Total"] = Math.round(total);
      return fila;
    });
    // Fila de totales al pie, mes por mes, para control cruzado rápido.
    const filaTotales = { "Contrato": "", "Propietario": "", "Inquilino": "", "Propiedad": "TOTAL" };
    let totalGeneral = 0;
    periodosOrdenados.forEach(per=>{
      const suma = rows.reduce((a,r)=>{
        const pago = r.pagosHistorial.find(p=>p.periodo===per);
        return a + (pago ? pago.honorarios : 0);
      }, 0);
      totalGeneral += suma;
      filaTotales[mesLabel(per)] = Math.round(suma);
    });
    filaTotales["Total"] = Math.round(totalGeneral);
    if (periodosOrdenados.length) hoja3.push(filaTotales);

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(hoja1), "Contratos");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(hoja2), "Historial de pagos");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(hoja3), "Honorarios por mes");
    XLSX.writeFile(wb, `contratos_${new Date().toISOString().slice(0,10)}.xlsx`);
    notify(`Excel con ${rows.length} contrato${rows.length!==1?"s":""} y 3 hojas descargado`);
  };

  const notify = (msg, type="success") => { setNotif({msg,type}); setTimeout(()=>setNotif(null),3200); };

  // ── WhatsApp: abre el modal de composición con el contacto ya cargado en
  // vez de salir directo a wa.me (mismo criterio que Leads Emprendimientos).
  const [waModal, setWaModal] = useState(null); // {nombre, telefono, mensaje} | null
  const abrirWA = (nombre, telefonoRaw, mensaje="") => {
    const tel = normTelWA(telefonoRaw);
    if (!tel) { notify("No hay teléfono cargado para " + (nombre||"este contacto"), "error"); return; }
    setWaModal({ nombre, telefono: tel, mensaje });
  };

  // PLAN_icl_arquilerapi: helpers para el cache de ICL (backend en Render).
  const fetchIclEstado = async () => {
    try {
      const r = await fetch(`${BACKEND_URL_GLOBAL}/api/icl/estado`, { signal: AbortSignal.timeout(8000) });
      if (r.ok) setIclEstado(await r.json());
    } catch { /* silencioso — el widget/botón simplemente no muestra dato */ }
  };
  const fetchIclMeses = async (desde, hasta) => {
    if (!desde || !hasta) return;
    setIclLoadingMeses(true);
    try {
      const r = await fetch(`${BACKEND_URL_GLOBAL}/api/icl/meses?desde=${desde}&hasta=${hasta}`, { signal: AbortSignal.timeout(8000) });
      if (r.ok) { const b = await r.json(); setIclMesesCache(b.meses||[]); }
    } catch { /* silencioso */ }
    setIclLoadingMeses(false);
  };
  // Dólar oficial (BCRA) para el widget del Panel general — se pide a
  // dolarapi.com, que publica la cotización oficial tal como la informa el
  // BCRA (fuente pública, sin key, ya usada en otros módulos de la app para
  // el tipo de cambio). Falla en silencio igual que el ICL: si no responde,
  // el widget simplemente no muestra el dato en vez de romper el dashboard.
  const fetchDolarOficial = async () => {
    try {
      const r = await fetch("https://dolarapi.com/v1/dolares/oficial", { signal: AbortSignal.timeout(8000) });
      if (r.ok) setDolarOficial(await r.json());
    } catch { /* silencioso */ }
  };
  useEffect(() => { fetchDolarOficial(); }, []);
  // Estado del cache (último mes, cupo de API) — se pide al montar el módulo
  // porque también lo usa el widget del dashboard, no solo la pantalla de índices.
  useEffect(() => { fetchIclEstado(); }, []);
  // Detalle mes a mes — se re-pide cuando cambia el período elegido en la
  // pantalla de índices.
  useEffect(() => { if (screen==="alq_indices") fetchIclMeses(filtIndice.desde, filtIndice.hasta); }, [screen, filtIndice.desde, filtIndice.hasta]);

  useEffect(() => {
    (async () => {
      // DIAG: log del tenantId que llega al módulo
      console.log("[AlquileresApp] useEffect — tenantId recibido:", tenantId);
      try {
        const [pr,pp,iq,ct,pg,lq,rc,inf] = await Promise.all([
          DBAlq.list("alq_propietarios", tenantId).catch(()=>[]),
          DBAlq.list("alq_propiedades", tenantId).catch(()=>[]),
          DBAlq.list("alq_inquilinos", tenantId).catch(()=>[]),
          DBAlq.list("alq_contratos", tenantId).catch(()=>[]),
          DBAlq.list("alq_pagos", tenantId).catch(()=>[]),
          DBAlq.list("alq_liquidaciones", tenantId).catch(()=>[]),
          DBAlq.list("alq_reclamos", tenantId).catch(()=>[]),
          DBAlq.list("alq_pagos_informados", tenantId).catch(()=>[]),
        ]);
        if (pr.length) setPropietarios(rowsToObj(pr));
        if (pp.length) setPropiedades(rowsToObj(pp));
        if (iq.length) setInquilinos(rowsToObj(iq));
        if (ct.length) setContratos(rowsToObj(ct));
        if (pg.length) setPagos(rowsToObj(pg));
        if (lq.length) setLiquidaciones(rowsToObj(lq));
        if (rc.length) setReclamos(rowsToObj(rc));
        if (inf.length) setInformes(rowsToObj(inf));
        // Cargar bot_config
        const bc = await DB.getConfig("bot_config", null, tenantId);
        if (bc) setBotConfig(p=>({...BOT_CFG_DEF,...bc}));

        // DIAG-20/ALQ-BUG-08 — generar cuotas mensuales faltantes (idempotente).
        // Se ejecuta con los datos recién traídos de Supabase (no con el estado
        // de React, que todavía no se actualizó) para evitar condiciones de
        // carrera, y sólo una vez por montaje del módulo (cuotasGeneradasRef).
        if (!cuotasGeneradasRef.current) {
          cuotasGeneradasRef.current = true;
          const contratosData = ct.length ? rowsToObj(ct) : [];
          const pagosData = pg.length ? rowsToObj(pg) : [];
          try {
            const nuevasCuotas = await generarCuotasFaltantes(contratosData, pagosData, tenantId);
            if (nuevasCuotas.length) {
              setPagos(prev => [...prev, ...nuevasCuotas]);
              console.log(`[DIAG-20] ${nuevasCuotas.length} cuota(s) mensual(es) generada(s) automáticamente`);
            }
          } catch (e) { console.warn("[DIAG-20] generarCuotasFaltantes:", e.message); }
        }
      } catch(e) { console.warn("AlquileresApp:",e.message); }
      setLoading(false);
    })();
  }, [tenantId]); // SHELL-BUG-03 fix: recargar si cambia el tenant

  // Pagos informados desde el portal: se re-piden cada 60 s y al entrar a la pestaña, para ver los nuevos sin recargar el módulo.
  const cargarInformes = async () => {
    try { const rows = await DBAlq.list("alq_pagos_informados", tenantId); setInformes(rowsToObj(rows)); } catch (e) { console.warn("[pagos informados]", e.message); }
  };
  useEffect(() => {
    if (!tenantId) return;
    const t = setInterval(cargarInformes, 60000);
    return () => clearInterval(t);
  }, [tenantId]);

  const getPropietarioNombre = id => propietarios.find(p=>String(p.id)===String(id))?.nombre||"-";
  const getInquilinoNombre   = id => inquilinos.find(i=>String(i.id)===String(id))?.nombre||"-";
  const getPropiedadDir      = id => { const p=propiedades.find(p=>String(p.id)===String(id)); return p?dirCompleta(p):"-"; };
  const informesPendientes   = informes.filter(i=>i.estado==="En revisión");
  // Comprobantes de pagos informados: bucket PRIVADO "alq-comprobantes". Se abre con un link firmado de 5 minutos
  // (la política de storage solo deja leer a los agentes del mismo tenant).
  const abrirComprobante = async (path) => {
    if (!path) return;
    const win = window.open("", "_blank"); // se abre antes del await para que el navegador no lo bloquee
    try {
      const { data } = await Auth.getSession();
      const tk = data?.session?.access_token || SB_KEY;
      const ruta = String(path).split("/").map(encodeURIComponent).join("/");
      const r = await fetch(`${SB_URL}/storage/v1/object/sign/alq-comprobantes/${ruta}`, {
        method: "POST",
        headers: { apikey: SB_KEY, Authorization: `Bearer ${tk}`, "Content-Type": "application/json" },
        body: JSON.stringify({ expiresIn: 300 }),
      });
      const j = await r.json().catch(()=>({}));
      if (!r.ok || !j.signedURL) throw new Error(j.message || j.error || "no se pudo generar el link");
      const url = `${SB_URL}/storage/v1${j.signedURL}`;
      if (win) win.location.href = url; else window.open(url, "_blank");
    } catch (e) { if (win) win.close(); notify("No se pudo abrir el comprobante: " + e.message, "error"); }
  };
  // ALQ-MEJ-13 (extensión historial de pagos): identificador de unidad/depto,
  // separado de getPropiedadDir para no tocar su comportamiento existente en
  // el resto de la app. Cubre tanto "piso" (propiedades sueltas, ej. "3° B")
  // como "unidadEdificio" (unidades dentro de un edificio, ej. "Depto 3B").
  const getPropiedadDepto    = id => { const p=propiedades.find(p=>String(p.id)===String(id)); return p?.unidadEdificio || p?.piso || "—"; };

  const calcMora = (contrato, diasMora) => {
    if (!contrato||diasMora<=0) return 0;
    const m=parseFloat(contrato.montoActual)||0;
    if (contrato.tipoMora==="diario") return m*(parseFloat(contrato.pctMora)/100)*diasMora;
    // Sin días de gracia (confirmado por Ale 20/07/2026): la mora "mensual" se aplica
    // ya desde el día siguiente al vencimiento — diasMora>0 alcanza (ya lo garantiza el
    // chequeo de arriba). Antes esperaba a que se cumplieran los días de gracia del
    // contrato para empezar a cobrar mora.
    if (contrato.tipoMora==="mensual") return m*(parseFloat(contrato.pctMora)/100);
    if (contrato.tipoMora==="fijo") return parseFloat(contrato.montoMora)||0;
    return 0;
  };

  // ── DIAG-20 / ALQ-BUG-08 — CUOTAS MENSUALES AUTOMÁTICAS ──────
  // Un contrato debe una cuota por cada mes calendario de su plazo. Antes de este
  // fix, esa fila en "alq_pagos" sólo existía si un agente cargaba el cobro a mano
  // (registrarPago), por lo que una cuota jamás gestionada no aparecía en ningún
  // lado como atrasada. Estas funciones generan las filas faltantes y calculan el
  // estado de "vencida" sin depender de que nadie la haya cargado primero.

  // Fecha límite de una cuota puntual: día "diaVencimiento" del mes del período.
  const calcularFechaVencimientoCuota = (periodo, diaVencimiento) => {
    if (!periodo) return null;
    const [y, m] = periodo.split("-").map(Number);
    if (!y || !m) return null;
    const dia = parseInt(diaVencimiento) || 10;
    return `${y}-${String(m).padStart(2,"0")}-${String(dia).padStart(2,"0")}`;
  };

  // Lista de períodos "AAAA-MM" ya transcurridos dentro del plazo del contrato,
  // desde fechaInicio hasta hoy (o hasta fechaFin si el contrato ya terminó).
  const mesesTranscurridosContrato = (fechaInicio, fechaFin) => {
    if (!fechaInicio) return [];
    const inicio = new Date(fechaInicio + "T00:00:00");
    const hoy = new Date(); hoy.setHours(0,0,0,0);
    const fin = fechaFin ? new Date(fechaFin + "T00:00:00") : null;
    const limite = (fin && fin < hoy) ? fin : hoy;
    if (limite < inicio) return [];
    const meses = [];
    const cursor = new Date(inicio.getFullYear(), inicio.getMonth(), 1);
    const tope = new Date(limite.getFullYear(), limite.getMonth(), 1);
    while (cursor <= tope) {
      meses.push(`${cursor.getFullYear()}-${String(cursor.getMonth()+1).padStart(2,"0")}`);
      cursor.setMonth(cursor.getMonth()+1);
    }
    return meses;
  };

  // Genera de forma IDEMPOTENTE las cuotas ("alq_pagos" estado "Pendiente") que
  // deberían existir para cada contrato activo y todavía no fueron creadas.
  // Nunca duplica: sólo inserta si no existe ya una fila contratoId+periodo
  // (mismo criterio de control de duplicados que ALQ-MEJ-03 en liquidaciones).
  const generarCuotasFaltantes = async (contratosArr, pagosArr, tenantIdActual) => {
    const faltantes = [];
    for (const c of (contratosArr||[])) {
      if (!c || c.estado === "Rescindido" || c.estado === "Borrador") continue;
      const meses = mesesTranscurridosContrato(c.fechaInicio, c.fechaFin);
      for (const periodo of meses) {
        const yaExiste = (pagosArr||[]).some(p =>
          String(p.contratoId) === String(c.id) && p.periodo === periodo
        );
        if (yaExiste) continue;
        faltantes.push({
          id: Date.now() + Math.random(),
          contratoId: c.id,
          periodo,
          estado: "Pendiente",
          monto: parseFloat(c.montoActual || c.montoInicial) || 0,
          fechaVencimientoCuota: calcularFechaVencimientoCuota(periodo, c.diaVencimiento),
          generadoAutomaticamente: true,
          fechaGeneracion: new Date().toISOString().slice(0,10),
        });
      }
    }
    if (faltantes.length === 0) return [];
    const insertadas = [];
    for (const cuota of faltantes) {
      try {
        const rows = await DBAlq.insert("alq_pagos", cuota, tenantIdActual);
        insertadas.push(rows[0] ? { ...rows[0].data, _sbId: rows[0].id } : cuota);
      } catch (e) {
        console.warn("[DIAG-20] error generando cuota", cuota.contratoId, cuota.periodo, e.message);
      }
    }
    return insertadas;
  };

  // Una cuota "Pendiente" está atrasada cuando ya pasó su día de vencimiento
  // (diaVencimiento del contrato, SIN sumar diasGracia — ver ALQ-BUG-10).
  // Se calcula al vuelo, sin persistir un estado nuevo en la base — evita jobs
  // que la mantengan actualizada constantemente.
  const esCuotaAtrasada = (pago, contrato) => {
    if (!pago || (pago.estado !== "Pendiente" && pago.estado !== "Saldo pendiente")) return false;
    const fVenc = pago.fechaVencimientoCuota || calcularFechaVencimientoCuota(pago.periodo, contrato?.diaVencimiento);
    if (!fVenc) return false;
    const hoy = new Date(); hoy.setHours(0,0,0,0);
    const venc = new Date(fVenc + "T00:00:00");
    // NOTA (corrección 20/07/2026, confirmada con Ale): diasGracia NO se suma acá.
    // El día de vencimiento del contrato ES el límite para considerar una cuota
    // atrasada — diasGracia sólo se usa en calcMora() para el cálculo financiero
    // del monto de mora (tipoMora "mensual"), es un concepto aparte.
    return hoy > venc;
  };

  // Estado visual de una cuota puntual (para pantallas de Contratos/Cobros):
  // "Pagado" | "Atrasado" | "Pendiente".
  const getEstadoCuotaVisual = (pago, contrato) => {
    if (!pago) return null;
    if (pago.estado === "Pagado") return "Pagado";
    if (esCuotaAtrasada(pago, contrato)) return "Atrasado";
    return pago.estado || "Pendiente";
  };

  // ── ESTADO DINÁMICO DE CONTRATOS ─────────────────────────────
  // Calcula el estado en tiempo real sin modificar Supabase
  const calcularEstadoContrato = (contrato, pagosArr) => {
    if (!contrato) return "Borrador";
    // Respetar estados especiales guardados en DB
    if (contrato.estado === "Rescindido" || contrato.estado === "Borrador") return contrato.estado;
    // Comparar fechas solo por día (sin hora)
    const hoy = new Date(); hoy.setHours(0,0,0,0);
    if (contrato.fechaFin) {
      const fin = new Date(contrato.fechaFin + "T00:00:00");
      const diffDias = Math.round((fin - hoy) / 86400000);
      if (diffDias < 0) return "Vencido";
      if (diffDias <= 60) return "Vence 60d";
    }
    // Verificar mora activa en pagos del contrato: ya sea mora explícita (el
    // agente ya intervino y quedó constancia) o una cuota atrasada detectada
    // automáticamente (DIAG-20/ALQ-BUG-08) sin que nadie la haya cargado a mano.
    const cuotasDelContrato = (pagosArr||[]).filter(p => String(p.contratoId) === String(contrato.id));
    const tieneMora = cuotasDelContrato.some(p => p.estado === "Moroso");
    const tieneAtrasada = cuotasDelContrato.some(p => esCuotaAtrasada(p, contrato));
    if (tieneMora || tieneAtrasada) return "Moroso";
    return "Vigente";
  };

  // Único punto de acceso al estado efectivo de un contrato para la UI
  const getEstadoEfectivo = (c, pagosArr) => calcularEstadoContrato(c, pagosArr || pagos);

  // ── Ocupación real de una propiedad ──────────────────────────────
  // Única fuente de verdad para "Alquilada" vs "Libre": solo cuenta un
  // contrato como ocupante si está Vigente / Vence 60d / Moroso — un
  // contrato en Borrador NO ocupa la propiedad todavía. No confundir con
  // estadoHabitabilidad (En refacción / Sin servicios / Inhabitable), que es
  // un campo aparte y no se toca acá.
  const calcOcupacionProp = (propiedadId, contratosArr) => {
    const activos = (contratosArr||contratos).filter(c=>
      String(c.propiedadId)===String(propiedadId) &&
      ["Vigente","Vence 60d","Moroso"].includes(getEstadoEfectivo(c))
    );
    return activos.length>0 ? "Alquilada" : "Libre";
  };
  // Sincroniza el campo `estado` guardado de la propiedad con la ocupación
  // real recién calculada. Se llama después de crear/editar/firmar/rescindir
  // un contrato, en vez de pisar el campo a mano en cada lugar (eso era lo
  // que generaba el desfasaje: una propiedad podía quedar marcada
  // "Alquilada" desde el momento en que se cargaba el contrato, aunque
  // todavía estuviera en Borrador sin firmar).
  const syncEstadoPropiedad = async (propiedadId, contratosArr) => {
    const prop = propiedades.find(p=>String(p.id)===String(propiedadId));
    if (!prop || prop.esEdificio) return;
    const nuevoEstado = calcOcupacionProp(propiedadId, contratosArr);
    if ((prop.estado||"Libre") === nuevoEstado) return;
    const up = {...prop, estado: nuevoEstado};
    try {
      if (prop._sbId) await DBAlq.update("alq_propiedades", prop._sbId, up);
      setPropiedades(prev=>prev.map(p=>p.id===prop.id?up:p));
    } catch(e){ notify("Error sincronizando estado de "+dirCompleta(prop)+": "+e.message,"error"); }
  };

  // Días hasta vencimiento (negativo = ya venció)
  const diasAlVencimiento = (c) => {
    if (!c?.fechaFin) return null;
    const hoy = new Date(); hoy.setHours(0,0,0,0);
    const fin = new Date(c.fechaFin + "T00:00:00");
    return Math.round((fin - hoy) / 86400000);
  };

  // ── CRUD ──────────────────────────────────────────────────
  const savePropietario = async (data) => {
    if (savingRef.current) return; savingRef.current = true;
    try {
      if (data._sbId) {
        await DBAlq.update("alq_propietarios",data._sbId,data);
        setPropietarios(prev=>prev.map(p=>p.id===data.id?data:p));
        notify("Propietario actualizado");
      } else {
        const nuevo={...data,id:Date.now(),creadoPor:agent?.name,fechaAlta:new Date().toISOString().slice(0,10)};
        const rows=await DBAlq.insert("alq_propietarios",nuevo,tenantId);
        setPropietarios(prev=>[...prev,rows[0]?{...rows[0].data,_sbId:rows[0].id}:nuevo]);
        notify("Propietario creado");
      }
      setModalPropietario(null);
    } catch(e){notify("Error: "+e.message,"error");}
    finally { savingRef.current = false; }
  };

  const saveInquilino = async (data) => {
    if (savingRef.current) return; savingRef.current = true;
    try {
      if (data._sbId) {
        await DBAlq.update("alq_inquilinos",data._sbId,data);
        setInquilinos(prev=>prev.map(i=>i.id===data.id?data:i));
        notify("Inquilino actualizado");
      } else {
        const nuevo={...data,id:Date.now(),creadoPor:agent?.name,fechaAlta:new Date().toISOString().slice(0,10)};
        const rows=await DBAlq.insert("alq_inquilinos",nuevo,tenantId);
        setInquilinos(prev=>[...prev,rows[0]?{...rows[0].data,_sbId:rows[0].id}:nuevo]);
        notify("Inquilino creado");
      }
      setModalInquilino(null);
    } catch(e){notify("Error: "+e.message,"error");}
    finally { savingRef.current = false; }
  };

  const savePropiedad = async (data, unidades) => {
    if (savingRef.current) return; savingRef.current = true;
    try {
      if (data._sbId) {
        await DBAlq.update("alq_propiedades",data._sbId,data);
        setPropiedades(prev=>prev.map(p=>p.id===data.id?data:p));
        notify("Propiedad actualizada");
      } else {
        // Guardar edificio padre
        const nuevoEdificio={...data,id:Date.now(),estado:"Libre",creadoPor:agent?.name};
        const rows=await DBAlq.insert("alq_propiedades",nuevoEdificio,tenantId);
        const savedEdificio=rows[0]?{...rows[0].data,_sbId:rows[0].id}:nuevoEdificio;
        setPropiedades(prev=>[...prev,savedEdificio]);

        // Si hay unidades hijas, guardarlas en lote heredando datos del edificio
        if (unidades && unidades.length > 0) {
          const nuevasPropiedades = [];
          for (const u of unidades) {
            if (!u.unidadEdificio?.trim()) continue;
            const hija = {
              ...u,
              id: Date.now() + Math.floor(Math.random()*9999),
              propietarioId: data.propietarioId,
              direccion: data.direccion,
              barrio: data.barrio,
              localidad: data.localidad,
              partido: data.partido,
              edificioId: String(savedEdificio.id),
              esEdificio: false,
              estado: "Libre",
              creadoPor: agent?.name,
            };
            delete hija._key;
            const rowH = await DBAlq.insert("alq_propiedades", hija, tenantId);
            nuevasPropiedades.push(rowH[0]?{...rowH[0].data,_sbId:rowH[0].id}:hija);
          }
          setPropiedades(prev=>[...prev,...nuevasPropiedades]);
          notify(`Edificio creado con ${nuevasPropiedades.length} unidad${nuevasPropiedades.length!==1?"es":""}`);
        } else {
          notify("Propiedad creada");
        }
      }
      setModalPropiedad(null);
    } catch(e){notify("Error: "+e.message,"error");}
    finally { savingRef.current = false; }
  };

  const deleteInquilino = async (inq) => {
    const tieneContrato = contratos.some(c=>String(c.inquilinoId)===String(inq.id));
    if (tieneContrato) { notify("No se puede eliminar: el inquilino tiene contratos asociados","error"); return; }
    if (!window.confirm(`¿Eliminar inquilino "${inq.nombre}"?\nEsta acción es irreversible.`)) return;
    try {
      if (inq._sbId) await DBAlq.remove("alq_inquilinos", inq._sbId);
      setInquilinos(prev=>prev.filter(i=>i.id!==inq.id));
      notify("Inquilino eliminado");
    } catch(e){notify("Error: "+e.message,"error");}
  };

  const deletePropietario = async (prop) => {
    const tienePropiedades = propiedades.some(p=>String(p.propietarioId)===String(prop.id));
    if (tienePropiedades) { notify("No se puede eliminar: el propietario tiene propiedades asociadas","error"); return; }
    if (!window.confirm(`¿Eliminar propietario "${prop.nombre}"?\nEsta acción es irreversible.`)) return;
    try {
      if (prop._sbId) await DBAlq.remove("alq_propietarios", prop._sbId);
      setPropietarios(prev=>prev.filter(p=>p.id!==prop.id));
      notify("Propietario eliminado");
    } catch(e){notify("Error: "+e.message,"error");}
  };

  const deletePropiedad = async (pr) => {
    const tieneContrato = contratos.some(c=>String(c.propiedadId)===String(pr.id));
    if (tieneContrato) { notify("No se puede eliminar: la propiedad tiene contratos asociados","error"); return; }
    const tieneUnidades = pr.esEdificio && propiedades.some(p=>String(p.edificioId)===String(pr.id));
    if (tieneUnidades) { notify("No se puede eliminar: el edificio tiene unidades vinculadas","error"); return; }
    if (!window.confirm(`¿Eliminar propiedad "${dirCompleta(pr)}"?\nEsta acción es irreversible.`)) return;
    try {
      if (pr._sbId) await DBAlq.remove("alq_propiedades", pr._sbId);
      setPropiedades(prev=>prev.filter(p=>p.id!==pr.id));
      notify("Propiedad eliminada");
    } catch(e){notify("Error: "+e.message,"error");}
  };

  const saveContrato = async (data) => {
    if (savingRef.current) return; savingRef.current = true;
    try {
      if (data._sbId) {
        const anterior = contratos.find(c=>c.id===data.id);
        await DBAlq.update("alq_contratos",data._sbId,data);
        const nuevosContratos = contratos.map(c=>c.id===data.id?data:c);
        setContratos(nuevosContratos);
        notify("Contrato actualizado");
        // Si se cambió la propiedad del contrato, sincronizar el estado de
        // ambas (la nueva pasa a ocupada si corresponde, la anterior queda libre).
        await syncEstadoPropiedad(data.propiedadId, nuevosContratos);
        if (anterior && String(anterior.propiedadId)!==String(data.propiedadId)) {
          await syncEstadoPropiedad(anterior.propiedadId, nuevosContratos);
        }
      } else {
        const docId=genId("CTR",contratos.length+1);
        const nuevo={...data,id:Date.now(),docId,estado:"Borrador",montoActual:data.montoInicial,creadoPor:agent?.name,fechaCreacion:new Date().toISOString().slice(0,10)};
        const rows=await DBAlq.insert("alq_contratos",nuevo,tenantId);
        const saved=rows[0]?{...rows[0].data,_sbId:rows[0].id}:nuevo;
        const nuevosContratos=[...contratos,saved];
        setContratos(nuevosContratos);
        // El contrato nace en Borrador — todavía NO ocupa la propiedad. Antes
        // acá se forzaba la propiedad a "Alquilada" de una, lo que la hacía
        // aparecer ocupada aun sin firmar. Se sincroniza igual por si la
        // propiedad tenía un estado manual desactualizado de otro contrato.
        await syncEstadoPropiedad(saved.propiedadId, nuevosContratos);
        notify("Contrato creado — ID: "+docId);
      }
      setModalContrato(null);
    } catch(e){notify("Error: "+e.message,"error");}
    finally { savingRef.current = false; }
  };

  const firmarContrato = (c) => {
    setModalFirma(c);
  };

  // ── ALQ-RESCISION-01 / RECORDATORIOS-CONTRATO-01 ──────────────────────
  // Próxima fecha de actualización de monto (mismo cálculo usado en el
  // "Resumen por WA", pero devuelto en formato ISO para persistir).
  const calcProximaActualizacion = (c) => {
    const ini = new Date((c.fechaInicio||"2020-01-01")+"T00:00:00");
    const mp = parseInt(c.periodoActualizacion)||3;
    const ult = c.ultimaActualizacion ? new Date(c.ultimaActualizacion+"T00:00:00") : ini;
    const p = new Date(ult);
    p.setMonth(p.getMonth()+mp);
    return p.toISOString().slice(0,10);
  };

  // tas_recordatorios es una tabla relacional con columnas propias (NO el
  // patrón genérico {id,data,tenant_id} que usa DBAlq para alq_*), así que
  // se inserta con un fetch directo a PostgREST en vez de DBAlq. Es best-effort
  // y no bloqueante: si falla (p.ej. columna que no coincide con el esquema
  // real de Supabase — ver historial de bugs 400 en tas_recordatorios en el
  // roadmap) queda logueado en consola pero no rompe el guardado del contrato.
  const crearRecordatorioContrato = async (tipo, fechaISO, mensaje, c) => {
    if (!fechaISO) return;
    try {
      const payload = {
        tenant_id: tenantId,
        modulo: "alquileres",
        tipo,
        fecha: fechaISO,
        hora_envio: "09:00:00",
        estado: "pendiente",
        mensaje,
        agente: agent?.name || null,
        agente_email: agent?.email || null,
        propietario_id: c.propietarioId || null,
        destino_tipo: "contrato",
        destino_nombre: `${getInquilinoNombre(c.inquilinoId)} — ${getPropiedadDir(c.propiedadId)}`,
        canal_email: true,
        canal_telegram: false,
      };
      const res = await fetch(`${SB_URL}/rest/v1/tas_recordatorios`, {
        method: "POST",
        headers: { "apikey": SB_KEY, "Authorization": `Bearer ${SB_KEY}`, "Content-Type": "application/json", "Prefer": "return=minimal" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) console.warn("[RECORDATORIOS-CONTRATO] insert falló", res.status, await res.text());
    } catch(e) { console.warn("[RECORDATORIOS-CONTRATO] error", e); }
  };

  // Crea de una sola vez los 3 recordatorios de ciclo de vida del contrato:
  // inicio, próxima actualización de monto y finalización pactada.
  const crearRecordatoriosDeContrato = async (c) => {
    const nombre = `${getInquilinoNombre(c.inquilinoId)} — ${getPropiedadDir(c.propiedadId)}`;
    await Promise.all([
      crearRecordatorioContrato("inicio_contrato", c.fechaInicio, `Inicio de contrato — ${nombre}`, c),
      crearRecordatorioContrato("actualizacion_monto", calcProximaActualizacion(c), `Actualización de monto/aumento — ${nombre}`, c),
      crearRecordatorioContrato("fin_contrato", c.fechaFin, `Finalización de contrato — ${nombre}`, c),
    ]);
  };

  const confirmarFirma = async (c, ciudadFirma, provinciaFirma) => {
    try {
      const u={...c, estado:"Vigente", fechaFirma: c.fechaFirma||new Date().toISOString().slice(0,10), ciudadFirma, provinciaFirma};
      if (c._sbId) await DBAlq.update("alq_contratos",c._sbId,u);
      const nuevosContratos = contratos.map(ct=>ct.id===c.id?u:ct);
      setContratos(nuevosContratos);
      setModalFirma(null);
      notify("Contrato firmado y vigente");
      await syncEstadoPropiedad(u.propiedadId, nuevosContratos);
      crearRecordatoriosDeContrato(u); // no bloqueante
    } catch(e){notify("Error: "+e.message,"error");}
  };

  // Confirmación de firma en lote, para contratos que llegaron por carga
  // masiva (import de Excel) y quedaron en Borrador sin que nadie supiera si
  // ya estaban firmados en la realidad. A diferencia de confirmarFirma (que
  // pide ciudad por contrato en un modal), acá se aplica la misma ciudad/
  // provincia a todos los seleccionados, y por defecto se usa la fecha de
  // inicio del contrato como fecha de firma (más realista que "hoy" para
  // datos históricos) — ver PanelVerificacionImportados.
  const confirmarFirmaMasivo = async (ids, { ciudad, provincia, usarFechaInicio }) => {
    let ok=0;
    let contratosActualizados=[...contratos];
    for (const id of ids) {
      const c = contratosActualizados.find(x=>x.id===id);
      if (!c || c.estado!=="Borrador") continue;
      const u = {
        ...c,
        estado: "Vigente",
        fechaFirma: c.fechaFirma || (usarFechaInicio ? c.fechaInicio : new Date().toISOString().slice(0,10)),
        ciudadFirma: ciudad || c.ciudadFirma || "",
        provinciaFirma: provincia || c.provinciaFirma || "",
      };
      try {
        if (c._sbId) await DBAlq.update("alq_contratos", c._sbId, u);
        contratosActualizados = contratosActualizados.map(x=>x.id===id?u:x);
        ok++;
      } catch(e){ notify("Error en "+(c.docId||id)+": "+e.message,"error"); }
    }
    setContratos(contratosActualizados);
    const propsAfectadas=[...new Set(ids.map(id=>contratosActualizados.find(x=>x.id===id)?.propiedadId).filter(Boolean))];
    for (const pid of propsAfectadas) await syncEstadoPropiedad(pid, contratosActualizados);
    notify(ok>0?`${ok} contrato(s) confirmado(s) como Vigente`:"No había contratos en Borrador entre los seleccionados");
    return ok;
  };

  // Recorre todas las propiedades y corrige el campo `estado` guardado si no
  // coincide con la ocupación real calculada a partir de los contratos
  // vigentes — pensado para limpiar inconsistencias que puedan haber quedado
  // de la carga masiva. Ver PanelVerificacionImportados.
  const sincronizarTodasLasPropiedades = async () => {
    let corregidas=0;
    for (const p of propiedades) {
      if (p.esEdificio) continue;
      const antes = p.estado||"Libre";
      const despues = calcOcupacionProp(p.id, contratos);
      if (antes!==despues) { await syncEstadoPropiedad(p.id, contratos); corregidas++; }
    }
    notify(corregidas>0?`${corregidas} propiedad(es) corregida(s)`:"No había inconsistencias — todo sincronizado");
    return corregidas;
  };

  const rescindirContrato = (c) => setModalRescision(c);

  // Confirma la rescisión: pasa el contrato a "Rescindido", libera la
  // propiedad, cancela (no elimina) las cuotas pendientes/futuras posteriores
  // a la fecha de rescisión y agrega un recordatorio de "fin_contrato"
  // corregido con la fecha real.
  const confirmarRescision = async (c, { fechaRescision, montoRescisionFinal, motivoRescision }) => {
    try {
      const u = {
        ...c,
        estado: "Rescindido",
        fechaRescision,
        montoRescisionFinal,
        motivoRescision,
      };
      if (c._sbId) await DBAlq.update("alq_contratos", c._sbId, u);
      const nuevosContratos = contratos.map(ct=>ct.id===c.id?u:ct);
      setContratos(nuevosContratos);

      // Liberar la propiedad — recalculado en vez de forzar "Libre" a mano,
      // por si quedara otro contrato vigente sobre la misma propiedad.
      await syncEstadoPropiedad(c.propiedadId, nuevosContratos);

      // Cancelar (no eliminar) cuotas pendientes/moratorias posteriores a la
      // fecha de rescisión — quedan en la base para auditoría e historial de
      // liquidaciones, pero salen de "Pendientes"/"Morosos" en Cobros.
      const fResc = new Date(fechaRescision+"T00:00:00");
      const cuotasACancelar = pagos.filter(p=>{
        if (String(p.contratoId)!==String(c.id)) return false;
        if (p.estado!=="Pendiente" && p.estado!=="Moroso") return false;
        const fVenc = p.fechaVencimientoCuota ? new Date(p.fechaVencimientoCuota+"T00:00:00") : null;
        return !fVenc || fVenc > fResc;
      });
      for (const p of cuotasACancelar) {
        const up = {...p, estado:"Cancelada", motivoCancelacion:"Rescisión de contrato"};
        if (p._sbId) await DBAlq.update("alq_pagos", p._sbId, up);
        setPagos(prev=>prev.map(pg=>pg.id===p.id?up:pg));
      }

      setModalRescision(null);
      notify(`Contrato rescindido${cuotasACancelar.length?` — ${cuotasACancelar.length} cuota(s) pendiente(s) cancelada(s)`:""}`);

      // Recordatorio de la finalización real (además del "fin_contrato"
      // original ya cargado al firmar, que queda como referencia histórica).
      crearRecordatorioContrato(
        "rescision_contrato",
        fechaRescision,
        `Rescisión de contrato — ${getInquilinoNombre(c.inquilinoId)} — ${getPropiedadDir(c.propiedadId)}${montoRescisionFinal?` (multa: $${montoRescisionFinal})`:""}`,
        c
      );
    } catch(e){notify("Error: "+e.message,"error");}
  };

  // ── Pagos informados desde el portal ─────────────────────────────────────────────────────────────
  // Marca el informe como Aprobado / Rechazado (solo cambia alq_pagos_informados).
  const resolverInforme = async (inf, cambios) => {
    const { _sbId, ...resto } = { ...inf, ...cambios, revisadoPor: agent?.name || "", fechaRevision: new Date().toISOString().slice(0,10) };
    await DBAlq.update("alq_pagos_informados", inf._sbId, resto);
    setInformes(prev=>prev.map(i=>String(i._sbId)===String(inf._sbId)?{...resto,_sbId:inf._sbId}:i));
  };
  const aprobarInformeDe = async (informeId, extra={}) => {
    if (!informeId) return;
    const inf = informes.find(i=>String(i._sbId)===String(informeId));
    if (!inf) return;
    try { await resolverInforme(inf, { estado:"Aprobado", ...extra }); }
    catch(e){ notify("El pago se registró, pero no se pudo marcar el informe como aprobado: "+e.message,"error"); }
  };
  // Pago parcial: la cuota queda en "Saldo pendiente" con total (monto), pagado y pendiente. Mora e impuestos recién al completarla.
  const aplicarParcial = async (cuota, { monto, fecha, informe, metodoPago }) => {
    const total = parseFloat(cuota.monto)||0;
    if (total<=0) throw new Error("La cuota no tiene un monto cargado");
    const pagosParciales = [...(Array.isArray(cuota.pagosParciales)?cuota.pagosParciales:[]), {
      informeId: informe?._sbId ?? null, monto, fecha,
      comprobantePath: informe?.comprobantePath || "", metodoPago: metodoPago || "Transferencia",
      aprobadoPor: agent?.name || "", fechaAprobacion: new Date().toISOString().slice(0,10),
    }];
    const pagado = pagosParciales.reduce((s,x)=>s+(parseFloat(x.monto)||0),0);
    const actualizado = { ...cuota, estado:"Saldo pendiente", pagosParciales, montoPagadoParcial:pagado, saldoPendiente:Math.max(0,total-pagado) };
    await DBAlq.update("alq_pagos", cuota._sbId, actualizado);
    setPagos(prev=>prev.map(p=>String(p.id)===String(cuota.id)?{...actualizado,_sbId:cuota._sbId}:p));
  };
  // "Aprobar": si el pago completa la cuota → formulario de cobro de siempre (mora/impuestos); si no → pago parcial (saldo pendiente).
  const iniciarAprobacion = (inf) => {
    const cuota = pagos.find(p=>String(p.id)===String(inf.pagoId));
    const contrato = contratos.find(c=>String(c.id)===String(inf.contratoId));
    if (!cuota || !contrato) { notify("No se encontró la cuota o el contrato de este informe","error"); return; }
    if (!COBRABLES.includes(cuota.estado)) { notify(`La cuota ${cuota.periodo} ya figura como "${cuota.estado}". Rechazá el informe o resolvelo manualmente.`,"error"); return; }
    const monto = parseFloat(inf.montoInformado)||0;
    if (monto >= saldoCuota(cuota).pendiente - 1) setModalPago({ contrato, pagoExistente: cuota, informe: inf });
    else setModalInforme({ tipo:"parcial", informe: inf, cuota });
  };
  const aprobarInformeParcial = async (inf, monto, fecha) => {
    let aplicado = false;
    try {
      const cuota = pagos.find(p=>String(p.id)===String(inf.pagoId));
      if (!cuota) throw new Error("No se encontró la cuota del informe");
      if (!COBRABLES.includes(cuota.estado)) throw new Error(`La cuota ya figura como "${cuota.estado}"`);
      await aplicarParcial(cuota, { monto, fecha, informe: inf });
      aplicado = true;
      await resolverInforme(inf, { estado:"Aprobado", montoAprobado: monto });
      notify("Pago parcial aprobado — la cuota quedó con saldo pendiente");
      setModalInforme(null);
    } catch(e){
      notify(aplicado ? "El pago parcial se aplicó a la cuota, pero no se pudo marcar el informe como aprobado ("+e.message+"). No lo apruebes de nuevo." : "Error: "+e.message,"error");
      if (aplicado) setModalInforme(null);
    }
  };
  const rechazarInforme = async (inf, motivo) => {
    try {
      await resolverInforme(inf, { estado:"Rechazado", motivoRechazo: motivo });
      notify("Informe rechazado — el inquilino va a ver el motivo en el portal");
      setModalInforme(null);
    } catch(e){ notify("Error: "+e.message,"error"); }
  };

  const registrarPago = async (dataIn) => {
    try {
      const { informeId, ...data } = dataIn; // informeId: informe del portal que se está aprobando (no se guarda en el pago)
      const contrato=contratos.find(c=>String(c.id)===String(data.contratoId));
      const docId=genId("REC",pagos.length+1);
      const mora=calcMora(contrato,parseInt(data.diasMora)||0);
      const ultimoAumento=contrato?.historialAumentos?.at?.(-1)||null;
      const indiceApl  = data.indiceAplicadoManual  || ultimoAumento?.indice    || null;
      const pctApl     = data.pctAplicadoManual      ? parseFloat(data.pctAplicadoManual) : (ultimoAumento?.pct||null);
      const periodoApl = data.periodoIndiceManual    || ultimoAumento?.periodo   || null;

      const montoContrato = parseFloat(contrato?.montoActual||contrato?.montoInicial||0);
      // Si la cuota ya tenía pagos parciales (Saldo pendiente), el alquiler cobrado = lo de antes + este pago
      const pagoOrigen0 = data.pagoOrigenId ? pagos.find(p=>String(p.id)===String(data.pagoOrigenId)) : null;
      const previo = pagoOrigen0?.estado==="Saldo pendiente" ? (parseFloat(pagoOrigen0.montoPagadoParcial)||0) : 0;
      const montoPagado   = (parseFloat(data.monto)||0) + previo;
      const diferencia    = data.diferencia ?? (montoContrato > 0 ? montoPagado - montoContrato : 0);
      const diferenciaTipo = data.diferenciaTipo ?? (Math.abs(diferencia) > 1 ? (diferencia > 0 ? "favor" : "contra") : null);

      // Cuota con saldo pendiente que todavía no se completa con este pago → es otro pago parcial, la cuota sigue abierta
      if (pagoOrigen0?.estado==="Saldo pendiente" && montoPagado < (parseFloat(pagoOrigen0.monto)||0) - 1) {
        const montoAhora = parseFloat(data.monto)||0;
        await aplicarParcial(pagoOrigen0, { monto: montoAhora, fecha: data.fechaPago, informe: informes.find(i=>String(i._sbId)===String(informeId)), metodoPago: data.metodoPago });
        await aprobarInformeDe(informeId, { montoAprobado: montoAhora });
        notify("Pago parcial registrado — la cuota sigue con saldo pendiente");
        setModalPago(null);
        return;
      }

      // Advertencia si el monto es menor al contrato (pago parcial)
      if (montoContrato > 0 && montoPagado < montoContrato - 1) {
        const confirmar = window.confirm(
          `⚠ El monto cobrado (${fmtPesos(montoPagado)}) es MENOR al alquiler vigente (${fmtPesos(montoContrato)}).\n\n` +
          `Diferencia en contra del inquilino: ${fmtPesos(Math.abs(diferencia))}\n\n` +
          `¿Confirmás registrar este pago parcial?`
        );
        if (!confirmar) return;
      }

      const nuevo={
        ...data, id:Date.now(), docId, mora,
        impuestos:parseFloat(data.impuestos)||0,
        totalCobrado:montoPagado+mora+(parseFloat(data.impuestos)||0),
        estado:"Pagado",
        fechaRegistro:new Date().toISOString().slice(0,10),
        registradoPor:agent?.name,
        indiceAplicado:indiceApl,
        periodoIndice:periodoApl,
        pctAplicado:pctApl,
        medioDePagoDetalle:data.medioDePagoDetalle||"",
        urlComprobante:data.urlComprobante||"",
        diferencia,
        diferenciaTipo,
        montoContrato,
        ...(previo>0 ? { monto: montoPagado, saldoPendiente: 0 } : {}), // completó una cuota con pagos parciales: monto = alquiler cobrado total
      };

      // Si viene de un pago pendiente existente, actualizarlo en lugar de crear uno nuevo
      if (data.pagoOrigenId) {
        const pagoOrigen = pagos.find(p=>String(p.id)===String(data.pagoOrigenId));
        if (pagoOrigen?._sbId) {
          const actualizado = { ...pagoOrigen, ...nuevo, id: pagoOrigen.id, docId: pagoOrigen.docId || docId };
          await DBAlq.update("alq_pagos", pagoOrigen._sbId, actualizado);
          setPagos(prev=>prev.map(p=>String(p.id)===String(pagoOrigen.id)?{...actualizado,_sbId:pagoOrigen._sbId}:p));
          await aprobarInformeDe(informeId, { montoAprobado: parseFloat(data.monto)||0 });
          notify("Pago confirmado — Recibo: "+(pagoOrigen.docId||docId));
          setModalPago(null);
          return;
        }
      }

      const rows=await DBAlq.insert("alq_pagos",nuevo,tenantId);
      setPagos(prev=>[...prev,rows[0]?{...rows[0].data,_sbId:rows[0].id}:nuevo]);
      await aprobarInformeDe(informeId, { montoAprobado: parseFloat(data.monto)||0 });
      notify("Pago registrado — Recibo: "+docId);
      setModalPago(null);
    } catch(e){notify("Error: "+e.message,"error");}
  };

  // ALQ-MEJ-15: desde el form de cobro, si el monto difiere del contrato, en
  // vez de dejar cargar el índice/% "a mano" (confuso y no actualizaba nada
  // realmente), se dirige a Actualización de valores ya filtrado a ese
  // contrato/propiedad para aplicar el aumento correctamente desde ahí.
  const irAActualizarValorDesdeCobro = (contrato) => {
    setModalPago(null);
    if (contrato) setFiltIndiceProp({ propietario: String(contrato.propietarioId||""), propiedad: String(contrato.propiedadId||"") });
    setScreen("alq_indices");
  };

  const marcarPagoPendiente = async (pago) => {
    if (!isAdmin) { notify("Solo administradores pueden revertir pagos", "error"); return; }
    if (!window.confirm(`¿Revertir el pago ${pago.docId} a estado Pendiente?\nEsta acción queda registrada en el log.`)) return;
    try {
      const u = { ...pago, estado: "Pendiente", revertidoPor: agent?.name, fechaReversion: new Date().toISOString().slice(0,10) };
      if (pago._sbId) await DBAlq.update("alq_pagos", pago._sbId, u);
      setPagos(prev => prev.map(p => p.id === pago.id ? u : p));
      // Log de auditoría
      const logEntry = { ts: new Date().toISOString(), nivel: "warn", categoria: "cobros", mensaje: `Pago revertido a Pendiente: ${pago.docId}`, detalle: `Período: ${pago.periodo} · Monto: ${fmtPesos(parseFloat(pago.totalCobrado))}`, agente: agent?.name || "Sistema" };
      DB.insertLog(logEntry).catch(() => {});
      notify(`Pago ${pago.docId} marcado como Pendiente`);
    } catch(e) { notify("Error: " + e.message, "error"); }
  };

  // ── MÓDULO 8: CRUD RECLAMOS ───────────────────────────────────
  const saveReclamo = async (data) => {
    try {
      if (data._sbId) {
        const u = { ...(reclamos.find(r => r.id === data.id) || {}), ...data };
        await DBAlq.update("alq_reclamos", data._sbId, u);
        setReclamos(prev => prev.map(r => r.id === data.id ? u : r));
        notify("Reclamo actualizado");
      } else {
        const nuevo = {
          id: Date.now(),
          contratoId: data.contratoId || "",
          inquilinoId: data.inquilinoId || "",
          propiedadId: data.propiedadId || "",
          tipo: data.tipo || "Otro",
          descripcion: data.descripcion || "",
          estado: data.estado || "Nuevo",
          prioridad: data.prioridad || "Normal",
          fechaRegistro: new Date().toISOString().slice(0,10),
          fechaResolucion: data.fechaResolucion || "",
          creadoPor: data.creadoPor || agent?.name || "Sistema",
          asignadoA: data.asignadoA || "",
          notas: data.notas || "",
          respuestaAgente: data.respuestaAgente || "",
          archivos: data.archivos || [],
        };
        const rows = await DBAlq.insert("alq_reclamos", nuevo, tenantId);
        setReclamos(prev => [...prev, rows[0] ? { ...rows[0].data, _sbId: rows[0].id } : nuevo]);
        notify("Reclamo registrado");
      }
      setModalReclamo(null);
    } catch(e) { notify("Error: " + e.message, "error"); }
  };

  const resolverReclamo = async (reclamo, nota) => {
    try {
      const u = { ...reclamo, estado: "Resuelto", fechaResolucion: new Date().toISOString().slice(0,10), respuestaAgente: (nota||"").trim() || reclamo.respuestaAgente || "" };
      if (reclamo._sbId) await DBAlq.update("alq_reclamos", reclamo._sbId, u);
      setReclamos(prev => prev.map(r => r.id === reclamo.id ? u : r));
      notify("Reclamo marcado como resuelto");
    } catch(e) { notify("Error: " + e.message, "error"); }
  };

  // ALQ-MEJ-10: períodos con cuota "Pagado" que todavía no tienen liquidación
  // generada para un contrato puntual, más reciente primero. Usado por el
  // botón "Liquidar" de Contratos para no limitarse siempre al mes en curso.
  const periodosPendientesLiquidar = (contratoId) => {
    const periodosPagados = new Set(
      pagos.filter(p=>String(p.contratoId)===String(contratoId)&&p.estado==="Pagado").map(p=>p.periodo)
    );
    return [...periodosPagados]
      .filter(periodo=>!liquidaciones.some(l=>String(l.contratoId)===String(contratoId)&&l.periodo===periodo))
      .sort((a,b)=>b.localeCompare(a));
  };

  const generarLiquidacion = async (contratoId, periodo) => {
    const c=contratos.find(ct=>ct.id===contratoId);
    if (!c) return;

    // — Guard: ¿ya existe una liquidación para este contrato y período? —
    const liqExistente = liquidaciones.find(l=>
      String(l.contratoId)===String(contratoId) && l.periodo===periodo
    );
    if (liqExistente) {
      notify(`Ya existe una liquidación para este período (${liqExistente.docId}). Registrá un nuevo pago antes de volver a liquidar.`, "error");
      return;
    }

    const pagosMes=pagos.filter(p=>String(p.contratoId)===String(contratoId)&&p.periodo===periodo&&p.estado==="Pagado");
    if (!pagosMes.length){notify("No hay pagos registrados para este período","error");return;}

    const totalCobrado=pagosMes.reduce((a,p)=>a+(parseFloat(p.totalCobrado)||0),0);
    const montoContrato = parseFloat(c.montoActual||c.montoInicial||0);

    // — Verificar si el pago fue parcial y pedir confirmación —
    if (montoContrato > 0 && totalCobrado < montoContrato - 1) {
      const diferencia = montoContrato - totalCobrado;
      const confirmar = await askConfirm(
        `⚠ El total cobrado en este período (${fmtPesos(totalCobrado)}) es menor al alquiler vigente (${fmtPesos(montoContrato)}).\n\n` +
        `Diferencia sin cobrar: ${fmtPesos(diferencia)}\n\n` +
        `¿Confirmar la liquidación con monto parcial?`
      );
      if (!confirmar) return;
    } else if (montoContrato > 0) {
      // Pago completo — notificar visualmente (no bloquear)
      notify(`✅ Pago del período ${periodo} cobrado en su totalidad. Generando liquidación…`);
    }

    const hon=totalCobrado*(parseFloat(c.pctHonorarios)||9)/100;
    const docId=genId("LIQ",liquidaciones.length+1);

    // Incluir detalle de diferencia en la liquidación si existió
    const diferenciaPeriodo = pagosMes.reduce((a,p)=>a+(p.diferencia||0),0);

    try {
      const liq={
        id:Date.now(), docId, contratoId,
        propietarioId:c.propietarioId, inquilinoId:c.inquilinoId, propiedadId:c.propiedadId,
        periodo, totalCobrado, honorarios:hon, neto:totalCobrado-hon,
        estado:"Generada", fecha:new Date().toISOString().slice(0,10), generadoPor:agent?.name,
        montoContrato,
        diferencia: diferenciaPeriodo,
        diferenciaTipo: diferenciaPeriodo > 0 ? "favor" : diferenciaPeriodo < 0 ? "contra" : null,
        cantPagos: pagosMes.length,
      };
      const rows=await DBAlq.insert("alq_liquidaciones",liq,tenantId);
      setLiquidaciones(prev=>[...prev,rows[0]?{...rows[0].data,_sbId:rows[0].id}:liq]);
      notify("Liquidación generada — ID: "+docId);
    } catch(e){notify("Error: "+e.message,"error");}
  };

  // PASO 15 / PROMPT-COBROS-UNIFICADO (punto 4): genera liquidaciones en lote a
  // partir de las cuotas seleccionadas en la tabla agrupada de Cobros. Agrupa la
  // selección por (contrato, período) único y reusa generarLiquidacion tal cual
  // para cada par — respeta el guard de duplicados que ya tiene esa función
  // (ALQ-MEJ-03). Si un par seleccionado no tiene ninguna cuota "Pagado" en ese
  // período, se excluye con un aviso en vez de intentar liquidar en 0.
  const generarLiquidacionesEnLote = async () => {
    const pares = new Map();
    pagos.filter(p=>selectedCuotas.has(p.id)).forEach(p=>{
      const key = `${p.contratoId}|${p.periodo}`;
      if (!pares.has(key)) pares.set(key, { contratoId: p.contratoId, periodo: p.periodo, tieneCobrado: false });
      if (p.estado === "Pagado") pares.get(key).tieneCobrado = true;
    });
    const aGenerar = [...pares.values()].filter(x=>x.tieneCobrado);
    const aExcluir  = [...pares.values()].filter(x=>!x.tieneCobrado);
    if (!aGenerar.length) {
      notify("Ninguna de las cuotas seleccionadas está cobrada — no hay nada para liquidar.", "error");
      return;
    }
    if (aExcluir.length) {
      notify(`${aExcluir.length} contrato(s)/período(s) seleccionados sin cuotas cobradas fueron excluidos.`, "error");
    }
    for (const par of aGenerar) {
      await generarLiquidacion(par.contratoId, par.periodo);
    }
    setSelectedCuotas(new Set());
  };

  // ALQ-MEJ-10: handler del botón "Liquidar" de Contratos. Antes liquidaba
  // siempre periodoActual (mes en curso) a ciegas. Ahora revisa todos los
  // períodos cobrados y sin liquidar del contrato: si hay uno solo lo liquida
  // directo, si hay varios abre el modal para elegir, y si no hay ninguno
  // avisa en vez de intentar liquidar en 0.
  const iniciarLiquidacion = (c) => {
    const pendientes = periodosPendientesLiquidar(c.id);
    if (!pendientes.length) {
      notify("Este contrato no tiene pagos cobrados sin liquidar.", "error");
      return;
    }
    if (pendientes.length === 1) {
      generarLiquidacion(c.id, pendientes[0]);
      return;
    }
    setModalLiquidar({ contrato: c, periodos: pendientes });
  };

  const generarLiquidacionesDesdeModal = async (contratoId, periodos) => {
    for (const periodo of periodos) {
      await generarLiquidacion(contratoId, periodo);
    }
    setModalLiquidar(null);
  };

  const aplicarIndice = async (c, nuevoMonto) => {
    if (!window.confirm(`¿Aplicar actualización?\nNuevo alquiler: ${fmtPesos(nuevoMonto)}`)) return;
    try {
      const entrada = {
        fecha: new Date().toISOString().slice(0,10),
        indice: c.indice || "ICL",
        periodo: "—",
        pct: Math.round(((nuevoMonto / (parseFloat(c.montoActual||c.montoInicial)||1)) - 1) * 10000) / 100,
        montoAnterior: parseFloat(c.montoActual||c.montoInicial)||0,
        montoNuevo: nuevoMonto,
        aplicadoPor: agent?.name || "Sistema",
      };
      const historial = [...(c.historialAumentos||[]), entrada];
      const u={...c,montoActual:String(Math.round(nuevoMonto)),ultimaActualizacion:new Date().toISOString().slice(0,10),historialAumentos:historial};
      if (c._sbId) await DBAlq.update("alq_contratos",c._sbId,u);
      setContratos(prev=>prev.map(ct=>ct.id===c.id?u:ct));
      notify("Actualizado a "+fmtPesos(nuevoMonto));
    } catch(e){notify("Error: "+e.message,"error");}
  };

  // ── Estilos ──────────────────────────────────────────────
  const page  = {background:"var(--color-background-tertiary)",minHeight:"100vh"};
  const inner = {padding:"1.25rem 1.25rem 2rem"};
  const card  = {background:"var(--color-background-primary)",border:"0.5px solid var(--color-border-tertiary)",borderRadius:12,padding:"0.75rem 1rem"};
  const btn   = {background:C.primary,color:"white",border:"none",padding:"8px 16px",borderRadius:7,cursor:"pointer",fontSize:12,fontWeight:500};
  const btnG  = {fontSize:12,padding:"6px 12px",cursor:"pointer",borderRadius:6};
  const inp   = {width:"100%",boxSizing:"border-box",fontSize:13,padding:"7px 10px",border:"0.5px solid var(--color-border-secondary)",borderRadius:6,background:"var(--color-background-primary)",color:"var(--color-text-primary)"};
  const sel   = {...inp};
  const th    = {fontSize:10,fontWeight:600,letterSpacing:"0.8px",textTransform:"uppercase",color:"var(--color-text-tertiary)",padding:"9px 12px",textAlign:"left",borderBottom:"1px solid var(--color-border-tertiary)"};
  const td    = {padding:"10px 12px",fontSize:12,color:"var(--color-text-primary)",borderBottom:"0.5px solid var(--color-border-tertiary)"};
  const grid2 = {display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(220px,1fr))",gap:12};
  const grid3 = {display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(160px,1fr))",gap:12};
  const grid4 = {display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(140px,1fr))",gap:12};

  if (loading) return (
    <div style={{minHeight:"100vh",display:"flex",alignItems:"center",justifyContent:"center",flexDirection:"column",gap:14,background:C.primaryBg}}>
      <div style={{width:40,height:40,border:`3px solid ${C.primaryBorder}`,borderTopColor:C.primary,borderRadius:"50%",animation:"spin 0.9s linear infinite"}}/>
      <span style={{fontSize:13,color:C.primary}}>Cargando gestión de alquileres…</span>
    </div>
  );

  // ── Formularios (componentes externos montados condicionalmente) ──

  // ── Cálculos para pantallas ──────────────────────────────
  const contratosActivos=contratos.filter(c=>{const e=getEstadoEfectivo(c,pagos);return e==="Vigente"||e==="Vence 60d"||e==="Moroso";});
  // DIAG-20/ALQ-BUG-08: "pendiente" real de alerta = mora ya confirmada por el agente
  // (estado "Moroso") o cuota generada automáticamente cuyo vencimiento ya pasó
  // ("Pendiente" + esCuotaAtrasada). Una cuota "Pendiente" del mes en curso que
  // todavía no llegó a su día de vencimiento NO es una alerta.
  const pagosPendientes=pagos.filter(p=>{
    if (p.estado==="Moroso") return true;
    if (p.estado==="Pendiente" || p.estado==="Saldo pendiente") {
      const c=contratos.find(ct=>String(ct.id)===String(p.contratoId));
      return esCuotaAtrasada(p, c);
    }
    return false;
  });
  // FIX 28/07: new Date().toISOString() convierte a UTC — en Argentina
  // (UTC-3) eso puede adelantar el mes durante las últimas ~3 horas de cada
  // día (y del mes) del horario local, mostrando "este mes" mal en el
  // dashboard justo en el peor momento (cierre de mes). Se arma la clave
  // con getFullYear()/getMonth() en horario local, sin pasar por UTC.
  const _ahoraPeriodo=new Date();
  const periodoActual=`${_ahoraPeriodo.getFullYear()}-${String(_ahoraPeriodo.getMonth()+1).padStart(2,"0")}`;
  // ALQ-BUG-14: antes era un badge hardcodeado ("+2 este mes") sin relación con
  // los datos reales — se reemplaza por el conteo real de contratos creados
  // en el mes en curso, según fechaCreacion (seteada al crear el contrato,
  // ver saveContrato).
  const contratosNuevosMes=contratos.filter(c=>(c.fechaCreacion||"").slice(0,7)===periodoActual).length;
  const recaudacionMes=pagos.filter(p=>p.estado==="Pagado"&&p.periodo===periodoActual).reduce((a,p)=>a+(parseFloat(p.totalCobrado)||0),0);
  // Total esperado del mes: suma de cuotas del período actual de todos los contratos activos
  const esperadoMes=contratos
    .filter(c=>{const e=getEstadoEfectivo(c,pagos);return e==="Vigente"||e==="Vence 60d"||e==="Moroso";})
    .reduce((a,c)=>a+(parseFloat(c.montoActual||c.montoInicial)||0),0);
  const pctCobradoMes=esperadoMes>0?Math.min(100,Math.round((recaudacionMes/esperadoMes)*100)):0;
  // ALQ-MEJ (esta sesión): honorariosMes y el % promedio ya NO están hardcodeados
  // en 9% — cada contrato tiene su propio pctHonorarios (campo del formulario),
  // así que se suma lo que realmente corresponde a cada pago cobrado este mes.
  const pagosMesPagados=pagos.filter(p=>p.estado==="Pagado"&&p.periodo===periodoActual);
  const honorariosMes=pagosMesPagados.reduce((a,p)=>{
    const c=contratos.find(ct=>String(ct.id)===String(p.contratoId));
    const pct=parseFloat(c?.pctHonorarios)||9;
    return a+(parseFloat(p.totalCobrado)||0)*pct/100;
  },0);
  // Promedio real ponderado por lo cobrado (no un simple promedio de %, para
  // que sea consistente con el monto de honorarios de arriba).
  const pctHonorariosPromedioMes=recaudacionMes>0?(honorariosMes/recaudacionMes*100):null;
  const vencen60d=contratos.filter(c=>getEstadoEfectivo(c,pagos)==="Vence 60d").length;

  // DIAG-20/ALQ-BUG-08 (punto 5c): Alertas activas reordenadas por urgencia,
  // agrupadas por rango de días de atraso, en vez de listar en el orden en que
  // vienen los pagos.
  const diasAtrasoCuota = (p) => {
    if (!p?.fechaVencimientoCuota) return 0;
    const hoy = new Date(); hoy.setHours(0,0,0,0);
    const venc = new Date(p.fechaVencimientoCuota + "T00:00:00");
    return Math.round((hoy - venc) / 86400000);
  };
  const alertasCuotasOrdenadas = pagosPendientes
    .map(p => ({ p, c: contratos.find(ct=>String(ct.id)===String(p.contratoId)), dias: diasAtrasoCuota(p) }))
    .sort((a,b) => b.dias - a.dias);
  const alertasMas15    = alertasCuotasOrdenadas.filter(a => a.dias > 15);
  const alertas1a15     = alertasCuotasOrdenadas.filter(a => a.dias >= 1 && a.dias <= 15);
  const alertasMoraSinFecha = alertasCuotasOrdenadas.filter(a => a.dias <= 0);
  const alertasVencimientos = contratos
    .filter(c => getEstadoEfectivo(c,pagos) === "Vence 60d")
    .map(c => ({ c, dias: diasAlVencimiento(c) }))
    .sort((a,b) => a.dias - b.dias);

  return (
    <>
    <style>{`
      .alq-shell{display:flex;min-height:100vh;max-width:100vw;overflow-x:hidden}
      .alq-shell *{min-width:0}
      .alq-main{flex:1;min-width:0;max-width:100%}
      .alq-sidebar-desktop{display:block}
      .alq-sidebar-mobile{display:none}
      .alq-topbar-mobile{display:none}
      .alq-modal-overlay{
        position:fixed;inset:0;background:rgba(0,0,0,0.5);z-index:400;
        display:flex;align-items:center;justify-content:center;padding:16px;
        overflow-y:auto;box-sizing:border-box;
      }
      .alq-modal-box{
        background:var(--color-background-primary,#fff);border-radius:12px;
        padding:1.25rem;width:100%;max-width:480px;max-height:90vh;
        overflow-y:auto;box-sizing:border-box;
      }
      .alq-modal-box.wide{max-width:720px}
      .alq-modal-header{display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;gap:8px}
      .alq-modal-title{margin:0;font-size:15px;font-weight:600}
      .alq-modal-close{background:none;border:none;font-size:20px;cursor:pointer;line-height:1;padding:2px 6px;flex-shrink:0}
      @media (max-width:900px){
        .alq-sidebar-desktop{display:none}
        .alq-topbar-mobile{display:flex !important}
        .alq-sidebar-mobile{
          display:block;position:fixed;top:0;left:0;height:100%;width:240px;
          max-width:82vw;z-index:300;transform:translateX(-100%);
          transition:transform 0.2s ease;
        }
        .alq-sidebar-mobile.open{transform:translateX(0)}
        .alq-dash-split{grid-template-columns:1fr !important}
      }
      @media (max-width:768px){
        table{display:block;overflow-x:auto;-webkit-overflow-scrolling:touch;white-space:nowrap}
        .alq-modal-box{padding:1rem;border-radius:10px}
      }
      @media (max-width:640px){
        [style*="grid-template-columns"]{grid-template-columns:1fr !important}
        /* Excepción: la grilla semanal del calendario (RecordatoriosPanel,
           7 columnas fijas) no debe colapsar a 1 columna — se abre como modal
           dentro de este árbol y hereda la regla global de arriba. */
        .alq-cal-week-grid{grid-template-columns:repeat(7,1fr) !important}
      }
    `}</style>
    <div className="alq-shell">
      <AlqSidebar
        agent={agent} onNav={setScreen} screen={screen}
        onExit={onExit} logoUrl={logoUrl}
        mobileOpen={mobileMenuOpen}
        onClose={() => setMobileMenuOpen(false)}
        cobrosAtrasadosCount={pagosPendientes.length}
        reclamosPortalCount={reclamos.filter(r=>r.origen==="portal"&&r.estado==="Nuevo").length}
        informesCount={informesPendientes.length}
      />
      <div className="alq-main">
        <AlqTopBar onMenuOpen={() => setMobileMenuOpen(true)} screen={screen} logoUrl={logoUrl} onAgenda={() => setAgendaOpen(true)} />
        <AlqNotif notif={notif}/>
        {coldToast && <ColdStartToast onClose={() => setColdToast(false)} />}
        {offlineModal && <OfflineModal onClose={() => setOfflineModal(false)} />}
        {modalPropietario&&<FormPropietario modal={modalPropietario} onClose={()=>setModalPropietario(null)} onSave={savePropietario}/>}
        {modalInquilino&&<FormInquilino modal={modalInquilino} onClose={()=>setModalInquilino(null)} onSave={saveInquilino}/>}
        {modalPropiedad&&<FormPropiedad modal={modalPropiedad} onClose={()=>setModalPropiedad(null)} onSave={savePropiedad} propietarios={propietarios} propiedades={propiedades}/>}
        {modalContrato&&<FormContrato modal={modalContrato} onClose={()=>setModalContrato(null)} onSave={saveContrato} propietarios={propietarios} propiedades={propiedades} inquilinos={inquilinos}/>}
        {modalPago&&<FormPago modal={modalPago} onClose={()=>setModalPago(null)} onSave={registrarPago} contratos={contratos} pagos={pagos} calcMora={calcMora} getInquilinoNombre={getInquilinoNombre} getPropiedadDir={getPropiedadDir} onIrAActualizarValor={irAActualizarValorDesdeCobro} onVerComprobante={abrirComprobante}/>}
        {modalInforme?.tipo==="parcial"&&<ModalAprobarParcial informe={modalInforme.informe} cuota={modalInforme.cuota} inquilino={getInquilinoNombre(modalInforme.informe.inquilinoId)} direccion={getPropiedadDir(contratos.find(c=>String(c.id)===String(modalInforme.informe.contratoId))?.propiedadId)} onClose={()=>setModalInforme(null)} onConfirm={(m,f)=>aprobarInformeParcial(modalInforme.informe,m,f)} onVerComprobante={abrirComprobante}/>}
        {modalInforme?.tipo==="rechazar"&&<ModalRechazarInforme informe={modalInforme.informe} onClose={()=>setModalInforme(null)} onConfirm={(motivo)=>rechazarInforme(modalInforme.informe,motivo)}/>}
        {modalDocViewer&&<DocViewerAlq modal={modalDocViewer} onClose={()=>setModalDocViewer(null)} propietarios={propietarios} inquilinos={inquilinos} propiedades={propiedades} contacto={contacto}/>}
        {modalLiquidar&&<ModalLiquidarPeriodos modal={modalLiquidar} onClose={()=>setModalLiquidar(null)} onGenerar={generarLiquidacionesDesdeModal} getInquilinoNombre={getInquilinoNombre} getPropiedadDir={getPropiedadDir}/>}
        {waModal&&<WhatsAppComposeModal data={waModal} onClose={()=>setWaModal(null)}/>}
        {confirmDialog&&(
          <AlqModal title="Confirmar" onClose={()=>{confirmDialog.resolve(false);setConfirmDialog(null);}}>
            <p style={{fontSize:13,color:"var(--color-text-primary)",whiteSpace:"pre-wrap",margin:"4px 0 16px"}}>{confirmDialog.message}</p>
            <div style={{display:"flex",gap:10,justifyContent:"flex-end"}}>
              <button onClick={()=>{confirmDialog.resolve(false);setConfirmDialog(null);}} style={ALQ_BTNG}>Cancelar</button>
              <button onClick={()=>{confirmDialog.resolve(true);setConfirmDialog(null);}} style={ALQ_BTN}>Confirmar</button>
            </div>
          </AlqModal>
        )}
        {modalFirma&&<ModalFirmarContrato contrato={modalFirma} contacto={contacto} onClose={()=>setModalFirma(null)} onConfirmar={confirmarFirma} getInquilinoNombre={getInquilinoNombre} getPropiedadDir={getPropiedadDir}/>}
        {modalVerificacion&&<PanelVerificacionImportados
          contratos={contratos} propiedades={propiedades} inquilinos={inquilinos}
          getEstadoEfectivo={getEstadoEfectivo} getInquilinoNombre={getInquilinoNombre} getPropiedadDir={getPropiedadDir} getPropietarioNombre={getPropietarioNombre}
          fmtDate={fmtDate} dirCompleta={dirCompleta}
          onConfirmarLote={confirmarFirmaMasivo} onSincronizarPropiedades={sincronizarTodasLasPropiedades}
          onClose={()=>setModalVerificacion(false)}
        />}
        {modalRescision&&<ModalRescindirContrato
          contrato={modalRescision}
          cuotasFuturas={pagos.filter(p=>{
            if (String(p.contratoId)!==String(modalRescision.id)) return false;
            return p.estado==="Pendiente"||p.estado==="Moroso";
          })}
          onClose={()=>setModalRescision(null)}
          onConfirmar={confirmarRescision}
          getInquilinoNombre={getInquilinoNombre}
          getPropiedadDir={getPropiedadDir}
        />}
        {modalReclamo&&<FormReclamo modal={modalReclamo} onClose={()=>setModalReclamo(null)} onSave={saveReclamo} contratos={contratos} inquilinos={inquilinos} propiedades={propiedades} getInquilinoNombre={getInquilinoNombre} getPropiedadDir={getPropiedadDir} agent={agent}/>}
        <div style={inner}>

        {screen==="alq_dashboard"&&(()=>{
          // ALQ-MEJ-12 (parte 2): colapsar/expandir secciones del Panel general.
          const toggleDashSection = (key) => setColDash(prev=>{
            const next=new Set(prev); next.has(key)?next.delete(key):next.add(key); return next;
          });
          const colContratosRecientes = colDash.has("contratosRecientes");
          const colAlertas = colDash.has("alertas");
          return (
          <div>
            <div style={{marginBottom:"1.25rem"}}>
              <PageHeader
                titulo="Panel de alquileres"
                bajada={`${new Date().toLocaleDateString("es-AR",{month:"long",year:"numeric"})} · Bienvenido, ${agent?.name?.split(" ")[0]}`}
                acciones={<button onClick={()=>setModalContrato({})} style={btn}>+ Nuevo contrato</button>}
              />
            </div>
            <div style={{...grid4,marginBottom:"1.25rem"}}>
              <AlqKPI label="Contratos activos" value={contratosActivos.length} sub={`de ${contratos.length} totales`} badge={contratosNuevosMes>0?`+${contratosNuevosMes} este mes`:null} badgeColor="success" borderColor={C.primary}/>
              <AlqKPI label="Cobrado este mes" value={fmtPesos(recaudacionMes)} sub={`${fmtPesos(recaudacionMes)} de ${fmtPesos(esperadoMes)} esperado`} badge={pagosPendientes.length+" atrasados"} badgeColor="warn" borderColor="#c9a84c" progress={pctCobradoMes}/>
              <AlqKPI label="Honorarios" value={fmtPesos(honorariosMes)} sub={pctHonorariosPromedioMes!=null?`${pctHonorariosPromedioMes.toFixed(1)}% promedio cartera`:"Sin cobros este mes"} badge="Al día" badgeColor="success" borderColor="#1a7a4a"/>
              <AlqKPI label="Vencimientos 60d" value={vencen60d} sub="contratos por renovar" badge="Revisar" badgeColor="blue" borderColor="#1a4a8a"/>
            </div>
            {/* Reclamos nuevos del portal banner */}
            {(()=>{
              const nuevosPortal = reclamos.filter(r=>r.origen==="portal"&&r.estado==="Nuevo");
              if (nuevosPortal.length===0) return null;
              return (
                <div onClick={()=>{ setFiltReclamos({estado:"Nuevo",prioridad:"",asignado:"",propiedad:"",origen:"portal"}); setScreen("alq_reclamos"); }} style={{display:"flex",alignItems:"center",gap:12,background:"#FFF3D6",border:"1.5px solid #e6c87a",borderRadius:8,padding:"10px 16px",marginBottom:14,cursor:"pointer"}}>
                  <span style={{fontSize:18,flexShrink:0}}>🔔</span>
                  <div style={{flex:1}}>
                    <span style={{fontSize:13,fontWeight:700,color:"#8A5A00"}}>
                      {nuevosPortal.length===1?"1 reclamo nuevo desde el portal sin atender":`${nuevosPortal.length} reclamos nuevos desde el portal sin atender`}
                    </span>
                    <span style={{fontSize:11,color:"#8A5A00",marginLeft:8,opacity:0.8}}>— Clic para ver →</span>
                  </div>
                </div>
              );
            })()}
            {/* Pagos informados por inquilinos desde el portal */}
            {informesPendientes.length>0&&(
              <div onClick={()=>{ setCobrosSubTab("informados"); cargarInformes(); setScreen("alq_cobros"); }} style={{display:"flex",alignItems:"center",gap:12,background:"#FFF3D6",border:"1.5px solid #e6c87a",borderRadius:8,padding:"10px 16px",marginBottom:14,cursor:"pointer"}}>
                <span style={{fontSize:18,flexShrink:0}}>📥</span>
                <div style={{flex:1}}>
                  <span style={{fontSize:13,fontWeight:700,color:"#8A5A00"}}>
                    {informesPendientes.length===1?"1 pago informado por un inquilino para revisar":`${informesPendientes.length} pagos informados por inquilinos para revisar`}
                  </span>
                  <span style={{fontSize:11,color:"#8A5A00",marginLeft:8,opacity:0.8}}>— Clic para ver →</span>
                </div>
              </div>
            )}
            {/* Reclamos urgentes banner */}
            {reclamos.filter(r=>r.prioridad==="Urgente"&&r.estado!=="Resuelto"&&r.estado!=="Cerrado").length>0&&(
              <div onClick={()=>setScreen("alq_reclamos")} style={{display:"flex",alignItems:"center",gap:12,background:"#FCEAEA",border:`1.5px solid ${C.primaryBorder}`,borderRadius:8,padding:"10px 16px",marginBottom:14,cursor:"pointer",transition:"background 0.15s"}}>
                <div style={{width:10,height:10,borderRadius:"50%",background:C.primary,flexShrink:0,animation:"spin 2s linear infinite"}}/>
                <div style={{flex:1}}>
                  <span style={{fontSize:13,fontWeight:700,color:C.primary}}>
                    {reclamos.filter(r=>r.prioridad==="Urgente"&&r.estado!=="Resuelto"&&r.estado!=="Cerrado").length} reclamo(s) urgente(s) sin resolver
                  </span>
                  <span style={{fontSize:11,color:C.primary,marginLeft:8,opacity:0.7}}>— Clic para ver →</span>
                </div>
              </div>
            )}
            <div className="alq-dash-split" style={{display:"grid",gridTemplateColumns:"1fr 310px",gap:16}}>
              <div style={card}>
                <div onClick={()=>toggleDashSection("contratosRecientes")} style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:colContratosRecientes?0:12,cursor:"pointer"}}>
                  <span style={{fontSize:13,fontWeight:600,display:"flex",alignItems:"center",gap:6}}>
                    <span style={{fontSize:11,color:"#A8A29E"}}>{colContratosRecientes?"▼":"▲"}</span>
                    Contratos activos
                  </span>
                  <button onClick={(e)=>{e.stopPropagation();setScreen("alq_contratos");}} style={{fontSize:11,color:C.primary,background:"none",border:"none",cursor:"pointer"}}>Ver todos →</button>
                </div>
                {colContratosRecientes?null:contratos.length===0?(
                  <div style={{textAlign:"center",padding:"2rem",color:"var(--color-text-secondary)",fontSize:13}}>
                    No hay contratos cargados.<br/>
                    <button onClick={()=>setModalContrato({})} style={{...btn,marginTop:12,fontSize:12}}>Crear primer contrato</button>
                  </div>
                ):(
                  <div style={{overflowX:"auto"}}>
                  <table style={{width:"100%",borderCollapse:"collapse"}}>
                    <thead><tr><th style={th}>Inquilino / Propiedad</th><th style={th}>Alquiler</th><th style={th}>Venc.</th><th style={th}>Estado</th></tr></thead>
                    <tbody>
                      {contratos.slice(0,6).map(c=>(
                        <tr key={c.id} onClick={()=>setScreen("alq_contratos")} style={{cursor:"pointer"}}>
                          <td style={td}><div style={{fontWeight:500,fontSize:12}}>{getInquilinoNombre(c.inquilinoId)}</div><div style={{fontSize:11,color:"var(--color-text-tertiary)"}}>{getPropiedadDir(c.propiedadId)}</div></td>
                          <td style={td}><strong>{fmtPesos(parseFloat(c.montoActual||c.montoInicial))}</strong></td>
                          <td style={{...td,fontSize:11}}>{fmtDate(c.fechaFin)}</td>
                          <td style={td}><AlqPill status={getEstadoEfectivo(c,pagos)}/></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  </div>
                )}
              </div>
              <div style={{display:"flex",flexDirection:"column",gap:12}}>
                <div style={{...card,background:C.primary,border:"none"}}>
                  <div style={{fontSize:10,letterSpacing:"1.5px",textTransform:"uppercase",color:"rgba(255,255,255,0.5)",marginBottom:5}}>Índice ICL — {iclEstado?.ultimoMesCacheado?new Date(iclEstado.ultimoMesCacheado+"-15").toLocaleString("es-AR",{month:"long",year:"numeric"}):new Date().toLocaleString("es-AR",{month:"long",year:"numeric"})}</div>
                  <div style={{fontSize:26,fontWeight:300,color:"white",letterSpacing:"-1px"}}>{iclEstado?.ultimoPctMensual!=null?`+${Number(iclEstado.ultimoPctMensual).toFixed(2)}%`:"—"}</div>
                  <div style={{fontSize:11,color:"rgba(255,255,255,0.5)",marginTop:2}}>Banco Central Argentina{iclEstado&&!iclEstado.alDia?" · hay un mes nuevo sin cachear":""}</div>
                  <button onClick={()=>setScreen("alq_indices")} style={{marginTop:10,fontSize:11,padding:"4px 10px",background:"rgba(255,255,255,0.15)",color:"white",border:"0.5px solid rgba(255,255,255,0.2)",borderRadius:5,cursor:"pointer"}}>Ver índices →</button>
                  <div style={{marginTop:12,paddingTop:12,borderTop:"0.5px solid rgba(255,255,255,0.15)"}}>
                    <div style={{fontSize:10,letterSpacing:"1.5px",textTransform:"uppercase",color:"rgba(255,255,255,0.5)",marginBottom:5}}>Dólar oficial — BCRA</div>
                    {dolarOficial?.venta!=null?(<>
                      <div style={{fontSize:22,fontWeight:300,color:"white",letterSpacing:"-1px"}}>{fmtPesos(dolarOficial.venta)}</div>
                      <div style={{fontSize:11,color:"rgba(255,255,255,0.5)",marginTop:2}}>Compra {fmtPesos(dolarOficial.compra)} · Actualizado {dolarOficial.fechaActualizacion?new Date(dolarOficial.fechaActualizacion).toLocaleString("es-AR",{day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit",timeZone:"America/Argentina/Buenos_Aires"}):"—"}</div>
                    </>):(
                      <div style={{fontSize:12,color:"rgba(255,255,255,0.5)"}}>Sin datos por el momento</div>
                    )}
                  </div>
                </div>
                <div style={card}>
                  <div onClick={()=>toggleDashSection("alertas")} style={{display:"flex",alignItems:"center",gap:6,fontSize:12,fontWeight:600,marginBottom:colAlertas?0:10,cursor:"pointer"}}>
                    <span style={{fontSize:11,color:"#A8A29E"}}>{colAlertas?"▼":"▲"}</span>
                    Alertas activas
                  </div>
                  {colAlertas?null:alertasMas15.length===0&&alertas1a15.length===0&&alertasMoraSinFecha.length===0&&alertasVencimientos.length===0
                    ?<p style={{fontSize:12,color:"var(--color-text-secondary)"}}>Sin alertas activas.</p>
                    :<>
                      {alertasMas15.length>0&&<>
                        <div style={{fontSize:10,fontWeight:700,color:"#7A0C0C",textTransform:"uppercase",letterSpacing:"0.5px",margin:"4px 0 2px"}}>🔴 +15 días de atraso ({alertasMas15.length})</div>
                        {alertasMas15.map(({p,c,dias},i)=>(
                          <div key={"m15_"+i} style={{display:"flex",gap:8,alignItems:"flex-start",padding:"7px 0",borderBottom:"0.5px solid var(--color-border-tertiary)"}}>
                            <div style={{width:7,height:7,borderRadius:"50%",background:C.primary,flexShrink:0,marginTop:4}}/>
                            <div>
                              <div style={{fontSize:11,fontWeight:500}}>{getInquilinoNombre(c?.inquilinoId)} — {dias>0?`${dias} días de atraso`:p.estado}</div>
                              <div style={{fontSize:10,color:"var(--color-text-tertiary)"}}>Período {p.periodo}</div>
                            </div>
                          </div>
                        ))}
                      </>}
                      {alertas1a15.length>0&&<>
                        <div style={{fontSize:10,fontWeight:700,color:"#8A5A00",textTransform:"uppercase",letterSpacing:"0.5px",margin:"8px 0 2px"}}>🟠 1-15 días de atraso ({alertas1a15.length})</div>
                        {alertas1a15.map(({p,c,dias},i)=>(
                          <div key={"m1_15_"+i} style={{display:"flex",gap:8,alignItems:"flex-start",padding:"7px 0",borderBottom:"0.5px solid var(--color-border-tertiary)"}}>
                            <div style={{width:7,height:7,borderRadius:"50%",background:"#c9a84c",flexShrink:0,marginTop:4}}/>
                            <div>
                              <div style={{fontSize:11,fontWeight:500}}>{getInquilinoNombre(c?.inquilinoId)} — {dias} día{dias!==1?"s":""} de atraso</div>
                              <div style={{fontSize:10,color:"var(--color-text-tertiary)"}}>Período {p.periodo}</div>
                            </div>
                          </div>
                        ))}
                      </>}
                      {alertasMoraSinFecha.length>0&&<>
                        <div style={{fontSize:10,fontWeight:700,color:"#7A0C0C",textTransform:"uppercase",letterSpacing:"0.5px",margin:"8px 0 2px"}}>⚠ Mora confirmada ({alertasMoraSinFecha.length})</div>
                        {alertasMoraSinFecha.map(({p,c},i)=>(
                          <div key={"mora_"+i} style={{display:"flex",gap:8,alignItems:"flex-start",padding:"7px 0",borderBottom:"0.5px solid var(--color-border-tertiary)"}}>
                            <div style={{width:7,height:7,borderRadius:"50%",background:C.primary,flexShrink:0,marginTop:4}}/>
                            <div>
                              <div style={{fontSize:11,fontWeight:500}}>{getInquilinoNombre(c?.inquilinoId)} — {p.estado}</div>
                              <div style={{fontSize:10,color:"var(--color-text-tertiary)"}}>Período {p.periodo}</div>
                            </div>
                          </div>
                        ))}
                      </>}
                      {alertasVencimientos.length>0&&<>
                        <div style={{fontSize:10,fontWeight:700,color:"#1A4A8A",textTransform:"uppercase",letterSpacing:"0.5px",margin:"8px 0 2px"}}>🔵 Vencen en 60 días ({alertasVencimientos.length})</div>
                        {alertasVencimientos.map(({c,dias},i)=>(
                          <div key={"v60_"+i} style={{display:"flex",gap:8,alignItems:"flex-start",padding:"7px 0",borderBottom:"0.5px solid var(--color-border-tertiary)"}}>
                            <div style={{width:7,height:7,borderRadius:"50%",background:"#1a4a8a",flexShrink:0,marginTop:4}}/>
                            <div>
                              <div style={{fontSize:11,fontWeight:500}}>{getInquilinoNombre(c?.inquilinoId)} — vence en {dias} día{dias!==1?"s":""}</div>
                              <div style={{fontSize:10,color:"var(--color-text-tertiary)"}}>{getPropiedadDir(c?.propiedadId)}</div>
                            </div>
                          </div>
                        ))}
                      </>}
                    </>
                  }
                </div>
              </div>
            </div>
          </div>
          );
        })()}

        {screen==="alq_contratos"&&(()=>{
          // ── PASO 15 / PROMPT-CONTRATOS-UNIFICADO (20/07/2026): reemplaza las
          // pantallas separadas "Contratos", "Propietarios" e "Inquilinos" por una
          // única sección con tabla agrupada Propietario → Contrato + selección
          // jerárquica. La sub-pestaña "Propiedades" contiene, sin cambios de
          // lógica, lo que antes era la pantalla alq_propietarios (vista por
          // propietario / por edificio). Los inquilinos sin contrato quedan en una
          // sección colapsable al pie para no perder esa funcionalidad.
          const contratosFiltrados = contratos.filter(c=>
            (!filtContr.estado||getEstadoEfectivo(c,pagos)===filtContr.estado)&&
            (!filtContr.propietario||String(c.propietarioId)===filtContr.propietario)&&
            (!filtContr.inquilino||String(c.inquilinoId)===filtContr.inquilino)
          );
          const hayFiltroActivo = !!(filtContr.estado||filtContr.propietario||filtContr.inquilino);
          const gruposPropietario = propietarios
            .map(p=>({...p, cts: contratosFiltrados.filter(c=>String(c.propietarioId)===String(p.id))}))
            .filter(p=>p.cts.length>0 || !hayFiltroActivo)
            .sort((a,b)=>(a.nombre||"").localeCompare(b.nombre||""));
          const inquilinosSinContrato = inquilinos.filter(i=>!contratos.some(c=>String(c.inquilinoId)===String(i.id)));

          // ALQ-MEJ-12: colapsar/expandir grupos de propietario en Contratos.
          const toggleGrupoContr = (id) => setColContr(prev=>{
            const next=new Set(prev); next.has(id)?next.delete(id):next.add(id); return next;
          });
          const todosColapsadosContr = gruposPropietario.length>0 && gruposPropietario.every(p=>colContr.has(p.id));
          const toggleTodosContr = () => setColContr(todosColapsadosContr ? new Set() : new Set(gruposPropietario.map(p=>p.id)));
          // ALQ-MEJ-13: seleccionar/deseleccionar todos los contratos visibles
          // (respeta los filtros activos de estado/propietario/inquilino), para
          // no tener que tildar grupo por grupo antes de exportar.
          const idsVisibles = contratosFiltrados.map(c=>c.id);
          const todosVisiblesSel = idsVisibles.length>0 && idsVisibles.every(id=>selectedContracts.has(id));
          const toggleTodosVisibles = () => setSelectedContracts(todosVisiblesSel ? new Set() : new Set(idsVisibles));

          const toggleOwnerSel = (ownerContractIds) => {
            setSelectedContracts(prev=>{
              const next=new Set(prev);
              const allSel = ownerContractIds.length>0 && ownerContractIds.every(id=>next.has(id));
              ownerContractIds.forEach(id=> allSel? next.delete(id) : next.add(id));
              return next;
            });
          };
          const toggleContractSel = (id) => {
            setSelectedContracts(prev=>{
              const next=new Set(prev);
              next.has(id)?next.delete(id):next.add(id);
              return next;
            });
          };
          const enviarRecordatorios = () => {
            contratos.filter(c=>selectedContracts.has(c.id)).forEach(c=>{
              const inq=inquilinos.find(i=>String(i.id)===String(c.inquilinoId));
              const prop=propiedades.find(pr=>String(pr.id)===String(c.propiedadId));
              const texto=`🔔 *Recordatorio de vencimiento*\n🏠 ${dirCompleta(prop)}\n💰 Alquiler: ${fmtPesos(parseFloat(c.montoActual||c.montoInicial))}\n📅 Vence el día ${c.diaVencimiento||"10"} de cada mes\n─────\n${contacto?.inmobiliaria||""}`;
              shareViaWhatsApp(texto, inq?.telefonoWA||inq?.telefono);
            });
            setSelectedContracts(new Set());
          };

          return (
          <div>
            <div style={{marginBottom:"1rem"}}>
              <PageHeader
                titulo="Contratos"
                acciones={
                  <div style={{display:"flex",gap:5,flexWrap:"wrap"}}>
                    <button onClick={()=>setContratosSubTab("contratos")} style={{...(contratosSubTab==="contratos"?btn:btnG),fontSize:12,padding:"4px 10px"}}>📋 Contratos</button>
                    <button onClick={()=>setContratosSubTab("propiedades")} style={{...(contratosSubTab==="propiedades"?btn:btnG),fontSize:12,padding:"4px 10px"}}>🏢 Propiedades</button>
                    <button onClick={()=>setModalPropietario({})} style={{...btnG,color:C.primary,border:`0.5px solid ${C.primaryBorder}`,fontSize:12,padding:"4px 10px"}}>+ Propietario</button>
                    <button onClick={()=>setModalInquilino({})} style={{...btnG,color:C.primary,border:`0.5px solid ${C.primaryBorder}`,fontSize:12,padding:"4px 10px"}}>+ Inquilino</button>
                    <button onClick={()=>setModalContrato({})} style={btn}>+ Nuevo contrato</button>
                  </div>
                }
              />
            </div>

            {contratosSubTab==="contratos"&&(<>
              <div style={{...card,display:"flex",gap:8,flexWrap:"wrap",marginBottom:10,padding:"8px 12px"}}>
                <select value={filtContr.estado} onChange={e=>setFiltContr(p=>({...p,estado:e.target.value}))} style={{...sel,width:140}}>
                  <option value="">Todos los estados</option>
                  {["Borrador","Vigente","Vence 60d","Vencido","Rescindido"].map(o=><option key={o}>{o}</option>)}
                </select>
                <select value={filtContr.propietario} onChange={e=>setFiltContr(p=>({...p,propietario:e.target.value}))} style={{...sel,width:160}}>
                  <option value="">Todos los propietarios</option>
                  {propietarios.map(p=><option key={p.id} value={p.id}>{p.nombre}</option>)}
                </select>
                <select value={filtContr.inquilino} onChange={e=>setFiltContr(p=>({...p,inquilino:e.target.value}))} style={{...sel,width:160}}>
                  <option value="">Todos los inquilinos</option>
                  {inquilinos.map(i=><option key={i.id} value={i.id}>{i.nombre}</option>)}
                </select>
                {hayFiltroActivo&&<button onClick={()=>setFiltContr({estado:"",propietario:"",inquilino:""})} style={{...btnG,color:C.primary}}>✕ Limpiar</button>}
              </div>

              {selectedContracts.size>0&&(
                <div style={{...card,display:"flex",alignItems:"center",gap:8,marginBottom:10,padding:"7px 12px",background:C.primaryBg,border:`0.5px solid ${C.primaryBorder}`,flexWrap:"wrap"}}>
                  <span style={{fontSize:12,fontWeight:600,color:C.primary}}>{selectedContracts.size} contrato{selectedContracts.size!==1?"s":""} seleccionado{selectedContracts.size!==1?"s":""}</span>
                  <button onClick={enviarRecordatorios} style={{...btn,fontSize:11,padding:"4px 8px"}}>💬 Enviar recordatorio de vencimiento</button>
                  <button onClick={()=>generarContratosLotePDF(contratos.filter(c=>selectedContracts.has(c.id)))} style={{...btnG,fontSize:11,padding:"4px 8px",color:C.primary,border:`0.5px solid ${C.primaryBorder}`,background:C.primaryBg}}>📄 Generar PDF ({selectedContracts.size})</button>
                  <button onClick={()=>exportarContratosExcel(contratos.filter(c=>selectedContracts.has(c.id)))} style={{...btnG,fontSize:11,padding:"4px 8px",color:"#1a7a4a",border:"0.5px solid #a3d9c0",background:"#e8f7f0"}}>📊 Exportar Excel ({selectedContracts.size})</button>
                  <button onClick={()=>setSelectedContracts(new Set())} style={{...btnG,fontSize:11,padding:"4px 8px"}}>Deseleccionar todo</button>
                </div>
              )}

              {gruposPropietario.length===0?(
                <div style={{...card,textAlign:"center",padding:"3rem"}}>
                  <p style={{color:"var(--color-text-secondary)",fontSize:12}}>No hay contratos cargados.</p>
                  <button onClick={()=>setModalContrato({})} style={{...btn,marginTop:10}}>Crear primer contrato</button>
                </div>
              ):(
                <div style={{display:"flex",flexDirection:"column",gap:8}}>
                  {(idsVisibles.length>0||gruposPropietario.length>1)&&(
                    <div style={{display:"flex",justifyContent:"flex-end",gap:5,flexWrap:"wrap"}}>
                      {idsVisibles.length>0&&<button onClick={toggleTodosVisibles} style={{...btnG,fontSize:11,padding:"4px 8px"}}>{todosVisiblesSel?"☐ Deseleccionar todos":"☑ Seleccionar todos"} ({idsVisibles.length})</button>}
                      {gruposPropietario.length>1&&<button onClick={toggleTodosContr} style={{...btnG,fontSize:11,padding:"4px 8px"}}>{todosColapsadosContr?"▼ Expandir todo":"▲ Colapsar todo"}</button>}
                    </div>
                  )}
                  {gruposPropietario.map(p=>{
                    const ownerContractIds = p.cts.map(c=>c.id);
                    const allSel = ownerContractIds.length>0 && ownerContractIds.every(id=>selectedContracts.has(id));
                    const someSel = !allSel && ownerContractIds.some(id=>selectedContracts.has(id));
                    const colapsado = colContr.has(p.id);
                    return (
                      <div key={p.id} style={card}>
                        <div onClick={()=>toggleGrupoContr(p.id)} style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"8px 12px",borderBottom:(!colapsado&&p.cts.length>0)?"1px solid #EDE4D3":"none",flexWrap:"wrap",gap:6,cursor:"pointer"}}>
                          <div style={{display:"flex",alignItems:"center",gap:8}}>
                            <input type="checkbox" disabled={ownerContractIds.length===0} checked={allSel}
                              ref={el=>{ if(el) el.indeterminate=someSel; }}
                              onChange={e=>{e.stopPropagation();toggleOwnerSel(ownerContractIds);}}
                              onClick={e=>e.stopPropagation()}
                              title="Seleccionar todos los contratos de este propietario"
                              style={{width:16,height:16,cursor:ownerContractIds.length?"pointer":"default"}}/>
                            <div style={{width:30,height:30,borderRadius:"50%",background:"#c9a84c",display:"flex",alignItems:"center",justifyContent:"center",color:"white",fontWeight:600,fontSize:12,flexShrink:0}}>
                              {p.nombre?.split(" ").map(w=>w[0]).slice(0,2).join("")||"?"}
                            </div>
                            <div>
                              <div style={{fontWeight:700,fontSize:12}}>{p.nombre}</div>
                              <div style={{fontSize:10,color:"#78716C"}}>{ownerContractIds.length} contrato{ownerContractIds.length!==1?"s":""} · DNI {p.dni||"—"} · CBU: {p.cbu||"—"}</div>
                            </div>
                          </div>
                          <div style={{display:"flex",gap:5,alignItems:"center"}} onClick={e=>e.stopPropagation()}>
                            <button onClick={()=>setModalPropietario({editing:p})} style={{fontSize:11,padding:"3px 8px",cursor:"pointer",borderRadius:5}}>Editar</button>
                            <WABtn disabled={!p.telefono} onClick={()=>abrirWA(p.nombre,p.telefono)}/>
                            {isAdmin&&<button onClick={()=>deletePropietario(p)} style={{fontSize:11,padding:"3px 8px",cursor:"pointer",borderRadius:5,background:"#FCEAEA",color:C.primary,border:`0.5px solid ${C.primaryBorder}`}} title="Eliminar propietario">✕ Eliminar</button>}
                            <span style={{fontSize:12,color:"#A8A29E",marginLeft:2}}>{colapsado?"▼":"▲"}</span>
                          </div>
                        </div>
                        {colapsado?null:p.cts.length===0?(
                          <div style={{padding:"8px 12px",fontSize:12,color:"#78716C",fontStyle:"italic"}}>Sin contratos.</div>
                        ):(
                          <div style={{overflowX:"auto"}}>
                          <table style={{width:"100%",borderCollapse:"collapse"}}>
                            <thead><tr>
                              <th style={{...th,width:26}}></th>
                              <th style={th}>Inquilino</th><th style={th}>Propiedad</th>
                              <th style={th}>Monto actual</th><th style={th}>Período</th><th style={th}>Estado</th>
                              <th style={th} title="Estado de la cuota del mes en curso, sin entrar a Cobros">Cuota mes</th>
                              <th style={{...th,textAlign:"center"}} title="Documentos adjuntos">Docs</th>
                              <th style={th}>Historial</th>
                              <th style={th}>Acciones</th>
                            </tr></thead>
                            <tbody>
                              {p.cts.map(c=>{
                                const histAum=c.historialAumentos||[];
                                const histOpen=expandedHistAum===c.id;
                                return(<>
                                <tr key={c.id}>
                                  <td style={{...td,textAlign:"center"}}>
                                    <input type="checkbox" checked={selectedContracts.has(c.id)} onChange={()=>toggleContractSel(c.id)} style={{width:15,height:15,cursor:"pointer"}}/>
                                  </td>
                                  <td style={td}><div style={{fontWeight:500}}>{getInquilinoNombre(c.inquilinoId)}</div><div style={{fontSize:10,color:"var(--color-text-tertiary)",fontFamily:"monospace"}}>{c.docId}</div></td>
                                  <td style={{...td,fontSize:11}}>{getPropiedadDir(c.propiedadId)}</td>
                                  <td style={td}><strong style={{color:C.primary}}>{fmtPesos(parseFloat(c.montoActual||c.montoInicial))}</strong></td>
                                  <td style={{...td,fontSize:11}}>{fmtDate(c.fechaInicio)}<br/>{fmtDate(c.fechaFin)}</td>
                                  <td style={td}>{(() => {
                                    const est = getEstadoEfectivo(c, pagos);
                                    const dias = diasAlVencimiento(c);
                                    const morosos = pagos.filter(p=>String(p.contratoId)===String(c.id)&&p.estado==="Moroso").length;
                                    return (
                                      <div>
                                        <AlqPill status={est}/>
                                        {est==="Vencido"&&dias!=null&&<div style={{fontSize:10,color:"#7A0C0C",marginTop:2,fontWeight:500}}>Venció hace {Math.abs(dias)} día{Math.abs(dias)!==1?"s":""}</div>}
                                        {est==="Vence 60d"&&dias!=null&&<div style={{fontSize:10,color:"#1A4A8A",marginTop:2,fontWeight:500}}>Vence en {dias} día{dias!==1?"s":""}</div>}
                                        {morosos>0&&<div style={{fontSize:10,color:"#8A5A00",marginTop:2,fontWeight:500}}>{morosos} pago{morosos!==1?"s":""} pendiente{morosos!==1?"s":""}</div>}
                                      </div>
                                    );
                                  })()}</td>
                                  <td style={td}>{(() => {
                                    const pagoDelMes = pagos.find(p=>String(p.contratoId)===String(c.id)&&p.periodo===periodoActual);
                                    const estCuota = getEstadoCuotaVisual(pagoDelMes, c);
                                    if (!estCuota) return <span style={{fontSize:11,color:"var(--color-text-tertiary)"}}>—</span>;
                                    return <AlqPill status={estCuota}/>;
                                  })()}</td>
                                  <td style={{...td,textAlign:"center"}}>
                                    <div style={{display:"flex",gap:4,justifyContent:"center"}}>
                                      <span
                                        title={c.urlContratoFirmado?"Contrato firmado subido":"Sin contrato firmado"}
                                        style={{fontSize:15,opacity:c.urlContratoFirmado?1:0.2,cursor:c.urlContratoFirmado?"pointer":"default"}}
                                        onClick={()=>c.urlContratoFirmado&&window.open(c.urlContratoFirmado,"_blank")}
                                      >📄</span>
                                      <span
                                        title={(c.adjuntos||[]).length>0?`${(c.adjuntos||[]).length} adjunto(s)`:"Sin adjuntos"}
                                        style={{fontSize:15,opacity:(c.adjuntos||[]).length>0?1:0.2}}
                                      >📎</span>
                                    </div>
                                  </td>
                                  <td style={{...td,textAlign:"center"}}>
                                    <button
                                      onClick={()=>setExpandedHistAum(histOpen?null:c.id)}
                                      title="Ver historial de aumentos"
                                      style={{fontSize:11,padding:"3px 8px",cursor:"pointer",borderRadius:5,background:histOpen?C.primaryBg:"var(--color-background-secondary)",color:histOpen?C.primary:"var(--color-text-secondary)",border:`0.5px solid ${histOpen?C.primaryBorder:"#EDE4D3"}`,fontFamily:"sans-serif",whiteSpace:"nowrap"}}
                                    >
                                      📈 {histAum.length}{histOpen?" ▲":" ▼"}
                                    </button>
                                  </td>
                                  <td style={{...td,textAlign:"center"}}>
                                    {(() => {
                                      const inq=inquilinos.find(i=>String(i.id)===String(c.inquilinoId));
                                      const prop=propiedades.find(p=>String(p.id)===String(c.propiedadId));
                                      const own=propietarios.find(p=>String(p.id)===String(c.propietarioId));
                                      const texto = `📋 Contrato ${c.docId}\n🏠 ${dirCompleta(prop)}\n💰 Alquiler: ${fmtPesos(parseFloat(c.montoActual||c.montoInicial))}\n📅 ${fmtDate(c.fechaInicio)} → ${fmtDate(c.fechaFin)}\nEstado: ${c.estado}\n─────\n${contacto?.inmobiliaria||""}`;
                                      const proxAct=(()=>{const ini=new Date((c.fechaInicio||"2020-01")+"T00:00:00");const mp=parseInt(c.periodoActualizacion)||3;const ult=c.ultimaActualizacion?new Date(c.ultimaActualizacion+"T00:00:00"):ini;const p=new Date(ult);p.setMonth(p.getMonth()+mp);return p.toLocaleDateString("es-AR",{day:"2-digit",month:"long",year:"numeric"});})();
                                      const resumen=`📋 *Resumen de su contrato*\n🏠 ${dirCompleta(prop)}\n\n💰 *Alquiler actual:* ${fmtPesos(parseFloat(c.montoActual||c.montoInicial))}\n📅 *Vencimiento contrato:* ${fmtDate(c.fechaFin)}\n📈 *Índice de actualización:* ${c.indice||"ICL"}\n🗓 *Próxima actualización:* ${proxAct}\n\n_${contacto?.inmobiliaria||"Inmobiliaria Álvarez"} — ${contacto?.telefono||""}_`;
                                      return (
                                        <AccionesMenu items={[
                                          {label:`📄 ${plantillas.contrato?"Word":"PDF"}`, onClick:()=>generarDocContrato(c,inq,prop,own)},
                                          c.estado==="Borrador" && {label:"✒ Firmar", onClick:()=>firmarContrato(c), style:{background:"#e6f5ee",color:"#1a7a4a"}},
                                          {label:"✎ Editar", onClick:()=>setModalContrato({editing:c})},
                                          {label:"👤 Editar inquilino", onClick:()=>setModalInquilino({editing:inq})},
                                          {label:"+ Pago", onClick:()=>setModalPago({contrato:c}), style:{color:"#1a4a8a"}},
                                          {label:"💵 Liquidar", onClick:()=>iniciarLiquidacion(c), style:{color:"#8a5a00"}},
                                          c.estado!=="Rescindido" && c.estado!=="Borrador" && {label:"🛑 Rescindir", onClick:()=>rescindirContrato(c), style:{background:"#fceaea",color:"#7a0c0c"}},
                                          {label:"💬 WhatsApp", onClick:()=>abrirWA(inq?.nombre, inq?.telefono, texto), style:{background:"#e8f8ee",color:"#1a7a4a"}},
                                          {label:"✉ Mail", onClick:()=>shareViaMail(`Contrato ${c.docId}`,texto,inq?.email), style:{background:"#e8f0fa",color:"#1a4a8a"}},
                                          {label:"📊 Resumen por WA", onClick:()=>abrirWA(inq?.nombre, inq?.telefonoWA||inq?.telefono, resumen), style:{background:"#f5edd5",color:"#8a5a00"}},
                                        ]}/>
                                      );
                                    })()}
                                  </td>
                                </tr>
                                {histOpen&&(
                                  <tr key={`hist_${c.id}`}>
                                    <td colSpan={11} style={{padding:0,borderBottom:"2px solid "+C.primaryBorder}}>
                                      <div style={{background:C.primaryBg,padding:"12px 16px 14px",animation:"fadeIn 0.15s ease"}}>
                                        <div style={{fontSize:11,fontWeight:700,textTransform:"uppercase",letterSpacing:"0.5px",color:C.primary,marginBottom:6}}>
                                          📈 Historial de aumentos — {getInquilinoNombre(c.inquilinoId)} / {getPropiedadDir(c.propiedadId)}
                                        </div>
                                        {histAum.length===0?(
                                          <p style={{fontSize:12,color:"var(--color-text-tertiary)",fontStyle:"italic",margin:0}}>Sin actualizaciones registradas aún.</p>
                                        ):(
                                          <div style={{overflowX:"auto"}}>
                                            <table style={{width:"100%",borderCollapse:"collapse",fontSize:12}}>
                                              <thead>
                                                <tr style={{background:"rgba(122,12,12,0.08)"}}>
                                                  <th style={{...th,fontSize:10,padding:"5px 8px"}}>Fecha</th>
                                                  <th style={{...th,fontSize:10,padding:"5px 8px"}}>Índice</th>
                                                  <th style={{...th,fontSize:10,padding:"5px 8px"}}>Período</th>
                                                  <th style={{...th,fontSize:10,padding:"5px 8px",textAlign:"right"}}>%</th>
                                                  <th style={{...th,fontSize:10,padding:"5px 8px",textAlign:"right"}}>Monto anterior</th>
                                                  <th style={{...th,fontSize:10,padding:"5px 8px",textAlign:"right"}}>Monto nuevo</th>
                                                  <th style={{...th,fontSize:10,padding:"5px 8px"}}>Aplicado por</th>
                                                </tr>
                                              </thead>
                                              <tbody>
                                                {[...histAum].reverse().map((h,i)=>(
                                                  <tr key={i} style={{background:i%2===0?"white":"rgba(0,0,0,0.015)"}}>
                                                    <td style={{...td,padding:"5px 8px",fontSize:11}}>{h.fecha||"—"}</td>
                                                    <td style={{...td,padding:"5px 8px"}}><span style={{fontSize:11,padding:"2px 7px",borderRadius:4,background:C.primaryBg,color:C.primary,border:`0.5px solid ${C.primaryBorder}`,fontWeight:600}}>{h.indice||"—"}</span></td>
                                                    <td style={{...td,padding:"5px 8px",fontSize:11,color:"var(--color-text-secondary)"}}>{h.periodo||"—"}</td>
                                                    <td style={{...td,padding:"5px 8px",textAlign:"right",fontWeight:700,color:"#1a7a4a"}}>+{(h.pct||0).toFixed(2)}%</td>
                                                    <td style={{...td,padding:"5px 8px",textAlign:"right",fontSize:11}}>{fmtPesos(h.montoAnterior||0)}</td>
                                                    <td style={{...td,padding:"5px 8px",textAlign:"right",fontWeight:600,color:C.primary}}>{fmtPesos(h.montoNuevo||0)}</td>
                                                    <td style={{...td,padding:"5px 8px",fontSize:11,color:"var(--color-text-secondary)"}}>{h.aplicadoPor||"—"}</td>
                                                  </tr>
                                                ))}
                                              </tbody>
                                            </table>
                                          </div>
                                        )}
                                      </div>
                                    </td>
                                  </tr>
                                )}
                                </>);
                              })}
                            </tbody>
                          </table>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              <div style={{marginTop:16}}>
                <div onClick={()=>setExpandedKey(expandedKey==="sin_contrato"?null:"sin_contrato")} style={{cursor:"pointer",display:"flex",alignItems:"center",gap:6,marginBottom:6}}>
                  <span style={{fontSize:12,fontWeight:700,color:"var(--color-text-tertiary)",textTransform:"uppercase",letterSpacing:"0.5px"}}>Inquilinos sin contrato ({inquilinosSinContrato.length})</span>
                  <span style={{fontSize:11}}>{expandedKey==="sin_contrato"?"▲":"▼"}</span>
                </div>
                {expandedKey==="sin_contrato"&&(
                  inquilinosSinContrato.length===0?(
                    <p style={{fontSize:12,color:"var(--color-text-tertiary)",fontStyle:"italic"}}>No hay inquilinos sin contrato.</p>
                  ):(
                    <div style={{display:"flex",flexDirection:"column",gap:6}}>
                      {inquilinosSinContrato.map(i=>(
                        <div key={i.id} style={{...card,padding:"8px 12px",display:"flex",justifyContent:"space-between",alignItems:"center",flexWrap:"wrap",gap:6}}>
                          <div>
                            <div style={{fontWeight:600,fontSize:12}}>{i.nombre}</div>
                            <div style={{fontSize:11,color:"var(--color-text-tertiary)"}}>DNI {i.dni||"—"} · {i.telefono||"—"} · {i.email||"—"}</div>
                            {i.garanteNombre&&<div style={{fontSize:11,color:"var(--color-text-tertiary)"}}>Garante: {i.garanteNombre} ({i.garanteRelacion||"—"})</div>}
                          </div>
                          <div style={{display:"flex",gap:6,alignItems:"center"}}>
                            <button onClick={()=>setModalInquilino({editing:i})} style={{fontSize:11,padding:"3px 8px",cursor:"pointer",borderRadius:5}}>Editar</button>
                            <WABtn disabled={!i.telefono} onClick={()=>abrirWA(i.nombre,i.telefono)}/>
                            {isAdmin&&<button onClick={()=>deleteInquilino(i)} style={{fontSize:11,padding:"3px 8px",cursor:"pointer",borderRadius:5,background:"#FCEAEA",color:C.primary,border:`0.5px solid ${C.primaryBorder}`}} title="Eliminar inquilino">✕ Eliminar</button>}
                          </div>
                        </div>
                      ))}
                    </div>
                  )
                )}
              </div>
            </>)}

            {contratosSubTab==="propiedades"&&(()=>{
          // ── Jerarquía de edificios: usa esEdificio + edificioId ──────────
          // Un "edificio" es una propiedad con esEdificio=true.
          // Sus "unidades" son propiedades con edificioId === edificio.id.
          // Fallback: propiedades sin edificioId cuya dirección normalizada coincide
          //   con la del edificio → compatibilidad con datos cargados antes del Módulo 3.
          const normalizeDir=d=>(d||"").replace(/\s*(piso|pso|p\.?)\s*\d+.*/i,"").replace(/\s*(depto|dpto|dp\.?|apt\.?)\s*\w+/i,"").trim().toLowerCase();

          // Edificios explícitos (esEdificio=true)
          const edificiosExplicitos = propiedades.filter(p=>p.esEdificio);

          // Agrupar unidades por edificioId explícito
          const unidadesPorEdificio = propiedades
            .filter(p=>!p.esEdificio && p.edificioId)
            .reduce((map,u)=>{
              const k=String(u.edificioId);
              if(!map[k])map[k]=[];
              map[k].push(u);
              return map;
            },{});

          // Propiedades huérfanas (sin edificioId, no esEdificio) → agrupación por dirección (legacy)
          const huerfanas = propiedades.filter(p=>!p.esEdificio && !p.edificioId);
          const byDirLegacy = Object.values(huerfanas.reduce((map,pr)=>{
            const key=normalizeDir(pr.direccion)+(pr.barrio?" — "+pr.barrio:"");
            if(!map[key])map[key]={dir:pr.direccion.replace(/\s*(piso|pso|p\.?)\s*\d+.*/i,"").trim(),barrio:pr.barrio,key,units:[],esExplicito:false,edificioData:null};
            map[key].units.push(pr);
            return map;
          },{})).sort((a,b)=>a.dir.localeCompare(b.dir));

          // Lista unificada de grupos para la vista "Por edificio"
          const gruposEdificio = [
            // Edificios explícitos
            ...edificiosExplicitos.map(ed=>({
              key:"expl_"+ed.id,
              dir:ed.direccion,
              barrio:ed.barrio,
              esExplicito:true,
              edificioData:ed,
              units:unidadesPorEdificio[String(ed.id)]||[],
            })),
            // Legacy: grupos de huérfanas con la misma dirección
            ...byDirLegacy,
          ].sort((a,b)=>a.dir.localeCompare(b.dir));

          const byPropietario=propietarios.map(p=>({
            ...p,
            props:propiedades.filter(pr=>String(pr.propietarioId)===String(p.id)),
            cts:contratos.filter(c=>String(c.propietarioId)===String(p.id))
          }));

          // getEstadoProp ahora incluye "En refacción" desde estadoHabitabilidad
          const getEstadoProp=(pr)=>{
            if(pr.estadoHabitabilidad && pr.estadoHabitabilidad!=="Habitable")
              return {estado:pr.estadoHabitabilidad};
            const ct=contratos.find(c=>{const e=getEstadoEfectivo(c,pagos);return String(c.propiedadId)===String(pr.id)&&(e==="Vigente"||e==="Vence 60d"||e==="Moroso");});
            if(ct){const inq=inquilinos.find(i=>String(i.id)===String(ct.inquilinoId));const pagosPend=pagos.filter(p=>String(p.contratoId)===String(ct.id)&&(p.estado==="Moroso"||esCuotaAtrasada(p,ct)));return {estado:pagosPend.length?"Morosa":"Alquilada",inquilino:inq?.nombre,contrato:ct,moroso:pagosPend.length>0};}
            return {estado:"Libre"};
          };
          const pilsEstado=(estado)=>{
            const map={
              "Alquilada":{bg:"#e6f5ee",color:"#1a7a4a"},
              "Morosa":{bg:"#FCEAEA",color:C.primary},
              "Libre":{bg:"#FDFAF6",color:"#44403C"},
              "En refacción":{bg:"#fff3d6",color:"#8a5a00"},
              "Sin servicios":{bg:"#FDFAF6",color:"#78716C"},
              "Inhabitable":{bg:"#FCEAEA",color:C.primary},
            };
            const s=map[estado]||map["Libre"];
            return <span style={{fontSize:11,padding:"2px 8px",borderRadius:4,background:s.bg,color:s.color,fontWeight:600}}>{estado}</span>;
          };
          const edFiltrados=gruposEdificio.filter(e=>!filtDir||e.dir.toLowerCase().includes(filtDir.toLowerCase()));
          const ownFiltrados=byPropietario.filter(p=>!filtOwner||p.nombre.toLowerCase().includes(filtOwner.toLowerCase()));
          return (
          <div>
            <div style={{marginBottom:"1rem"}}>
              <PageHeader
                titulo="Propietarios y propiedades"
                acciones={
                  <div style={{display:"flex",gap:5,flexWrap:"wrap"}}>
                    <button onClick={()=>{setPropViewMode("propietarios");setExpandedKey(null);}} style={{...propViewMode==="propietarios"?btn:btnG,fontSize:12,padding:"4px 10px"}}>👤 Por propietario</button>
                    <button onClick={()=>{setPropViewMode("edificios");setExpandedKey(null);}} style={{...propViewMode==="edificios"?btn:btnG,fontSize:12,padding:"4px 10px"}}>🏢 Por edificio</button>
                    <button onClick={()=>setModalPropiedad({})} style={{...btnG,color:C.primary,border:`0.5px solid ${C.primaryBorder}`,fontSize:12,padding:"4px 10px"}}>+ Nueva propiedad</button>
                    <button onClick={()=>setModalPropietario({})} style={{...btn,fontSize:12,padding:"4px 10px"}}>+ Nuevo propietario</button>
                  </div>
                }
              />
            </div>

            {propViewMode==="propietarios"&&(<>
              <div style={{...card,padding:"8px 10px",marginBottom:10}}>
                <input value={filtOwner} onChange={e=>setFiltOwner(e.target.value)} placeholder="🔍 Buscar propietario…" style={{...inp,maxWidth:320}}/>
              </div>
              {ownFiltrados.length===0?(
                <div style={{...card,textAlign:"center",padding:"3rem"}}><p style={{color:"var(--color-text-secondary)",fontSize:12}}>No hay propietarios cargados.</p><button onClick={()=>setModalPropietario({})} style={{...btn,marginTop:10}}>Cargar primer propietario</button></div>
              ):(
                <div style={{display:"flex",flexDirection:"column",gap:6}}>
                  {ownFiltrados.map(p=>{
                    const open=expandedKey===("own_"+p.id);
                    const act=p.cts.filter(c=>c.estado==="Vigente"||c.estado==="Vence 60d").length;
                    const morosas=p.props.filter(pr=>getEstadoProp(pr).estado==="Morosa").length;
                    // FIX 28/07: mismo bug de toISOString() cruzando a UTC cerca de
                    // medianoche/fin de mes (ver periodoActual más arriba en el archivo).
                    const _hoyRec=new Date();const _perActRec=`${_hoyRec.getFullYear()}-${String(_hoyRec.getMonth()+1).padStart(2,"0")}`;
                    const recaudacion=pagos.filter(pg=>{const c=contratos.find(ct=>String(ct.id)===String(pg.contratoId));return c&&String(c.propietarioId)===String(p.id)&&pg.estado==="Pagado"&&pg.periodo===_perActRec;}).reduce((a,pg)=>a+(parseFloat(pg.totalCobrado)||0),0);
                    return (<div key={p.id} style={{...card,marginBottom:6,overflow:"visible"}}>
                      <div onClick={()=>setExpandedKey(open?null:("own_"+p.id))} style={{padding:"10px 14px",cursor:"pointer",display:"flex",justifyContent:"space-between",alignItems:"flex-start",flexWrap:"wrap",gap:6}}>
                        <div style={{display:"flex",gap:8}}>
                          <div style={{width:36,height:36,borderRadius:"50%",background:"#c9a84c",display:"flex",alignItems:"center",justifyContent:"center",color:"white",fontWeight:600,fontSize:12,flexShrink:0}}>
                            {p.nombre?.split(" ").map(w=>w[0]).slice(0,2).join("")||"?"}
                          </div>
                          <div>
                            <div style={{fontWeight:700,fontSize:13}}>{p.nombre}</div>
                            <div style={{fontSize:11,color:"#78716C"}}>DNI {p.dni||"—"} · {p.condAfip||"—"} · CBU: {p.cbu||"—"}</div>
                            <div style={{fontSize:11,color:"#78716C"}}>{p.telefono||"—"} · {p.email||"—"}</div>
                          </div>
                        </div>
                        <div style={{display:"flex",gap:5,alignItems:"center",flexWrap:"wrap"}}>
                          <span style={{fontSize:11,padding:"2px 7px",borderRadius:4,background:"#e8f0fa",color:"#1a4a8a"}}>{p.props.length} propiedad{p.props.length!==1?"es":""}</span>
                          <span style={{fontSize:11,padding:"2px 7px",borderRadius:4,background:"#e6f5ee",color:"#1a7a4a"}}>{act} activo{act!==1?"s":""}</span>
                          {morosas>0&&<span style={{fontSize:11,padding:"2px 7px",borderRadius:4,background:"#FCEAEA",color:C.primary,fontWeight:600}}>{morosas} morosa{morosas!==1?"s":""}</span>}
                          {recaudacion>0&&<span style={{fontSize:11,padding:"2px 7px",borderRadius:4,background:"#e8f0fa",color:"#1a4a8a",fontWeight:600}}>{fmtPesos(recaudacion)}</span>}
                          <button onClick={e=>{e.stopPropagation();setModalPropietario({editing:p});}} style={{fontSize:11,padding:"3px 8px",cursor:"pointer",borderRadius:5}}>Editar</button>
                          <WABtn disabled={!p.telefono} onClick={()=>abrirWA(p.nombre,p.telefono)}/>
                          {isAdmin&&<button onClick={e=>{e.stopPropagation();deletePropietario(p);}} style={{fontSize:11,padding:"3px 8px",cursor:"pointer",borderRadius:5,background:"#FCEAEA",color:C.primary,border:`0.5px solid ${C.primaryBorder}`}} title="Eliminar propietario">✕ Eliminar</button>}
                          <span style={{fontSize:12}}>{open?"▲":"▼"}</span>
                        </div>
                      </div>
                      {open&&p.props.length>0&&<div style={{borderTop:"1px solid #EDE4D3",padding:"8px 16px 12px"}}>
                        <div style={{overflowX:"auto"}}>
                        <table style={{width:"100%",borderCollapse:"collapse"}}>
                          <thead><tr><th style={th}>Dirección</th><th style={th}>Tipo</th><th style={th}>Estado</th><th style={th}>Inquilino</th><th style={th}>Contrato</th><th style={th}></th></tr></thead>
                          <tbody>{p.props.map(pr=>{
                            const est=getEstadoProp(pr);
                            return (<tr key={pr.id} style={pr.esEdificio?{background:"#f7f3ff"}:{}}>
                              <td style={td}>
                                {pr.esEdificio
                                  ? <><span style={{fontSize:10,fontWeight:700,padding:"1px 6px",borderRadius:3,background:"#ede0ff",color:"#5a0080",border:"0.5px solid #c8a0f0",marginRight:5}}>Edificio</span>{pr.direccion}</>
                                  : <>{pr.direccion}{pr.piso?" "+pr.piso:""}{pr.unidadEdificio&&<span style={{fontSize:10,color:"#78716C",marginLeft:5}}>({pr.unidadEdificio})</span>}</>
                                }
                              </td>
                              <td style={td}>{pr.tipo||"—"}</td>
                              <td style={td}>{pr.esEdificio?<span style={{fontSize:11,color:"#78716C",fontStyle:"italic"}}>—</span>:pilsEstado(est.estado)}</td>
                              <td style={td}>{pr.esEdificio?<span style={{fontSize:11,color:"#78716C",fontStyle:"italic"}}>—</span>:(est.inquilino||"—")}</td>
                              <td style={td}>{pr.esEdificio?<span style={{fontSize:11,color:"#78716C",fontStyle:"italic"}}>—</span>:(est.contrato?<span style={{fontFamily:"monospace",fontSize:10,color:C.primary}}>{est.contrato.docId}</span>:"—")}</td>
                              <td style={td}>
                                <div style={{display:"flex",gap:4}}>
                                  <button onClick={()=>setModalPropiedad({editing:pr})} style={{fontSize:11,padding:"2px 7px",cursor:"pointer",borderRadius:4}}>Editar</button>
                                  {est.contrato&&<button onClick={()=>setModalDocViewer({tipo:"contrato",data:est.contrato})} style={{fontSize:11,padding:"2px 7px",cursor:"pointer",borderRadius:4,color:C.primary,background:C.primaryBg,border:`0.5px solid ${C.primaryBorder}`}}>PDF</button>}
                                  {!pr.esEdificio&&isAdmin&&<button onClick={()=>deletePropiedad(pr)} style={{fontSize:11,padding:"2px 7px",cursor:"pointer",borderRadius:4,background:"#FCEAEA",color:C.primary,border:`0.5px solid ${C.primaryBorder}`}} title="Eliminar">✕</button>}
                                </div>
                              </td>
                            </tr>);
                          })}</tbody>
                        </table>
                        </div>
                      </div>}
                      {open&&p.props.length===0&&<div style={{borderTop:"1px solid #EDE4D3",padding:"8px 14px",fontSize:12,color:"#78716C"}}>Sin propiedades asociadas.</div>}
                      {open&&(()=>{
                        // Liquidaciones del propietario — últimas 6
                        const liqProp=liquidaciones
                          .filter(l=>String(l.propietarioId)===String(p.id))
                          .sort((a,b)=>(b.periodo||"").localeCompare(a.periodo||""))
                          .slice(0,6);
                        const waNum = p.telefonoWA || p.telefono?.replace(/\D/g,"");
                        const buildWAMsg = (l) => {
                          const inq=inquilinos.find(i=>String(i.id)===String(l.inquilinoId));
                          const prop=propiedades.find(pr=>String(pr.id)===String(l.propiedadId));
                          return `📊 Liquidación ${l.docId||""} — ${l.periodo||""}\n`+
                            `🏠 ${dirCompleta(prop)}\n`+
                            `👤 Inquilino: ${inq?.nombre||"—"}\n`+
                            `💰 Total cobrado: ${fmtPesos(l.totalCobrado)}\n`+
                            `📉 Honorarios: ${fmtPesos(l.honorarios)}\n`+
                            `✅ Neto transferido: ${fmtPesos(l.neto)}\n`+
                            `📅 Fecha: ${l.fecha||"—"}`;
                        };
                        return (
                          <div style={{borderTop:"1px solid #EDE4D3",padding:"10px 16px 14px"}}>
                            <div style={{fontSize:11,fontWeight:700,textTransform:"uppercase",letterSpacing:"0.5px",color:"var(--color-text-tertiary)",marginBottom:8,display:"flex",alignItems:"center",gap:6}}>
                              <span style={{flex:1,height:1,background:"var(--bordo-border)",display:"inline-block"}}/>
                              Historial de liquidaciones (últimas 6)
                              <span style={{flex:1,height:1,background:"var(--bordo-border)",display:"inline-block"}}/>
                            </div>
                            {liqProp.length===0?(
                              <p style={{fontSize:12,color:"var(--color-text-tertiary)",fontStyle:"italic",margin:0}}>Sin liquidaciones generadas aún.</p>
                            ):(
                              <div style={{display:"flex",flexDirection:"column",gap:5}}>
                                {liqProp.map((l,i)=>{
                                  const inq=inquilinos.find(i=>String(i.id)===String(l.inquilinoId));
                                  const prop=propiedades.find(pr=>String(pr.id)===String(l.propiedadId));
                                  const mailSubj=encodeURIComponent(`Liquidación ${l.docId||""} — ${l.periodo||""}`);
                                  const mailBody=encodeURIComponent(
                                    `Estimado/a ${p.nombre},\n\nAdjuntamos liquidación del período ${l.periodo||"—"}.\n`+
                                    `Total cobrado: ${fmtPesos(l.totalCobrado)}\nHonorarios: ${fmtPesos(l.honorarios)}\nNeto transferido: ${fmtPesos(l.neto)}\n\nSaludos.`
                                  );
                                  return (
                                    <div key={l.id||i} style={{display:"flex",alignItems:"center",gap:8,background:"#FDFAF6",borderRadius:7,padding:"7px 10px",border:"0.5px solid #EDE4D3",flexWrap:"wrap"}}>
                                      <div style={{minWidth:70}}>
                                        <div style={{fontSize:12,fontWeight:700,color:C.primary,fontFamily:"monospace"}}>{l.docId||"—"}</div>
                                        <div style={{fontSize:10,color:"var(--color-text-tertiary)"}}>{l.periodo||"—"}</div>
                                      </div>
                                      <div style={{flex:1,minWidth:100}}>
                                        <div style={{fontSize:11,color:"var(--color-text-secondary)"}}>{dirCompleta(prop)}</div>
                                        <div style={{fontSize:10,color:"var(--color-text-tertiary)"}}>{inq?.nombre||"—"}</div>
                                      </div>
                                      <div style={{textAlign:"right",minWidth:90}}>
                                        <div style={{fontSize:12,fontWeight:700,color:"#1a7a4a"}}>{fmtPesos(l.neto)}</div>
                                        <div style={{fontSize:10,color:"var(--color-text-tertiary)"}}>neto transferido</div>
                                      </div>
                                      <div style={{display:"flex",gap:4,flexShrink:0}}>
                                        <button onClick={()=>setModalDocViewer({tipo:"liquidacion",data:l})}
                                          style={{fontSize:11,padding:"3px 8px",cursor:"pointer",borderRadius:5,color:C.primary,background:C.primaryBg,border:`0.5px solid ${C.primaryBorder}`}}>
                                          📄 Ver
                                        </button>
                                        <WABtn disabled={!waNum} onClick={()=>abrirWA(p.nombre,waNum,buildWAMsg(l))}/>
                                        {p.email&&<a href={`mailto:${p.email}?subject=${mailSubj}&body=${mailBody}`}
                                          style={{fontSize:11,padding:"3px 8px",borderRadius:5,background:"#e8f0fa",color:"#1a4a8a",border:"0.5px solid #a3bfe8",textDecoration:"none",display:"inline-flex",alignItems:"center"}}>
                                          ✉
                                        </a>}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })()}
                    </div>);
                  })}
                </div>
              )}
            </>)}

            {propViewMode==="edificios"&&(<>
              <div style={{...card,padding:"8px 10px",marginBottom:10}}>
                <input value={filtDir} onChange={e=>setFiltDir(e.target.value)} placeholder="🔍 Buscar dirección de edificio…" style={{...inp,maxWidth:320}}/>
              </div>
              {edFiltrados.length===0?(
                <div style={{...card,textAlign:"center",padding:"3rem"}}>
                  <p style={{color:"var(--color-text-secondary)",fontSize:12}}>Sin edificios o grupos de unidades registrados.</p>
                  <p style={{color:"var(--color-text-tertiary)",fontSize:12,marginTop:5}}>Marcá una propiedad como edificio desde el formulario para que aparezca aquí.</p>
                  <button onClick={()=>setModalPropiedad({})} style={{...btn,marginTop:10}}>+ Nueva propiedad</button>
                </div>
              ):edFiltrados.map(ed=>{
                const open=expandedKey===("ed_"+ed.key);
                const units=ed.units;
                const total=units.length;
                const alquiladas=units.filter(u=>getEstadoProp(u).estado==="Alquilada"||getEstadoProp(u).estado==="Morosa").length;
                const libres=units.filter(u=>getEstadoProp(u).estado==="Libre").length;
                const enRefaccion=units.filter(u=>["En refacción","Sin servicios","Inhabitable"].includes(getEstadoProp(u).estado)).length;
                const morosas=units.filter(u=>getEstadoProp(u).estado==="Morosa").length;
                // Datos del edificio padre si existe
                const edData=ed.edificioData;
                return (<div key={ed.key} style={{...card,marginBottom:6,overflow:"visible"}}>
                  {/* ── Header del edificio ── */}
                  <div onClick={()=>setExpandedKey(open?null:("ed_"+ed.key))} style={{padding:"10px 14px",cursor:"pointer",display:"flex",justifyContent:"space-between",alignItems:"flex-start",flexWrap:"wrap",gap:6}}>
                    <div style={{display:"flex",gap:8,alignItems:"flex-start"}}>
                      <div style={{width:36,height:36,borderRadius:8,background:C.primary,display:"flex",alignItems:"center",justifyContent:"center",fontSize:15,flexShrink:0}}>🏢</div>
                      <div>
                        <div style={{fontWeight:700,fontSize:13}}>{ed.dir}</div>
                        <div style={{fontSize:11,color:"#78716C"}}>
                          {ed.barrio&&<span>{ed.barrio} · </span>}
                          {edData?.cantidadUnidades&&<span>{edData.cantidadUnidades} uds. totales · </span>}
                          {edData?.administracion&&<span>Adm: {edData.administracion}</span>}
                          {!ed.esExplicito&&<span style={{color:"var(--warning)",fontStyle:"italic"}}> Agrupación automática por dirección</span>}
                        </div>
                        {edData?.linkFotosFachada&&<a href={edData.linkFotosFachada} target="_blank" rel="noopener noreferrer" style={{fontSize:10,color:"var(--blue)",textDecoration:"none"}}>📷 Ver fotos</a>}
                      </div>
                    </div>
                    {/* KPIs del edificio */}
                    <div style={{display:"flex",gap:5,alignItems:"center",flexWrap:"wrap"}}>
                      <span style={{fontSize:11,padding:"2px 8px",borderRadius:4,background:"#FDFAF6",color:"#44403C",fontWeight:600}}>{total} unidad{total!==1?"es":""}</span>
                      <span style={{fontSize:11,padding:"2px 8px",borderRadius:4,background:"#e6f5ee",color:"#1a7a4a",fontWeight:600}}>{alquiladas} alquilada{alquiladas!==1?"s":""}</span>
                      <span style={{fontSize:11,padding:"2px 8px",borderRadius:4,background:"#FDFAF6",color:"#44403C",fontWeight:600}}>{libres} libre{libres!==1?"s":""}</span>
                      {enRefaccion>0&&<span style={{fontSize:11,padding:"2px 8px",borderRadius:4,background:"#fff3d6",color:"#8a5a00",fontWeight:600}}>{enRefaccion} refacción</span>}
                      {morosas>0&&<span style={{fontSize:11,padding:"2px 8px",borderRadius:4,background:"#FCEAEA",color:C.primary,fontWeight:600}}>{morosas} morosa{morosas!==1?"s":""}</span>}
                      {edData&&<button onClick={ev=>{ev.stopPropagation();setModalPropiedad({editing:edData});}} style={{fontSize:11,padding:"3px 8px",cursor:"pointer",borderRadius:5}}>Editar edificio</button>}
                      <span style={{fontSize:12}}>{open?"▲":"▼"}</span>
                    </div>
                  </div>
                  {/* ── Tabla de unidades ── */}
                  {open&&<div style={{borderTop:"1px solid #EDE4D3",padding:"8px 16px 14px"}}>
                    {units.length===0?(
                      <div style={{padding:"12px 0",fontSize:12,color:"#78716C",fontStyle:"italic"}}>
                        Sin unidades vinculadas. Creá una propiedad y seleccioná este edificio como padre.
                        <button onClick={()=>setModalPropiedad({edificioId:edData?.id||""})} style={{...btn,fontSize:11,padding:"3px 8px",marginLeft:10}}>+ Agregar unidad</button>
                      </div>
                    ):(
                      <div style={{overflowX:"auto"}}>
                      <table style={{width:"100%",borderCollapse:"collapse"}}>
                        <thead>
                          <tr>
                            <th style={th}>Unidad</th>
                            <th style={th}>Tipo</th>
                            <th style={th}>Piso / ID</th>
                            <th style={th}>Propietario</th>
                            <th style={th}>Estado</th>
                            <th style={th}>Inquilino actual</th>
                            <th style={th}>Expensas</th>
                            <th style={th}></th>
                          </tr>
                        </thead>
                        <tbody>
                          {units.map(u=>{
                            const est=getEstadoProp(u);
                            const own=propietarios.find(p=>String(p.id)===String(u.propietarioId));
                            return (<tr key={u.id}>
                              <td style={td}>
                                <div style={{fontWeight:500,fontSize:12}}>{u.unidadEdificio||u.piso||"—"}</div>
                                {u.unidadEdificio&&u.piso&&<div style={{fontSize:10,color:"#78716C"}}>{u.piso}</div>}
                              </td>
                              <td style={td}>{u.tipo||"—"}</td>
                              <td style={{...td,fontSize:11,color:"#78716C"}}>{u.piso||u.unidadEdificio||"—"}</td>
                              <td style={{...td,fontSize:11}}>{own?.nombre||"—"}</td>
                              <td style={td}>{pilsEstado(est.estado)}</td>
                              <td style={{...td,fontSize:11}}>
                                <div style={{display:"flex",alignItems:"center",gap:5}}>
                                  {est.inquilino||<span style={{color:"#A8A29E"}}>—</span>}
                                  {est.contrato&&(()=>{const inqU=inquilinos.find(i=>String(i.id)===String(est.contrato.inquilinoId));return inqU?(
                                    <button onClick={()=>setModalInquilino({editing:inqU})} title="Editar datos del inquilino" style={{fontSize:10,padding:"1px 5px",cursor:"pointer",borderRadius:4,border:"0.5px solid #EDE4D3",background:"var(--color-background-secondary)",color:"var(--color-text-secondary)"}}>✎</button>
                                  ):null;})()}
                                </div>
                                {est.contrato&&<div style={{fontSize:10,color:"var(--color-text-tertiary)",fontFamily:"monospace"}}>{est.contrato.docId}</div>}
                              </td>
                              <td style={{...td,fontSize:11}}>
                                {u.expensas ? (
                                  <span>
                                    {fmtPesos(parseFloat(u.expensas))}
                                    <span style={{color:"#A8A29E",marginLeft:4}}>({u.expensasACargo||"—"})</span>
                                  </span>
                                ) : <span style={{color:"#A8A29E"}}>—</span>}
                              </td>
                              <td style={td}>
                                <div style={{display:"flex",gap:4}}>
                                  <button onClick={()=>setModalPropiedad({editing:u})} style={{fontSize:11,padding:"2px 7px",cursor:"pointer",borderRadius:4}}>Editar</button>
                                  {est.contrato&&<button onClick={()=>setModalDocViewer({tipo:"contrato",data:est.contrato})} style={{fontSize:11,padding:"2px 7px",cursor:"pointer",borderRadius:4,color:C.primary,background:C.primaryBg,border:`0.5px solid ${C.primaryBorder}`}}>PDF</button>}
                                  {!est.contrato&&est.estado==="Libre"&&<button onClick={()=>setModalContrato({propiedadId:u.id,propietarioId:u.propietarioId})} style={{fontSize:11,padding:"2px 7px",cursor:"pointer",borderRadius:4,color:"#1a4a8a",background:"#e8f0fa",border:"0.5px solid #a3bfe8"}}>+ Contrato</button>}
                                  {isAdmin&&<button onClick={()=>deletePropiedad(u)} style={{fontSize:11,padding:"2px 7px",cursor:"pointer",borderRadius:4,background:"#FCEAEA",color:C.primary,border:`0.5px solid ${C.primaryBorder}`}} title="Eliminar">✕</button>}
                                </div>
                              </td>
                            </tr>);
                          })}
                        </tbody>
                      </table>
                      </div>
                    )}
                  </div>}
                </div>);
              })}
            </>)}
          </div>
          );
            })()}
          </div>
          );
        })()}

        {screen==="alq_cobros"&&(()=>{
          // ── PASO 15 / PROMPT-COBROS-UNIFICADO (20/07/2026): reemplaza las
          // pantallas separadas "Cobros" y "Liquidaciones" por una única sección
          // con sub-pestañas y una tabla agrupada Propietario → Contrato → Cuotas
          // con selección jerárquica a 3 niveles. Requiere que existan las cuotas
          // generadas automáticamente por PROMPT-CUOTAS-AUTOMATICAS
          // (DIAG-20/ALQ-BUG-08, ya resuelto). Regla de no-duplicación con
          // "Contratos": acá solo se muestra identidad mínima (inquilino +
          // dirección) como subtítulo de cada contrato, sin repetir vigencia,
          // índice o estado del contrato — eso vive en la sección Contratos.
          const cuotasPendientesTotal = pagos.filter(p=>p.estado==="Pendiente"||p.estado==="Saldo pendiente").length;
          const pagosPagadosSinLiquidar = pagos.filter(p=>
            p.estado==="Pagado" && !liquidaciones.some(l=>String(l.contratoId)===String(p.contratoId)&&l.periodo===p.periodo)
          );
          const porLiquidarCount = new Set(pagosPagadosSinLiquidar.map(p=>`${p.contratoId}|${p.periodo}`)).size;

          const cuotaPasaFiltro = p => filtCobros.estado==="todos"||(filtCobros.estado==="pendiente"?p.estado!=="Pagado":p.estado==="Pagado");

          const gruposCobros = propietarios
            .map(prop=>{
              const ctsProp = contratos.filter(c=>String(c.propietarioId)===String(prop.id)).map(c=>({
                ...c,
                cuotas: pagos.filter(pg=>String(pg.contratoId)===String(c.id) && cuotaPasaFiltro(pg))
                             .sort((a,b)=>(b.periodo||"").localeCompare(a.periodo||"")),
              })).filter(c=>c.cuotas.length>0);
              return {...prop, cts: ctsProp};
            })
            .filter(prop=>prop.cts.length>0)
            .sort((a,b)=>(a.nombre||"").localeCompare(b.nombre||""));

          const toggleCuotaSel = (id) => {
            setSelectedCuotas(prev=>{ const next=new Set(prev); next.has(id)?next.delete(id):next.add(id); return next; });
          };
          const toggleGrupoCuotasSel = (cuotaIds) => {
            setSelectedCuotas(prev=>{
              const next=new Set(prev);
              const allSel = cuotaIds.length>0 && cuotaIds.every(id=>next.has(id));
              cuotaIds.forEach(id=> allSel? next.delete(id) : next.add(id));
              return next;
            });
          };

          // ALQ-MEJ-12: colapsar/expandir grupos de propietario en Cobros.
          const toggleGrupoCobrosCol = (id) => setColCobros(prev=>{
            const next=new Set(prev); next.has(id)?next.delete(id):next.add(id); return next;
          });
          const todosColapsadosCobros = gruposCobros.length>0 && gruposCobros.every(p=>colCobros.has(p.id));
          const toggleTodosCobros = () => setColCobros(todosColapsadosCobros ? new Set() : new Set(gruposCobros.map(p=>p.id)));

          return (
          <div>
            <div style={{marginBottom:"1rem"}}>
              <PageHeader
                titulo="Cobros"
                acciones={
                  <div style={{display:"flex",gap:6,flexWrap:"wrap"}}>
                    <button onClick={()=>setCobrosSubTab("cobros")} style={{...(cobrosSubTab==="cobros"?btn:btnG),fontSize:12,padding:"5px 12px"}}>💰 Cobros</button>
                    <button onClick={()=>setCobrosSubTab("liquidaciones")} style={{...(cobrosSubTab==="liquidaciones"?btn:btnG),fontSize:12,padding:"5px 12px"}}>📊 Liquidaciones</button>
                    <button onClick={()=>{setCobrosSubTab("informados");cargarInformes();}} style={{...(cobrosSubTab==="informados"?btn:btnG),fontSize:12,padding:"5px 12px"}}>📥 Pagos informados{informesPendientes.length>0&&<span style={{marginLeft:6,background:cobrosSubTab==="informados"?"rgba(255,255,255,0.3)":"#E6B34D",color:cobrosSubTab==="informados"?"#fff":"#5A3A00",borderRadius:8,padding:"0 6px",fontSize:10,fontWeight:700}}>{informesPendientes.length}</span>}</button>
                    {cobrosSubTab==="cobros"&&<button onClick={()=>setModalPago({})} style={btn}>+ Registrar pago</button>}
                  </div>
                }
              />
            </div>

            {cobrosSubTab==="cobros"&&(<>
              <div style={{...grid4,marginBottom:14}}>
                <AlqKPI label="Cobrado este mes" value={fmtPesos(recaudacionMes)} sub={`de ${fmtPesos(esperadoMes)} esperado`} borderColor={C.primary} progress={pctCobradoMes}/>
                <AlqKPI label="Pendientes" value={cuotasPendientesTotal} sub="cuotas sin cobrar" borderColor="#c9a84c"/>
                <AlqKPI label="Atrasados" value={pagosPendientes.length} sub="mora o vencimiento pasado" borderColor="#7A0C0C"/>
                <AlqKPI label="Por liquidar" value={porLiquidarCount} sub="cobradas sin liquidación" borderColor="#1a4a8a"/>
              </div>

              <div style={{...card,display:"flex",gap:8,marginBottom:12,padding:"10px 14px"}}>
                {["todos","pendiente","pagado"].map(e=>(
                  <button key={e} onClick={()=>setFiltCobros({estado:e})}
                    style={{fontSize:12,padding:"5px 12px",background:filtCobros.estado===e?C.primary:"var(--color-background-secondary)",color:filtCobros.estado===e?"white":"var(--color-text-secondary)",border:"none",borderRadius:6,cursor:"pointer"}}>
                    {e==="todos"?"Todos":e==="pendiente"?"Pendientes":"Cobrados"}
                  </button>
                ))}
              </div>

              {selectedCuotas.size>0&&(
                <div style={{...card,display:"flex",alignItems:"center",gap:10,marginBottom:12,padding:"8px 14px",background:C.primaryBg,border:`0.5px solid ${C.primaryBorder}`,flexWrap:"wrap"}}>
                  <span style={{fontSize:12,fontWeight:600,color:C.primary}}>{selectedCuotas.size} cuota{selectedCuotas.size!==1?"s":""} seleccionada{selectedCuotas.size!==1?"s":""}</span>
                  <button onClick={generarLiquidacionesEnLote} style={{...btn,fontSize:11,padding:"5px 10px",background:"#8a5a00"}}>📊 Generar liquidaciones</button>
                  <button onClick={()=>setSelectedCuotas(new Set())} style={{...btnG,fontSize:11,padding:"5px 10px"}}>Deseleccionar todo</button>
                </div>
              )}

              {gruposCobros.length===0?(
                <div style={{...card,textAlign:"center",padding:"3rem",color:"var(--color-text-secondary)",fontSize:13}}>No hay cuotas para mostrar con este filtro.</div>
              ):(
                <div style={{display:"flex",flexDirection:"column",gap:10}}>
                  {gruposCobros.length>1&&(
                    <div style={{display:"flex",justifyContent:"flex-end"}}>
                      <button onClick={toggleTodosCobros} style={{...btnG,fontSize:11,padding:"4px 10px"}}>{todosColapsadosCobros?"▼ Expandir todo":"▲ Colapsar todo"}</button>
                    </div>
                  )}
                  {gruposCobros.map(prop=>{
                    const ownerCuotaIds = prop.cts.flatMap(c=>c.cuotas.map(pg=>pg.id));
                    const ownerAllSel = ownerCuotaIds.length>0 && ownerCuotaIds.every(id=>selectedCuotas.has(id));
                    const ownerSomeSel = !ownerAllSel && ownerCuotaIds.some(id=>selectedCuotas.has(id));
                    const colapsado = colCobros.has(prop.id);
                    return (
                      <div key={prop.id} style={card}>
                        <div onClick={()=>toggleGrupoCobrosCol(prop.id)} style={{display:"flex",alignItems:"center",gap:10,padding:"10px 14px",borderBottom:colapsado?"none":"1px solid #EDE4D3",cursor:"pointer"}}>
                          <input type="checkbox" checked={ownerAllSel}
                            ref={el=>{ if(el) el.indeterminate=ownerSomeSel; }}
                            onChange={e=>{e.stopPropagation();toggleGrupoCuotasSel(ownerCuotaIds);}}
                            onClick={e=>e.stopPropagation()}
                            title="Seleccionar todas las cuotas de este propietario"
                            style={{width:16,height:16,cursor:"pointer"}}/>
                          <div style={{fontWeight:700,fontSize:13}}>{prop.nombre}</div>
                          <div style={{fontSize:10,color:"#78716C"}}>{ownerCuotaIds.length} cuota{ownerCuotaIds.length!==1?"s":""}</div>
                          <span style={{fontSize:12,color:"#A8A29E",marginLeft:"auto"}}>{colapsado?"▼":"▲"}</span>
                        </div>
                        {colapsado?null:<div>
                          {prop.cts.map(c=>{
                            const cuotaIds = c.cuotas.map(pg=>pg.id);
                            const ctAllSel = cuotaIds.length>0 && cuotaIds.every(id=>selectedCuotas.has(id));
                            const ctSomeSel = !ctAllSel && cuotaIds.some(id=>selectedCuotas.has(id));
                            return (
                              <div key={c.id} style={{padding:"8px 14px 12px 30px",borderBottom:"0.5px solid #FDFAF6"}}>
                                <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:6}}>
                                  <input type="checkbox" checked={ctAllSel}
                                    ref={el=>{ if(el) el.indeterminate=ctSomeSel; }}
                                    onChange={()=>toggleGrupoCuotasSel(cuotaIds)}
                                    title="Seleccionar todas las cuotas de este contrato"
                                    style={{width:14,height:14,cursor:"pointer"}}/>
                                  <span style={{fontSize:12,fontWeight:600}}>{getInquilinoNombre(c.inquilinoId)}</span>
                                  <span style={{fontSize:11,color:"#78716C"}}>· {getPropiedadDir(c.propiedadId)}</span>
                                </div>
                                <div style={{overflowX:"auto"}}>
                                <table style={{width:"100%",borderCollapse:"collapse"}}>
                                  <thead><tr>
                                    <th style={{...th,width:22}}></th>
                                    <th style={th}>Período</th><th style={th}>Monto</th><th style={th}>Mora</th>
                                    <th style={th}>Total</th><th style={th}>Estado</th><th style={th}>Recibo</th>
                                  </tr></thead>
                                  <tbody>
                                    {c.cuotas.map(p=>(
                                      <tr key={p.id}>
                                        <td style={{...td,textAlign:"center"}}>
                                          <input type="checkbox" checked={selectedCuotas.has(p.id)} onChange={()=>toggleCuotaSel(p.id)} style={{width:14,height:14,cursor:"pointer"}}/>
                                        </td>
                                        <td style={{...td,fontSize:11}}>{p.periodo}</td>
                                        <td style={td}>{fmtPesos(parseFloat(p.monto))}</td>
                                        <td style={{...td,color:p.mora>0?C.primary:"var(--color-text-tertiary)"}}>{p.mora>0?fmtPesos(p.mora):"—"}</td>
                                        <td style={td}><strong>{fmtPesos(parseFloat(p.totalCobrado))}</strong></td>
                                        <td style={td}>
                                          <AlqPill status={getEstadoCuotaVisual(p,c)}/>
                                          {p.estado==="Saldo pendiente"&&(()=>{ const sc=saldoCuota(p); return <div style={{fontSize:10,color:"#8a5a00",marginTop:3,lineHeight:1.45}}>Total {fmtPesos(sc.total)}<br/>Pagado {fmtPesos(sc.pagado)}<br/><strong>Pendiente {fmtPesos(sc.pendiente)}</strong></div>; })()}
                                          {informesPendientes.some(i=>String(i.pagoId)===String(p.id))&&<div><button onClick={()=>{setCobrosSubTab("informados");cargarInformes();}} title="Hay un pago informado por el inquilino para esta cuota" style={{marginTop:4,fontSize:10,fontWeight:600,padding:"2px 8px",borderRadius:20,background:"#FFF3D6",color:"#8A5A00",border:"1px solid #e6c87a",cursor:"pointer"}}>📥 Pago informado</button></div>}
                                        </td>
                                        <td style={{...td,fontFamily:"monospace",fontSize:10,color:C.primary}}>
                                          <div style={{display:"flex",gap:6,alignItems:"center",justifyContent:"space-between",minWidth:0}}>
                                            <span style={{overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{p.docId}</span>
                                            {(() => {
                                              const inq=inquilinos.find(i=>String(i.id)===String(c.inquilinoId));
                                              const propDir=propiedades.find(pr=>String(pr.id)===String(c.propiedadId));
                                              const texto=`🧾 Recibo ${p.docId}\n🏠 ${dirCompleta(propDir)}\n📅 Período: ${p.periodo}\n💰 Total: ${fmtPesos(parseFloat(p.totalCobrado))}\n─────\n${contacto?.inmobiliaria||""}`;
                                              return (
                                                <AccionesMenu items={[
                                                  {label:`📄 Recibo ${plantillas.recibo?"Word":"PDF"}`, onClick:()=>generarDocRecibo(p,c,inq,propDir)},
                                                  p.urlComprobante && {label:"🧾 Ver comprobante", href:p.urlComprobante, style:{background:"#e8f0fa",color:"#1a4a8a"}},
                                                  isAdmin&&p.estado==="Pagado" && {label:"↩ Revertir a Pendiente", onClick:()=>marcarPagoPendiente(p), style:{background:"#fff3d6",color:"#8a5a00"}},
                                                  (p.estado==="Pendiente"||p.estado==="Moroso"||p.estado==="Saldo pendiente") && {label:"✔ Cobrar", onClick:()=>setModalPago({contrato:c, pagoExistente:p}), style:{background:"#e6f5ee",color:"#1a7a4a"}},
                                                  {label:"💬 WhatsApp", onClick:()=>abrirWA(inq?.nombre,inq?.telefono,texto), style:{background:"#e8f8ee",color:"#1a7a4a"}},
                                                  {label:"✉ Mail", onClick:()=>shareViaMail(`Recibo ${p.docId}`,texto,inq?.email), style:{background:"#e8f0fa",color:"#1a4a8a"}},
                                                ]}/>
                                              );
                                            })()}
                                          </div>
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                                </div>
                              </div>
                            );
                          })}
                        </div>}
                      </div>
                    );
                  })}
                </div>
              )}
            </>)}

            {cobrosSubTab==="informados"&&(
              <PanelPagosInformados informes={informes} pagos={pagos} contratos={contratos} getInquilinoNombre={getInquilinoNombre} getPropiedadDir={getPropiedadDir}
                onAprobar={iniciarAprobacion} onRechazar={inf=>setModalInforme({tipo:"rechazar",informe:inf})} onVerComprobante={abrirComprobante} onActualizar={cargarInformes}/>
            )}

            {cobrosSubTab==="liquidaciones"&&(()=>{
              // ALQ-MEJ-11: filtro calculado una sola vez, reusado por el resumen,
              // la tabla y la selección/exportación en lote.
              const liqFiltradas = liquidaciones.filter(l=>
                (!filtLiq.propietario||String(l.propietarioId)===filtLiq.propietario)&&
                (!filtLiq.inquilino||String(l.inquilinoId)===filtLiq.inquilino)&&
                (!filtLiq.propiedad||String(l.propiedadId)===filtLiq.propiedad)&&
                (!filtLiq.periodo||l.periodo.includes(filtLiq.periodo))
              );
              const todasSeleccionadas = liqFiltradas.length>0 && liqFiltradas.every(l=>selLiq.has(l.id));
              const toggleTodas = () => {
                setSelLiq(prev=>{
                  if (todasSeleccionadas) {
                    const next=new Set(prev); liqFiltradas.forEach(l=>next.delete(l.id)); return next;
                  }
                  const next=new Set(prev); liqFiltradas.forEach(l=>next.add(l.id)); return next;
                });
              };
              const toggleUna = (id) => setSelLiq(prev=>{
                const next=new Set(prev);
                next.has(id)?next.delete(id):next.add(id);
                return next;
              });
              const seleccionadas = liquidaciones.filter(l=>selLiq.has(l.id));
              // ALQ-MEJ-12: agrupación opcional por propietario, con colapso.
              const gruposLiq = liqAgrupada ? propietarios
                .map(p=>({...p, liqs: liqFiltradas.filter(l=>String(l.propietarioId)===String(p.id))}))
                .filter(p=>p.liqs.length>0)
                .sort((a,b)=>(a.nombre||"").localeCompare(b.nombre||"")) : [];
              const toggleGrupoLiq = (id) => setColLiq(prev=>{
                const next=new Set(prev); next.has(id)?next.delete(id):next.add(id); return next;
              });
              const todosColapsadosLiq = gruposLiq.length>0 && gruposLiq.every(p=>colLiq.has(p.id));
              const toggleTodosLiq = () => setColLiq(todosColapsadosLiq ? new Set() : new Set(gruposLiq.map(p=>p.id)));
              const toggleGrupoLiqSel = (ids) => setSelLiq(prev=>{
                const next=new Set(prev);
                const allSel = ids.length>0 && ids.every(id=>next.has(id));
                ids.forEach(id=> allSel? next.delete(id) : next.add(id));
                return next;
              });
              // Fila de una liquidación, reusada tanto en vista plana como agrupada
              // (en agrupada se omite la columna Propietario, ya está en el header del grupo).
              const filaLiq = (l, conPropietario) => (
                <tr key={l.id} style={selLiq.has(l.id)?{background:"#FFF8EE"}:undefined}>
                  <td style={td}><input type="checkbox" checked={selLiq.has(l.id)} onChange={()=>toggleUna(l.id)} style={{width:14,height:14,cursor:"pointer"}}/></td>
                  {conPropietario&&<td style={td}>{getPropietarioNombre(l.propietarioId)}</td>}
                  <td style={td}>{getInquilinoNombre(l.inquilinoId)}</td>
                  <td style={{...td,fontSize:11}}>{getPropiedadDir(l.propiedadId)}</td>
                  <td style={{...td,fontSize:11}}>{l.periodo}</td>
                  <td style={td}>{fmtPesos(l.totalCobrado)}</td>
                  <td style={td}>
                    {l.diferencia && Math.abs(l.diferencia)>1
                      ? <span style={{fontSize:11,fontWeight:700,color:l.diferenciaTipo==="favor"?"#1a7a4a":C.primary}}>
                          {l.diferenciaTipo==="favor"?"✅ ":"⚠ "}{l.diferenciaTipo==="favor"?"+":""}{fmtPesos(l.diferencia)}
                        </span>
                      : <span style={{color:"#A8A29E",fontSize:11}}>—</span>
                    }
                  </td>
                  <td style={{...td,color:C.primary}}>− {fmtPesos(l.honorarios)}</td>
                  <td style={td}><strong style={{color:"#1a7a4a"}}>{fmtPesos(l.neto)}</strong></td>
                  <td style={{...td,textAlign:"center"}}>
                    {(() => {
                      const own=propietarios.find(p=>String(p.id)===String(l.propietarioId));
                      const inq=inquilinos.find(i=>String(i.id)===String(l.inquilinoId));
                      const prop=propiedades.find(p=>String(p.id)===String(l.propiedadId));
                      const ct=contratos.find(c=>String(c.id)===String(l.contratoId));
                      const texto=`📊 Liquidación ${l.docId}\n🏠 ${dirCompleta(prop)}\n📅 Período: ${l.periodo}\n💰 Cobrado: ${fmtPesos(l.totalCobrado)}\n➖ Honorarios: ${fmtPesos(l.honorarios)}\n✅ Neto: ${fmtPesos(l.neto)}${l.diferencia&&Math.abs(l.diferencia)>1?"\n"+(l.diferenciaTipo==="favor"?"✅ Saldo a favor":"⚠ Saldo en contra")+": "+fmtPesos(l.diferencia):""}\n─────\n${contacto?.inmobiliaria||""}`;
                      return (
                        <AccionesMenu items={[
                          {label:`📄 ${plantillas.liquidacion?"Word":"PDF"}`, onClick:()=>generarDocLiquidacion(l,own,inq,prop,ct)},
                          {label:"💬 WhatsApp", onClick:()=>abrirWA(own?.nombre,own?.telefono,texto), style:{background:"#e8f8ee",color:"#1a7a4a"}},
                          {label:"✉ Mail", onClick:()=>shareViaMail(`Liquidación ${l.docId}`,texto,own?.email), style:{background:"#e8f0fa",color:"#1a4a8a"}},
                        ]}/>
                      );
                    })()}
                  </td>
                </tr>
              );
              return (<>
              <div style={{...card,display:"flex",gap:10,flexWrap:"wrap",marginBottom:14,padding:"10px 14px"}}>
                <select value={filtLiq.propietario} onChange={e=>setFiltLiq(p=>({...p,propietario:e.target.value}))} style={{...sel,width:180}}>
                  <option value="">Todos los propietarios</option>
                  {propietarios.map(p=><option key={p.id} value={p.id}>{p.nombre}</option>)}
                </select>
                <select value={filtLiq.inquilino} onChange={e=>setFiltLiq(p=>({...p,inquilino:e.target.value}))} style={{...sel,width:180}}>
                  <option value="">Todos los inquilinos</option>
                  {inquilinos.map(i=><option key={i.id} value={i.id}>{i.nombre}</option>)}
                </select>
                <select value={filtLiq.propiedad||""} onChange={e=>setFiltLiq(p=>({...p,propiedad:e.target.value}))} style={{...sel,width:200}}>
                  <option value="">Todas las propiedades</option>
                  {propiedades.filter(p=>!p.esEdificio).map(p=><option key={p.id} value={p.id}>{dirCompleta(p)}</option>)}
                </select>
                <input type="month" value={filtLiq.periodo} onChange={e=>setFiltLiq(p=>({...p,periodo:e.target.value}))} title="Período" style={{...inp,width:160}}/>
                {(filtLiq.propietario||filtLiq.inquilino||filtLiq.propiedad||filtLiq.periodo)&&<button onClick={()=>setFiltLiq({propietario:"",inquilino:"",propiedad:"",periodo:""})} style={{...btnG,color:C.primary}}>✕ Limpiar</button>}
                <button onClick={()=>setLiqAgrupada(v=>!v)} style={{...btnG,fontSize:12,padding:"5px 12px",marginLeft:"auto"}}>{liqAgrupada?"📄 Vista plana":"🗂 Agrupar por propietario"}</button>
              </div>

              {/* Barra de selección + exportar PDF en lote */}
              {liqFiltradas.length>0&&(
                <div style={{...card,display:"flex",gap:12,alignItems:"center",flexWrap:"wrap",marginBottom:14,padding:"10px 14px",background:selLiq.size>0?"#FFF8EE":undefined}}>
                  <label style={{display:"flex",alignItems:"center",gap:6,fontSize:12,cursor:"pointer"}}>
                    <input type="checkbox" checked={todasSeleccionadas} onChange={toggleTodas} style={{width:14,height:14,cursor:"pointer"}}/>
                    Seleccionar todas ({liqFiltradas.length})
                  </label>
                  {selLiq.size>0&&<span style={{fontSize:12,color:"var(--color-text-secondary)"}}>{selLiq.size} seleccionada{selLiq.size!==1?"s":""}</span>}
                  <button
                    onClick={()=>generarLiquidacionesLotePDF(seleccionadas)}
                    disabled={!selLiq.size}
                    style={{...btn,fontSize:11,padding:"5px 10px",background:"#8a5a00",opacity:selLiq.size?1:0.5,cursor:selLiq.size?"pointer":"not-allowed",marginLeft:"auto"}}
                  >📄 Generar PDF ({selLiq.size||0})</button>
                  {selLiq.size>0&&<button onClick={()=>setSelLiq(new Set())} style={{...btnG,fontSize:11,padding:"5px 10px"}}>✕ Deseleccionar</button>}
                </div>
              )}

              {/* Resumen consolidado cuando hay filtro activo */}
              {(filtLiq.propietario||filtLiq.inquilino||filtLiq.propiedad)&&(()=>{
                const liqFilt=liqFiltradas;
                const totCobrado=liqFilt.reduce((a,l)=>a+(parseFloat(l.totalCobrado)||0),0);
                const totHon=liqFilt.reduce((a,l)=>a+(parseFloat(l.honorarios)||0),0);
                const totNeto=liqFilt.reduce((a,l)=>a+(parseFloat(l.neto)||0),0);
                const totDif=liqFilt.reduce((a,l)=>a+(parseFloat(l.diferencia)||0),0);
                if (!liqFilt.length) return null;
                return (
                  <div style={{...card,background:"#f0f7ff",border:"1px solid #a3c0e8",marginBottom:14,display:"flex",gap:12,flexWrap:"wrap",alignItems:"center",padding:"12px 16px"}}>
                    <div style={{fontSize:11,fontWeight:700,color:"#1a4a8a",textTransform:"uppercase",letterSpacing:"0.5px",marginRight:4}}>Resumen filtrado ({liqFilt.length} liquidaciones)</div>
                    <div style={{display:"flex",gap:16,flexWrap:"wrap",flex:1}}>
                      <div><div style={{fontSize:10,color:"#78716C"}}>Total cobrado</div><div style={{fontSize:14,fontWeight:700,color:"#1a4a8a"}}>{fmtPesos(totCobrado)}</div></div>
                      <div><div style={{fontSize:10,color:"#78716C"}}>Honorarios</div><div style={{fontSize:14,fontWeight:700,color:C.primary}}>−{fmtPesos(totHon)}</div></div>
                      <div><div style={{fontSize:10,color:"#78716C"}}>Neto propietario</div><div style={{fontSize:14,fontWeight:700,color:"#1a7a4a"}}>{fmtPesos(totNeto)}</div></div>
                      {Math.abs(totDif)>1&&<div><div style={{fontSize:10,color:"#78716C"}}>Diferencia acumulada</div><div style={{fontSize:13,fontWeight:700,color:totDif>0?"#1a7a4a":C.primary}}>{totDif>0?"+":""}{fmtPesos(totDif)}</div></div>}
                    </div>
                  </div>
                );
              })()}

              <div style={{...card,marginBottom:14}}>
                <p style={{fontSize:12,color:"var(--color-text-secondary)",margin:0}}>Para generar una liquidación, seleccioná las cuotas cobradas en la sub-pestaña <strong>💰 Cobros</strong> y usá <strong>"Generar liquidaciones"</strong>, o el botón <strong>"Liquidar"</strong> de un contrato puntual en Contratos. Solo se puede liquidar una vez por período — para volver a liquidar debe registrarse un nuevo pago.</p>
              </div>
              {liquidaciones.length===0?(
                <div style={{...card,textAlign:"center",padding:"3rem",color:"var(--color-text-secondary)",fontSize:13}}>No hay liquidaciones generadas aún.</div>
              ):liqAgrupada?(
                gruposLiq.length===0?(
                  <div style={{...card,textAlign:"center",padding:"3rem",color:"var(--color-text-secondary)",fontSize:13}}>No hay liquidaciones para mostrar con este filtro.</div>
                ):(
                <div style={{display:"flex",flexDirection:"column",gap:10}}>
                  {gruposLiq.length>1&&(
                    <div style={{display:"flex",justifyContent:"flex-end"}}>
                      <button onClick={toggleTodosLiq} style={{...btnG,fontSize:11,padding:"4px 10px"}}>{todosColapsadosLiq?"▼ Expandir todo":"▲ Colapsar todo"}</button>
                    </div>
                  )}
                  {gruposLiq.map(p=>{
                    const ids = p.liqs.map(l=>l.id);
                    const allSel = ids.length>0 && ids.every(id=>selLiq.has(id));
                    const someSel = !allSel && ids.some(id=>selLiq.has(id));
                    const colapsado = colLiq.has(p.id);
                    return (
                      <div key={p.id} style={card}>
                        <div onClick={()=>toggleGrupoLiq(p.id)} style={{display:"flex",alignItems:"center",gap:10,padding:"10px 14px",borderBottom:colapsado?"none":"1px solid #EDE4D3",cursor:"pointer"}}>
                          <input type="checkbox" checked={allSel}
                            ref={el=>{ if(el) el.indeterminate=someSel; }}
                            onChange={e=>{e.stopPropagation();toggleGrupoLiqSel(ids);}}
                            onClick={e=>e.stopPropagation()}
                            title="Seleccionar todas las liquidaciones de este propietario"
                            style={{width:16,height:16,cursor:"pointer"}}/>
                          <div style={{fontWeight:700,fontSize:13}}>{p.nombre}</div>
                          <div style={{fontSize:10,color:"#78716C"}}>{ids.length} liquidación{ids.length!==1?"es":""}</div>
                          <span style={{fontSize:12,color:"#A8A29E",marginLeft:"auto"}}>{colapsado?"▼":"▲"}</span>
                        </div>
                        {colapsado?null:(
                          <div style={{overflowX:"auto"}}>
                          <table style={{width:"100%",borderCollapse:"collapse"}}>
                            <thead><tr>
                              <th style={{...th,width:30}}></th>
                              <th style={th}>Inquilino</th><th style={th}>Propiedad</th>
                              <th style={th}>Período</th><th style={th}>Cobrado</th><th style={th}>Diferencia</th><th style={th}>Honorarios</th><th style={th}>Neto</th><th style={th}>Doc</th>
                            </tr></thead>
                            <tbody>{p.liqs.map(l=>filaLiq(l,false))}</tbody>
                          </table>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
                )
              ):(
                <div style={card}>
                  <div style={{overflowX:"auto"}}>
                  <table style={{width:"100%",borderCollapse:"collapse"}}>
                    <thead><tr>
                      <th style={{...th,width:30}}><input type="checkbox" checked={todasSeleccionadas} onChange={toggleTodas} style={{width:14,height:14,cursor:"pointer"}}/></th>
                      <th style={th}>Propietario</th><th style={th}>Inquilino</th><th style={th}>Propiedad</th>
                      <th style={th}>Período</th><th style={th}>Cobrado</th><th style={th}>Diferencia</th><th style={th}>Honorarios</th><th style={th}>Neto</th><th style={th}>Doc</th>
                    </tr></thead>
                    <tbody>
                      {liqFiltradas.map(l=>filaLiq(l,true))}
                    </tbody>
                  </table>
                  </div>
                </div>
              )}
              </>);
            })()}
          </div>
          );
        })()}


        {screen==="alq_indices"&&(()=>{
          const{desde,hasta}=filtIndice;
          const tipo="ICL"; // único índice automático — decisión PLAN_icl_arquilerapi punto 3.1
          // Mapa mes->pct armado con el detalle cacheado (iclMesesCache, vía GET /api/icl/meses)
          const idx={};(iclMesesCache||[]).forEach(m=>{idx[m.mes]=m.pct_mensual;});
          const mesesArr=[];
          // FIX 28/07 (bug crítico): antes se construía `cur`/`fin` parseando
          // "YYYY-MM-01" (que JS interpreta como UTC medianoche) y después se
          // usaba cur.getMonth()/.setMonth() (que operan en horario LOCAL) y
          // cur.toISOString() (que vuelve a UTC) para sacar la clave del mes.
          // En una zona horaria detrás de UTC (Argentina, UTC-3) esa mezcla
          // hace que la medianoche UTC caiga en el día anterior en horario
          // local, y cada setMonth() arrastra ese desfasaje — el resultado
          // real era meses duplicados y meses salteados (visto en producción:
          // "mayo" repetido y "junio" faltante), lo que rompía también el
          // acumulado total. Se reemplaza por el mismo patrón ya usado y
          // seguro en `generarMesesPendientes` (más arriba en este archivo):
          // construir el Date con el constructor local (año, mes, día) y leer
          // la clave con getFullYear()/getMonth() locales — sin tocar UTC en
          // ningún punto del cálculo.
          const [dY,dM]=(desde||"2026-01").split("-").map(Number);
          const [hY,hM]=(hasta||"2026-05").split("-").map(Number);
          let cur=new Date(dY,(dM||1)-1,1);
          const fin=new Date(hY,(hM||1)-1,1);
          while(cur<=fin){const key=`${cur.getFullYear()}-${String(cur.getMonth()+1).padStart(2,"0")}`;mesesArr.push({key,val:idx[key]??null});cur.setMonth(cur.getMonth()+1);}
          const acum=mesesArr.filter(m=>m.val!=null).reduce((a,m)=>a*(1+m.val/100),1);
          const pmap={"1":"mensual","2":"bimestral","3":"trimestral","4":"cuatrimestral","6":"semestral","12":"anual"};
          const estadosPermitidosIdx=["Vigente","Vence 60d","Moroso"];
          const ctAct=contratos.filter(c=>estadosPermitidosIdx.includes(getEstadoEfectivo(c,pagos)));
          // Filtro por propietario/propiedad — pedido de Alex para poder
          // encontrar un contrato puntual entre todos los "activos".
          const ctActFiltrados=ctAct.filter(c=>
            (!filtIndiceProp.propietario||String(c.propietarioId)===String(filtIndiceProp.propietario))&&
            (!filtIndiceProp.propiedad||String(c.propiedadId)===String(filtIndiceProp.propiedad))
          );
          const propiedadesFiltroIdx=filtIndiceProp.propietario?propiedades.filter(p=>String(p.propietarioId)===String(filtIndiceProp.propietario)):propiedades;
          const borradoresCount=contratos.filter(c=>c.estado==="Borrador").length;
          const proximaAct=(c)=>{const ini=new Date((c.fechaInicio||"2020-01")+"T00:00:00");const mp=parseInt(c.periodoActualizacion)||3;const ult=c.ultimaActualizacion?new Date(c.ultimaActualizacion+"T00:00:00"):ini;const p=new Date(ult);p.setMonth(p.getMonth()+mp);return p;};
          const hoy2=new Date();
          const montoBase=(c)=>parseFloat(c.montoActual||c.montoInicial)||0;
          // Detecta si un contrato ya tuvo un aumento registrado dentro del período desde..hasta
          const yaActualizadoEnPeriodo=(c)=>{
            if(!desde||!hasta)return false;
            // FIX 28/07: mismo bug de zona horaria que en mesesArr — desdeDate/
            // hastaDate se parseaban como UTC medianoche y `f` (fecha del
            // historial) como horario local, con setMonth local encima. Podía
            // fallar en detectar (o marcar de más) un aumento duplicado cerca
            // del borde de mes. Ahora todo se construye en horario local.
            const [dY,dM]=desde.split("-").map(Number);
            const [hY,hM]=hasta.split("-").map(Number);
            const desdeDate=new Date(dY,(dM||1)-1,1);
            const hastaDate=new Date(hY,(hM||1)-1,1);
            hastaDate.setMonth(hastaDate.getMonth()+1); // fin exclusivo
            return(c.historialAumentos||[]).some(h=>{
              const f=new Date(h.fecha+"T00:00:00");
              return f>=desdeDate&&f<hastaDate;
            });
          };
          // ALQ-BUG-15: al aplicar un aumento (ICL u Otro valor), además de
          // actualizar el contrato hay que actualizar las cuotas YA GENERADAS
          // en alq_pagos que todavía no se cobraron — si no, el monto que
          // aparece al cobrar depende de si se entra por Contratos (usa el
          // monto viejo guardado en la cuota) o por Cobros (usa el monto
          // actual del contrato). Regla: se actualizan las cuotas
          // Pendiente/Moroso del contrato cuyo período sea el mes en curso o
          // uno futuro — las cuotas de meses ya pasados (deuda anterior al
          // aumento) NO se tocan, porque esa deuda corresponde al valor
          // vigente en ese momento.
          const actualizarCuotasPendientesPorAumento = async (contratoId, nuevoMonto) => {
            const hoyLocal = new Date();
            const mesActual = `${hoyLocal.getFullYear()}-${String(hoyLocal.getMonth()+1).padStart(2,"0")}`;
            const cuotasAActualizar = pagos.filter(p =>
              String(p.contratoId)===String(contratoId) &&
              (p.estado==="Pendiente"||p.estado==="Moroso") &&
              (p.periodo||"") >= mesActual
            );
            const actualizadas=[];
            for (const cuota of cuotasAActualizar) {
              const u = { ...cuota, monto: String(nuevoMonto) };
              try {
                if (cuota._sbId) await DBAlq.update("alq_pagos", cuota._sbId, u);
                actualizadas.push(u);
              } catch(e) { console.warn("No se pudo actualizar cuota pendiente", cuota.id, e.message); }
            }
            if (actualizadas.length) {
              setPagos(prev => prev.map(p => {
                const upd = actualizadas.find(a=>String(a.id)===String(p.id));
                return upd ? { ...upd, _sbId: p._sbId } : p;
              }));
            }
            return actualizadas.length;
          };
          const aplicarASeleccionados=async()=>{
            if(!selContratos.length){notify("Seleccioná al menos un contrato","error");return;}
            if(acum<=1){notify("El período no tiene variación positiva","error");return;}
            // Filtrar contratos no vigentes que hayan sido seleccionados (doble seguridad)
            const selInvalidos=selContratos.filter(cid=>{
              const c=contratos.find(x=>x.id===cid);
              return c&&!estadosPermitidosIdx.includes(getEstadoEfectivo(c,pagos));
            });
            if(selInvalidos.length){
              notify(`No se puede aplicar aumentos a contratos finalizados o vencidos. Deseleccioná esos contratos.`,"error");
              return;
            }
            const periodoLabel=`${desde||"—"} a ${hasta||"—"}`;
            const pct=((acum-1)*100).toFixed(2);
            // Advertir si algún contrato seleccionado ya tuvo aumento en este período
            const conDuplicado=selContratos.filter(cid=>{
              const c=contratos.find(x=>x.id===cid);
              return c&&yaActualizadoEnPeriodo(c);
            });
            if(conDuplicado.length){
              const nombres=conDuplicado.map(cid=>{
                const c=contratos.find(x=>x.id===cid);
                return getInquilinoNombre(c?.inquilinoId)+" / "+getPropiedadDir(c?.propiedadId);
              }).join("\n  • ");
              const continuar=window.confirm(
                `⚠️ ATENCIÓN: ${conDuplicado.length} contrato(s) ya tuvieron una actualización dentro del período ${periodoLabel}:\n\n  • ${nombres}\n\n¿Querés aplicar el aumento de todas formas?`
              );
              if(!continuar)return;
            }
            if(!window.confirm(`¿Aplicar +${pct}% (ICL) a ${selContratos.length} contrato(s)?\nPeríodo: ${periodoLabel}\n\nEl aumento se aplica sobre el monto del alquiler y sobre las cuotas pendientes de este mes en adelante (las cuotas ya vencidas de meses anteriores no se modifican).`))return;
            let ok=0;let cuotasOk=0;
            for(const cid of selContratos){
              const c=contratos.find(x=>x.id===cid);if(!c)continue;
              const base=montoBase(c);const nv=Math.round(base*acum);
              const entrada={fecha:new Date().toISOString().slice(0,10),indice:"ICL",fuente:"ICL (ARquilerAPI/BCRA)",periodo:periodoLabel,pct:parseFloat(pct),montoAnterior:base,montoNuevo:nv,aplicadoPor:agent?.name||"Sistema"};
              const historial=[...(c.historialAumentos||[]),entrada];
              const u={...c,montoActual:String(nv),ultimaActualizacion:new Date().toISOString().slice(0,10),historialAumentos:historial};
              try{
                if(c._sbId)await DBAlq.update("alq_contratos",c._sbId,u);
                setContratos(prev=>prev.map(ct=>ct.id===c.id?u:ct));
                ok++;
                cuotasOk+=await actualizarCuotasPendientesPorAumento(c.id,nv);
              }
              catch(e){notify("Error en "+c.docId+": "+e.message,"error");}
            }
            setSelContratos([]);notify(`Actualización aplicada a ${ok} contrato(s)${cuotasOk?` (${cuotasOk} cuota(s) pendiente(s) actualizada(s))`:""}`);
          };
          // Botón "Actualizar índice ICL" — dispara POST /api/icl/actualizar en el backend.
          // Habilitado para cualquier agente, con las salvaguardas de cupo (15 req/mes, plan Basic de Ale).
          const iclActualizar=async()=>{
            setIclActualizando(true);
            try{
              const r=await fetch(`${BACKEND_URL_GLOBAL}/api/icl/actualizar`,{method:"POST",signal:AbortSignal.timeout(15000)});
              const b=await r.json().catch(()=>({}));
              if(!r.ok){notify(b.error||"Error al actualizar el índice ICL","error");}
              else if(b.sinCambios){notify("El índice ya estaba al día — no hizo falta llamar a la API");}
              else{notify(`Índice ICL actualizado: ${(b.mesesActualizados||[]).join(", ")||"ok"}`);}
              await fetchIclEstado();
              await fetchIclMeses(desde,hasta);
            }catch(e){notify("No se pudo conectar con el backend para actualizar el índice","error");}
            setIclActualizando(false);
          };
          // "Otro valor": aplica un % con índice/fuente libre a UN contrato puntual,
          // sin tocar el cálculo automático de ICL ni el acumulado del período.
          const aplicarOtroValor=async()=>{
            const c=contratos.find(x=>x.id===otroValorContrato);
            if(!c)return;
            const pctNum=parseFloat(otroValorEntry.pct);
            if(!otroValorEntry.indice.trim()||isNaN(pctNum)){notify("Completá índice/fuente y porcentaje","error");return;}
            if(!window.confirm(`¿Aplicar +${pctNum}% (${otroValorEntry.indice}) a ${getInquilinoNombre(c.inquilinoId)} / ${getPropiedadDir(c.propiedadId)}?`))return;
            const base=montoBase(c);const nv=Math.round(base*(1+pctNum/100));
            const entrada={fecha:new Date().toISOString().slice(0,10),indice:otroValorEntry.indice,fuente:otroValorEntry.indice,periodo:"Otro valor (manual)",pct:pctNum,nota:otroValorEntry.nota||"",montoAnterior:base,montoNuevo:nv,aplicadoPor:agent?.name||"Sistema"};
            const historial=[...(c.historialAumentos||[]),entrada];
            const u={...c,montoActual:String(nv),ultimaActualizacion:new Date().toISOString().slice(0,10),historialAumentos:historial};
            try{
              if(c._sbId)await DBAlq.update("alq_contratos",c._sbId,u);
              setContratos(prev=>prev.map(ct=>ct.id===c.id?u:ct));
              const cuotasOk=await actualizarCuotasPendientesPorAumento(c.id,nv);
              notify("Valor aplicado a "+(c.docId||getInquilinoNombre(c.inquilinoId))+(cuotasOk?` (${cuotasOk} cuota(s) pendiente(s) actualizada(s))`:""));
              setOtroValorContrato(null);setOtroValorEntry({indice:"",pct:"",nota:""});
            }catch(e){notify("Error: "+e.message,"error");}
          };
          const otroValorC=otroValorContrato?contratos.find(x=>x.id===otroValorContrato):null;
          // Selects de Año/Mes por separado para "Desde" y "Hasta" — reemplaza a los
          // dos inputs de texto libre ("YYYY-MM"). El estado sigue guardándose en
          // filtIndice.desde/hasta con el mismo formato de siempre, así no hay que
          // tocar el resto de la lógica (acum, mesesArr, aplicarASeleccionados, etc).
          const [anioDesde,mesDesde]=(desde||"").split("-");
          const [anioHasta,mesHasta]=(hasta||"").split("-");
          const anioActual=new Date().getFullYear();
          const anioMinCtr=contratos.reduce((min,c)=>{const y=parseInt((c.fechaInicio||"").slice(0,4));return y&&y<min?y:min;},anioActual);
          const aniosOpciones=[];for(let y=Math.min(anioMinCtr,anioActual-2);y<=anioActual+1;y++)aniosOpciones.push(y);
          const setDesde=(a,m)=>setFiltIndice(p=>({...p,desde:`${a}-${m}`}));
          const setHasta=(a,m)=>setFiltIndice(p=>({...p,hasta:`${a}-${m}`}));
          return (
          <div>
            <div style={{marginBottom:"1.25rem"}}>
              <PageHeader
                titulo="Actualización de valores de contrato"
                acciones={
                  <button onClick={()=>setModalVerificacion(true)} style={{...btnG,color:"#8a5a00",border:"0.5px solid #e8cf9a",background:"#fff8ec",fontSize:12,padding:"4px 10px"}}>
                    🔍 Verificar importados{borradoresCount>0?` (${borradoresCount})`:""}
                  </button>
                }
              />
            </div>
            <div style={{...card,marginBottom:14}}>
              <div style={{fontSize:13,fontWeight:600,marginBottom:10}}>ICL — período a aplicar</div>
              <div style={{display:"flex",gap:12,flexWrap:"wrap",alignItems:"flex-end"}}>
                <div>
                  <label style={{fontSize:11,color:"var(--color-text-secondary)",display:"block",marginBottom:3}}>Desde</label>
                  <div style={{display:"flex",gap:4}}>
                    <select value={mesDesde||""} onChange={e=>setDesde(anioDesde,e.target.value)} style={{...inp,width:120}}>
                      {MESES_NOMBRES.map((n,i)=>{const mm=String(i+1).padStart(2,"0");return <option key={mm} value={mm}>{n}</option>;})}
                    </select>
                    <select value={anioDesde||""} onChange={e=>setDesde(e.target.value,mesDesde)} style={{...inp,width:85}}>
                      {aniosOpciones.map(y=><option key={y} value={y}>{y}</option>)}
                    </select>
                  </div>
                </div>
                <div>
                  <label style={{fontSize:11,color:"var(--color-text-secondary)",display:"block",marginBottom:3}}>Hasta</label>
                  <div style={{display:"flex",gap:4}}>
                    <select value={mesHasta||""} onChange={e=>setHasta(anioHasta,e.target.value)} style={{...inp,width:120}}>
                      {MESES_NOMBRES.map((n,i)=>{const mm=String(i+1).padStart(2,"0");return <option key={mm} value={mm}>{n}</option>;})}
                    </select>
                    <select value={anioHasta||""} onChange={e=>setHasta(e.target.value,mesHasta)} style={{...inp,width:85}}>
                      {aniosOpciones.map(y=><option key={y} value={y}>{y}</option>)}
                    </select>
                  </div>
                </div>
                <div style={{background:acum>1?"#e6f5ee":"#FDFAF6",border:`1px solid ${acum>1?"#1a7a4a":"#EDE4D3"}`,borderRadius:8,padding:"8px 14px"}}>
                  <div style={{fontSize:10,color:"#78716C",marginBottom:2}}>Acumulado período</div>
                  <div style={{fontSize:18,fontWeight:700,color:acum>1?"#1a7a4a":"#78716C"}}>+{((acum-1)*100).toFixed(2)}%</div>
                </div>
                {/* Estado del cache + botón de actualización — salvaguardas de cupo (15 req/mes) */}
                {!iclEstado?(
                  <div style={{fontSize:11,color:"#78716C"}}>Cargando estado del índice…</div>
                ):iclEstado.alDia?(
                  <div style={{fontSize:11,color:"#1a7a4a",background:"#e6f5ee",border:"0.5px solid #b8ddc8",borderRadius:7,padding:"7px 12px"}}>
                    ✓ Índice actualizado — último mes: {iclEstado.ultimoMesCacheado}{iclEstado.actualizadoEn?`, cargado el ${new Date(iclEstado.actualizadoEn).toLocaleDateString("es-AR")}`:""}
                  </div>
                ):iclEstado.cupoAgotado?(
                  <div style={{fontSize:11,color:"#7a0c0c",background:"#fceaea",border:"0.5px solid #e8a0a0",borderRadius:7,padding:"7px 12px"}}>
                    ⚠ Cupo mensual de la API casi agotado ({iclEstado.usosEsteMes}/{iclEstado.cupoMensual}) — contactar a Ale
                  </div>
                ):(
                  <button onClick={iclActualizar} disabled={iclActualizando} style={{...btn,opacity:iclActualizando?0.6:1}}>
                    {iclActualizando?"Actualizando…":`Actualizar índice ICL (${iclEstado.usosEsteMes}/${iclEstado.cupoMensual} este mes)`}
                  </button>
                )}
              </div>
              <div style={{fontSize:10,color:"var(--color-text-tertiary)",marginTop:8}}>Fuente: BCRA, vía ARquilerAPI — el valor mensual se cachea en Supabase y no vuelve a pedirse una vez publicado.</div>
            </div>
            <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(300px,1fr))",gap:14,marginBottom:14}}>
              <div style={card}>
                <div style={{fontSize:13,fontWeight:600,marginBottom:10}}>Variaciones por mes — ICL{iclLoadingMeses?" (cargando…)":""}</div>
                <div style={{overflowX:"auto"}}>
                <table style={{width:"100%",borderCollapse:"collapse"}}>
                  <thead><tr>
                    <th style={th}>Mes</th>
                    <th style={{...th,textAlign:"right"}}>Variación</th>
                  </tr></thead>
                  <tbody>
                    {mesesArr.map(m=>(
                      <tr key={m.key}>
                        <td style={td}>{new Date(m.key+"-15").toLocaleString("es-AR",{month:"long",year:"numeric"})}</td>
                        <td style={{...td,textAlign:"right",fontWeight:600,color:m.val!=null?"#1a7a4a":"#A8A29E"}}>{m.val!=null?`+${Number(m.val).toFixed(2)}%`:"Sin dato"}</td>
                      </tr>
                    ))}
                    <tr style={{background:C.primaryBg}}><td style={{...td,fontWeight:700,color:C.primary}}>TOTAL ACUMULADO</td><td style={{...td,textAlign:"right",fontWeight:700,fontSize:14,color:C.primary}}>+{((acum-1)*100).toFixed(2)}%</td></tr>
                  </tbody>
                </table>
                </div>
              </div>
              <div style={{...card,background:"#f0f7ff",border:"0.5px solid #a3c0e8"}}>
                <div style={{fontSize:12,fontWeight:600,color:"#1a4a8a",marginBottom:8}}>ℹ️ Cómo funciona</div>
                <div style={{fontSize:11,color:"#44403C",lineHeight:1.8}}>
                  1. Elegí el período (desde / hasta) para el índice ICL.<br/>
                  2. El sistema calcula el % acumulado del período automáticamente.<br/>
                  3. En la tabla, marcá los contratos a actualizar.<br/>
                  4. Presioná <strong>Aplicar a seleccionados</strong>.<br/>
                  5. El aumento se aplica <strong>solo sobre el monto del alquiler</strong>, no sobre impuestos u otros ítems.<br/>
                  6. Queda registrado en el historial del contrato y aparece en los comprobantes de pago.<br/>
                  7. Para un caso puntual con un índice distinto, usá <strong>Otro valor</strong> en la fila del contrato.
                </div>
              </div>
            </div>
            {otroValorC&&(
              <div style={{...card,marginBottom:14,background:"#fff8ec",border:"0.5px solid #e8cf9a"}}>
                <div style={{fontSize:12,fontWeight:600,color:"#8A5A00",marginBottom:8}}>Otro valor — {getInquilinoNombre(otroValorC.inquilinoId)} / {getPropiedadDir(otroValorC.propiedadId)}</div>
                <div style={{display:"flex",gap:8,flexWrap:"wrap",alignItems:"flex-end"}}>
                  <div><label style={{fontSize:10,display:"block",marginBottom:2}}>Índice / fuente</label><input value={otroValorEntry.indice} onChange={e=>setOtroValorEntry(p=>({...p,indice:e.target.value}))} style={{...inp,width:160}} placeholder="Ej: UVA, CAC, acuerdo particular…"/></div>
                  <div><label style={{fontSize:10,display:"block",marginBottom:2}}>% de ajuste</label><input type="number" step="0.01" value={otroValorEntry.pct} onChange={e=>setOtroValorEntry(p=>({...p,pct:e.target.value}))} style={{...inp,width:90}} placeholder="4.5"/></div>
                  <div style={{flex:"1 1 180px"}}><label style={{fontSize:10,display:"block",marginBottom:2}}>Nota</label><input value={otroValorEntry.nota} onChange={e=>setOtroValorEntry(p=>({...p,nota:e.target.value}))} style={{...inp,width:"100%"}} placeholder="Opcional"/></div>
                  <button onClick={aplicarOtroValor} style={btn}>Aplicar a este contrato</button>
                  <button onClick={()=>{setOtroValorContrato(null);setOtroValorEntry({indice:"",pct:"",nota:""});}} style={{...btnG,border:"0.5px solid #EDE4D3",background:"#FDFAF6"}}>Cancelar</button>
                </div>
              </div>
            )}
            <div style={card}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:12,flexWrap:"wrap",gap:8}}>
                <div style={{fontSize:13,fontWeight:600}}>Contratos activos
                  {selContratos.length>0&&<span style={{marginLeft:8,fontSize:11,background:C.primaryBg,color:C.primary,padding:"2px 8px",borderRadius:4,border:`0.5px solid ${C.primaryBorder}`}}>{selContratos.length} seleccionado(s)</span>}
                </div>
                <div style={{display:"flex",gap:8}}>
                  <button onClick={()=>setSelContratos(selContratos.length===ctActFiltrados.length?[]:ctActFiltrados.map(c=>c.id))} style={{...btnG,border:"0.5px solid #EDE4D3",background:"#FDFAF6",fontSize:11}}>
                    {selContratos.length===ctActFiltrados.length?"Deseleccionar todo":"Seleccionar todo"}
                  </button>
                  <button onClick={aplicarASeleccionados} disabled={!selContratos.length||acum<=1} style={{...btn,opacity:(!selContratos.length||acum<=1)?0.5:1}}>
                    ✓ Aplicar +{((acum-1)*100).toFixed(1)}% a seleccionados
                  </button>
                </div>
              </div>
              <div style={{display:"flex",gap:8,flexWrap:"wrap",marginBottom:12}}>
                <select value={filtIndiceProp.propietario} onChange={e=>setFiltIndiceProp({propietario:e.target.value,propiedad:""})} style={{...sel,width:180}}>
                  <option value="">Todos los propietarios</option>
                  {propietarios.map(p=><option key={p.id} value={p.id}>{p.nombre}</option>)}
                </select>
                <select value={filtIndiceProp.propiedad} onChange={e=>setFiltIndiceProp(p=>({...p,propiedad:e.target.value}))} style={{...sel,width:220}}>
                  <option value="">Todas las propiedades</option>
                  {propiedadesFiltroIdx.filter(p=>!p.esEdificio).map(p=><option key={p.id} value={p.id}>{dirCompleta(p)}</option>)}
                </select>
                {(filtIndiceProp.propietario||filtIndiceProp.propiedad)&&<button onClick={()=>setFiltIndiceProp({propietario:"",propiedad:""})} style={{...btnG,color:C.primary}}>✕ Limpiar</button>}
              </div>
              {ctActFiltrados.length===0?<p style={{fontSize:12,color:"var(--color-text-secondary)",textAlign:"center",padding:"1.5rem"}}>{ctAct.length===0?"No hay contratos activos.":"Ningún contrato activo coincide con el filtro."}</p>:(
                <div style={{overflowX:"auto"}}>
                <table style={{width:"100%",borderCollapse:"collapse"}}>
                  <thead><tr>
                    <th style={{...th,width:28,padding:"7px 8px"}}></th>
                    <th style={{...th,padding:"7px 8px"}}>Inquilino / Propiedad</th>
                    <th style={{...th,padding:"7px 8px"}}>Inicio / Período</th>
                    <th style={{...th,padding:"7px 8px"}}>Próxima actualiz.</th>
                    <th style={{...th,textAlign:"right",padding:"7px 8px"}}>Monto actual</th>
                    <th style={{...th,textAlign:"right",color:"#1a7a4a",padding:"7px 8px"}}>% período</th>
                    <th style={{...th,textAlign:"right",color:"#1a7a4a",padding:"7px 8px"}}>Nuevo monto</th>
                    <th style={{...th,width:34,padding:"7px 4px"}}></th>
                  </tr></thead>
                  <tbody>
                    {ctActFiltrados.map(c=>{
                      const isSel=selContratos.includes(c.id);
                      const prox=proximaAct(c);const vencida=prox<=hoy2;
                      const base=montoBase(c);const nv=Math.round(base*acum);
                      const hist=c.historialAumentos||[];
                      const yaDuplic=yaActualizadoEnPeriodo(c);
                      return(
                        <tr key={c.id} style={{background:isSel?C.primaryBg:"transparent",opacity:1}}>
                          <td style={{...td,textAlign:"center",cursor:"pointer",padding:"6px 8px"}} onClick={()=>setSelContratos(p=>p.includes(c.id)?p.filter(x=>x!==c.id):[...p,c.id])}><input type="checkbox" checked={isSel} onChange={()=>{}} style={{cursor:"pointer"}}/></td>
                          <td style={{...td,cursor:"pointer",padding:"6px 8px"}} onClick={()=>setSelContratos(p=>p.includes(c.id)?p.filter(x=>x!==c.id):[...p,c.id])}>
                            <div style={{display:"flex",alignItems:"center",gap:6,flexWrap:"wrap"}}>
                              <span style={{fontWeight:500,fontSize:12}}>{getInquilinoNombre(c.inquilinoId)}</span>
                              <span style={{fontSize:10,padding:"1px 6px",borderRadius:4,background:(c.indice||"ICL")===tipo?C.primaryBg:"#FDFAF6",color:(c.indice||"ICL")===tipo?C.primary:"#78716C",border:`0.5px solid ${(c.indice||"ICL")===tipo?C.primaryBorder:"#EDE4D3"}`}}>{c.indice||"ICL"}</span>
                            </div>
                            <div style={{fontSize:11,color:"#78716C"}}>{getPropiedadDir(c.propiedadId)}</div>
                            {hist.length>0&&<div style={{fontSize:10,color:C.primary,marginTop:2}}>↑ {hist.length} aumento(s) previo(s)</div>}
                            {yaDuplic&&<div style={{fontSize:10,color:"#8A5A00",marginTop:2,fontWeight:600}}>⚠ Ya actualizado en este período</div>}
                          </td>
                          <td style={{...td,fontSize:11,padding:"6px 8px"}}>{fmtDate(c.fechaInicio)}<br/><span style={{color:"#78716C"}}>{pmap[c.periodoActualizacion]||"trimestral"}</span></td>
                          <td style={{...td,padding:"6px 8px"}}><span style={{fontSize:11,color:vencida?"#7a0c0c":"#1a7a4a",fontWeight:vencida?600:400}}>{prox.toLocaleDateString("es-AR",{day:"2-digit",month:"2-digit",year:"numeric"})}{vencida?" ⚠":""}</span></td>
                          <td style={{...td,textAlign:"right",padding:"6px 8px"}}>
                            <div style={{fontWeight:500}}>{fmtPesos(base)}</div>
                            <div style={{fontSize:10,color:"#A8A29E"}}>inicial: {fmtPesos(parseFloat(c.montoInicial)||0)}</div>
                          </td>
                          <td style={{...td,textAlign:"right",fontWeight:600,color:acum>1?"#1a7a4a":"#A8A29E",padding:"6px 8px"}}>{acum>1?`+${((acum-1)*100).toFixed(2)}%`:"—"}</td>
                          <td style={{...td,textAlign:"right",fontWeight:700,color:acum>1?"#1a7a4a":"#A8A29E",padding:"6px 8px"}}>{acum>1?fmtPesos(nv):"—"}</td>
                          <td style={{...td,textAlign:"center",padding:"6px 4px"}}>
                            <button onClick={()=>{setOtroValorContrato(c.id);setOtroValorEntry({indice:"",pct:"",nota:""});}} title="Otro valor: cargar un % con índice/fuente libre para este contrato"
                              style={{display:"inline-flex",alignItems:"center",justifyContent:"center",width:24,height:24,padding:0,fontSize:14,lineHeight:1,border:"0.5px solid #e8cf9a",borderRadius:6,background:"#fff8ec",color:"#8A5A00",cursor:"pointer"}}>±</button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                </div>
              )}
              {acum<=1&&<div style={{fontSize:11,color:"#78716C",textAlign:"center",marginTop:8,padding:"8px",background:"#FDFAF6",borderRadius:6}}>⚠ El período seleccionado no tiene variación cacheada todavía — probá actualizar el índice o ajustá el rango. Para un caso puntual, usá <strong>Otro valor</strong>.</div>}
            </div>
          </div>);
        })()}

        {screen==="alq_docs"&&(
          <div>
            <div style={{marginBottom:"1.25rem"}}><PageHeader titulo="Documentos" /></div>
            <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(300px,1fr))",gap:14}}>
              <div style={card}>
                <div style={{fontSize:13,fontWeight:600,marginBottom:10}}>Contratos ({contratos.length})</div>
                {contratos.length===0?<p style={{fontSize:12,color:"var(--color-text-secondary)"}}>Sin contratos.</p>:(
                  <div style={{display:"flex",flexDirection:"column",gap:7}}>
                    {contratos.map(c=>(
                      <div key={c.id} style={{display:"flex",justifyContent:"space-between",alignItems:"center",flexWrap:"wrap",padding:"8px 10px",background:"var(--color-background-secondary)",borderRadius:7,gap:8}}>
                        <div style={{minWidth:0,flex:"1 1 160px",overflow:"hidden"}}><div style={{fontSize:12,fontWeight:500,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{getInquilinoNombre(c.inquilinoId)} — {getPropiedadDir(c.propiedadId)}</div><div style={{fontSize:10,fontFamily:"monospace",color:C.primary,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{c.docId}</div></div>
                        <div style={{display:"flex",gap:6,alignItems:"center",flexShrink:0}}><AlqPill status={c.estado||"Borrador"}/><button onClick={()=>setModalDocViewer({tipo:"contrato",data:c})} style={{fontSize:11,padding:"3px 8px",cursor:"pointer",borderRadius:5,color:C.primary,background:C.primaryBg,border:`0.5px solid ${C.primaryBorder}`,flexShrink:0}}>PDF</button></div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div style={card}>
                <div style={{fontSize:13,fontWeight:600,marginBottom:10}}>Liquidaciones ({liquidaciones.length})</div>
                {liquidaciones.length===0?<p style={{fontSize:12,color:"var(--color-text-secondary)"}}>Sin liquidaciones.</p>:(
                  <div style={{display:"flex",flexDirection:"column",gap:7}}>
                    {liquidaciones.map(l=>(
                      <div key={l.id} style={{display:"flex",justifyContent:"space-between",alignItems:"center",flexWrap:"wrap",padding:"8px 10px",background:"var(--color-background-secondary)",borderRadius:7,gap:8}}>
                        <div style={{minWidth:0,flex:"1 1 140px",overflow:"hidden"}}><div style={{fontSize:12,fontWeight:500,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{getPropietarioNombre(l.propietarioId)} — {l.periodo}</div><div style={{fontSize:10,fontFamily:"monospace",color:C.primary,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{l.docId}</div></div>
                        <div style={{display:"flex",gap:6,alignItems:"center",flexShrink:0}}><span style={{fontSize:12,fontWeight:600,color:"#1a7a4a",whiteSpace:"nowrap"}}>{fmtPesos(l.neto)}</span><button onClick={()=>setModalDocViewer({tipo:"liquidacion",data:l})} style={{fontSize:11,padding:"3px 8px",cursor:"pointer",borderRadius:5,color:C.primary,background:C.primaryBg,border:`0.5px solid ${C.primaryBorder}`,flexShrink:0}}>PDF</button></div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}


        {screen==="alq_reportes"&&(()=>{
          const pf=pagos.filter(p=>{
            if(p.estado!=="Pagado")return false;
            if(filtRep.desde&&p.periodo<filtRep.desde)return false;
            if(filtRep.hasta&&p.periodo>filtRep.hasta)return false;
            if(filtRep.inquilino){const c=contratos.find(ct=>String(ct.id)===String(p.contratoId));if(!c||String(c.inquilinoId)!==filtRep.inquilino)return false;}
            if(filtRep.propietario){const c=contratos.find(ct=>String(ct.id)===String(p.contratoId));if(!c||String(c.propietarioId)!==filtRep.propietario)return false;}
            if(filtRep.propiedad){const c=contratos.find(ct=>String(ct.id)===String(p.contratoId));if(!c||String(c.propiedadId)!==filtRep.propiedad)return false;}
            return true;
          });
          const totalRec=pf.reduce((a,p)=>a+(parseFloat(p.totalCobrado)||0),0);
          // Mismo criterio que el dashboard: honorarios reales por contrato, no 9% fijo.
          const honorariosPf=pf.reduce((a,p)=>{
            const c=contratos.find(ct=>String(ct.id)===String(p.contratoId));
            const pct=parseFloat(c?.pctHonorarios)||9;
            return a+(parseFloat(p.totalCobrado)||0)*pct/100;
          },0);
          const pctHonorariosPromedioPf=totalRec>0?(honorariosPf/totalRec*100):null;
          const tasaCobro=pagos.length>0?(pagos.filter(p=>p.estado==="Pagado").length/pagos.length*100):0;
          return (<div>
            <div style={{marginBottom:"1.25rem"}}>
              <PageHeader titulo="Reportes de cartera" />
            </div>
            <div style={{...card,display:"flex",gap:12,flexWrap:"wrap",marginBottom:14,padding:"12px 14px"}}>
              <div><label style={{fontSize:11,color:"var(--color-text-secondary)",display:"block",marginBottom:3}}>Desde</label><input type="month" value={filtRep.desde} onChange={e=>setFiltRep(p=>({...p,desde:e.target.value}))} style={{...inp,width:140}}/></div>
              <div><label style={{fontSize:11,color:"var(--color-text-secondary)",display:"block",marginBottom:3}}>Hasta</label><input type="month" value={filtRep.hasta} onChange={e=>setFiltRep(p=>({...p,hasta:e.target.value}))} style={{...inp,width:140}}/></div>
              <div><label style={{fontSize:11,color:"var(--color-text-secondary)",display:"block",marginBottom:3}}>Propietario</label><select value={filtRep.propietario} onChange={e=>setFiltRep(p=>({...p,propietario:e.target.value}))} style={{...sel,width:160}}><option value="">Todos</option>{propietarios.map(p=><option key={p.id} value={p.id}>{p.nombre}</option>)}</select></div>
              <div><label style={{fontSize:11,color:"var(--color-text-secondary)",display:"block",marginBottom:3}}>Inquilino</label><select value={filtRep.inquilino} onChange={e=>setFiltRep(p=>({...p,inquilino:e.target.value}))} style={{...sel,width:160}}><option value="">Todos</option>{inquilinos.map(i=><option key={i.id} value={i.id}>{i.nombre}</option>)}</select></div>
              <div><label style={{fontSize:11,color:"var(--color-text-secondary)",display:"block",marginBottom:3}}>Propiedad</label><select value={filtRep.propiedad} onChange={e=>setFiltRep(p=>({...p,propiedad:e.target.value}))} style={{...sel,width:160}}><option value="">Todas</option>{propiedades.map(p=><option key={p.id} value={p.id}>{dirCompleta(p)}</option>)}</select></div>
              {(filtRep.desde||filtRep.hasta||filtRep.propietario||filtRep.inquilino||filtRep.propiedad)&&<div style={{display:"flex",alignItems:"flex-end"}}><button onClick={()=>setFiltRep({desde:"",hasta:"",propietario:"",inquilino:"",propiedad:""})} style={{...btnG,color:C.primary}}>✕ Limpiar</button></div>}
            </div>
            <div style={{...grid3,marginBottom:16}}>
              <AlqKPI label="Recaudación filtrada" value={fmtPesos(totalRec)} sub={`${pf.length} pagos`} borderColor={C.primary}/>
              <AlqKPI label="Honorarios" value={fmtPesos(honorariosPf)} sub={pctHonorariosPromedioPf!=null?`${pctHonorariosPromedioPf.toFixed(1)}% promedio`:"Sin datos"} borderColor="#1a7a4a"/>
              <AlqKPI label="Tasa de cobro" value={tasaCobro.toFixed(1)+"%"} sub={`${pagos.filter(p=>p.estado==="Pagado").length} de ${pagos.length} pagos`} borderColor="#1a4a8a"/>
            </div>
            <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(300px,1fr))",gap:14}}>
              <div style={card}>
                <div style={{fontSize:13,fontWeight:600,marginBottom:10}}>Distribución de estados</div>
                {[
                  {label:"Contratos vigentes",val:contratos.filter(c=>c.estado==="Vigente").length,color:"#1a7a4a",bg:"#e6f5ee"},
                  {label:"Pagos al día",val:pagos.filter(p=>p.estado==="Pagado").length,color:"#1a7a4a",bg:"#e6f5ee"},
                  {label:"Pagos pendientes",val:pagos.filter(p=>p.estado==="Pendiente").length,color:"#8a5a00",bg:"#fff3d6"},
                  {label:"Con saldo pendiente",val:pagos.filter(p=>p.estado==="Saldo pendiente").length,color:"#8a5a00",bg:"#fff3d6"},
                  {label:"Morosos",val:pagos.filter(p=>p.estado==="Moroso").length,color:C.primary,bg:C.primaryBg},
                  {label:"Contratos por vencer (60d)",val:vencen60d,color:"#1a4a8a",bg:"#e8f0fa"},
                ].map(r=>(
                  <div key={r.label} style={{display:"flex",justifyContent:"space-between",padding:"7px 0",borderBottom:"0.5px solid var(--color-border-tertiary)",fontSize:12}}>
                    <span style={{color:"var(--color-text-secondary)"}}>{r.label}</span>
                    <span style={{fontWeight:600,padding:"1px 8px",background:r.bg,color:r.color,borderRadius:4}}>{r.val}</span>
                  </div>
                ))}
              </div>
              <div style={card}>
                <div style={{fontSize:13,fontWeight:600,marginBottom:10}}>Recaudación por propietario</div>
                {propietarios.length===0?<p style={{fontSize:12,color:"var(--color-text-secondary)"}}>Sin datos.</p>:propietarios.map(pr=>{
                  const pagosP=pf.filter(p=>{const c=contratos.find(ct=>String(ct.id)===String(p.contratoId));return c&&String(c.propietarioId)===String(pr.id);});
                  const total=pagosP.reduce((a,p)=>a+(parseFloat(p.totalCobrado)||0),0);
                  const cp=contratos.filter(c=>String(c.propietarioId)===String(pr.id));
                  return (<div key={pr.id} style={{display:"flex",justifyContent:"space-between",padding:"7px 0",borderBottom:"0.5px solid var(--color-border-tertiary)",fontSize:12}}>
                    <div><div style={{fontWeight:500}}>{pr.nombre}</div><div style={{fontSize:10,color:"var(--color-text-tertiary)"}}>{cp.length} contrato{cp.length!==1?"s":""}</div></div>
                    <strong style={{color:C.primary}}>{fmtPesos(total)}</strong>
                  </div>);
                })}
              </div>
            </div>
          </div>);
        })()}

        {screen==="alq_config"&&isAdmin&&(
          <div>
            <div style={{marginBottom:"1.25rem"}}>
              <PageHeader
                titulo="⚙ Configuración del módulo"
                acciones={<span style={{fontSize:11,color:"var(--color-text-tertiary)",background:C.primaryBg,padding:"3px 10px",borderRadius:20,border:`0.5px solid ${C.primaryBorder}`}}>Solo administradores</span>}
              />
            </div>

            <ConfigPlantillas
              plantillas={plantillas}
              setPlantillas={setPlantillas}
              plantillasUrls={plantillasUrls}
              setPlantillasUrls={setPlantillasUrls}
              docFormats={docFormats}
              setDocFormats={setDocFormats}
              notify={notify}
              mostrarFactores={false}
              tenantId={tenantId}
            />

            <div style={{...card,marginTop:14,background:"var(--color-background-secondary)"}}>
              <h3 style={{fontSize:13,fontWeight:500,margin:"0 0 8px"}}>ℹ️ Estado del módulo</h3>
              <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,fontSize:12}}>
                {[
                  ["Contratos",String(contratos.length)],["Propietarios",String(propietarios.length)],
                  ["Inquilinos",String(inquilinos.length)],["Propiedades",String(propiedades.length)],
                  ["Pagos registrados",String(pagos.length)],["Liquidaciones",String(liquidaciones.length)],
                  ["Contratos vigentes",String(contratos.filter(c=>c.estado==="Vigente").length)],
                  ["Por vencer (60d)",String(contratos.filter(c=>c.estado==="Vence 60d").length)],
                ].map(([k,v])=>(
                  <div key={k} style={{display:"flex",justifyContent:"space-between",padding:"6px 0",borderBottom:"0.5px solid var(--color-border-tertiary)"}}>
                    <span style={{color:"var(--color-text-secondary)"}}>{k}</span>
                    <strong style={{color:C.primary}}>{v}</strong>
                  </div>
                ))}
              </div>
            </div>

            {/* ── Bot WhatsApp config (embedded) ─────────────────── */}
            {whatsappHabilitado && <BotConfigSection
              botConfig={botConfig}
              setBotConfig={setBotConfig}
              savingBot={savingBot}
              setSavingBot={setSavingBot}
              agents={sharedState.agentes || []}
              notify={notify}
              C={C}
              card={card}
              btn={btn}
              BOT_CFG_DEF={BOT_CFG_DEF}
            />}
          </div>
        )}

        {/* ═══════════════════════════════════════════════════════
            MÓDULO 8: RECLAMOS
        ═══════════════════════════════════════════════════════ */}
        {screen==="alq_reclamos"&&(()=>{
          const TIPOS_REC   = ["Filtración","Plomería","Gas","Electricidad","Estructura","Administración","Otro"];
          const ESTADOS_REC = ["Nuevo","En gestión","Resuelto","Cerrado"];
          const PRIOR_REC   = ["Urgente","Alta","Normal","Baja"];
          const PRIOR_COLOR = {Urgente:{bg:"#FCEAEA",color:C.primary,border:C.primaryBorder},Alta:{bg:"#FFF3D6",color:"#8A5A00",border:"#e6c87a"},Normal:{bg:"#e8f0fa",color:"#1a4a8a",border:"#a3c0e8"},Baja:{bg:"#FDFAF6",color:"#78716C",border:"#EDE4D3"}};
          const EST_COLOR   = {Nuevo:{bg:"#FCEAEA",color:C.primary},["En gestión"]:{bg:"#FFF3D6",color:"#8A5A00"},Resuelto:{bg:"#e6f5ee",color:"#1a7a4a"},Cerrado:{bg:"#FDFAF6",color:"#78716C"}};

          const recFiltrados = reclamos.filter(r=>(
            (!filtReclamos.estado    || r.estado===filtReclamos.estado) &&
            (!filtReclamos.prioridad || r.prioridad===filtReclamos.prioridad) &&
            (!filtReclamos.asignado  || r.asignadoA===filtReclamos.asignado) &&
            (!filtReclamos.propiedad || String(r.propiedadId)===filtReclamos.propiedad) &&
            (!filtReclamos.origen    || r.origen===filtReclamos.origen)
          )).sort((a,b)=>{
            const po=["Urgente","Alta","Normal","Baja"];
            return (po.indexOf(a.prioridad)-po.indexOf(b.prioridad))||(b.fechaRegistro||"").localeCompare(a.fechaRegistro||"");
          });

          const urgentesAbiertos = reclamos.filter(r=>r.prioridad==="Urgente"&&r.estado!=="Resuelto"&&r.estado!=="Cerrado").length;
          const nuevosPortal = reclamos.filter(r=>r.origen==="portal"&&r.estado==="Nuevo").length;

          return (
          <div>
            <div style={{marginBottom:"1.25rem"}}>
              <PageHeader
                titulo="🔧 Reclamos"
                bajada="Gestión de incidencias y reclamos de inquilinos"
                acciones={<button onClick={()=>setModalReclamo({})} style={btn}>+ Nuevo reclamo</button>}
              />
            </div>

            {/* KPIs */}
            <div style={{...grid4,marginBottom:14}}>
              <AlqKPI label="Total reclamos" value={reclamos.length} sub={`${reclamos.filter(r=>r.estado==="Nuevo").length} nuevos${nuevosPortal>0?` · ${nuevosPortal} del portal`:""}`} borderColor={C.primary} badge={nuevosPortal>0?`🔔 ${nuevosPortal} del portal sin atender`:undefined} badgeColor={nuevosPortal>0?"warn":undefined}/>
              <AlqKPI label="Urgentes abiertos" value={urgentesAbiertos} sub="requieren atención inmediata" borderColor={urgentesAbiertos>0?C.primary:"#EDE4D3"} badge={urgentesAbiertos>0?"⚠ Atender":undefined} badgeColor={urgentesAbiertos>0?"danger":undefined}/>
              <AlqKPI label="En gestión" value={reclamos.filter(r=>r.estado==="En gestión").length} sub="en proceso" borderColor="#c9a84c"/>
              <AlqKPI label="Resueltos" value={reclamos.filter(r=>r.estado==="Resuelto"||r.estado==="Cerrado").length} sub="total histórico" borderColor="#1a7a4a"/>
            </div>

            {/* Filtros */}
            <div style={{...card,display:"flex",gap:8,flexWrap:"wrap",marginBottom:12,padding:"10px 14px"}}>
              <select value={filtReclamos.estado} onChange={e=>setFiltReclamos(p=>({...p,estado:e.target.value}))} style={{...sel,width:140}}>
                <option value="">Todos los estados</option>
                {ESTADOS_REC.map(o=><option key={o}>{o}</option>)}
              </select>
              <select value={filtReclamos.prioridad} onChange={e=>setFiltReclamos(p=>({...p,prioridad:e.target.value}))} style={{...sel,width:130}}>
                <option value="">Toda prioridad</option>
                {PRIOR_REC.map(o=><option key={o}>{o}</option>)}
              </select>
              <select value={filtReclamos.propiedad} onChange={e=>setFiltReclamos(p=>({...p,propiedad:e.target.value}))} style={{...sel,width:190}}>
                <option value="">Todas las propiedades</option>
                {propiedades.map(p=><option key={p.id} value={p.id}>{dirCompleta(p)}</option>)}
              </select>
              <select value={filtReclamos.origen||""} onChange={e=>setFiltReclamos(p=>({...p,origen:e.target.value}))} style={{...sel,width:150}}>
                <option value="">Todos los orígenes</option>
                <option value="portal">🌐 Desde el portal</option>
              </select>
              {/* Filtro asignado a */}
              {(()=>{
                const asignadosUnicos = [...new Set(reclamos.map(r=>r.asignadoA).filter(Boolean))];
                return asignadosUnicos.length > 0 ? (
                  <select value={filtReclamos.asignado} onChange={e=>setFiltReclamos(p=>({...p,asignado:e.target.value}))} style={{...sel,width:160}}>
                    <option value="">Todos los asignados</option>
                    {asignadosUnicos.map(a=><option key={a} value={a}>{a}</option>)}
                  </select>
                ) : null;
              })()}
              {(filtReclamos.estado||filtReclamos.prioridad||filtReclamos.propiedad||filtReclamos.asignado||filtReclamos.origen)&&(
                <button onClick={()=>setFiltReclamos({estado:"",prioridad:"",asignado:"",propiedad:"",origen:""})} style={{...btnG,color:C.primary}}>✕ Limpiar</button>
              )}
            </div>

            {recFiltrados.length===0?(
              <div style={{...card,textAlign:"center",padding:"3rem",color:"var(--color-text-secondary)",fontSize:13}}>
                <div style={{fontSize:32,marginBottom:8}}>🔧</div>
                <p style={{margin:0}}>No hay reclamos{Object.values(filtReclamos).some(Boolean)?" con esos filtros":""} registrados.</p>
                <button onClick={()=>setModalReclamo({})} style={{...btn,marginTop:14}}>+ Registrar primer reclamo</button>
              </div>
            ):(
              <div style={{display:"flex",flexDirection:"column",gap:10}}>
                {recFiltrados.map(r=>{
                  const inq=inquilinos.find(i=>String(i.id)===String(r.inquilinoId));
                  const prop=propiedades.find(p=>String(p.id)===String(r.propiedadId));
                  const pc=PRIOR_COLOR[r.prioridad]||PRIOR_COLOR.Normal;
                  const ec=EST_COLOR[r.estado]||EST_COLOR.Nuevo;
                  const waNum=inq?.telefonoWA||inq?.telefono||"";
                  const waMsgReclamo=`Hola ${inq?.nombre?.split(" ")[0]||""}! Te contactamos respecto a su reclamo (#${r.id}) — ${r.descripcion?.slice(0,80)||""}`;
                  return (
                  <div key={r.id} style={{...card,padding:0,overflow:"hidden",borderLeft:`4px solid ${pc.color}`,...(r.origen==="portal"&&r.estado==="Nuevo"?{background:"#FFFBF0",boxShadow:"0 0 0 1.5px #e6c87a"}:{})}}>
                    <div style={{display:"flex",alignItems:"flex-start",gap:12,padding:"12px 16px",flexWrap:"wrap"}}>
                      {/* Prioridad + Estado */}
                      <div style={{display:"flex",flexDirection:"column",gap:5,minWidth:80}}>
                        <span style={{fontSize:10,fontWeight:700,padding:"2px 8px",borderRadius:4,background:pc.bg,color:pc.color,border:`0.5px solid ${pc.border}`,textAlign:"center"}}>{r.prioridad}</span>
                        <span style={{fontSize:10,padding:"2px 8px",borderRadius:4,background:ec.bg,color:ec.color,textAlign:"center",fontWeight:500}}>{r.estado}</span>
                      </div>
                      {/* Tipo + Descripción */}
                      <div style={{flex:1,minWidth:180}}>
                        <div style={{display:"flex",gap:6,alignItems:"center",marginBottom:3}}>
                          <span style={{fontSize:12,fontWeight:700,color:C.primary}}>{r.tipo||"Otro"}</span>
                          <span style={{fontSize:10,color:"var(--color-text-tertiary)"}}># {r.id}</span>
                          {r.origen==="portal"&&<span style={{fontSize:10,fontWeight:700,padding:"1px 7px",borderRadius:10,background:"#FFF3D6",color:"#8A5A00",border:"0.5px solid #e6c87a"}}>🌐 Portal{r.estado==="Nuevo"?" · nuevo":""}</span>}
                        </div>
                        <div style={{fontSize:12,color:"var(--color-text-primary)",lineHeight:1.5,marginBottom:4}}>{r.descripcion||"—"}</div>
                        {r.respuestaAgente&&<div style={{fontSize:11,color:"#1a7a4a",padding:"4px 8px",background:"#F2FAF6",borderRadius:4,borderLeft:"2px solid #1a7a4a",marginBottom:4}}><strong>Respuesta visible en el portal:</strong> {r.respuestaAgente}</div>}
                        {r.notas&&<div style={{fontSize:11,color:"var(--color-text-secondary)",fontStyle:"italic",padding:"4px 8px",background:"#FDFAF6",borderRadius:4,borderLeft:"2px solid #EDE4D3"}}><strong style={{fontStyle:"normal"}}>Nota interna:</strong> {r.notas}</div>}
                      </div>
                      {/* Inquilino / Propiedad */}
                      <div style={{minWidth:160}}>
                        <div style={{fontSize:12,fontWeight:500}}>{inq?.nombre||"—"}</div>
                        <div style={{fontSize:11,color:"var(--color-text-secondary)"}}>{dirCompleta(prop)}</div>
                        <div style={{fontSize:10,color:"var(--color-text-tertiary)",marginTop:2}}>Registrado: {r.fechaRegistro||"—"}</div>
                        {r.asignadoA&&<div style={{fontSize:10,color:"var(--color-text-secondary)",marginTop:1}}>Asignado a: {r.asignadoA}</div>}
                        {r.creadoPor&&<div style={{fontSize:10,color:"var(--color-text-tertiary)",marginTop:1}}>Creado por: {r.creadoPor}</div>}
                      </div>
                      {/* Acciones */}
                      <div style={{display:"flex",gap:5,flexWrap:"wrap",alignItems:"flex-start",flexShrink:0}}>
                        <button onClick={()=>setModalReclamo({editing:r})} style={{...btnG,fontSize:11,padding:"3px 8px"}}>✏ Editar</button>
                        <WABtn disabled={!waNum} onClick={()=>abrirWA(inq?.nombre,waNum,waMsgReclamo)}/>
                        {r.estado!=="Resuelto"&&r.estado!=="Cerrado"&&(
                          <button onClick={()=>{
                            const nota=window.prompt(`Comentario de resolución para el reclamo #${r.id} (opcional).\nEl inquilino o propietario lo va a ver en el portal:`, r.respuestaAgente||"");
                            if (nota!==null) resolverReclamo(r,nota);
                          }} style={{...btnG,fontSize:11,padding:"3px 8px",background:"#e6f5ee",color:"#1a7a4a",border:"0.5px solid #a3d9b8"}}>✔ Resolver</button>
                        )}
                      </div>
                    </div>
                  </div>);
                })}
              </div>
            )}
          </div>);
        })()}



    </div>
    </div>{/* alq-main */}
    </div>{/* alq-shell */}

      {/* 🔔 Panel de agenda */}
      {agendaOpen && tenantId && (
        <RecordatoriosPanel
          tenantId={tenantId}
          agentEmail={agent?.email}
          agentNombre={agent?.name}
          agentTgId={agent?.telegram_chat_id || null}
          moduloOrigen="alquileres"
          backendUrl={null}
          onClose={() => setAgendaOpen(false)}
        />
      )}
    </>
  );
}

// ─── Exportación del módulo ────────────────────────────────────────────────────
// AlquileresApp recibe { agent, onExit, config }
// config puede incluir logoUrl, isAdmin, plantillas, docFormats, etc.
export default function ModuloAlquileres({ agent, onExit, config = {}, whatsappHabilitado = true, sharedState = {}, onEvent = () => {} }) {
  const {
    logoUrl       = null,
    isAdmin       = agent?.role === "admin" || agent?.role === "superadmin",
    contacto      = null,
    plantillas    = { tasacion: null, contrato: null, recibo: null, liquidacion: null },
    setPlantillas = () => {},
    plantillasUrls = { tasacion: null, contrato: null, recibo: null, liquidacion: null },
    setPlantillasUrls = () => {},
    docFormats    = { tasacion: "word", contrato: "word", recibo: "word", liquidacion: "word" },
    setDocFormats = () => {},
    tenantId      = null,
  } = config;

  return (
    <AlquileresApp
      agent={agent}
      onExit={onExit}
      logoUrl={logoUrl}
      isAdmin={isAdmin}
      contacto={contacto}
      plantillas={plantillas}
      setPlantillas={setPlantillas}
      plantillasUrls={plantillasUrls}
      setPlantillasUrls={setPlantillasUrls}
      docFormats={docFormats}
      setDocFormats={setDocFormats}
      whatsappHabilitado={whatsappHabilitado}
      sharedState={sharedState}
      onEvent={onEvent}
      tenantId={tenantId}
    />
  );
}
