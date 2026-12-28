import { useState, useEffect, useRef, useMemo } from "react";
import { sbFetch, DB, rowsToObj, SB_URL, SB_KEY } from "../shared/supabase.js";
import { C, Logo, HouseIcon, HouseIconSimple, ShareIcon, StatusBadge, PageHeader, injectGlobalStyles } from "../shared/ui.jsx";
import RecordatoriosPanel from "../shared/RecordatoriosPanel.jsx";
// Etapa D (Fase 13): publicaciones web de "Comparables de mercado" como comparables opcionales de la tasación
import { useMercadoWeb, PanelMercadoWeb, esWeb, leyendaWeb, calcSimilitudComp, camposSnapshot } from "./TasacionesMercado.jsx";
// Etapa E (Fase 13): informe con profundidad elegible (bloques, presets, PDF y Word)
import { PanelInforme, InformeDesplegable } from "./InformeTasacionPanel.jsx";
import { tasDataDesdeOp } from "./InformeTasacion.js";

// Inyectar estilos globales (idempotente)
injectGlobalStyles();

// ─── Backend Render — estado global compartido ────────────────────────────────
// Estas definiciones quedaron en ModuloAlquileres por el corte de líneas,
// pero NavBar (dentro de TasaAppInner) las necesita. Se duplican aquí.
// En Fase 2 se mueven a shared/utils.js y se importan desde allí.
// ⚠️ SEGURIDAD: Este backend no tiene autenticación de cliente.
// Para producción: agregar header X-API-Key verificado en el backend.
const BACKEND_URL_GLOBAL = "https://app-gestion-backend-zhsr.onrender.com";

const RenderBackend = {
  status: "unknown",
  lastCallTs: 0,
  _listeners: new Set(),
  notify() { this._listeners.forEach(fn => fn({ status: this.status, lastCallTs: this.lastCallTs })); },
  subscribe(fn) { this._listeners.add(fn); return () => this._listeners.delete(fn); },
  setOnline()  { this.status = "online";  this.lastCallTs = Date.now(); this.notify(); },
  setOffline() { this.status = "offline"; this.notify(); },
  isCold() { return this.lastCallTs === 0 || (Date.now() - this.lastCallTs) > 30000; },
  async warmup(agentName, logFn) {
    try {
      const r = await fetch(BACKEND_URL_GLOBAL + "/health", { signal: AbortSignal.timeout(60000) });
      this.setOnline();
      if (logFn) logFn({ nivel: "info", categoria: "backend", mensaje: "Warm-up Render exitoso", detalle: `HTTP ${r.status}`, agente: agentName });
    } catch(e) {
      this.setOffline();
      if (logFn) logFn({ nivel: "error", categoria: "backend", mensaje: "Warm-up Render falló", detalle: e.message, agente: agentName });
    }
  },
};

function useRenderBackend() {
  const [state, setState] = useState({ status: RenderBackend.status, lastCallTs: RenderBackend.lastCallTs });
  useEffect(() => {
    setState({ status: RenderBackend.status, lastCallTs: RenderBackend.lastCallTs });
    return RenderBackend.subscribe(setState);
  }, []);
  return state;
}

function BackendStatusDot() {
  const { status } = useRenderBackend();
  const color = status === "online" ? "#1A7A4A" : status === "offline" ? "#7A0C0C" : "#A8A29E";
  const label = status === "online" ? "Servidor conectado" : status === "offline" ? "Servidor offline — informar al administrador" : "Estado del servidor desconocido";
  return (
    <div title={label} style={{ width: 8, height: 8, borderRadius: "50%", background: color, flexShrink: 0, boxShadow: status === "online" ? "0 0 0 2px rgba(26,122,74,0.2)" : "none", transition: "background 0.4s" }} />
  );
}

// ─── Componentes compartidos duplicados ──────────────────────────────────────
// ColdStartToast, OfflineModal, PLANTILLAS_CONFIG y ConfigPlantillas estaban
// en ModuloAlquileres por el corte de líneas, pero TasaAppInner los usa.
// Se duplican aquí. En Fase 2 se mueven a shared/.

function ColdStartToast({ onClose }) {
  useEffect(() => { const t = setTimeout(onClose, 6000); return () => clearTimeout(t); }, [onClose]);
  return (
    <div style={{ position: "fixed", bottom: 24, left: "50%", transform: "translateX(-50%)", background: "#FFF3D6", border: "1.5px solid #C9A84C", borderRadius: 12, padding: "12px 20px", zIndex: 9999, display: "flex", alignItems: "center", gap: 12, boxShadow: "0 4px 20px rgba(0,0,0,0.12)", maxWidth: 420, width: "calc(100% - 32px)" }}>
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
      <div style={{ background: "#fff", borderRadius: 16, padding: "2rem", maxWidth: 400, width: "100%", border: "1.5px solid rgba(122,12,12,0.2)", boxShadow: "0 8px 40px rgba(0,0,0,0.15)" }}>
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
      ["{{DOC_ID}}","ID contrato"],["{{ESTADO}}","Estado"],["{{PROPIETARIO}}","Propietario"],
      ["{{DNI_PROPIETARIO}}","DNI propietario"],["{{CUIT_PROPIETARIO}}","CUIT propietario"],
      ["{{CBU_PROPIETARIO}}","CBU propietario"],["{{INQUILINO}}","Inquilino"],
      ["{{DNI_INQUILINO}}","DNI inquilino"],["{{GARANTE}}","Garante"],
      ["{{PROPIEDAD}}","Propiedad completa"],["{{DIR_PROPIEDAD}}","Dirección"],
      ["{{MONTO_INICIAL}}","Alquiler inicial"],["{{MONTO_ACTUAL}}","Alquiler actual"],
      ["{{DEPOSITO}}","Depósito"],["{{HONORARIOS_PCT}}","% honorarios"],
      ["{{HONORARIOS_MTO}}","Monto honorarios"],["{{DIA_VENCIMIENTO}}","Día vencimiento"],
      ["{{FECHA_INICIO}}","Inicio"],["{{FECHA_FIN}}","Fin"],["{{INDICE}}","Índice (ICL/IPC)"],
      ["{{PERIODO_ACT}}","Período actualización"],["{{CLAUSULAS_EXTRA}}","Cláusulas extra"],
      ["{{AGENTE_NOMBRE}}","Agente"],["{{INMOBILIARIA}}","Inmobiliaria"],["{{FECHA_HOY}}","Fecha emisión"],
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
      const r = await fetch(BACKEND_URL_GLOBAL + "/api/health", { signal: AbortSignal.timeout(4000) });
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


// Nota: INIT_AGENTS, share, toTitleCase, Badge, BACKEND_URL_GLOBAL
// se declaran localmente más abajo (código original del monolito).
// No se importan desde shared para evitar colisión de nombres en módulo ESM.

// ─── DATOS DEMO ──────────────────────────────────────────────
const INIT_AGENTS = [
  { id: 1, email: "admin@tasaapp.com",  password: "admin123", name: "Administrador",  role: "admin", activo: true, telefono: "" },
  { id: 2, email: "jperez@inmob.com",   password: "1234",     name: "Juan Pérez",     role: "agent", activo: true, telefono: "" },
  { id: 3, email: "mgarcia@inmob.com",  password: "1234",     name: "María García",   role: "agent", activo: true, telefono: "" },
];

const QUAL_OPTIONS = [
  { label: "Muy inferior", factor: -0.05  },
  { label: "Inferior",     factor: -0.025 },
  { label: "Equivalente",   factor: 0      },
  { label: "Superior",     factor: 0.025  },
  { label: "Muy superior", factor: 0.05   },
];
const QUAL_VARS  = ["Ubicación","Vistas","Calidad constructiva","Distribución","Estacionamiento","Mantenimiento","Equipamiento"];
const TIPOLOGIAS = ["PH","Departamento","Casa","Local","Oficina","Terreno","Otro"];

const defQuals = () => Object.fromEntries(QUAL_VARS.map(v => [v, "Equivalente"]));
const defProp  = () => ({
  id: Date.now(), direccion: "", barrio: "", localidad: "", partido: "", tipologia: "Departamento",
  precio: "", supCubierta: "", supSemicubierta: "", supDescubierta: "",
  supBalcon: "", supTotal: "", antiguedad: "", dormitorios: "", banos: "",
  estacionamiento: "", comentarios: "", qualifications: defQuals(),
  agentId: null, fecha: new Date().toISOString().slice(0, 10), tipo: "base",
  propietarioNombre: "", propietarioContacto: "",
});

const INIT_PROPS = [
  { id:1001, direccion:"Av. Libertador 1450 Piso 3A", barrio:"Palermo",  tipologia:"Departamento", precio:"180000", supCubierta:"75", supSemicubierta:"8",  supDescubierta:"0",  supBalcon:"12", supTotal:"95",  antiguedad:"10", dormitorios:"2", banos:"1", estacionamiento:"1", qualifications:{ Ubicación:"Superior",Vistas:"Superior","Calidad constructiva":"Equivalente",Distribución:"Equivalente",Estacionamiento:"Equivalente",Mantenimiento:"Equivalente",Equipamiento:"Equivalente" }, agentId:2, fecha:"2024-11-15", tipo:"base" },
  { id:1002, direccion:"Thames 850 Piso 2B",           barrio:"Palermo",  tipologia:"Departamento", precio:"155000", supCubierta:"68", supSemicubierta:"0",  supDescubierta:"0",  supBalcon:"10", supTotal:"78",  antiguedad:"20", dormitorios:"2", banos:"1", estacionamiento:"0", qualifications:{ Ubicación:"Equivalente",Vistas:"Equivalente","Calidad constructiva":"Equivalente",Distribución:"Inferior",Estacionamiento:"Inferior",Mantenimiento:"Equivalente",Equipamiento:"Equivalente" }, agentId:2, fecha:"2024-10-20", tipo:"base" },
  { id:1003, direccion:"Uriarte 2100 Piso 4D",         barrio:"Palermo",  tipologia:"Departamento", precio:"210000", supCubierta:"85", supSemicubierta:"10", supDescubierta:"15", supBalcon:"0",  supTotal:"110", antiguedad:"5",  dormitorios:"3", banos:"2", estacionamiento:"1", qualifications:{ Ubicación:"Superior",Vistas:"Equivalente","Calidad constructiva":"Superior",Distribución:"Superior",Estacionamiento:"Equivalente",Mantenimiento:"Superior",Equipamiento:"Equivalente" }, agentId:3, fecha:"2024-12-01", tipo:"base" },
  { id:1004, direccion:"Charcas 4500 Piso 1A",         barrio:"Palermo",  tipologia:"Departamento", precio:"130000", supCubierta:"60", supSemicubierta:"0",  supDescubierta:"0",  supBalcon:"8",  supTotal:"68",  antiguedad:"35", dormitorios:"2", banos:"1", estacionamiento:"0", qualifications:{ Ubicación:"Equivalente",Vistas:"Inferior","Calidad constructiva":"Inferior",Distribución:"Equivalente",Estacionamiento:"Inferior",Mantenimiento:"Inferior",Equipamiento:"Inferior" }, agentId:3, fecha:"2024-09-10", tipo:"base" },
  { id:1005, direccion:"Santa Fe 2890 Piso 5B",        barrio:"Recoleta", tipologia:"Departamento", precio:"220000", supCubierta:"90", supSemicubierta:"0",  supDescubierta:"0",  supBalcon:"18", supTotal:"108", antiguedad:"15", dormitorios:"3", banos:"2", estacionamiento:"1", qualifications:{ Ubicación:"Muy superior",Vistas:"Superior","Calidad constructiva":"Superior",Distribución:"Superior",Estacionamiento:"Equivalente",Mantenimiento:"Superior",Equipamiento:"Equivalente" }, agentId:2, fecha:"2025-01-20", tipo:"base" },
  { id:1006, direccion:"Posadas 1400 Piso 2A",         barrio:"Recoleta", tipologia:"PH",           precio:"310000", supCubierta:"120",supSemicubierta:"20", supDescubierta:"30", supBalcon:"0",  supTotal:"170", antiguedad:"25", dormitorios:"3", banos:"2", estacionamiento:"2", qualifications:{ Ubicación:"Muy superior",Vistas:"Superior","Calidad constructiva":"Equivalente",Distribución:"Superior",Estacionamiento:"Superior",Mantenimiento:"Equivalente",Equipamiento:"Equivalente" }, agentId:3, fecha:"2025-02-05", tipo:"base" },
];

// ─── CÁLCULOS ────────────────────────────────────────────────
const supComp     = p => (parseFloat(p.supCubierta)||0) + (parseFloat(p.supSemicubierta)||0)*0.5 + (parseFloat(p.supDescubierta)||0)*0.2 + (parseFloat(p.supBalcon)||0)*0.33;
const valM2       = p => { const s = supComp(p); return s > 0 ? (parseFloat(p.precio)||0) / s : 0; };
const factorTotal = (q, customFactors) => {
  if (!q) return 0;
  return QUAL_VARS.reduce((a, v) => {
    const label = q[v];
    if (!label) return a;
    // Si hay factores personalizados, los usa; si no, usa QUAL_OPTIONS hardcodeado
    if (customFactors && label in customFactors) return a + (customFactors[label] || 0);
    return a + (QUAL_OPTIONS.find(o => o.label === label)?.factor || 0);
  }, 0);
};
const valM2Comp   = p => valM2(p) * (1 + factorTotal(p.qualifications || {}));

const fmt      = (n, d = 0) => (n == null || n === "") ? "-" : new Intl.NumberFormat("es-AR", { minimumFractionDigits: d, maximumFractionDigits: d }).format(n);
const fmtMoney = n => (n == null || n === "" || isNaN(n)) ? "-" : "USD " + new Intl.NumberFormat("es-AR").format(Math.round(n));

const buildPropText = (p, agentName, agentPhone, contacto) => {
  const lines = [
    `📍 ${p.tipologia} — ${p.direccion}, ${p.barrio}`,
    `💰 Precio: ${fmtMoney(parseFloat(p.precio))}`,
    `📐 Sup. cubierta: ${p.supCubierta||"-"} m²  |  Total: ${p.supTotal||"-"} m²`,
    `🛏 Dorm: ${p.dormitorios||"-"}  |  🚿 Baños: ${p.banos||"-"}  |  🚗 Cocheras: ${p.estacionamiento||"-"}`,
    `📅 ${p.fecha}  |  Val m²: USD ${fmt(valM2(p),0)}/m²`,
  ];
  if (p.comentarios) lines.push(`💬 ${p.comentarios}`);
  lines.push("");
  lines.push("─────────────────────────");
  if (contacto?.inmobiliaria) lines.push(`🏢 ${contacto.inmobiliaria}`);
  if (agentName)               lines.push(`👤 Agente: ${agentName}`);
  if (agentPhone)              lines.push(`📱 ${agentPhone}`);
  if (contacto?.telefono)      lines.push(`📞 ${contacto.telefono}`);
  if (contacto?.email)         lines.push(`✉️  ${contacto.email}`);
  if (contacto?.web)           lines.push(`🌐 ${contacto.web}`);
  return lines.join("\n");
};

const share = async text => {
  if (navigator.share) { try { await navigator.share({ title: "TasaApp", text }); return; } catch {} }
  try { await navigator.clipboard.writeText(text); alert("Copiado al portapapeles"); } catch {}
};

// ─── ESCAPE HTML (anti XSS en generación de PDFs) ────────────
const escapeHtml = (str) =>
  String(str == null ? "" : str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#x27;");

// Helpers que usa el informe por bloques (InformeTasacion.js): son los mismos del cálculo, no se duplican fórmulas
const HELPERS_INFORME = { fmtMoney, fmt, supComp, valM2, factorTotal, defQuals, escapeHtml, esWeb, leyendaWeb };

// ─── PDF TASACIÓN ──────────────────────────────────────────────
// Genera un PDF de la tasación basado en los datos de la operación
/*
 * TAGS DISPONIBLES PARA TEMPLATES DE TASACIÓN
 * ─────────────────────────────────────────────
 * PROPIEDAD (subj.*):
 *   {{direccion}}        subj.direccion
 *   {{barrio}}           subj.barrio
 *   {{localidad}}        subj.localidad
 *   {{partido}}          subj.partido
 *   {{tipologia}}        subj.tipologia
 *   {{supCubierta}}      subj.supCubierta
 *   {{supSemicubierta}}  subj.supSemicubierta
 *   {{supDescubierta}}   subj.supDescubierta
 *   {{supBalcon}}        subj.supBalcon
 *   {{supTotal}}         subj.supTotal
 *   {{supComp}}          supComp(subj) — calculado automáticamente
 *   {{dormitorios}}      subj.dormitorios
 *   {{banos}}            subj.banos
 *   {{estacionamiento}}  subj.estacionamiento
 *   {{antiguedad}}       subj.antiguedad (años)
 *   {{comentarios}}      subj.comentarios
 *
 * RESULTADO (res.*):
 *   {{valorMercado}}     res.vCalc — valor de mercado real (con descuento)
 *   {{valorPublicacion}} res.vPublicacion — precio sugerido para publicar
 *   {{margen1}}          res.v110 — valor real + pct1%
 *   {{margen2}}          res.v120 — valor real + pct2%
 *   {{pct1}}             res.pct1
 *   {{pct2}}             res.pct2
 *   {{m2Promedio}}       res.avg — USD/m² promedio ajustado
 *   {{metodo}}           res.metodo — método de cálculo utilizado
 *   {{descuentoMercado}} res.marketDiscount — factor de ajuste aplicado
 *   {{cantComparables}}  res.sel.length
 *   {{valorSugerido}}    tasData.valorManual — si el agente lo completó
 *
 * AGENTE:
 *   {{agenteNombre}}     agentData.name
 *   {{agenteTelefono}}   agentData.telefono
 *
 * INMOBILIARIA:
 *   {{nombreInmob}}      contactoData.inmobiliaria
 *   {{telefonoInmob}}    contactoData.telefono
 *   {{emailInmob}}       contactoData.email
 *   {{webInmob}}         contactoData.web
 *
 * FECHA:
 *   {{fechaTasacion}}    fecha generada automáticamente
 */
const generateTasacionPDF = (tasData, agentData, contactoData, qualFactors = DEFAULT_FACTORS) => {
  const subj = tasData.subj || {};
  const res  = tasData.res  || {};
  const pct1 = res.pct1 || 10;
  const pct2 = res.pct2 || 20;
  const fecha = new Date().toLocaleDateString("es-AR", { day:"2-digit", month:"long", year:"numeric" });
  const pctMD = Math.round((res.marketDiscount || 0) * 100);
  const metodoLabel = { simple: "Promedio simple", similitud: "Ponderado por similitud",
                        pesos: "Pesos por variable", combinado: "Combinado" }[res.metodo] || "Estándar";

  // Construir HTML para el PDF
  const html = `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"/>
  <style>
    @import url('https://fonts.googleapis.com/css2?family=Raleway:wght@300;400;500;600;700&family=DM+Serif+Display&display=swap');
    *{box-sizing:border-box;margin:0;padding:0}
    body{font-family:'Raleway',sans-serif;color:#1A1A1A;background:white;padding:0}
    .page{max-width:800px;margin:0 auto;padding:40px 48px}
    .header{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:36px;padding-bottom:20px;border-bottom:2px solid #7A0C0C}
    .logo-area h1{font-family:'DM Serif Display',serif;font-size:26px;color:#7A0C0C;letter-spacing:-0.5px}
    .logo-area p{font-size:11px;color:#9B9B9B;letter-spacing:2px;text-transform:uppercase;margin-top:3px}
    .doc-info{text-align:right;font-size:12px;color:#6B6B6B}
    .doc-info strong{display:block;font-size:14px;color:#1A1A1A;margin-bottom:2px}
    .section-title{font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#7A0C0C;font-weight:600;margin:28px 0 10px;padding-bottom:6px;border-bottom:1px solid rgba(122,12,12,0.15)}
    .prop-header{background:#F9F0F0;border-radius:10px;padding:18px 20px;margin-bottom:20px;border:1px solid rgba(122,12,12,0.15)}
    .prop-header h2{font-size:18px;font-weight:600;color:#7A0C0C;margin-bottom:4px}
    .prop-header p{font-size:13px;color:#6B6B6B}
    .info-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:16px}
    .info-item{background:#F6F4F1;border-radius:8px;padding:12px;text-align:center}
    .info-label{font-size:10px;color:#9B9B9B;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:4px}
    .info-value{font-size:15px;font-weight:600;color:#1A1A1A}
    .values-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:24px}
    .value-card{border-radius:10px;padding:16px 18px;text-align:center}
    .value-card.main{background:#7A0C0C;color:white;grid-column:1/-1}
    .value-card.pub{background:#F5EDD5;border:1px solid #C9A84C}
    .value-card.alt{background:#F6F4F1}
    .val-label{font-size:11px;opacity:0.75;margin-bottom:6px;font-weight:500}
    .val-amount{font-size:22px;font-weight:700;letter-spacing:-0.5px}
    .value-card.pub .val-label{color:#8A5A00;opacity:1}
    .value-card.pub .val-amount{color:#8A5A00}
    .value-card.alt .val-label{color:#6B6B6B}
    .value-card.alt .val-amount{color:#1A1A1A}
    table{width:100%;border-collapse:collapse;font-size:12px;margin-bottom:20px}
    thead tr{background:#F9F0F0}
    th{padding:9px 12px;text-align:left;font-size:10px;letter-spacing:0.8px;text-transform:uppercase;color:#7A0C0C;font-weight:600;border-bottom:1px solid rgba(122,12,12,0.2)}
    td{padding:9px 12px;border-bottom:1px solid rgba(0,0,0,0.06);color:#1A1A1A}
    .footer{margin-top:36px;padding-top:16px;border-top:1px solid #e8e8e8;display:flex;justify-content:space-between;align-items:flex-end;font-size:11px;color:#9B9B9B}
    .footer .agente{text-align:right}
    .disclaimer{margin-top:16px;padding:12px 16px;background:#F6F4F1;border-radius:8px;font-size:10.5px;color:#9B9B9B;line-height:1.6}
    @media print{body{padding:0}.page{padding:24px 28px}}
  </style></head><body>
  <div class="page">
    <div class="header">
      <div class="logo-area">
        <h1>${escapeHtml(contactoData?.inmobiliaria) || "Álvarez Inmobiliaria"}</h1>
        <p>Tasación inmobiliaria</p>
      </div>
      <div class="doc-info">
        <strong>INFORME DE TASACIÓN</strong>
        Fecha: ${fecha}<br/>
        Agente: ${escapeHtml(agentData?.name) || "—"}<br/>
        ${contactoData?.telefono ? "Tel: " + escapeHtml(contactoData.telefono) : ""}
      </div>
    </div>

    <div class="prop-header">
      <h2>${escapeHtml(subj.direccion) || "Propiedad a tasar"}</h2>
      <p>${[subj.barrio, subj.localidad, subj.partido].filter(Boolean).map(escapeHtml).join(" · ")}${subj.tipologia ? " · " + escapeHtml(subj.tipologia) : ""}</p>
    </div>

    <div class="section-title">Datos de la propiedad</div>
    <div class="info-grid">
      <div class="info-item"><div class="info-label">Sup. cubierta</div><div class="info-value">${escapeHtml(subj.supCubierta)||"—"} m²</div></div>
      <div class="info-item"><div class="info-label">Sup. semicubierta</div><div class="info-value">${escapeHtml(subj.supSemicubierta)||"—"} m²</div></div>
      <div class="info-item"><div class="info-label">Sup. descubierta</div><div class="info-value">${escapeHtml(subj.supDescubierta)||"—"} m²</div></div>
      <div class="info-item"><div class="info-label">Balcón</div><div class="info-value">${escapeHtml(subj.supBalcon)||"—"} m²</div></div>
      <div class="info-item"><div class="info-label">Dormitorios</div><div class="info-value">${escapeHtml(subj.dormitorios)||"—"}</div></div>
      <div class="info-item"><div class="info-label">Baños</div><div class="info-value">${escapeHtml(subj.banos)||"—"}</div></div>
      <div class="info-item"><div class="info-label">Cocheras</div><div class="info-value">${escapeHtml(subj.estacionamiento)||"—"}</div></div>
      <div class="info-item"><div class="info-label">Antigüedad</div><div class="info-value">${subj.antiguedad ? escapeHtml(subj.antiguedad) + " años" : "—"}</div></div>
    </div>

    <div class="section-title">Resultado de la tasación</div>
    <div class="values-grid">
      <div class="value-card main">
        <div class="val-label">Valor de mercado real — precio estimado de cierre</div>
        <div class="val-amount">${fmtMoney(res.vCalc)}</div>
        <div style="font-size:10px;opacity:0.65;margin-top:6px">Descuento aplicado: ${pctMD}% · Método: ${metodoLabel} · m² prom: USD ${fmt(res.avg||0,0)}/m²</div>
      </div>
      ${res.vPublicacion ? `
      <div class="value-card pub">
        <div class="val-label">Precio de publicación sugerido</div>
        <div class="val-amount">${fmtMoney(res.vPublicacion)}</div>
        <div style="font-size:10px;color:#8A5A00;opacity:0.7;margin-top:4px">Sin descuento de mercado</div>
      </div>` : ""}
      <div class="value-card alt">
        <div class="val-label">+${pct1}% (margen negociación)</div>
        <div class="val-amount">${fmtMoney(res.v110)}</div>
      </div>
      <div class="value-card alt">
        <div class="val-label">+${pct2}% (margen amplio)</div>
        <div class="val-amount">${fmtMoney(res.v120)}</div>
      </div>
    </div>
    ${tasData.valorManual ? `<div style="background:#F5EDD5;border-radius:8px;padding:12px 16px;margin-bottom:20px;"><span style="font-size:11px;color:#8A5A00;letter-spacing:1px;text-transform:uppercase;">Valor sugerido por agente — </span><strong style="font-size:16px;color:#8A5A00">${fmtMoney(parseFloat(escapeHtml(String(tasData.valorManual))))}</strong></div>` : ""}

    ${res.sel && res.sel.length ? `
    <div class="section-title">Comparables utilizados (${res.sel.length})</div>
    <table>
      <thead><tr>
        <th>Propiedad</th><th>Barrio</th><th>Precio</th><th>Sup. comp.</th><th>Val m²</th><th>Factor</th><th>m² ajustado</th>
        ${res.metodo === "similitud" || res.metodo === "combinado" ? "<th>Similitud</th><th>Peso</th>" : ""}
      </tr></thead>
      <tbody>
        ${res.sel.map((p, i) => {
          const aq = res.tq?.[p.id] || p.qualifications || defQuals();
          const ft = factorTotal(aq, qualFactors);
          const m2 = valM2(p);
          const m2c = res.m2s?.[i] || (m2 * (1 + ft));
          return `<tr>
            <td style="font-weight:500">${escapeHtml(p.direccion || p.titulo) || "(sin dir.)"}${esWeb(p) ? `<div style="font-size:9px;font-weight:400;color:#6B6B6B">${escapeHtml(leyendaWeb(p, !res.tq?.[p.id]))}</div>` : ""}</td>
            <td>${escapeHtml(p.barrio)}</td>
            <td style="color:#7A0C0C;font-weight:600">${fmtMoney(parseFloat(p.precio))}</td>
            <td>${fmt(supComp(p),1)} m²</td>
            <td>USD ${fmt(m2,0)}/m²</td>
            <td style="color:${ft>0?"#1A7A4A":ft<0?"#7A0C0C":"#6B6B6B"}">${ft>=0?"+":""}${(ft*100).toFixed(1)}%</td>
            <td style="font-weight:600">USD ${fmt(m2c,0)}/m²</td>
            ${res.metodo === "similitud" || res.metodo === "combinado"
              ? `<td>${((res.similitudes?.[i]||0)*100).toFixed(0)}%</td>
                 <td style="font-weight:600">${((res.weights?.[i]||0)*100).toFixed(0)}%</td>`
              : ""}
          </tr>`;
        }).join("")}
      </tbody>
    </table>` : ""}

    <div style="background:#F6F4F1;border-radius:8px;padding:12px 16px;margin-bottom:16px;font-size:10.5px;color:#9B9B9B;line-height:1.6">
      <strong style="color:#7A0C0C">Metodología aplicada:</strong> ${metodoLabel}.
      ${pctMD > 0 ? `Factor de ajuste de mercado: ${pctMD}% de descuento sobre precios publicados de comparables para estimar precio de cierre real.` : "Sin descuento de mercado aplicado."}
      ${res.vPublicacion ? `Precio de publicación sugerido (${fmtMoney(res.vPublicacion)}) corresponde al valor sin descuento de mercado, apto para publicación en portales.` : ""}
    </div>

    <div class="footer">
      <div>
        <div>${escapeHtml(contactoData?.inmobiliaria) || ""}</div>
        <div>${escapeHtml(contactoData?.email) || ""}</div>
        <div>${escapeHtml(contactoData?.web) || ""}</div>
      </div>
      <div class="agente">
        <div style="font-weight:600;color:#1A1A1A">${escapeHtml(agentData?.name) || ""}</div>
        <div>${escapeHtml(agentData?.telefono) || ""}</div>
        <div>Generado: ${fecha}</div>
      </div>
    </div>
    <div class="disclaimer">
      Este informe es meramente orientativo y fue elaborado utilizando el método comparativo de mercado. El valor expresado no constituye una garantía de precio de venta ni de compra. 
      Los valores de mercado pueden variar según condiciones económicas, estado del inmueble y negociación entre partes.
    </div>
  </div>
  <script>window.onload=()=>window.print();</script>
  </body></html>`;

  const win = window.open("", "_blank");
  if (win) { win.document.write(html); win.document.close(); }
  else { alert("Bloqueaste las ventanas emergentes. Permitilas para generar el PDF."); }
};

// ─── HOOK LEAFLET ─────────────────────────────────────────────
function useLeaflet() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (window.L) { setReady(true); return; }
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
    document.head.appendChild(link);
    const s = document.createElement("script");
    s.src = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";
    s.onload = () => setReady(true);
    document.head.appendChild(s);
  }, []);
  return ready;
}

async function geocode(address) {
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(address + ", Argentina")}&format=json&limit=1`, { headers: { "Accept-Language": "es", "User-Agent": "TasaApp/1.0" } });
    const d = await r.json();
    if (d[0]) return { lat: parseFloat(d[0].lat), lng: parseFloat(d[0].lon) };
  } catch {}
  return null;
}

// ═══════════════════════════════════════════════════════════════
// COMPONENTES — definidos FUERA de App para evitar bug de foco
// ═══════════════════════════════════════════════════════════════

// ─── Sidebar del módulo — mismo patrón visual que AlqSidebar (Alquileres) ────
// Reemplaza la vieja topbar clara + botones sueltos (NavBar) por un menú
// lateral fijo, consistente con el resto de los módulos y con el hub de
// AppShell. Usa las mismas clases globales .alq-shell/.alq-main/etc.
// definidas en ui.jsx — no hace falta declarar CSS propio.
function TasSidebar({ agent, screen, onNav, onExit, mobileOpen, onClose }) {
  const isAdmin = agent?.role === "admin" || agent?.role === "superadmin";

  const groups = [
    {
      label: "Tasaciones",
      items: [
        { id: "menu",       label: "Inicio" },
        { id: "database",   label: "Base de datos" },
        { id: "historial",  label: "Historial" },
      ],
    },
    {
      label: "Contactos",
      items: [
        { id: "propietarios", label: "👤 Propietarios" },
        { id: "contacts",     label: "Contactos Tokko" },
      ],
    },
    ...(isAdmin ? [{
      label: "Partes",
      items: [
        { id: "admin", label: "Configuración" },
      ],
    }] : []),
    {
      label: "Soporte",
      items: [
        { id: "help", label: "Ayuda" },
      ],
    },
  ];

  const NavItem = ({ id, label }) => {
    const active = screen === id;
    return (
      <button
        onClick={() => { onNav(id); onClose && onClose(); }}
        style={{
          display: "block", width: "100%", textAlign: "left",
          padding: "9px 14px", border: "none", borderRadius: 7,
          fontSize: 13, fontWeight: active ? 600 : 400,
          background: active ? C.primary : "transparent",
          color: active ? "white" : "rgba(255,255,255,0.62)",
          cursor: "pointer", transition: "all 0.12s", letterSpacing: active ? "-0.2px" : 0,
        }}
      >
        {label}
      </button>
    );
  };

  const sidebarContent = (
    <div style={{ width: 200, minWidth: 200, background: "#1C0505", display: "flex", flexDirection: "column", height: "100%", overflowY: "auto" }}>
      {/* Logo */}
      <div style={{ padding: "18px 14px 14px", borderBottom: "1px solid rgba(255,255,255,0.07)" }}>
        <div onClick={() => { onNav("menu"); onClose && onClose(); }} style={{ cursor: "pointer", display: "flex", alignItems: "center", gap: 9 }}>
          <div style={{ background: C.primary, borderRadius: 8, padding: "8px 10px", flex: 1 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: "white", letterSpacing: "1.5px", textTransform: "uppercase" }}>Tasaciones</div>
            <div style={{ fontSize: 9, color: "rgba(255,255,255,0.4)", letterSpacing: "0.8px", marginTop: 1 }}>Tasaciones y propiedades</div>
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
        <button
          onClick={() => { onExit && onExit(); onClose && onClose(); }}
          style={{ display: "block", width: "100%", textAlign: "left", padding: "9px 14px", border: "none", borderRadius: 7, fontSize: 12, fontWeight: 400, background: "transparent", color: "rgba(255,255,255,0.45)", cursor: "pointer", marginBottom: 8 }}
        >
          ← Volver a módulos
        </button>
        <div style={{ display: "flex", alignItems: "center", gap: 9, padding: "8px 10px", background: "rgba(255,255,255,0.06)", borderRadius: 8 }}>
          <div style={{ width: 28, height: 28, background: C.primary, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: "white" }}>
              {(agent?.name || "?").split(" ").map(w => w[0]).slice(0, 2).join("").toUpperCase()}
            </span>
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 12, color: "rgba(255,255,255,0.85)", fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{agent?.name?.split(" ")[0]}</div>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <div className="alq-sidebar-desktop">{sidebarContent}</div>
      {mobileOpen && <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", zIndex: 299 }} />}
      <div className={`alq-sidebar-mobile${mobileOpen ? " open" : ""}`}>{sidebarContent}</div>
    </>
  );
}

/* Topbar móvil para hamburguesa — mismo patrón que AlqTopBar/ConsumosTopBarMobile */
function TasTopBarMobile({ onMenuOpen, screen, onAgenda }) {
  const labels = {
    menu: "Inicio", database: "Base de datos", historial: "Historial",
    propietarios: "Propietarios", contacts: "Contactos Tokko",
    admin: "Configuración", help: "Ayuda",
    carga_rapida: "Carga rápida", addprop: "Agregar propiedad", tasacion: "Nueva tasación",
  };
  return (
    <div className="alq-topbar-mobile">
      <button onClick={onMenuOpen} style={{ background: "none", border: "none", cursor: "pointer", padding: "6px 8px", display: "flex", flexDirection: "column", gap: 4 }}>
        <span style={{ display: "block", width: 20, height: 2, background: C.primary, borderRadius: 2 }} />
        <span style={{ display: "block", width: 14, height: 2, background: C.primary, borderRadius: 2 }} />
        <span style={{ display: "block", width: 20, height: 2, background: C.primary, borderRadius: 2 }} />
      </button>
      <span style={{ fontSize: 14, fontWeight: 600, color: C.primary }}>{labels[screen] || "Tasaciones"}</span>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <BackendStatusDot />
        <button
          onClick={onAgenda}
          title="Agenda y recordatorios"
          style={{ background: "none", border: `1px solid ${C.primaryBorder}`, borderRadius: 16, padding: "4px 10px", cursor: "pointer", fontSize: 11, color: C.primary, fontWeight: 600, display: "flex", alignItems: "center", gap: 4 }}
        >
          🔔
        </button>
      </div>
    </div>
  );
}

function QualRow({ quals, onChange, compact }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
      {QUAL_VARS.map(v => (
        <div key={v} style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <span style={{ fontSize: 12, color: "var(--color-text-secondary)", minWidth: compact ? 130 : 150 }}>{v}</span>
          <div style={{ display: "flex", gap: 3, flexWrap: "wrap" }}>
            {QUAL_OPTIONS.map(opt => {
              const sel = quals[v] === opt.label;
              return (
                <button key={opt.label} onClick={() => onChange(v, opt.label)} style={{
                  fontSize: 11, padding: "3px 8px", borderRadius: 6, cursor: "pointer", border: "0.5px solid",
                  background: sel ? (opt.factor < 0 ? "var(--color-background-danger)" : opt.factor > 0 ? "var(--color-background-success)" : C.primaryBgMid) : "var(--color-background-secondary)",
                  borderColor: sel ? (opt.factor < 0 ? "var(--color-border-danger)" : opt.factor > 0 ? "var(--color-border-success)" : C.primaryBorder) : "var(--color-border-tertiary)",
                  color: sel ? (opt.factor < 0 ? "var(--color-text-danger)" : opt.factor > 0 ? "var(--color-text-success)" : C.primary) : "var(--color-text-secondary)",
                  fontWeight: sel ? 500 : 400,
                }}>{opt.label}</button>
              );
            })}
          </div>
          <span style={{ fontSize: 11, color: "var(--color-text-tertiary)", minWidth: 44 }}>
            {(QUAL_OPTIONS.find(o => o.label === quals[v])?.factor || 0) >= 0 ? "+" : ""}
            {((QUAL_OPTIONS.find(o => o.label === quals[v])?.factor || 0) * 100).toFixed(1)}%
          </span>
        </div>
      ))}
    </div>
  );
}

// ─── NORMALIZACIÓN DE TEXTO ───────────────────────────────────
// Convierte "PALERMO" o "palermo" → "Palermo"
// Respeta preposiciones/artículos en minúscula: de, del, la, las, los, el, y
const LOWER_WORDS = new Set(["de","del","la","las","los","el","y","e","o","al","en","a"]);
function toTitleCase(str) {
  if (!str) return str;
  return str
    .split(" ")
    .map((word, i) => {
      if (!word) return word;
      const lw = word.toLowerCase();
      if (i !== 0 && LOWER_WORDS.has(lw)) return lw;
      return lw.charAt(0).toUpperCase() + lw.slice(1);
    })
    .join(" ");
}

// ─── BURBUJA DE DUPLICADO ────────────────────────────────────
function DuplicateWarning({ warnings, onConfirm, onCancel }) {
  if (!warnings || warnings.length === 0) return null;
  return (
    <>
      {/* Fondo semi-opaco para bloquear la pantalla */}
      <div onClick={onCancel} style={{
        position: "fixed", inset: 0, background: "rgba(0,0,0,0.25)", zIndex: 9998,
      }} />
      <div style={{
        position: "fixed", bottom: "50%", left: "50%",
        transform: "translate(-50%, 50%)",
        zIndex: 9999, minWidth: 340, maxWidth: 540, background: "#fff",
        border: "1.5px solid #C9A84C", borderRadius: 12,
        boxShadow: "0 8px 40px rgba(0,0,0,0.22)", animation: "fadeIn 0.2s ease",
        padding: "18px 20px",
      }}>
        <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
          <div style={{ fontSize: 24, flexShrink: 0, marginTop: 1 }}>⚠️</div>
          <div style={{ flex: 1 }}>
            <p style={{ fontSize: 13, fontWeight: 700, color: "#8A5A00", margin: "0 0 8px" }}>
              Posible duplicado detectado
            </p>
            {warnings.map((w, i) => (
              <p key={i} style={{ fontSize: 12, color: "#44403C", margin: "0 0 5px", lineHeight: 1.6 }}>{w}</p>
            ))}
            <p style={{ fontSize: 11, color: "#A8A29E", margin: "8px 0 0", fontStyle: "italic" }}>
              ¿Querés guardar de todas formas, o volver a revisar los datos?
            </p>
          </div>
          {/* X solo cierra — NO guarda */}
          <button onClick={onCancel} title="Cerrar y volver a editar" style={{ background: "none", border: "none", cursor: "pointer", fontSize: 18, color: "#A8A29E", padding: "0 2px", flexShrink: 0, lineHeight: 1 }}>✕</button>
        </div>
        <div style={{ display: "flex", gap: 8, marginTop: 14, justifyContent: "flex-end" }}>
          <button onClick={onCancel} style={{ fontSize: 12, padding: "7px 16px", background: "#EDE4D3", color: "#44403C", border: "1px solid #EDE4D3", borderRadius: 7, cursor: "pointer", fontWeight: 500 }}>
            ← Volver a editar
          </button>
          <button onClick={onConfirm} style={{ fontSize: 12, padding: "7px 16px", background: "#FFF3D6", color: "#8A5A00", border: "1px solid #C9A84C", borderRadius: 7, cursor: "pointer", fontWeight: 600 }}>
            Guardar de todas formas
          </button>
        </div>
      </div>
    </>
  );
}

function PropFields({ data, onChange, hidePrecio, showOwner }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        <div style={{ gridColumn: "1 / -1" }}>
          <label style={{ fontSize: 12, color: "var(--color-text-secondary)", display: "block", marginBottom: 3 }}>Dirección</label>
          <input value={data.direccion} onChange={e => onChange("direccion", e.target.value)} placeholder="Av. Corrientes 1234 Piso 2A" style={{ width: "100%", boxSizing: "border-box" }} />
        </div>
        <div>
          <label style={{ fontSize: 12, color: "var(--color-text-secondary)", display: "block", marginBottom: 3 }}>Barrio</label>
          <input value={data.barrio} onChange={e => onChange("barrio", e.target.value)} onBlur={e => onChange("barrio", toTitleCase(e.target.value))} placeholder="Palermo" style={{ width: "100%", boxSizing: "border-box" }} />
        </div>
        <div>
          <label style={{ fontSize: 12, color: "var(--color-text-secondary)", display: "block", marginBottom: 3 }}>Localidad</label>
          <input value={data.localidad||""} onChange={e => onChange("localidad", e.target.value)} onBlur={e => onChange("localidad", toTitleCase(e.target.value))} placeholder="Garín" style={{ width: "100%", boxSizing: "border-box" }} />
        </div>
        <div>
          <label style={{ fontSize: 12, color: "var(--color-text-secondary)", display: "block", marginBottom: 3 }}>Partido</label>
          <input value={data.partido||""} onChange={e => onChange("partido", e.target.value)} placeholder="Escobar" style={{ width: "100%", boxSizing: "border-box" }} />
        </div>
        <div>
          <label style={{ fontSize: 12, color: "var(--color-text-secondary)", display: "block", marginBottom: 3 }}>Tipología</label>
          <select value={data.tipologia} onChange={e => onChange("tipologia", e.target.value)} style={{ width: "100%", boxSizing: "border-box" }}>
            {TIPOLOGIAS.map(t => <option key={t}>{t}</option>)}
          </select>
        </div>
        {!hidePrecio && (
          <div>
            <label style={{ fontSize: 12, color: "var(--color-text-secondary)", display: "block", marginBottom: 3 }}>Precio (USD)</label>
            <input type="number" value={data.precio} onChange={e => onChange("precio", e.target.value)} placeholder="150000" style={{ width: "100%", boxSizing: "border-box" }} />
          </div>
        )}
      </div>
      <div>
        <p style={{ fontSize: 12, fontWeight: 500, color: "var(--color-text-secondary)", margin: "0 0 7px" }}>Superficies (m²)</p>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
          {[["supCubierta","Cubierta"],["supSemicubierta","Semicubierta"],["supDescubierta","Descubierta"],["supBalcon","Balcón"],["supTotal","Total (real)"]].map(([k, l]) => (
            <div key={k}>
              <label style={{ fontSize: 11, color: "var(--color-text-secondary)", display: "block", marginBottom: 3 }}>{l}</label>
              <input type="number" value={data[k]} onChange={e => onChange(k, e.target.value)} placeholder="0" style={{ width: "100%", boxSizing: "border-box" }} />
            </div>
          ))}
          <div style={{ background: C.primaryBg, borderRadius: 8, padding: "6px 10px", display: "flex", flexDirection: "column", justifyContent: "center", border: `0.5px solid ${C.primaryBorder}` }}>
            <span style={{ fontSize: 11, color: C.primary }}>Sup. comparable</span>
            <span style={{ fontSize: 14, fontWeight: 500, color: C.primary }}>{fmt(supComp(data), 1)} m²</span>
          </div>
        </div>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8 }}>
        {[["antiguedad","Antigüedad (años)"],["dormitorios","Dormitorios"],["banos","Baños"],["estacionamiento","Cocheras"]].map(([k, l]) => (
          <div key={k}>
            <label style={{ fontSize: 11, color: "var(--color-text-secondary)", display: "block", marginBottom: 3 }}>{l}</label>
            <input type="number" value={data[k]} onChange={e => onChange(k, e.target.value)} placeholder="0" style={{ width: "100%", boxSizing: "border-box" }} />
          </div>
        ))}
      </div>
      <div>
        <label style={{ fontSize: 12, color: "var(--color-text-secondary)", display: "block", marginBottom: 3 }}>Comentarios</label>
        <textarea
          value={data.comentarios || ""}
          onChange={e => onChange("comentarios", e.target.value)}
          placeholder="Observaciones: estado del inmueble, características especiales, condiciones de venta, contacto del propietario, etc."
          rows={3}
          style={{ width: "100%", boxSizing: "border-box", resize: "vertical", fontFamily: "inherit", fontSize: 13, padding: "7px 10px", border: "0.5px solid #EDE4D3", borderRadius: 6, color: "inherit", background: "var(--color-background-primary)", lineHeight: 1.5 }}
        />
      </div>
      <div>
        <label style={{ fontSize: 12, color: "var(--color-text-secondary)", display: "block", marginBottom: 3 }}>URL foto / publicación</label>
        <input
          value={data.photoUrl || ""}
          onChange={e => onChange("photoUrl", e.target.value)}
          placeholder="https://www.zonaprop.com.ar/... o URL directa de imagen"
          style={{ width: "100%", boxSizing: "border-box", borderColor: data.photoUrl ? "#b0c4e8" : undefined }}
        />
        {safeUrl(data.photoUrl) && (
          <a href={safeUrl(data.photoUrl)} target="_blank" rel="noopener noreferrer"
            style={{ display: "inline-flex", alignItems: "center", gap: 4, marginTop: 5, fontSize: 11, color: "#1a4a8a", textDecoration: "none" }}>
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
            Abrir enlace
          </a>
        )}
      </div>
      {showOwner && (
        <div style={{ borderTop: "0.5px solid var(--color-border-tertiary)", paddingTop: 14, marginTop: 2 }}>
          <p style={{ fontSize: 12, fontWeight: 600, color: "#7A0C0C", margin: "0 0 10px", display: "flex", alignItems: "center", gap: 6 }}>
            <span style={{ fontSize: 14 }}>👤</span> Datos del propietario
          </p>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <div>
              <label style={{ fontSize: 12, color: "var(--color-text-secondary)", display: "block", marginBottom: 3 }}>Nombre del propietario</label>
              <input value={data.propietarioNombre||""} onChange={e => onChange("propietarioNombre", e.target.value)} placeholder="Juan García" style={{ width: "100%", boxSizing: "border-box" }} />
            </div>
            <div>
              <label style={{ fontSize: 12, color: "var(--color-text-secondary)", display: "block", marginBottom: 3 }}>Contacto / WhatsApp</label>
              <input value={data.propietarioContacto||""} onChange={e => onChange("propietarioContacto", e.target.value)} placeholder="+54 9 11 1234-5678" style={{ width: "100%", boxSizing: "border-box" }} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ShareBtn({ text, label = "Compartir", small }) {
  return (
    <button onClick={() => share(text)} style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: small ? 11 : 13, padding: small ? "3px 9px" : "6px 14px", background: "var(--color-background-secondary)", border: "0.5px solid var(--color-border-tertiary)", borderRadius: 6, cursor: "pointer", color: "var(--color-text-secondary)", whiteSpace: "nowrap" }}>
      <ShareIcon />
      {label}
    </button>
  );
}

// ── Compartir con selector de contenido ─────────────────────
function ShareSelector({ prop, agent, contacto, tasRes, tasSubj, isAdmin, agents, ops, properties }) {
  const [open, setOpen] = useState(false);
  // Reset cuando cambia la propiedad
  useEffect(() => { setOpen(false); }, [prop?.id, tasRes?.vCalc]);
  const [sel, setSel] = useState({
    datos: true, superficies: true, valores: true,
    comentarios: true, tasacion: !!tasRes, contacto: true,
  });

  if (!open) return (
    <button onClick={() => setOpen(true)}
      style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 13, padding: "6px 14px", background: "var(--color-background-secondary)", border: "0.5px solid var(--color-border-tertiary)", borderRadius: 6, cursor: "pointer", color: "var(--color-text-secondary)" }}>
      <ShareIcon />
      Compartir
    </button>
  );

  const toggle = k => setSel(p => ({ ...p, [k]: !p[k] }));

  const buildText = () => {
    const lines = [];
    const p = prop;

    if (tasRes && sel.tasacion) {
      lines.push(`📊 TASACIÓN — ${tasSubj.tipologia} en ${tasSubj.barrio}`);
      lines.push(`📍 ${tasSubj.direccion}`);
      if (sel.superficies) lines.push(`📐 Sup. total: ${tasSubj.supTotal || "-"} m²`);
      lines.push("");
      lines.push(`💰 Valor calculado: ${fmtMoney(tasRes.vCalc)}`);
      lines.push(`📈 +10%: ${fmtMoney(tasRes.v110)}`);
      lines.push(`📈 +20%: ${fmtMoney(tasRes.v120)}`);
      if (tasRes.valorManual) {
        lines.push("");
        lines.push(`💡 Valor sugerido: ${fmtMoney(tasRes.valorManual)}`);
        lines.push(`📈 +10%: ${fmtMoney(tasRes.valorManual * 1.1)}`);
        lines.push(`📈 +20%: ${fmtMoney(tasRes.valorManual * 1.2)}`);
      }
      lines.push(`🏠 Comparables: ${tasRes.sel.length}`);
      lines.push(`📅 ${new Date().toLocaleDateString("es-AR")}`);
    } else if (p) {
      if (sel.datos) {
        lines.push(`📍 ${p.tipologia} — ${p.direccion}, ${p.barrio}`);
        lines.push(`💰 Precio: ${fmtMoney(parseFloat(p.precio) || 0)}`);
        lines.push(`🛏 Dorm: ${p.dormitorios||"-"}  |  🚿 Baños: ${p.banos||"-"}  |  🚗 Cocheras: ${p.estacionamiento||"-"}`);
        if (p.antiguedad) lines.push(`🏗 Antigüedad: ${p.antiguedad} años`);
        lines.push(`📅 ${p.fecha}`);
      }
      if (sel.superficies) {
        lines.push("");
        lines.push(`📐 Superficies:`);
        if (p.supCubierta)     lines.push(`  Cubierta: ${p.supCubierta} m²`);
        if (p.supSemicubierta) lines.push(`  Semicubierta: ${p.supSemicubierta} m²`);
        if (p.supDescubierta)  lines.push(`  Descubierta: ${p.supDescubierta} m²`);
        if (p.supBalcon)       lines.push(`  Balcón: ${p.supBalcon} m²`);
        if (p.supTotal)        lines.push(`  Total real: ${p.supTotal} m²`);
      }
      if (sel.valores && (parseFloat(p.precio) > 0)) {
        const m2 = valM2(p);
        if (m2 > 0) {
          lines.push("");
          lines.push(`💹 Val m²: USD ${fmt(m2, 0)}/m²`);
        }
      }
      if (sel.comentarios && p.comentarios) {
        lines.push("");
        lines.push(`💬 ${p.comentarios}`);
      }
    }

    if (sel.contacto) {
      lines.push("");
      lines.push("─────────────────────────");
      if (contacto?.inmobiliaria) lines.push(`🏢 ${contacto.inmobiliaria}`);
      if (agent?.name)            lines.push(`👤 Agente: ${agent.name}`);
      if (agent?.telefono)        lines.push(`📱 ${agent.telefono}`);
      if (contacto?.telefono)     lines.push(`📞 ${contacto.telefono}`);
      if (contacto?.email)        lines.push(`✉️  ${contacto.email}`);
      if (contacto?.web)          lines.push(`🌐 ${contacto.web}`);
    }

    return lines.join("\n");
  };

  const opciones = [
    { k: "datos",        label: "Datos generales",   show: !!prop && !tasRes },
    { k: "superficies",  label: "Superficies",        show: true },
    { k: "valores",      label: "Valor m²",           show: !!prop && !tasRes },
    { k: "tasacion",     label: "Resultado tasación", show: !!tasRes },
    { k: "comentarios",  label: "Comentarios",        show: !!(prop?.comentarios) },
    { k: "contacto",     label: "Datos de contacto",  show: true },
  ].filter(o => o.show);

  return (
    <div style={{ background: "var(--color-background-primary)", border: `1px solid ${C.primaryBorder}`, borderRadius: 12, padding: "14px", marginTop: 8 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
        <p style={{ fontSize: 13, fontWeight: 500, color: C.primary, margin: 0 }}>¿Qué querés compartir?</p>
        <button onClick={() => setOpen(false)} style={{ fontSize: 11, padding: "3px 8px", color: "var(--color-text-tertiary)", border: "0.5px solid var(--color-border-tertiary)", borderRadius: 5, cursor: "pointer", background: "transparent" }}>✕ Cerrar</button>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 7, marginBottom: 12 }}>
        {opciones.map(({ k, label }) => (
          <label key={k} style={{ display: "flex", alignItems: "center", gap: 7, cursor: "pointer", fontSize: 12, color: "var(--color-text-secondary)", padding: "6px 10px", background: sel[k] ? C.primaryBg : "var(--color-background-secondary)", border: `0.5px solid ${sel[k] ? C.primaryBorder : "var(--color-border-tertiary)"}`, borderRadius: 7 }}>
            <input type="checkbox" checked={sel[k]} onChange={() => toggle(k)} style={{ accentColor: C.primary, width: 14, height: 14, flexShrink: 0 }} />
            <span style={{ color: sel[k] ? C.primary : "var(--color-text-secondary)", fontWeight: sel[k] ? 500 : 400 }}>{label}</span>
          </label>
        ))}
      </div>
      <div style={{ display: "flex", gap: 8 }}>
        <button onClick={() => { share(buildText()); setOpen(false); }}
          style={{ flex: 1, background: C.primary, color: "white", border: "none", padding: "9px", borderRadius: 7, cursor: "pointer", fontSize: 13, fontWeight: 500, display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}>
          <ShareIcon /> Enviar
        </button>
        <button onClick={() => setOpen(false)} style={{ fontSize: 12, padding: "9px 14px", borderRadius: 7 }}>Cancelar</button>
      </div>
    </div>
  );
}

function Badge({ text, color = "" }) {
  const bg  = color === "primary" ? C.primaryBg  : color === "gold" ? C.goldBg  : "var(--color-background-secondary)";
  const clr = color === "primary" ? C.primary     : color === "gold" ? C.gold    : "var(--color-text-secondary)";
  const bdr = color === "primary" ? C.primaryBorder : color === "gold" ? C.goldBorder : "var(--color-border-tertiary)";
  return <span style={{ fontSize: 11, padding: "2px 8px", borderRadius: 4, background: bg, color: clr, border: `0.5px solid ${bdr}` }}>{text}</span>;
}

// Caché global de coordenadas — persiste mientras la app está abierta
const GEO_CACHE = {};

async function geocodeWithCache(id, address) {
  if (GEO_CACHE[id]) return GEO_CACHE[id];
  // Intentar varias variantes de la dirección
  const queries = [
    address + ", Buenos Aires, Argentina",
    address + ", Argentina",
    address,
  ];
  for (const q of queries) {
    try {
      const r = await fetch(
        `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=json&limit=1&countrycodes=ar`,
        { headers: { "Accept-Language": "es", "User-Agent": "TasaApp/1.0" } }
      );
      const d = await r.json();
      if (d && d[0]) {
        const coord = { lat: parseFloat(d[0].lat), lng: parseFloat(d[0].lon) };
        GEO_CACHE[id] = coord;
        return coord;
      }
    } catch {}
    await new Promise(r => setTimeout(r, 300));
  }
  return null;
}

function PropMap({ properties, highlightIds }) {
  const leafletReady = useLeaflet();
  const mapRef    = useRef(null);
  const mapInst   = useRef(null);
  const [status,  setStatus]  = useState("idle"); // idle | geocoding | done
  const [coords,  setCoords]  = useState({});
  const [failed,  setFailed]  = useState([]);
  const [progress,setProgress]= useState({ done: 0, total: 0 });

  const propIds = (properties || []).map(p => p.id).join(",");

  // ── Geocodificar ──────────────────────────────────────────
  useEffect(() => {
    if (!properties || properties.length === 0) return;
    const todo = properties.filter(p => p.direccion && !GEO_CACHE[p.id]);
    // Cargar desde caché primero
    const fromCache = {};
    properties.forEach(p => { if (GEO_CACHE[p.id]) fromCache[p.id] = GEO_CACHE[p.id]; });
    if (Object.keys(fromCache).length) setCoords(prev => ({ ...prev, ...fromCache }));
    if (todo.length === 0) { setStatus("done"); return; }

    setStatus("geocoding");
    setProgress({ done: 0, total: todo.length });
    let cancelled = false;

    (async () => {
      const nc = { ...fromCache };
      const nf = [];
      let done = 0;
      for (const p of todo) {
        if (cancelled) break;
        const addr = [p.direccion, p.barrio, "Buenos Aires"].filter(Boolean).join(", ");
        const r = await geocodeWithCache(p.id, addr);
        if (r) nc[p.id] = r; else nf.push(p.id);
        done++;
        if (!cancelled) {
          setCoords({ ...nc });
          setProgress({ done, total: todo.length });
        }
        await new Promise(res => setTimeout(res, 1200));
      }
      if (!cancelled) { setFailed(nf); setStatus("done"); }
    })();

    return () => { cancelled = true; };
  }, [propIds]); // eslint-disable-line

  // ── Renderizar mapa ───────────────────────────────────────
  useEffect(() => {
    if (!leafletReady || !window.L || !mapRef.current) return;
    const L = window.L;
    const withC = (properties || []).filter(p => coords[p.id]);
    if (withC.length === 0) return;

    if (mapInst.current) { try { mapInst.current.remove(); } catch {} mapInst.current = null; }

    const map = L.map(mapRef.current, { zoomControl: true });
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: '© <a href="https://openstreetmap.org">OpenStreetMap</a>',
      maxZoom: 19,
    }).addTo(map);
    mapInst.current = map;

    const bounds = [];
    withC.forEach(p => {
      const { lat, lng } = coords[p.id];
      const hl    = highlightIds && highlightIds.includes(p.id);
      const color = hl ? C.primary : "#78716C";
      const size  = hl ? 28 : 22;
      const icon  = L.divIcon({
        html: `<div style="width:${size}px;height:${size}px;background:${color};border:2.5px solid white;border-radius:50% 50% 50% 0;transform:rotate(-45deg);box-shadow:0 2px 8px rgba(0,0,0,0.4)"></div>`,
        iconSize: [size, size], iconAnchor: [size/2, size], className: "",
      });
      const price = parseFloat(p.precio) > 0 ? fmtMoney(parseFloat(p.precio)) : "Sin precio";
      const popup = `<div style="font-family:sans-serif;min-width:170px;padding:2px">
        <strong style="color:${C.primary};font-size:13px">${p.tipologia}</strong>
        <p style="margin:4px 0 2px;font-size:12px;color:#44403C">${p.direccion}</p>
        <p style="margin:0 0 4px;font-size:11px;color:#78716C">${p.barrio}</p>
        <p style="margin:0;font-size:13px;font-weight:600;color:${C.primary}">${price}</p>
        ${p.dormitorios ? `<p style="margin:3px 0 0;font-size:11px;color:#78716C">🛏 ${p.dormitorios} dorm · 🚿 ${p.banos||"-"} baños</p>` : ""}
      </div>`;
      L.marker([lat, lng], { icon }).addTo(map).bindPopup(popup);
      bounds.push([lat, lng]);
    });

    if (bounds.length === 1) {
      map.setView(bounds[0], 15);
    } else if (bounds.length > 1) {
      try { map.fitBounds(bounds, { padding: [40, 40], maxZoom: 15 }); } catch {}
    }

    setTimeout(() => { if (mapInst.current) mapInst.current.invalidateSize(); }, 300);

    return () => { if (mapInst.current) { try { mapInst.current.remove(); } catch {} mapInst.current = null; } };
  }, [leafletReady, JSON.stringify(coords), propIds, JSON.stringify(highlightIds || [])]); // eslint-disable-line

  const barrios  = [...new Set((properties || []).map(p => p.barrio).filter(Boolean))];
  const withC    = (properties || []).filter(p => coords[p.id]).length;
  const hlCount  = (highlightIds || []).length;
  const geocoding = status === "geocoding";

  return (
    <div style={{ marginBottom: 14 }}>
      {/* Badges de barrios */}
      {barrios.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 8 }}>
          {barrios.sort().map(b => {
            const bps = (properties || []).filter(p => p.barrio === b);
            const bhl = highlightIds ? bps.filter(p => highlightIds.includes(p.id)).length : 0;
            return (
              <div key={b} style={{ display: "flex", alignItems: "center", gap: 5, padding: "4px 10px", background: "var(--color-background-primary)", border: `0.5px solid ${bhl > 0 ? C.primaryBorder : "var(--color-border-tertiary)"}`, borderRadius: 20, fontSize: 12 }}>
                <div style={{ width: 7, height: 7, borderRadius: "50%", background: bhl > 0 ? C.primary : "var(--color-text-tertiary)", flexShrink: 0 }} />
                <span style={{ color: bhl > 0 ? C.primary : "var(--color-text-secondary)", fontWeight: bhl > 0 ? 500 : 400 }}>{b} ({bps.length}{bhl > 0 ? ` · ${bhl}` : ""})</span>
              </div>
            );
          })}
        </div>
      )}

      {/* Mapa */}
      <div style={{ position: "relative", borderRadius: 12, overflow: "hidden", border: `0.5px solid ${C.primaryBorder}` }}>
        <div ref={mapRef} style={{ height: 400, width: "100%", background: "#e8e0d8" }} />

        {/* Geocodificando */}
        {geocoding && (
          <div style={{ position: "absolute", top: 10, left: "50%", transform: "translateX(-50%)", background: "white", borderRadius: 20, padding: "6px 16px", fontSize: 12, boxShadow: "0 2px 10px rgba(0,0,0,0.18)", zIndex: 1000, display: "flex", alignItems: "center", gap: 8, whiteSpace: "nowrap" }}>
            <div style={{ width: 10, height: 10, borderRadius: "50%", border: `2px solid ${C.primary}`, borderTopColor: "transparent", animation: "spin 0.8s linear infinite", flexShrink: 0 }} />
            Buscando ubicaciones… ({progress.done}/{progress.total})
          </div>
        )}

        {/* Contador */}
        {withC > 0 && (
          <div style={{ position: "absolute", bottom: 10, left: 10, background: "white", borderRadius: 8, padding: "5px 11px", fontSize: 11, boxShadow: "0 1px 5px rgba(0,0,0,0.2)", zIndex: 1000, color: "#44403C" }}>
            📍 {withC} de {(properties||[]).length} en el mapa
            {hlCount > 0 && <span style={{ color: C.primary, marginLeft: 6 }}>· {hlCount} destacada{hlCount > 1 ? "s" : ""}</span>}
          </div>
        )}

        {/* Sin coordenadas aún */}
        {!geocoding && withC === 0 && leafletReady && (
          <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", background: "#f0ede8", flexDirection: "column", gap: 10, padding: "1rem" }}>
            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#A8A29E" strokeWidth="1.5"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>
            <span style={{ fontSize: 12, color: "#78716C", textAlign: "center", maxWidth: 260 }}>
              No se encontraron las coordenadas de las propiedades.<br />
              Verificá que la dirección esté bien escrita (ej: "Av. Corrientes 1234, Palermo").
            </span>
            {failed.length > 0 && (
              <div style={{ fontSize: 11, color: "#A8A29E", textAlign: "center" }}>
                {failed.length} dirección{failed.length > 1 ? "es" : ""} sin resultado en OpenStreetMap
              </div>
            )}
          </div>
        )}

        {/* Cargando Leaflet */}
        {!leafletReady && (
          <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", background: "#f0ede8", flexDirection: "column", gap: 8 }}>
            <div style={{ width: 28, height: 28, borderRadius: "50%", border: `3px solid ${C.primaryBorder}`, borderTopColor: C.primary, animation: "spin 0.9s linear infinite" }} />
            <span style={{ fontSize: 12, color: "#78716C" }}>Cargando mapa…</span>
          </div>
        )}
      </div>

      {/* Ayuda para direcciones fallidas */}
      {failed.length > 0 && !geocoding && (
        <div style={{ marginTop: 6, padding: "8px 12px", background: "#fff8f0", borderRadius: 8, border: "0.5px solid #f5c080", fontSize: 11, color: "#885500", lineHeight: 1.6 }}>
          ⚠️ {failed.length} propiedad{failed.length > 1 ? "es" : ""} sin ubicación encontrada. Para que aparezcan en el mapa, escribí la dirección de esta forma: <strong>Av. Corrientes 1234</strong> (sin "Piso", "Depto" ni otras aclaraciones).
        </div>
      )}
    </div>
  );
}

function StatsPanel({ properties, agents, ops, isAdmin }) {
  const stats = useMemo(() => {
    const valid = properties.filter(p => parseFloat(p.precio) > 0 && supComp(p) > 0);
    if (!valid.length) return null;
    const m2s  = valid.map(valM2);
    const prs  = valid.map(p => parseFloat(p.precio));
    const sups = valid.map(p => parseFloat(p.supTotal) || supComp(p));
    const avg  = a => a.reduce((x, y) => x + y, 0) / a.length;
    const med  = a => { const s = [...a].sort((x, y) => x - y); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m-1]+s[m])/2; };
    const byB  = {};
    valid.forEach(p => { if (!byB[p.barrio]) byB[p.barrio] = { props: [], m2s: [] }; byB[p.barrio].props.push(p); byB[p.barrio].m2s.push(valM2(p)); });
    const byT  = {};
    valid.forEach(p => { byT[p.tipologia] = (byT[p.tipologia] || 0) + 1; });
    const ages = valid.map(p => parseInt(p.antiguedad)).filter(v => !isNaN(v));
    return { total: properties.filter(p => p.tipo === "base").length, tas: properties.filter(p => p.tipo === "tasacion").length, avgM2: avg(m2s), medM2: med(m2s), maxM2: Math.max(...m2s), minM2: Math.min(...m2s), avgPr: avg(prs), maxPr: Math.max(...prs), minPr: Math.min(...prs), avgSup: avg(sups), avgAge: ages.length ? avg(ages) : null, byB, byT };
  }, [properties]);

  if (!stats) return <div style={{ padding: "1rem", textAlign: "center", color: "var(--color-text-secondary)", fontSize: 13 }}>Sin datos suficientes.</div>;

  const bRows = Object.entries(stats.byB).sort((a, b) => b[1].props.length - a[1].props.length);
  const tRows = Object.entries(stats.byT).sort((a, b) => b[1] - a[1]);
  const card2 = { background: "var(--color-background-secondary)", borderRadius: 12, padding: "12px 14px" };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 8 }}>
        {[["Propiedades", stats.total], ["Tasaciones", stats.tas], ["Val m² prom.", "USD " + fmt(stats.avgM2, 0)], ["Val m² med.", "USD " + fmt(stats.medM2, 0)], ["Precio prom.", fmtMoney(stats.avgPr)], ["Sup. prom.", fmt(stats.avgSup, 0) + " m²"], ...(stats.avgAge != null ? [["Antigüedad prom.", fmt(stats.avgAge, 0) + " años"]] : [])].map(([l, v]) => (
          <div key={l} style={{ background: "var(--color-background-secondary)", borderRadius: 8, padding: "10px 12px" }}>
            <div style={{ fontSize: 11, color: "var(--color-text-secondary)", marginBottom: 3 }}>{l}</div>
            <div style={{ fontSize: 16, fontWeight: 500, color: C.primary }}>{v}</div>
          </div>
        ))}
      </div>
      <div style={card2}>
        <p style={{ fontSize: 12, fontWeight: 500, margin: "0 0 7px" }}>Rango de precios</p>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, fontSize: 12 }}>
          <div><span style={{ color: "var(--color-text-secondary)" }}>Mínimo: </span><strong>{fmtMoney(stats.minPr)}</strong></div>
          <div><span style={{ color: "var(--color-text-secondary)" }}>Máximo: </span><strong>{fmtMoney(stats.maxPr)}</strong></div>
          <div><span style={{ color: "var(--color-text-secondary)" }}>Val m² mín: </span><strong>USD {fmt(stats.minM2, 0)}/m²</strong></div>
          <div><span style={{ color: "var(--color-text-secondary)" }}>Val m² máx: </span><strong>USD {fmt(stats.maxM2, 0)}/m²</strong></div>
        </div>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        <div style={card2}>
          <p style={{ fontSize: 12, fontWeight: 500, margin: "0 0 8px" }}>Val m² por barrio</p>
          {bRows.map(([b, d]) => {
            const a = d.m2s.reduce((x, y) => x + y, 0) / d.m2s.length;
            const p = stats.maxM2 > 0 ? Math.round((a / stats.maxM2) * 100) : 0;
            return (
              <div key={b} style={{ marginBottom: 7 }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, marginBottom: 2 }}>
                  <span style={{ color: "var(--color-text-secondary)" }}>{b} ({d.props.length})</span>
                  <strong>USD {fmt(a, 0)}/m²</strong>
                </div>
                <div style={{ height: 4, background: "var(--color-background-primary)", borderRadius: 3 }}>
                  <div style={{ height: "100%", width: `${p}%`, background: C.primary, borderRadius: 3 }} />
                </div>
              </div>
            );
          })}
        </div>
        <div style={card2}>
          <p style={{ fontSize: 12, fontWeight: 500, margin: "0 0 8px" }}>Por tipología</p>
          {tRows.map(([t, c]) => {
            const p = Math.round((c / stats.total) * 100);
            return (
              <div key={t} style={{ marginBottom: 7 }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, marginBottom: 2 }}>
                  <span style={{ color: "var(--color-text-secondary)" }}>{t}</span>
                  <strong>{c} ({p}%)</strong>
                </div>
                <div style={{ height: 4, background: "var(--color-background-primary)", borderRadius: 3 }}>
                  <div style={{ height: "100%", width: `${p}%`, background: C.accent, borderRadius: 3 }} />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}


// ─── UTILIDADES DE SEGURIDAD ─────────────────────────────────
// Valida que una URL sea http o https antes de usarla en href/src (anti XSS / Open Redirect)
const safeUrl = (url) => {
  if (!url || typeof url !== "string") return null;
  const trimmed = url.trim();
  try {
    const u = new URL(trimmed);
    return ["https:", "http:"].includes(u.protocol) ? trimmed : null;
  } catch { return null; }
};

// ─── TOKKO BROKER ────────────────────────────────────────────
// ⚠️ SEGURIDAD: API key de Tokko visible en el bundle.
// Para producción: mover a un proxy backend que autentique las llamadas.
const TOKKO_KEY = "d1901b18b811b9a49c3d247e4dce22127df176eb";

async function tokkoFetch(path) {
  const r = await fetch(`https://www.tokkobroker.com/api/v1/${path}`);
  if (!r.ok) throw new Error("Tokko API error " + r.status);
  return r.json();
}

// Reciben la key activa (del tenant o fallback a la constante)
async function fetchTokkoPage(offset, key = TOKKO_KEY) {
  return tokkoFetch(`property/?key=${key}&format=json&lang=es_ar&limit=20&offset=${offset}`);
}

async function fetchTokkoContacts(offset = 0, key = TOKKO_KEY) {
  return tokkoFetch(`contact/?key=${key}&format=json&limit=50&offset=${offset}`);
}

async function fetchTokkoPropertyDetail(id, key = TOKKO_KEY) {
  try { return await tokkoFetch(`property/${id}/?key=${key}&format=json&lang=es_ar`); }
  catch { return null; }
}

function tokkoToProp(t) {
  // ── Campos verificados contra JSON real de Tokko API ──────
  //
  // SUPERFICIES (campos reales confirmados):
  //   roofed_surface     → supCubierta    (superficie cubierta)
  //   semiroofed_surface → supSemicubierta (superficie semicubierta)
  //   unroofed_surface   → supDescubierta  (superficie descubierta)
  //   surface            → supTotal        (sup. total real del inmueble)
  //   total_surface viene en "0.00" para deptos — NO usar
  //   Balcón: no tiene campo de superficie propio, se detecta via tags
  //
  // AMBIENTES vs DORMITORIOS:
  //   room_amount  → cantidad de AMBIENTES (no dormitorios)
  //   suite_amount → cantidad de DORMITORIOS (bedrooms)
  //
  // OTROS CAMPOS CONFIRMADOS:
  //   bathroom_amount, parking_lot_amount, age, geo_lat, geo_long
  //   public_url → link directo a la ficha en Tokko
  //   orientation, property_condition, disposition

  const round = v => {
    const n = parseFloat(v);
    return (!isNaN(n) && n > 0) ? String(Math.round(n)) : "";
  };

  // Superficies — usando campos reales del JSON
  const supCubierta     = round(t.roofed_surface);
  const supSemicubierta = round(t.semiroofed_surface);
  const supDescubierta  = round(t.unroofed_surface);

  // Balcón: Tokko no tiene campo de m² para balcón en la API list
  // Se detecta si existe el tag "Balcón" pero sin valor de superficie
  const supBalcon = "";

  // Sup. Total real = surface (campo "superficie total" del inmueble)
  // total_surface viene como "0.00" en deptos — ignorarlo si es 0
  const supTotal = round(t.surface) || round(t.total_surface) || supCubierta;

  // Dirección: address es la dirección pública (puede ser "fake" por privacidad)
  // real_address tiene el número real cuando address es aproximado
  const address = t.address || t.fake_address || "";

  // Ciudad/barrio: location.name es la ciudad
  const ciudad = t.location?.name || "";
  // full_location: "Argentina | Costa Atlantica | Necochea" — tomar última parte
  const fullLoc = t.location?.full_location || "";
  const barrio = ciudad || (fullLoc ? fullLoc.split("|").pop().trim() : "");

  const tipoMap = {
    "Departamento": "Departamento", "Casa": "Casa", "PH": "PH",
    "Local Comercial": "Local", "Oficina": "Oficina", "Terreno": "Terreno",
    "Duplex": "PH", "Triplex": "PH", "Loft": "Departamento",
    "Casa de campo": "Casa", "Finca": "Casa", "Quinta": "Casa",
    "Chalet": "Casa", "Villa": "Casa",
  };
  const tipo = tipoMap[t.type?.name] || t.type?.name || "Departamento";

  // Precio: buscar en operations array
  const precio = t.operations?.[0]?.prices?.[0]?.price || 0;

  // Antigüedad: age es número de años, 0 = a estrenar
  const antiguedad = (t.age === 0 || t.age === "0") ? "0"
                   : t.age ? String(t.age) : "";

  // DORMITORIOS = suite_amount (NO room_amount que son ambientes)
  const dormitorios = t.suite_amount != null ? String(t.suite_amount) : "";

  // Ambientes (dato extra informativo)
  const ambientes = t.room_amount ? String(t.room_amount) : "";

  // Descripción limpia (sin HTML)
  const desc = (t.description || t.description_only || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 400);

  // Datos faltantes para aviso en UI
  const missingFields = [];
  if (!supCubierta && !supTotal) missingFields.push("superficies");
  if (!precio)                   missingFields.push("precio");
  if (!dormitorios)              missingFields.push("dormitorios");

  return {
    id:              Date.now() + Math.random(),
    direccion:       address,
    barrio,
    tipologia:       tipo,
    precio:          precio ? String(Math.round(precio)) : "",
    supCubierta,
    supSemicubierta,
    supDescubierta,
    supBalcon,
    supTotal,
    antiguedad,
    dormitorios,
    ambientes,                   // campo extra informativo
    banos:           t.bathroom_amount ? String(t.bathroom_amount)   : "",
    estacionamiento: t.parking_lot_amount ? String(t.parking_lot_amount) : "",
    orientacion:     t.orientation    || "",
    condicion:       t.property_condition || "",
    disposicion:     t.disposition    || "",
    comentarios:     desc,
    qualifications:  defQuals(),
    agentId:         null,
    fecha:           new Date().toISOString().slice(0, 10),
    tipo:            "base",
    _tokkoId:        String(t.id),
    _tokkoUrl:       t.public_url || "",   // link directo a la ficha en Tokko
    _tokkoRef:       t.reference_code || "",
    _ciudad:         ciudad,
    _lat:            t.geo_lat  ? parseFloat(t.geo_lat)  : null,
    _lng:            t.geo_long ? parseFloat(t.geo_long) : null,
    _missingFields:  missingFields.length ? missingFields : null,
  };
}

function tokkoContactToObj(c, propsMap) {
  const propIds = (c.properties || []).map(p => String(p.id || p));
  const linkedProps = propIds.map(id => propsMap[id]).filter(Boolean);
  return {
    id:           String(c.id),
    nombre:       [c.first_name, c.last_name].filter(Boolean).join(" ") || c.name || "Sin nombre",
    email:        c.email || "",
    telefono:     c.phone || c.cellphone || "",
    tipo:         c.tags?.includes("owner") || c.is_owner ? "propietario" : "interesado",
    propiedades:  linkedProps,
    propIds,
    fecha:        c.created || c.date || "",
    comentarios:  c.notes || c.comment || "",
    _tokkoId:     String(c.id),
  };
}

// ═══════════════════════════════════════════════════════════════
// LOG PANEL — pestaña Registro en Admin
// ═══════════════════════════════════════════════════════════════
function LogPanel({ appLogs, logsLoading, loadLogs, nivelColor, catIcon, CATS, card, tabBtn }) {
  const [catFilter, setCatFilter] = useState("");
  const [nivelFilter, setNivelFilter] = useState("");

  const visible = appLogs.filter(l => {
    if (catFilter   && l.categoria !== catFilter)   return false;
    if (nivelFilter && l.nivel     !== nivelFilter)  return false;
    return true;
  });

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {/* Toolbar */}
      <div style={{ ...card, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <button onClick={loadLogs} disabled={logsLoading}
          style={{ fontSize: 12, padding: "5px 12px", background: C.primary, color: "white", border: "none", borderRadius: 6, cursor: logsLoading ? "default" : "pointer", display: "inline-flex", alignItems: "center", gap: 5, flexShrink: 0 }}>
          {logsLoading
            ? <><div style={{ width: 9, height: 9, borderRadius: "50%", border: "2px solid rgba(255,255,255,0.4)", borderTopColor: "white", animation: "spin 0.8s linear infinite" }} />Cargando…</>
            : "↻ Actualizar"}
        </button>
        <span style={{ fontSize: 12, color: "var(--color-text-secondary)", flexShrink: 0 }}>
          {visible.length}{visible.length !== appLogs.length ? ` de ${appLogs.length}` : ""} evento{appLogs.length !== 1 ? "s" : ""}
        </span>
        <div style={{ display: "flex", gap: 5, flexWrap: "wrap", marginLeft: "auto" }}>
          {CATS.map(({ k, label }) => (
            <button key={k} onClick={() => setCatFilter(k)}
              style={{ fontSize: 11, padding: "3px 9px", borderRadius: 5, border: "0.5px solid", cursor: "pointer",
                background: catFilter === k ? C.primary : "var(--color-background-secondary)",
                color:      catFilter === k ? "white"   : "var(--color-text-secondary)",
                borderColor:catFilter === k ? C.primary : "var(--color-border-tertiary)" }}>
              {label}
            </button>
          ))}
        </div>
        <div style={{ display: "flex", gap: 5 }}>
          {[{ k: "", label: "●●●" }, { k: "ok", label: "✓ OK" }, { k: "info", label: "ℹ Info" }, { k: "warn", label: "⚠ Warn" }, { k: "error", label: "✕ Error" }].map(({ k, label }) => (
            <button key={k} onClick={() => setNivelFilter(k)}
              style={{ fontSize: 11, padding: "3px 9px", borderRadius: 5, border: "0.5px solid", cursor: "pointer",
                background: nivelFilter === k ? (k === "ok" ? "#2a7d50" : k === "warn" ? "#b8860b" : k === "error" ? C.primary : k === "info" ? "#2a50aa" : C.primary) : "var(--color-background-secondary)",
                color:      nivelFilter === k ? "white" : "var(--color-text-secondary)",
                borderColor:nivelFilter === k ? "transparent" : "var(--color-border-tertiary)" }}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Lista */}
      {visible.length === 0 && !logsLoading && (
        <div style={{ ...card, textAlign: "center", padding: "2.5rem", color: "var(--color-text-secondary)", fontSize: 13 }}>
          {appLogs.length === 0
            ? <>No hay eventos registrados todavía.<br /><span style={{ fontSize: 12, color: "var(--color-text-tertiary)" }}>Los eventos se registran automáticamente mientras usás la app.</span></>
            : "No hay eventos con esos filtros."}
        </div>
      )}

      <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
        {visible.map((log, i) => {
          const col = nivelColor[log.nivel] || nivelColor.info;
          const ts  = log.ts
            ? new Date(log.ts).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
            : "";
          const icon = catIcon[log.categoria] || "📌";
          return (
            <div key={i} style={{ display: "flex", alignItems: "flex-start", gap: 10, padding: "9px 13px", background: col.bg, border: `0.5px solid ${col.border}`, borderRadius: 8, borderLeft: `3px solid ${col.dot}` }}>
              <div style={{ fontSize: 15, flexShrink: 0, marginTop: 1 }}>{icon}</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8, flexWrap: "wrap" }}>
                  <span style={{ fontSize: 12, fontWeight: 500, color: col.dot }}>{log.mensaje}</span>
                  <span style={{ fontSize: 10, color: "var(--color-text-tertiary)", whiteSpace: "nowrap", flexShrink: 0 }}>{ts}</span>
                </div>
                {log.detalle && <div style={{ fontSize: 11, color: "var(--color-text-secondary)", marginTop: 2 }}>{log.detalle}</div>}
                <div style={{ fontSize: 10, color: "var(--color-text-tertiary)", marginTop: 3, display: "flex", gap: 8 }}>
                  {log.agente && <span>👤 {log.agente}</span>}
                  {log.categoria && <span style={{ padding: "1px 5px", background: "rgba(0,0,0,0.07)", borderRadius: 3 }}>{log.categoria}</span>}
                  <span style={{ padding: "1px 5px", background: "rgba(0,0,0,0.07)", borderRadius: 3 }}>{log.nivel}</span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─── ESTILOS COMUNES TASACIONES ──────────────────────────────
const TASA_STYLES = {
  card:    { background: "#FFFFFF", border: "0.5px solid var(--color-border-tertiary)", borderRadius: 12, padding: "1.25rem" },
  cardRed: { background: "#FFFFFF", border: `0.5px solid ${C.primaryBorder}`, borderRadius: 12, padding: "1.25rem" },
  page:    { background: "#FFFFFF", minHeight: "100vh" },
  inner:   { maxWidth: 1000, margin: "0 auto", padding: "1.5rem 1rem" },
  btn:     { background: C.primary, color: "white", border: "none", padding: "8px 18px", borderRadius: 8, cursor: "pointer", fontWeight: 500, fontSize: 13 },
  btnG:    { fontSize: 13, padding: "6px 12px" },
  tabBtn:  (active) => ({ fontSize: 12, padding: "5px 12px", background: active ? C.primary : "var(--color-background-secondary)", color: active ? "white" : "var(--color-text-secondary)", border: "none", borderRadius: 6, cursor: "pointer" }),
};

// ─── FACTORES DE PONDERACIÓN POR DEFECTO ─────────────────────
const DEFAULT_FACTORS = { "Muy inferior": -0.05, "Inferior": -0.025, "Equivalente": 0, "Superior": 0.025, "Muy superior": 0.05 };

// Pesos relativos de cada variable de calificación (configurable por admin)
const DEFAULT_QUAL_WEIGHTS = {
  "Ubicación":             2.5,
  "Calidad constructiva":  1.5,
  "Distribución":          1.2,
  "Estacionamiento":       1.0,
  "Mantenimiento":         0.8,
  "Equipamiento":          0.7,
  "Vistas":                0.5,
};

// Factor de descuento de mercado por defecto (brecha publicación/cierre)
// 0.08 = 8% de descuento sobre los precios publicados para estimar precio real
const DEFAULT_MARKET_DISCOUNT = 0.08;

// ═══════════════════════════════════════════════════════════════
// APP PRINCIPAL
// ═══════════════════════════════════════════════════════════════
function TasaAppInner({ onExit, initialAgent, whatsappHabilitado = true, sharedState = {}, onEvent = () => {}, tokkoKey = null, backendUrl = null, tenantId = null, agendaOpen = false, setAgendaOpen = () => {} }) {
  // ── Credenciales operativas por tenant (Fase 4) ───────────────────────────
  // Si AppShell provee valores desde la tabla tenants, se usan esos.
  // Si no (superadmin, agente sin tenant_id, o tenant sin configurar), se usan
  // las constantes hardcodeadas como fallback — sin romper nada.
  const TOKKO_KEY_ACTIVE   = tokkoKey   || TOKKO_KEY;
  const BACKEND_URL_ACTIVE = backendUrl || BACKEND_URL_GLOBAL;
  const [agents,    setAgents]    = useState(INIT_AGENTS);
  const [agent,     setAgent]     = useState(initialAgent || null);
  const [props,     setProps]     = useState(INIT_PROPS);
  const [ops,       setOps]       = useState([]);
  const [screen,    setScreen]    = useState(initialAgent ? "menu" : "login");
  const [mobileOpen, setMobileOpen] = useState(false);
  const [login,     setLogin]     = useState({ email: "", password: "", error: "" });
  const [propForm,  setPropForm]  = useState(defProp());
  const [tas,       setTas]       = useState({ step: 1, subj: defProp(), selIds: [], tq: {}, barrio: "", busqueda: "", pct1: "10", pct2: "20", res: null, valorManual: "", metodo: "simple", preview: null });
  const [editProp,  setEditProp]  = useState(null);
  const [mercadoAbierto, setMercadoAbierto] = useState(false);
  const mercado = useMercadoWeb({ apiUrl: BACKEND_URL_ACTIVE, tenantId, activo: mercadoAbierto });
  // Etapa H: análisis explicado (lo redacta el backend; la revisión con semáforo se hace acá, sin IA)
  const generarAnalisis = async (entrada, { modelo } = {}) => {
    const r = await fetch(`${BACKEND_URL_ACTIVE}/api/analisis-tasacion/generar`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tenant_id: tenantId, entrada, modelo }),
      signal: AbortSignal.timeout(120000),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error((j.error || `Error ${r.status}`) + (j.detalle ? ` (${j.detalle})` : ""));
    return j;
  };
  // Guarda el análisis dentro de una tasación del historial (reimprimir no vuelve a gastar tokens)
  const guardarAnalisisOp = (op) => async (a) => {
    try {
      if (!op?._sbId) return;
      const nuevo = { ...op, analisis: a };
      await DB.update("operations", op._sbId, nuevo);
      setOps(prev => prev.map(o => (o._sbId === op._sbId ? nuevo : o)));
    } catch (e) { console.warn("analisis:", e.message); }
  };
  // Comparables que se pueden elegir: base propia + publicaciones web. Al retasar se suman, como respaldo, los datos guardados
  // en la tasación anterior de los que ya no estén disponibles (solo si traen precio y superficie para poder calcular).
  const compsPool = (() => {
    const base = [...props, ...mercado.avisos];
    const vivos = new Set(base.map(p => String(p.id)));
    const respaldo = (tas.retasarDe?.snaps || []).filter(c => !vivos.has(String(c.id)) && supComp(c) > 0 && parseFloat(c.precio) > 0);
    return respaldo.length ? [...base, ...respaldo] : base;
  })();
  // Retasar: reabre una tasación guardada con la propiedad, los comparables, las calificaciones y los parámetros que se usaron
  const retasar = (op) => {
    try {
      // La propiedad tasada: por id (sin importar si es número o texto) o, en tasaciones viejas, por tipo/dirección/fecha.
      const guardada = props.find(p => String(p.id) === String(op.propId))
        || props.find(p => p.tipo === "tasacion" && p.fecha === op.fecha && String(op.detalle || "").startsWith(`${p.tipologia} en ${p.barrio}`))
        || op.subjTasado || null;
      if (!guardada) {
        console.error("retasar: no se encontró la propiedad", { propId: op.propId, op });
        notify(`No se encontró la propiedad de esta tasación (id ${op.propId ?? "vacío"}). Mirá la consola (F12) y avisame.`, "error");
        return;
      }
      const { _sbId, id, precio, fecha, tipo, agentId, ...datos } = guardada;
      const snaps = Array.isArray(op.comparables) ? op.comparables : [];
      setTas({
        step: 2, subj: { ...defProp(), ...datos }, selIds: snaps.map(c => c.id), tq: { ...(op.tq || {}) },
        barrio: "", busqueda: "", pct1: String(op.pct1 || 10), pct2: String(op.pct2 || 20), res: null,
        valorManual: op.valorManual ? String(op.valorManual) : "", metodo: op.metodo || "simple", preview: null,
        retasarDe: { opId: op.id, fecha: op.fecha, valorAnterior: op.valorCalc, snaps },
      });
      setMercadoAbierto(true); // para que carguen las publicaciones web
      setScreen("tasacion");
      if (typeof window !== "undefined") window.scrollTo?.(0, 0);
    } catch (e) {
      console.error("retasar:", e);
      notify("No se pudo retasar: " + (e?.message || e), "error");
    }
  };
  const [expandedIds, setExpandedIds] = useState(new Set());
  const [filterB,       setFilterB]       = useState("");
  const [filterTipo,    setFilterTipo]    = useState("");
  const [filterFuente,  setFilterFuente]  = useState("");
  const [filterCiudad,  setFilterCiudad]  = useState("");
  const [selPIds,   setSelPIds]   = useState([]);
  const [dbTab,     setDbTab]     = useState("lista");
  const [notif,     setNotif]     = useState(null);
  const [activeTab, setActiveTab] = useState("tasaciones");
  const [appName,   setAppName]   = useState("TasaApp");
  const [logoUrl,   setLogoUrl]   = useState(null);
  const [showHint,  setShowHint]  = useState(true);
  const [contacto,  setContacto]  = useState({ inmobiliaria: "", telefono: "", email: "", web: "" });
  const [adminTab,  setAdminTab]  = useState("agents");

  // ── BOT WHATSAPP CONFIG ───────────────────────────────────────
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
  const [tasRecordatorios, setTasRecordatorios] = useState([]);
  const [loadingRec,       setLoadingRec]       = useState(false);

  // ── Plantillas Word + Factores ponderables (sesión) ──────────
  const [plantillas,      setPlantillas]      = useState({ tasacion:null, contrato:null, recibo:null, liquidacion:null });
  const [plantillasUrls,  setPlantillasUrls]  = useState({ tasacion:null, contrato:null, recibo:null, liquidacion:null });
  const [docFormats,      setDocFormats]      = useState({ tasacion:"word", contrato:"word", recibo:"word", liquidacion:"word" });
  const [qualFactors,  setQualFactors]  = useState(DEFAULT_FACTORS);
  const [qualWeights,  setQualWeights]  = useState(DEFAULT_QUAL_WEIGHTS);
  const [marketDiscount, setMarketDiscount] = useState(DEFAULT_MARKET_DISCOUNT);
  const [editAgent, setEditAgent] = useState(null);
  const [newAForm,  setNewAForm]  = useState({ email: "", password: "", name: "", role: "agent", telefono: "" });
  const [helpTab,   setHelpTab]   = useState("tutorial");
  const [impErr,    setImpErr]    = useState("");
  const [loading,   setLoading]   = useState(true);
  const [tokkoLoading,   setTokkoLoading]   = useState(false);
  const [tokkoResult,    setTokkoResult]    = useState(null);
  const [repairLoading,  setRepairLoading]  = useState(false);
  const [repairResult,   setRepairResult]   = useState(null);
  const [tokkoContacts,  setTokkoContacts]  = useState([]);
  const [contactsLoading,setContactsLoading]= useState(false);
  const [contactsFilter, setContactsFilter] = useState({ tipo: "", buscar: "" });
  const [selectedContact,setSelectedContact]= useState(null);
  const [propStats,      setPropStats]      = useState({});   // { propId: {visitas, consultas} }
  const [statsLoading,   setStatsLoading]   = useState(false);
  const logoRef   = useRef();
  const importRef = useRef();

  // ── Registro de eventos ──────────────────────────────────────
  const [appLogs,     setAppLogs]     = useState([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [coldToast,   setColdToast]   = useState(false);
  const [offlineModal,setOfflineModal]= useState(false);

  // ── Propietarios y Recordatorios ─────────────────────────────
  const [propietarios,      setPropietarios]      = useState([]);
  const [recordatorios,     setRecordatorios]     = useState([]);
  const [selPropIds,        setSelPropIds]        = useState([]); // checkboxes en pantalla propietarios
  const [recModal,          setRecModal]          = useState(null); // { propietarios: [...], step: 1|2 }
  const [propFilterBuscar,  setPropFilterBuscar]  = useState("");
  const [propFilterOrigen,  setPropFilterOrigen]  = useState("");

  const addLog = (nivel, categoria, mensaje, detalle = "") => {
    const entry = {
      ts:        new Date().toISOString(),
      nivel,       // "info" | "ok" | "warn" | "error"
      categoria,   // "auth" | "import" | "repair" | "datos" | "config" | "backup" | "sync"
      mensaje,
      detalle,
      agente:    agent?.name || "Sistema",
    };
    setAppLogs(prev => [entry, ...prev]);
    DB.insertLog(entry);
  };

  const loadLogs = async () => {
    setLogsLoading(true);
    try {
      const rows = await DB.listLogs(300, tenantId);
      setAppLogs(rows);
    } catch {}
    setLogsLoading(false);
  };

  const loadTasRecordatorios = async () => {
    setLoadingRec(true);
    try {
      const rows = await DB.listRecordatorios(tenantId);
      setTasRecordatorios(Array.isArray(rows) ? rows : []);
    } catch { /* tabla aún no creada en Supabase — silencioso */ }
    setLoadingRec(false);
  };

  const notify  = (msg, type = "success") => { setNotif({ msg, type }); setTimeout(() => setNotif(null), 3200); };

  // Guard backend para botones Word en TasaApp
  const guardBackendTasa = (nombreArchivo = "") => {
    if (RenderBackend.status === "offline") {
      setOfflineModal(true);
      addLog("error", "backend", "Backend offline al intentar exportar tasación", nombreArchivo);
      return false;
    }
    if (RenderBackend.isCold()) {
      setColdToast(true);
      addLog("warn", "backend", "Intento de llamado con backend frío (tasación)", nombreArchivo);
      RenderBackend.warmup(agent?.name || "Sistema", (e) => { DB.insertLog({ ts: new Date().toISOString(), ...e }).catch(() => {}); });
      return false;
    }
    return true;
  };
  const isAdmin = agent?.role === "admin" || agent?.role === "superadmin";
  // Pantallas de flujo (carga rápida, alta de propiedad, wizard de tasación)
  // se lanzan con un botón desde "Inicio" y no son ítems propios del menú
  // lateral — mientras dura el flujo, el sidebar sigue marcando "Inicio".
  const navScreen = (screen === "carga_rapida" || screen === "addprop" || screen === "tasacion") ? "menu" : screen;
  // Barrios y ciudades normalizados a Title Case y sin duplicados por capitalización
  const barrios     = useMemo(() => [...new Set(props.map(p => toTitleCase(p.barrio)).filter(Boolean))].sort(), [props]);
  const ciudades    = useMemo(() => [...new Set(props.map(p => toTitleCase(p._ciudad || p.barrio)).filter(Boolean))].sort(), [props]);
  const tipologias2 = useMemo(() => [...new Set(props.map(p => p.tipologia).filter(Boolean))].sort(), [props]);
  const myOps   = ops.filter(o => o.agentId === agent?.id);

  // ── Advertencias de duplicados ───────────────────────────────
  const [dupWarning, setDupWarning] = useState(null); // null | { warnings: string[], onConfirm: fn }

  const checkDuplicates = (direccion, barrio, localidad, photoUrl, excludeId = null) => {
    const warnings = [];
    const dir  = (direccion || "").trim().toLowerCase();
    const bar  = (barrio    || "").trim().toLowerCase();
    const loc  = (localidad || "").trim().toLowerCase();
    const url  = (photoUrl  || "").trim().toLowerCase();

    for (const p of props) {
      if (excludeId && p.id === excludeId) continue;
      const pDir = (p.direccion || "").trim().toLowerCase();
      const pBar = (p.barrio    || "").trim().toLowerCase();
      const pLoc = (p.localidad || "").trim().toLowerCase();
      const pUrl = (p.photoUrl  || "").trim().toLowerCase();

      // Coincidencia de dirección + barrio + localidad
      if (dir && bar && pDir === dir && pBar === bar && (!loc || pLoc === loc)) {
        warnings.push(`📍 Dirección "${p.direccion}" en ${p.barrio}${p.localidad ? ", " + p.localidad : ""} ya existe en la base.`);
      }
      // Coincidencia de URL
      if (url && pUrl === url) {
        warnings.push(`🔗 La URL ingresada ya corresponde a "${p.direccion || "(sin dir.)"}" en ${p.barrio || "(sin barrio)"}.`);
      }
    }
    return [...new Set(warnings)]; // evitar duplicados del mismo aviso
  };

  // ── Supabase Realtime WebSocket ──────────────────────────────
  // Sincronización instantánea — cualquier cambio de otro agente
  // aparece en pantalla en menos de 1 segundo sin recargar.
  const [syncing,    setSyncing]    = useState(false);
  const [rtStatus,   setRtStatus]   = useState("connecting"); // connecting|live|error
  const channelRef = useRef(null);

  // ── Carga rápida (hooks en nivel superior — Regla de Hooks) ───
  const defRowCR = () => ({
    _id: Date.now() + Math.random(),
    id: Date.now() + Math.floor(Math.random() * 9999),
    direccion: "", barrio: "", localidad: "", partido: "",
    tipologia: "Departamento", precio: "",
    supCubierta: "", supSemicubierta: "", supDescubierta: "", supBalcon: "", supTotal: "",
    antiguedad: "", dormitorios: "", banos: "", estacionamiento: "",
    comentarios: "", photoUrl: "",
    qualifications: defQuals(), agentId: null,
    fecha: new Date().toISOString().slice(0, 10), tipo: "base",
  });
  const [crRows,       setCrRows]       = useState([defRowCR()]);
  const [crSaving,     setCrSaving]     = useState(false);
  const [crSavedCount, setCrSavedCount] = useState(0);
  const [crPreview,    setCrPreview]    = useState(null);
  const [crPreviewErr, setCrPreviewErr] = useState("");

  useEffect(() => {
    if (loading) return;
    let ws = null;
    let pingInterval = null;
    let reconnectTimeout = null;
    let closed = false;

    const connect = () => {
      if (closed) return;
      try {
        // Supabase Realtime WebSocket endpoint
        const wsUrl = `wss://sjsrdprjriwuefasmqjz.supabase.co/realtime/v1/websocket`;
        ws = new WebSocket(wsUrl);
        channelRef.current = ws;

        ws.onopen = () => {
          setRtStatus("live");
          // Suscribirse a cambios en las tres tablas
          const sub = (table) => ws.send(JSON.stringify({
            topic: `realtime:public:${table}`,
            event: "phx_join",
            payload: { config: { broadcast: { self: true }, presence: { key: "" } } },
            ref: table,
          }));
          sub("properties"); sub("operations"); sub("agents");
          // Ping cada 25s para mantener la conexión viva
          pingInterval = setInterval(() => {
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ topic: "phoenix", event: "heartbeat", payload: {}, ref: "hb" }));
            }
          }, 25000);
        };

        ws.onmessage = async (e) => {
          try {
            const msg = JSON.parse(e.data);
            const ev = msg.event;
            // Recargar tabla afectada cuando hay INSERT, UPDATE o DELETE
            if (ev === "INSERT" || ev === "UPDATE" || ev === "DELETE") {
              const table = msg.topic?.replace("realtime:public:", "");
              if (table === "properties") {
                const rows = await DB.list("properties", tenantId);
                setProps(rows.length ? rowsToObj(rows) : []);
              } else if (table === "operations") {
                const rows = await DB.list("operations", tenantId);
                setOps(rows.length ? rowsToObj(rows) : []);
              } else if (table === "agents") {
                const rows = await DB.list("agents", tenantId);
                setAgents(rows.length ? rowsToObj(rows) : []);
              }
            }
          } catch {}
        };

        ws.onerror = () => setRtStatus("error");

        ws.onclose = () => {
          clearInterval(pingInterval);
          setRtStatus("error");
          // Reconectar en 5 segundos si no fue cierre intencional
          if (!closed) {
            reconnectTimeout = setTimeout(connect, 5000);
          }
        };
      } catch {
        setRtStatus("error");
      }
    };

    connect();
    return () => {
      closed = true;
      clearInterval(pingInterval);
      clearTimeout(reconnectTimeout);
      if (ws) ws.close();
    };
  }, [loading]); // eslint-disable-line

  // syncData queda disponible para forzar recarga manual
  const syncData = async () => {
    setSyncing(true);
    try {
      const [agR, prR, opR] = await Promise.all([
        DB.list("agents", tenantId), DB.list("properties", tenantId), DB.list("operations", tenantId),
      ]);
      setAgents(agR.length ? rowsToObj(agR) : []);
      setProps(prR.length ? rowsToObj(prR) : []);
      setOps(opR.length ? rowsToObj(opR) : []);
      notify("Datos actualizados");
      addLog("info", "sync", "Sincronización manual forzada", `${prR.length} props · ${agR.length} agentes · ${opR.length} ops`);
    } catch (e) { notify("Error al sincronizar: " + e.message, "error"); }
    setSyncing(false);
  };

  // ── Carga inicial desde Supabase ─────────────────────────
  useEffect(() => {
    (async () => {
      try {
        const [agR, prR, opR, propR, recR, cfgName, cfgLogo, cfgHint, cfgContacto, cfgUrls, cfgFormats, cfgFactors, cfgWeights, cfgDiscount, cfgBot] = await Promise.all([
          DB.list("agents", tenantId), DB.list("properties", tenantId), DB.list("operations", tenantId),
          DB.listPropietarios(tenantId), DB.listRecordatorios(tenantId),
          DB.getConfig("appName",  "TasaApp", tenantId),
          DB.getConfig("logoUrl",  null, tenantId),
          DB.getConfig("showHint", true, tenantId),
          DB.getConfig("contacto", { inmobiliaria: "", telefono: "", email: "", web: "" }, tenantId),
          DB.getConfig("plantillasUrls", { tasacion: null, contrato: null, recibo: null, liquidacion: null }, tenantId),
          DB.getConfig("docFormats", { tasacion: "word", contrato: "word", recibo: "word", liquidacion: "word" }, tenantId),
          DB.getConfig("qualFactors",    DEFAULT_FACTORS, tenantId),
          DB.getConfig("qualWeights",    DEFAULT_QUAL_WEIGHTS, tenantId),
          DB.getConfig("marketDiscount", DEFAULT_MARKET_DISCOUNT, tenantId),
          DB.getConfig("bot_config", null, tenantId),
        ]);
        if (agR.length) setAgents(rowsToObj(agR));
        if (prR.length) setProps(rowsToObj(prR));
        if (opR.length) setOps(rowsToObj(opR));
        if (propR.length) setPropietarios(propR);
        if (recR.length)  setRecordatorios(recR);
        setAppName(cfgName);
        setLogoUrl(cfgLogo);
        setShowHint(cfgHint);
        if (cfgContacto) setContacto(cfgContacto);
        if (cfgUrls) setPlantillasUrls(cfgUrls);
        if (cfgFormats) setDocFormats(cfgFormats);
        if (cfgFactors)  setQualFactors(cfgFactors);
        if (cfgWeights)  setQualWeights(cfgWeights);
        if (cfgDiscount != null) setMarketDiscount(cfgDiscount);
        if (cfgBot) setBotConfig(p => ({ ...BOT_CFG_DEF, ...cfgBot }));
        // Log de inicio
        const entry = { ts: new Date().toISOString(), nivel: "info", categoria: "sync", mensaje: "App iniciada — datos cargados desde Supabase", detalle: `${prR.length} props · ${agR.length} agentes · ${opR.length} ops`, agente: "Sistema" };
        setAppLogs(prev => [entry, ...prev]);
        DB.insertLog(entry);
      } catch (e) {
        console.warn("Supabase:", e.message);
      } finally {
        setLoading(false);
      }
    })();
  }, [tenantId]); // SHELL-BUG-03 fix: recargar si cambia el tenant

  useEffect(() => { if (!loading) DB.setConfig("appName",      appName,       tenantId); }, [appName]);       // eslint-disable-line
  useEffect(() => { if (!loading) DB.setConfig("logoUrl",      logoUrl,       tenantId); }, [logoUrl]);       // eslint-disable-line
  useEffect(() => { if (!loading) DB.setConfig("showHint",     showHint,      tenantId); }, [showHint]);      // eslint-disable-line
  useEffect(() => { if (!loading) DB.setConfig("contacto",     contacto,      tenantId); }, [contacto]);      // eslint-disable-line
  useEffect(() => { if (!loading) DB.setConfig("qualFactors",  qualFactors,   tenantId); }, [qualFactors]);   // eslint-disable-line
  useEffect(() => { if (!loading) DB.setConfig("qualWeights",  qualWeights,   tenantId); }, [qualWeights]);   // eslint-disable-line
  useEffect(() => { if (!loading) DB.setConfig("marketDiscount", marketDiscount, tenantId); }, [marketDiscount]); // eslint-disable-line

  // ── Login ────────────────────────────────────────────────
  const doLogin = () => {
    const found = agents.find(a => a.email === login.email && a.password === login.password && a.activo);
    if (found) {
      setAgent(found); setScreen("menu");
      // log después del set — usamos found directamente
      const entry = { ts: new Date().toISOString(), nivel: "ok", categoria: "auth", mensaje: `Inicio de sesión: ${found.name}`, detalle: found.email, agente: found.name };
      setAppLogs(prev => [entry, ...prev]);
      DB.insertLog(entry);
    }
    else {
      setLogin(p => ({ ...p, error: "Email o contraseña incorrectos" }));
      const entry = { ts: new Date().toISOString(), nivel: "warn", categoria: "auth", mensaje: "Intento de login fallido", detalle: login.email, agente: "Sistema" };
      setAppLogs(prev => [entry, ...prev]);
      DB.insertLog(entry);
    }
  };
  const logout = () => {
    addLog("info", "auth", `Cierre de sesión: ${agent?.name || ""}`, "");
    setAgent(null); setScreen("login"); setLogin({ email: "", password: "", error: "" }); if (onExit) onExit();
  };
  const handleLogo = e => { const f = e.target.files[0]; if (!f) return; const r = new FileReader(); r.onload = ev => setLogoUrl(ev.target.result); r.readAsDataURL(f); };

  // ── Propiedades ──────────────────────────────────────────
  const doSaveProp = async () => {
    const p = { ...propForm, id: Date.now(), agentId: agent.id, fecha: new Date().toISOString().slice(0, 10), tipo: "base" };
    try {
      const rows = await DB.insert("properties", p, tenantId);
      const saved = rows[0] ? { ...rows[0].data, _sbId: rows[0].id } : p;
      setProps(prev => [...prev, saved]);
      const op = { id: Date.now(), tipo: "Nueva propiedad", agentId: agent.id, fecha: saved.fecha, detalle: `${saved.tipologia} en ${saved.barrio}` };
      const opR = await DB.insert("operations", op, tenantId);
      setOps(prev => [...prev, opR[0] ? { ...opR[0].data, _sbId: opR[0].id } : op]);
    } catch (e) { notify("Error: " + e.message, "error"); return; }
    setPropForm(defProp()); notify("Propiedad guardada"); setScreen("menu");
    addLog("ok", "datos", `Propiedad agregada: ${p.direccion || p.barrio}`, `${p.tipologia} · ${p.barrio}`);
  };

  const saveProp = () => {
    const warns = checkDuplicates(propForm.direccion, propForm.barrio, propForm.localidad, propForm.photoUrl);
    if (warns.length > 0) {
      setDupWarning({ warnings: warns, onConfirm: () => { setDupWarning(null); doSaveProp(); } });
    } else {
      doSaveProp();
    }
  };

  const updateProp = async () => {
    try {
      if (editProp._sbId) await DB.update("properties", editProp._sbId, editProp);
      setProps(prev => prev.map(p => p.id === editProp.id ? editProp : p));
      const op = { id: Date.now(), tipo: "Edición", agentId: agent.id, fecha: new Date().toISOString().slice(0, 10), detalle: `Modificación en ${editProp.barrio}` };
      const opR = await DB.insert("operations", op, tenantId);
      setOps(prev => [...prev, opR[0] ? { ...opR[0].data, _sbId: opR[0].id } : op]);
    } catch (e) { notify("Error: " + e.message, "error"); return; }
    setEditProp(null); notify("Propiedad actualizada"); setScreen("database");
    addLog("ok", "datos", `Propiedad editada: ${editProp.direccion || editProp.barrio}`, `${editProp.tipologia} · ${editProp.barrio}`);
  };

  const delProps = async () => {
    if (!selPIds.length) return;
    if (!isAdmin) { notify("Solo administradores pueden eliminar", "error"); return; }
    const n    = selPIds.length;
    const dirs = props.filter(p => selPIds.includes(p.id)).slice(0, 3).map(p => p.direccion || p.barrio || "Sin dirección");
    const prev = dirs.join("\n") + (n > 3 ? `\n…y ${n - 3} más` : "");
    if (!window.confirm(`⚠️ ¿Estás seguro de que querés eliminar ${n} propiedad${n > 1 ? "es" : ""}?\n\n${prev}\n\nEsta acción no se puede deshacer.`)) return;
    try {
      const toDel = props.filter(p => selPIds.includes(p.id));
      await Promise.all(toDel.filter(p => p._sbId).map(p => DB.remove("properties", p._sbId)));
    } catch (e) { notify("Error: " + e.message, "error"); return; }
    setProps(prev => prev.filter(p => !selPIds.includes(p.id)));
    setSelPIds([]); notify(`${n} eliminada${n > 1 ? "s" : ""}`);
    addLog("warn", "datos", `${n} propiedad${n > 1 ? "es" : ""} eliminada${n > 1 ? "s" : ""}`, dirs.join(", "));
  };

  // ── Tasación ─────────────────────────────────────────────
  const matching = useMemo(() => props.filter(p => {
    if (tas.barrio && !p.barrio.toLowerCase().includes(tas.barrio.toLowerCase())) return false;
    if (tas.busqueda) {
      const q = tas.busqueda.toLowerCase();
      const haystack = [p.direccion, p.barrio, p.tipologia, p.comentarios, p.dormitorios, p.banos, p.fecha].join(" ").toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  }), [props, tas.barrio, tas.busqueda]);

  // Calcula el score de similitud entre la propiedad a tasar y un comparable
  // (un dato que una publicación web no trae no cuenta como 0: ver calcSimilitudComp en TasacionesMercado.jsx)
  const calcSimilitud = (subj, comp) => calcSimilitudComp(subj, comp, supComp);

  // Calcula el factorTotal ponderado por los pesos de cada variable
  const factorTotalPonderado = (q, customFactors, weights) => {
    if (!q) return 0;
    const totalWeight = QUAL_VARS.reduce((a, v) => a + (weights[v] || 1), 0);
    return QUAL_VARS.reduce((a, v) => {
      const label = q[v];
      if (!label) return a;
      const factor = customFactors && label in customFactors
        ? (customFactors[label] || 0)
        : (QUAL_OPTIONS.find(o => o.label === label)?.factor || 0);
      const peso = (weights[v] || 1) / totalWeight * QUAL_VARS.length;
      return a + factor * peso;
    }, 0);
  };

  const calcPreview = () => {
    const sel = compsPool.filter(p => tas.selIds.includes(p.id));
    if (!sel.length) { notify("Seleccioná al menos una propiedad", "error"); return; }

    const supTot   = supComp(tas.subj);
    const discount = 1 - (marketDiscount || 0);
    const pct1     = parseFloat(tas.pct1) || 10;
    const pct2     = parseFloat(tas.pct2) || 20;

    const runMetodo = (metodo) => {
      const m2sBase = sel.map(p => {
        const q = tas.tq[p.id] || p.qualifications || defQuals();
        const factor = (metodo === "simple" || metodo === "similitud")
          ? factorTotal(q, qualFactors)
          : factorTotalPonderado(q, qualFactors, qualWeights);
        return valM2(p) * (1 + factor) * discount;
      });

      let weights;
      if (metodo === "simple" || metodo === "pesos") {
        weights = sel.map(() => 1 / sel.length);
      } else {
        const sims    = sel.map(p => calcSimilitud(tas.subj, p));
        const totalSim = sims.reduce((a, b) => a + b, 0);
        weights = sims.map(s => s / totalSim);
      }

      const avg    = m2sBase.reduce((a, b, i) => a + b * weights[i], 0);
      const vCalc  = avg * supTot;
      return { avg, vCalc, v110: vCalc * (1 + pct1/100), v120: vCalc * (1 + pct2/100) };
    };

    const metodos = ["simple", "similitud", "pesos", "combinado"];
    const resultados = {};
    metodos.forEach(m => { resultados[m] = runMetodo(m); });

    setTas(t => ({ ...t, preview: { resultados, supTot, pct1, pct2, sel } }));
  };

  const calcTas = () => {
    const sel = compsPool.filter(p => tas.selIds.includes(p.id));
    if (!sel.length) { notify("Seleccioná al menos una propiedad", "error"); return; }

    const metodo = tas.metodo || "simple";
    const discount = 1 - (marketDiscount || 0);
    const supTot = supComp(tas.subj);
    const pct1   = parseFloat(tas.pct1) || 10;
    const pct2   = parseFloat(tas.pct2) || 20;

    // Calcular m² ajustado base para cada comparable
    const m2sBase = sel.map(p => {
      const q = tas.tq[p.id] || p.qualifications || defQuals();
      let factor;
      if (metodo === "simple" || metodo === "similitud") {
        factor = factorTotal(q, qualFactors);
      } else {
        factor = factorTotalPonderado(q, qualFactors, qualWeights);
      }
      return valM2(p) * (1 + factor) * discount;
    });

    // Calcular pesos de similitud
    let weights;
    if (metodo === "simple" || metodo === "pesos") {
      weights = sel.map(() => 1 / sel.length);
    } else {
      const sims = sel.map(p => calcSimilitud(tas.subj, p));
      const totalSim = sims.reduce((a, b) => a + b, 0);
      weights = sims.map(s => s / totalSim);
    }

    // Promedio ponderado
    const avg    = m2sBase.reduce((a, b, i) => a + b * weights[i], 0);
    const avgSinDescuento = m2sBase.map((m, i) => m / discount * weights[i]).reduce((a, b) => a + b, 0);

    const vCalc       = avg * supTot;
    const vPublicacion = avgSinDescuento * supTot;

    const similitudes = sel.map(p => calcSimilitud(tas.subj, p));

    setTas(t => ({
      ...t,
      step: 3,
      analisis: null,
      res: {
        avg,
        avgSinDescuento,
        vCalc,
        vPublicacion,
        v110: vCalc * (1 + pct1/100),
        v120: vCalc * (1 + pct2/100),
        vPub110: vPublicacion * (1 + pct1/100),
        vPub120: vPublicacion * (1 + pct2/100),
        pct1, pct2,
        sel,
        m2s: m2sBase,
        weights,
        similitudes,
        tq: { ...tas.tq },
        metodo,
        marketDiscount: marketDiscount || 0,
      }
    }));
  };

  const finalizeTas = async () => {
    const { res, subj } = tas;
    const np = { ...subj, id: Date.now(), agentId: agent.id, precio: String(Math.round(res.vCalc)), fecha: new Date().toISOString().slice(0, 10), tipo: "tasacion" };
    let savedOpId = null;
    try {
      const prR = await DB.insert("properties", np, tenantId);
      const sp  = prR[0] ? { ...prR[0].data, _sbId: prR[0].id } : np;
      setProps(prev => [...prev, sp]);
      const comparablesSnap = res.sel.map((p, i) => ({
        id: p.id, direccion: p.direccion, barrio: p.barrio,
        tipologia: p.tipologia, precio: p.precio,
        m2Ajustado: res.m2s[i],
        ponderacionModificada: !!res.tq[p.id],
        ...camposSnapshot(p, !res.tq[p.id]),
      }));
      const op = { id: Date.now(), tipo: "Tasación", agentId: agent.id, fecha: sp.fecha, detalle: `${subj.tipologia} en ${subj.barrio} — ${fmtMoney(res.vCalc)}`, valorCalc: res.vCalc, valorPublicacion: res.vPublicacion, v110: res.v110, v120: res.v120, pct1: res.pct1||10, pct2: res.pct2||20, valorManual: tas.valorManual ? parseFloat(tas.valorManual) : null, comparables: comparablesSnap, tq: res.tq || {}, metodo: res.metodo || "simple", marketDiscount: res.marketDiscount || 0, propId: sp.id,
        // Etapa E: para reimprimir/armar el informe de una tasación guardada sin perder nada
        avg: res.avg ?? null, similitudes: res.similitudes || [], weights: res.weights || [],
        analisis: tas.analisis || null,
        retasadoDe: tas.retasarDe?.opId || null,
        subjTasado: { ...subj },   // respaldo para retasar aunque la propiedad guardada ya no esté en la lista
        mercado: mercado.datos?.estadisticas && mercado.datos?.busqueda ? { busqueda: { id: mercado.datos.busqueda.id, fecha: mercado.datos.busqueda.fecha, zona: mercado.datos.busqueda.zona || "", tipo: mercado.datos.busqueda.tipo || "" }, estadisticas: mercado.datos.estadisticas } : null };
      const opR = await DB.insert("operations", op, tenantId);
      const savedOp = opR[0] ? { ...opR[0].data, _sbId: opR[0].id } : op;
      savedOpId = savedOp._sbId || savedOp.id;
      setOps(prev => [...prev, savedOp]);

      // Guardar propietario en tas_propietarios si se ingresó nombre
      if (subj.propietarioNombre && subj.propietarioNombre.trim()) {
        const propRec = {
          nombre:          subj.propietarioNombre.trim(),
          telefono:        subj.propietarioContacto?.trim() || null,
          agente_id:       String(agent.id),
          agente_nombre:   agent.name,
          propiedad_dir:   subj.direccion || null,
          propiedad_barrio:subj.barrio || null,
          propiedad_tipo:  subj.tipologia || null,
          tasacion_op_id:  String(savedOpId),
          valor_tasacion:  res.vCalc ? Math.round(res.vCalc) : null,
          fecha_tasacion:  sp.fecha,
          origen:          "app",
          created_at:      new Date().toISOString(),
        };
        try {
          const rows = await DB.insertPropietario(propRec, tenantId);
          const saved = rows[0] || propRec;
          setPropietarios(prev => [saved, ...prev]);
        } catch(e2) { console.warn("tas_propietarios:", e2.message); }
      }
    } catch (e) { notify("Error: " + e.message, "error"); return; }
    notify("Tasación guardada"); setTas({ step: 1, subj: defProp(), selIds: [], tq: {}, barrio: "", busqueda: "", pct1: "10", pct2: "20", res: null, valorManual: "", metodo: "simple", preview: null }); setScreen("menu");
    addLog("ok", "datos", `Tasación guardada: ${subj.tipologia} en ${subj.barrio}`, fmtMoney(res.vCalc));
  };

  // ── Agentes ──────────────────────────────────────────────
  const saveNewAgent = async () => {
    if (!newAForm.email || !newAForm.password || !newAForm.name) { notify("Completá todos los campos", "error"); return; }
    if (agents.find(a => a.email === newAForm.email)) { notify("Ese email ya existe", "error"); return; }
    const na = { ...newAForm, id: Date.now(), activo: true };
    try {
      const rows = await DB.insert("agents", na, tenantId);
      setAgents(prev => [...prev, rows[0] ? { ...rows[0].data, _sbId: rows[0].id } : na]);
    } catch (e) { notify("Error: " + e.message, "error"); return; }
    setNewAForm({ email: "", password: "", name: "", role: "agent", telefono: "" }); notify("Agente creado");
    addLog("ok", "config", `Agente creado: ${na.name}`, na.email);
  };

  const delAgent = async id => {
    if (id === agent.id) { notify("No podés eliminarte a vos mismo", "error"); return; }
    if (!window.confirm("¿Eliminar este agente?")) return;
    const t = agents.find(a => a.id === id);
    try { if (t?._sbId) await DB.remove("agents", t._sbId); } catch (e) { notify("Error: " + e.message, "error"); return; }
    setAgents(prev => prev.filter(a => a.id !== id)); notify("Agente eliminado");
    addLog("warn", "config", `Agente eliminado: ${t?.name || id}`, t?.email || "");
  };

  const toggleRole = async id => {
    const t = agents.find(a => a.id === id);
    if (t?.role === "admin" && t.id === agent.id) { notify("No podés quitarte el rol de admin", "error"); return; }
    const u = { ...t, role: t.role === "admin" ? "agent" : "admin" };
    try { if (t?._sbId) await DB.update("agents", t._sbId, u); } catch (e) { notify("Error: " + e.message, "error"); return; }
    setAgents(prev => prev.map(a => a.id === id ? u : a)); notify("Rol actualizado");
  };

  const toggleActivo = async id => {
    if (id === agent.id) { notify("No podés desactivarte a vos mismo", "error"); return; }
    const t = agents.find(a => a.id === id);
    const u = { ...t, activo: !t.activo };
    try { if (t?._sbId) await DB.update("agents", t._sbId, u); } catch (e) { notify("Error: " + e.message, "error"); return; }
    setAgents(prev => prev.map(a => a.id === id ? u : a)); notify("Estado actualizado");
  };

  const saveEditAgent = async () => {
    if (!editAgent.email || !editAgent.name) { notify("Email y nombre son obligatorios", "error"); return; }
    if (agents.find(a => a.email === editAgent.email && a.id !== editAgent.id)) { notify("Ese email ya está en uso", "error"); return; }
    try { if (editAgent._sbId) await DB.update("agents", editAgent._sbId, editAgent); } catch (e) { notify("Error: " + e.message, "error"); return; }
    setAgents(prev => prev.map(a => a.id === editAgent.id ? editAgent : a));
    if (agent.id === editAgent.id) setAgent(editAgent);
    setEditAgent(null); notify("Datos actualizados");
  };

  // ── Tokko Broker ─────────────────────────────────────────────
  const importFromTokko = async () => {
    setTokkoLoading(true); setTokkoResult(null);
    let offset = 0, imported = 0, skipped = 0, errors = 0, hasMore = true;
    const existingIds = new Set(props.filter(p => p._tokkoId).map(p => p._tokkoId));
    try {
      while (hasMore) {
        const data = await fetchTokkoPage(offset, TOKKO_KEY_ACTIVE);
        const objects = data.objects || [];
        hasMore = !!data.meta?.next && objects.length > 0;
        for (const t of objects) {
          if (existingIds.has(String(t.id))) { skipped++; continue; }
          try {
            const p = tokkoToProp(t);
            if (p._lat && p._lng) GEO_CACHE[p.id] = { lat: p._lat, lng: p._lng };
            const rows = await DB.insert("properties", p, tenantId);
            const saved = rows[0] ? { ...rows[0].data, _sbId: rows[0].id } : p;
            setProps(prev => [...prev, saved]);
            existingIds.add(String(t.id));
            imported++;
          } catch { errors++; }
          await new Promise(r => setTimeout(r, 80));
        }
        offset += 20;
        if (offset > 1000) break;
      }
    } catch (e) { notify("Error al conectar con Tokko: " + e.message, "error"); }
    setTokkoLoading(false);
    setTokkoResult({ imported, skipped, errors });
    if (imported > 0) notify(`${imported} propiedad${imported>1?"es":""} importada${imported>1?"s":""} desde Tokko`);
    else if (imported === 0 && skipped === 0) notify("No se encontraron propiedades en Tokko", "error");
    addLog(
      errors > 0 ? "warn" : "ok",
      "import",
      `Importación Tokko: ${imported} nuevas, ${skipped} ya cargadas${errors > 0 ? `, ${errors} errores` : ""}`,
      `Total procesadas: ${imported + skipped + errors}`
    );
  };

  // ── Reparar datos Tokko existentes ──────────────────────────
  // Llama a la API por cada propiedad con _tokkoId y actualiza
  // SOLO los campos técnicos que estaban vacíos o incorrectos.
  // NUNCA sobreescribe: comentarios, qualifications, agentId,
  // ni ningún campo que el usuario haya completado manualmente.
  const repairTokkoData = async () => {
    const tokkoProps = props.filter(p => p._tokkoId && p.tipo === "base");
    if (!tokkoProps.length) { notify("No hay propiedades de Tokko para reparar", "error"); return; }

    setRepairLoading(true); setRepairResult(null);
    let repaired = 0, skipped = 0, errors = 0;

    for (const existing of tokkoProps) {
      try {
        const t = await fetchTokkoPropertyDetail(existing._tokkoId, TOKKO_KEY_ACTIVE);
        if (!t) { errors++; continue; }
        const fresh = tokkoToProp(t);

        // Construir patch: SOLO campos técnicos vacíos o con valor incorrecto
        // Regla: si el campo actual está vacío/"0"/null → usar el de Tokko
        //        si el campo actual tiene valor (editado por usuario) → no tocar
        const patch = {};
        const techFields = [
          "supCubierta","supSemicubierta","supDescubierta","supBalcon","supTotal",
          "dormitorios","banos","estacionamiento","antiguedad",
          "orientacion","condicion","disposicion","ambientes",
          "_tokkoUrl","_tokkoRef","_ciudad",
        ];

        let changed = false;
        for (const field of techFields) {
          const cur = existing[field];
          const nxt = fresh[field];
          // Solo actualizar si:
          // - el valor actual está vacío, es "0", null o undefined
          // - Y el nuevo valor de Tokko tiene algo
          const isEmpty = !cur || cur === "0" || cur === "";
          if (isEmpty && nxt && nxt !== "0" && nxt !== "") {
            patch[field] = nxt;
            changed = true;
          }
          // Caso especial: dormitorios venía con room_amount (ambientes)
          // Si room_amount != suite_amount → corregir siempre dormitorios
          if (field === "dormitorios" && t.suite_amount != null) {
            const correct = String(t.suite_amount);
            if (cur !== correct) { patch.dormitorios = correct; changed = true; }
          }
          // supTotal venía como "0" → corregir siempre si Tokko tiene valor
          if (field === "supTotal" && (cur === "0" || cur === "") && nxt && nxt !== "0") {
            patch.supTotal = nxt; changed = true;
          }
        }

        // Coordenadas: actualizar si faltan
        if ((!existing._lat || !existing._lng) && fresh._lat && fresh._lng) {
          patch._lat = fresh._lat; patch._lng = fresh._lng; changed = true;
          GEO_CACHE[existing.id] = { lat: fresh._lat, lng: fresh._lng };
        }

        if (!changed) { skipped++; continue; }

        const updated = { ...existing, ...patch };
        try {
          await DB.update("properties", existing._sbId, patch);
        } catch {}
        setProps(prev => prev.map(p => p.id === existing.id ? updated : p));
        repaired++;
      } catch { errors++; }
      await new Promise(r => setTimeout(r, 120));
    }

    setRepairLoading(false);
    setRepairResult({ repaired, skipped, errors, total: tokkoProps.length });
    if (repaired > 0) notify(repaired + " propiedad" + (repaired > 1 ? "es reparadas" : " reparada") + " correctamente");
    else notify("No se encontraron datos para reparar", "error");
    addLog(
      errors > 0 ? "warn" : repaired > 0 ? "ok" : "info",
      "repair",
      `Reparación Tokko: ${repaired} reparadas, ${skipped} sin cambios${errors > 0 ? `, ${errors} errores` : ""}`,
      `Total revisadas: ${tokkoProps.length}`
    );
  };

  // ── Tokko Contactos ─────────────────────────────────────────
  const importTokkoContacts = async () => {
    setContactsLoading(true);
    try {
      // Mapa id → prop para vincular
      const propsMap = {};
      props.filter(p => p._tokkoId).forEach(p => { propsMap[p._tokkoId] = p; });

      let offset = 0, all = [], hasMore = true;
      while (hasMore) {
        const data = await fetchTokkoContacts(offset, TOKKO_KEY_ACTIVE);
        const objects = data.objects || [];
        all = [...all, ...objects];
        hasMore = !!data.meta?.next && objects.length > 0;
        offset += 50;
        if (offset > 2000) break;
      }
      const contacts = all.map(c => tokkoContactToObj(c, propsMap));
      setTokkoContacts(contacts);
      notify(`${contacts.length} contacto${contacts.length !== 1 ? "s" : ""} importado${contacts.length !== 1 ? "s" : ""} desde Tokko`);
    } catch (e) {
      notify("Error al importar contactos: " + e.message, "error");
    }
    setContactsLoading(false);
  };

  // ── Tokko Estadísticas por propiedad ─────────────────────────
  const loadPropStats = async (propId, tokkoId) => {
    if (!tokkoId || propStats[propId]) return;
    setStatsLoading(true);
    try {
      const detail = await fetchTokkoPropertyDetail(tokkoId, TOKKO_KEY_ACTIVE);
      if (detail) {
        setPropStats(prev => ({
          ...prev,
          [propId]: {
            visitas:   detail.views_count   || detail.visits       || 0,
            consultas: detail.leads_count   || detail.inquiries    || 0,
            favoritos: detail.favorite_count|| 0,
            publicado: detail.publication_date || "",
          }
        }));
      }
    } catch {}
    setStatsLoading(false);
  };

  // ── Backup ───────────────────────────────────────────────
  const exportData = () => {
    const d = { version: 2, exportDate: new Date().toISOString(), appName, logoUrl, showHint, contacto, agents, properties: props, operations: ops };
    const blob = new Blob([JSON.stringify(d, null, 2)], { type: "application/json" });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement("a");
    a.href = url; a.download = `tasaapp_${new Date().toISOString().slice(0, 10)}.json`; a.click();
    URL.revokeObjectURL(url); notify("Backup descargado");
    addLog("ok", "backup", "Backup descargado", `${d.properties?.length || 0} props · ${d.agents?.length || 0} agentes`);
  };
  const importData = e => {
    const f = e.target.files[0]; if (!f) return;
    const r = new FileReader();
    r.onload = async ev => {
      try {
        const d = JSON.parse(ev.target.result);
        // ── Validación de schema (CORRECCIÓN 3 — anti backup malicioso) ──
        if (typeof d !== "object" || d === null) throw new Error("Formato inválido");
        if (!Number.isInteger(d.version) || d.version < 1 || d.version > 10)
          throw new Error("Versión de backup inválida");
        if (!Array.isArray(d.agents) || !Array.isArray(d.properties))
          throw new Error("Estructura de backup inválida");
        if (d.agents.length > 100)
          throw new Error("Número de agentes excesivo — posible archivo malicioso");
        if (d.properties.length > 10000)
          throw new Error("Número de propiedades excesivo — posible archivo malicioso");
        // Sanitizar roles: nunca escalar privilegios desde un backup
        const sanitizedAgents = d.agents.map(a => ({
          ...a,
          role: (agents.find(ex => ex.email === a.email)?.role === "admin")
            ? "admin" : (a.role === "admin" ? "agent" : (a.role || "agent")),
          password: agents.find(ex => ex.email === a.email)?.password || a.password || "CAMBIAR",
        }));
        if (!window.confirm(`¿Restaurar backup del ${d.exportDate?.slice(0, 10) || "?"}?\n\nEsto REEMPLAZARÁ todos los datos actuales en Supabase.`)) return;
        try {
          // Limpiar tablas primero para evitar duplicados en Supabase
          await Promise.all([
            DB.clearAll("agents", tenantId),
            DB.clearAll("properties", tenantId),
            DB.clearAll("operations", tenantId),
          ]);
          await Promise.all(sanitizedAgents.map(a => DB.insert("agents", a, tenantId)));
          setAgents(sanitizedAgents);
          if (d.properties) { await Promise.all(d.properties.map(p => DB.insert("properties", p, tenantId)));   setProps(d.properties); }
          if (d.operations) { await Promise.all(d.operations.map(o => DB.insert("operations", o, tenantId)));   setOps(d.operations); }
        } catch {}
        if (d.appName)             setAppName(d.appName);
        if (d.logoUrl !== undefined) setLogoUrl(d.logoUrl);
        if (d.showHint !== undefined) setShowHint(d.showHint);
        if (d.contacto) setContacto(d.contacto);
        setImpErr(""); notify("Datos restaurados");
        addLog("ok", "backup", `Backup restaurado del ${d.exportDate?.slice(0, 10) || "?"}`, `${d.properties?.length || 0} props · ${sanitizedAgents.length || 0} agentes`);
      } catch(err) { setImpErr(err.message || "No se pudo leer el archivo."); }
    };
    r.readAsText(f); e.target.value = "";
  };
  const resetData = async () => {
    const msg1 = "⚠️ ATENCIÓN\n\n" +
      "Estás a punto de borrar TODOS los datos de la app:\n\n" +
      "• Todas las propiedades cargadas\n" +
      "• Todo el historial de tasaciones\n" +
      "• Todos los agentes (excepto el admin inicial)\n" +
      "• Logo y configuración\n\n" +
      "Los datos en Supabase también se borrarán.\n\n" +
      "¿Estás seguro de que querés continuar?";
    if (!window.confirm(msg1)) return;
    if (!window.confirm("Segunda confirmación: ¿Confirmas que querés restablecer todo? Esta acción no se puede deshacer.")) return;
    try {
      await Promise.all([
        DB.clearAll("agents", tenantId),
        DB.clearAll("properties", tenantId),
        DB.clearAll("operations", tenantId),
      ]);
      await Promise.all(INIT_AGENTS.map(a => DB.insert("agents", a, tenantId)));
      await Promise.all(INIT_PROPS.map(p => DB.insert("properties", p, tenantId)));
    } catch {}
    setAgents(INIT_AGENTS); setProps(INIT_PROPS); setOps([]);
    setAppName("TasaApp"); setLogoUrl(null); setShowHint(true);
    notify("Datos restablecidos");
    addLog("warn", "config", "Datos restablecidos a valores iniciales", "Supabase limpiado y reiniciado");
  };

  // ── Helpers de texto tasación ────────────────────────────
  const tasText = (res, subj, valorManual) => {
    const lines = [
      `📊 TASACIÓN — ${subj.tipologia} en ${subj.barrio}`,
      `📍 ${subj.direccion}`,
      `📐 Sup. total: ${subj.supTotal || "-"} m²`,
      "",
      `💰 Valor de mercado real: ${fmtMoney(res.vCalc)}`,
      ...(res.vPublicacion ? [`📢 Precio de publicación: ${fmtMoney(res.vPublicacion)}`] : []),
      `📈 +${res.pct1||10}%: ${fmtMoney(res.v110)}`,
      `📈 +${res.pct2||20}%: ${fmtMoney(res.v120)}`,
      ...(valorManual ? ["", `💡 Valor sugerido por agente: ${fmtMoney(parseFloat(valorManual))}`, `📈 +10%: ${fmtMoney(parseFloat(valorManual)*1.1)}`, `📈 +20%: ${fmtMoney(parseFloat(valorManual)*1.2)}`] : []),
      `📉 Val m² promedio: USD ${fmt(res.avg, 0)}/m²`,
      `⚙️ Método: ${{ simple:"Promedio simple", similitud:"Ponderado por similitud", pesos:"Pesos por variable", combinado:"Combinado" }[res.metodo] || "Estándar"}`,
      `🏠 Comparables: ${res.sel.length}`,
      `📅 ${new Date().toLocaleDateString("es-AR")}`,
      "",
      "─────────────────────────",
    ];
    if (contacto?.inmobiliaria) lines.push(`🏢 ${contacto.inmobiliaria}`);
    if (agent?.name)             lines.push(`👤 Agente: ${agent.name}`);
    if (agent?.telefono)         lines.push(`📱 ${agent.telefono}`);
    if (contacto?.telefono)      lines.push(`📞 ${contacto.telefono}`);
    if (contacto?.email)         lines.push(`✉️  ${contacto.email}`);
    if (contacto?.web)           lines.push(`🌐 ${contacto.web}`);
    return lines.join("\n");
  };

  // ── Estilos comunes ──────────────────────────────────────
  const { card, cardRed, page, inner, btn, btnG, tabBtn } = TASA_STYLES;

  const Notif = () => notif ? (
    <div style={{ position: "fixed", top: 58, right: 12, background: notif.type === "error" ? "var(--color-background-danger)" : "var(--color-background-success)", border: `0.5px solid ${notif.type === "error" ? "var(--color-border-danger)" : "var(--color-border-success)"}`, borderRadius: 8, padding: "9px 14px", fontSize: 13, color: notif.type === "error" ? "var(--color-text-danger)" : "var(--color-text-success)", zIndex: 200, maxWidth: 300 }}>
      {notif.msg}
    </div>
  ) : null;

  const BackendModals = () => (<>
    {coldToast && <ColdStartToast onClose={() => setColdToast(false)} />}
    {offlineModal && <OfflineModal onClose={() => setOfflineModal(false)} />}
  </>);

  // ── PANTALLA DE CARGA ─────────────────────────────────────
  if (loading) return (
    <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: C.primaryBg, flexDirection: "column", gap: 16 }}>
      <div style={{ width: 44, height: 44, border: `3px solid ${C.primaryBorder}`, borderTopColor: C.primary, borderRadius: "50%", animation: "spin 0.9s linear infinite" }} />
      <span style={{ fontSize: 14, color: C.primary }}>Conectando con la base de datos…</span>
    </div>
  );

  // ── LOGIN ─────────────────────────────────────────────────
  if (!agent) return (
    <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: C.primaryBg, padding: "1rem", boxSizing: "border-box" }}>
      <div style={{ background: "white", borderRadius: 16, padding: "2.5rem 2rem", width: "100%", maxWidth: 400, boxSizing: "border-box", border: `1px solid ${C.primaryBorder}`, boxShadow: `0 4px 24px ${C.primaryBorder}40` }}>
        <div style={{ textAlign: "center", marginBottom: "2rem" }}>
          {logoUrl
            ? <img src={logoUrl} alt="logo" style={{ height: 80, maxWidth: 240, borderRadius: 12, objectFit: "contain", marginBottom: 14 }} />
            : <div style={{ width: 70, height: 70, background: C.primary, borderRadius: 14, display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 14px" }}>
                <HouseIcon size={32} />
              </div>}
          <h1 style={{ fontSize: 26, fontWeight: 700, margin: "0 0 4px", color: C.primary }}>{appName}</h1>
          <p style={{ fontSize: 13, color: "#9e3030", margin: 0 }}>Sistema de tasaciones inmobiliarias</p>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div>
            <label style={{ fontSize: 13, color: "#7a1a1a", display: "block", marginBottom: 4 }}>Email</label>
            <input value={login.email} onChange={e => setLogin(p => ({ ...p, email: e.target.value }))} onKeyDown={e => e.key === "Enter" && doLogin()} placeholder="agente@empresa.com" type="email" style={{ width: "100%", boxSizing: "border-box" }} />
          </div>
          <div>
            <label style={{ fontSize: 13, color: "#7a1a1a", display: "block", marginBottom: 4 }}>Contraseña</label>
            <input type="password" value={login.password} onChange={e => setLogin(p => ({ ...p, password: e.target.value }))} onKeyDown={e => e.key === "Enter" && doLogin()} placeholder="••••" style={{ width: "100%", boxSizing: "border-box" }} />
          </div>
          {login.error && <p style={{ fontSize: 13, color: "var(--color-text-danger)", margin: 0 }}>{login.error}</p>}
          <button onClick={doLogin} style={{ ...btn, padding: "11px", fontSize: 15, marginTop: 4 }}>Ingresar</button>
        </div>
        {showHint && <p style={{ fontSize: 11, color: "#b05050", marginTop: "1.5rem", marginBottom: 0, textAlign: "center" }}>Admin: admin@tasaapp.com / admin123</p>}
      </div>
    </div>
  );

  // ── MENÚ ──────────────────────────────────────────────────
  if (screen === "menu") {
    const myTas = ops.filter(o => o.agentId === agent.id && o.tipo === "Tasación");
    return (
      <div className="alq-shell">
        <TasSidebar agent={agent} screen={navScreen} onNav={setScreen} onExit={onExit} mobileOpen={mobileOpen} onClose={() => setMobileOpen(false)} />
        <div className="alq-main">
          <TasTopBarMobile onMenuOpen={() => setMobileOpen(true)} screen={navScreen} onAgenda={() => setAgendaOpen(true)} />
          <div className="page-content">
        <Notif />
        <BackendModals />
        <div style={inner}>
          <PageHeader titulo="Inicio" bajada="Módulo de tasaciones" />
          <div style={{ marginTop: 18 }} />
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 14, marginBottom: "1.75rem" }}>
            <button onClick={() => { setTas({ step: 1, subj: defProp(), selIds: [], tq: {}, barrio: "", busqueda: "", pct1: "10", pct2: "20", res: null, valorManual: "" }); setScreen("tasacion"); }} style={{ background: C.primary, color: "white", border: "none", borderRadius: 12, padding: "1.25rem", cursor: "pointer", textAlign: "left" }}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="1.5" style={{ marginBottom: 8, display: "block" }}><rect x="2" y="3" width="20" height="14" rx="2" /><path d="M8 21h8M12 17v4M7 8h10M7 12h5" /></svg>
              <div style={{ fontWeight: 500, fontSize: 15, marginBottom: 3 }}>Nueva tasación</div>
              <div style={{ fontSize: 12, opacity: 0.8 }}>Tasar usando comparables</div>
            </button>
            <button onClick={() => { setPropForm(defProp()); setScreen("addprop"); }} style={{ background: "var(--color-background-primary)", border: `0.5px solid ${C.primaryBorder}`, borderRadius: 12, padding: "1.25rem", cursor: "pointer", textAlign: "left" }}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={C.primary} strokeWidth="1.5" style={{ marginBottom: 8, display: "block" }}><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><path d="M12 12v6M9 15h6" /></svg>
              <div style={{ fontWeight: 500, fontSize: 15, marginBottom: 3, color: C.primary }}>Agregar propiedad</div>
              <div style={{ fontSize: 12, color: "var(--color-text-secondary)" }}>Sumar a la base</div>
            </button>
            <button onClick={() => setScreen("carga_rapida")} style={{ background: "var(--color-background-primary)", border: `0.5px solid ${C.primaryBorder}`, borderRadius: 12, padding: "1.25rem", cursor: "pointer", textAlign: "left" }}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={C.primary} strokeWidth="1.5" style={{ marginBottom: 8, display: "block" }}><path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><polyline points="13 2 13 9 20 9"/><line x1="12" y1="13" x2="12" y2="17"/><line x1="10" y1="15" x2="14" y2="15"/></svg>
              <div style={{ fontWeight: 500, fontSize: 15, marginBottom: 3, color: C.primary }}>Carga rápida</div>
              <div style={{ fontSize: 12, color: "var(--color-text-secondary)" }}>Cargar varias propiedades</div>
            </button>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 10, marginBottom: "1.5rem" }}>
            {[{ l: "Propiedades en base", v: props.filter(p => p.tipo === "base").length }, { l: "Mis tasaciones", v: myTas.length }, { l: "Mis operaciones", v: myOps.length }].map(({ l, v }) => (
              <div key={l} style={{ background: "var(--color-background-secondary)", borderRadius: 8, padding: "10px 12px" }}>
                <div style={{ fontSize: 12, color: "var(--color-text-secondary)", marginBottom: 3 }}>{l}</div>
                <div style={{ fontSize: 22, fontWeight: 500, color: C.primary }}>{v}</div>
              </div>
            ))}
          </div>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
            <button onClick={() => setScreen("database")} style={btnG}>Ver base de datos</button>
            <button onClick={() => setScreen("historial")} style={btnG}>Ver historial</button>
            <button onClick={() => setScreen("propietarios")} style={{ ...btnG, display: "inline-flex", alignItems: "center", gap: 5 }}>
              <span>👤</span> Propietarios{propietarios.length > 0 ? ` (${propietarios.length})` : ""}
            </button>
            <button onClick={() => { if (!tokkoContacts.length) importTokkoContacts(); setScreen("contacts"); }} style={btnG}>
              Contactos Tokko{tokkoContacts.length > 0 ? ` (${tokkoContacts.length})` : ""}
            </button>
            <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
              {/* Indicador de estado Realtime */}
              <div style={{ display: "flex", alignItems: "center", gap: 5, padding: "4px 10px", background: rtStatus === "live" ? "#f0faf4" : rtStatus === "error" ? "var(--color-background-danger)" : "var(--color-background-secondary)", border: `0.5px solid ${rtStatus === "live" ? "#a3d9b8" : rtStatus === "error" ? "var(--color-border-danger)" : "var(--color-border-tertiary)"}`, borderRadius: 20, fontSize: 11 }}>
                {rtStatus === "live"
                  ? <><div style={{ width: 7, height: 7, borderRadius: "50%", background: "#2a7d50" }} /><span style={{ color: "#2a7d50" }}>En vivo</span></>
                  : rtStatus === "error"
                  ? <><div style={{ width: 7, height: 7, borderRadius: "50%", background: "var(--color-text-danger)" }} /><span style={{ color: "var(--color-text-danger)" }}>Sin conexión</span></>
                  : <><div style={{ width: 7, height: 7, borderRadius: "50%", border: `2px solid ${C.primaryBorder}`, borderTopColor: C.primary, animation: "spin 0.8s linear infinite" }} /><span style={{ color: "var(--color-text-secondary)" }}>Conectando…</span></>}
              </div>
              <button onClick={syncData} disabled={syncing}
                style={{ fontSize: 11, padding: "4px 9px", background: "transparent", border: `0.5px solid ${C.primaryBorder}`, color: syncing ? "var(--color-text-tertiary)" : C.primary, borderRadius: 20, cursor: syncing ? "default" : "pointer", display: "inline-flex", alignItems: "center", gap: 4 }}>
                {syncing
                  ? <><div style={{ width: 8, height: 8, borderRadius: "50%", border: `2px solid ${C.primaryBorder}`, borderTopColor: C.primary, animation: "spin 0.8s linear infinite" }} />Actualizando…</>
                  : "↻ Forzar actualización"}
              </button>
            </div>
          </div>
        </div>
          </div>{/* page-content */}
        </div>{/* alq-main */}
      </div>
    );
  }

  // ── CARGA RÁPIDA ─────────────────────────────────────────
  if (screen === "carga_rapida") {
    const updateRow = (id, k, v) => setCrRows(rs => rs.map(r => r._id === id ? { ...r, [k]: v } : r));
    const normalizeRow = (id, k, v) => setCrRows(rs => rs.map(r => r._id === id ? { ...r, [k]: toTitleCase(v) } : r));
    const addRow    = () => setCrRows(rs => [...rs, defRowCR()]);
    const removeRow = (id) => setCrRows(rs => rs.length > 1 ? rs.filter(r => r._id !== id) : rs);

    const doSaveAll = async (validas) => {
      setCrSaving(true);
      let ok = 0;
      for (const r of validas) {
        const p = { ...r, agentId: agent?.id || null };
        delete p._id;
        try {
          const saved = await DB.insert("properties", p, tenantId);
          const op = { id: Date.now() + Math.random(), agentId: agent?.id, tipo: "Carga", propId: saved?.[0]?.id || p.id, agente: agent?.name, fecha: p.fecha, prices: [{ price: parseFloat(p.precio) || 0, currency: "USD" }] };
          await DB.insert("operations", op, tenantId);
          setProps(prev => [...prev, { ...p, _sbId: saved?.[0]?.id }]);
          ok++;
        } catch(e) { notify("Error guardando: " + r.direccion, "error"); }
      }
      setCrSavedCount(ok);
      setCrSaving(false);
      notify(`${ok} propiedad${ok > 1 ? "es" : ""} guardada${ok > 1 ? "s" : ""} correctamente`);
      setCrRows([defRowCR()]);
    };

    const saveAll = () => {
      const validas = crRows.filter(r => r.direccion.trim() && r.precio);
      if (!validas.length) { notify("Completá al menos dirección y precio en una propiedad", "error"); return; }
      // Verificar duplicados en todas las filas válidas
      const allWarnings = [];
      for (const r of validas) {
        const warns = checkDuplicates(r.direccion, r.barrio, r.localidad, r.photoUrl);
        warns.forEach(w => {
          const prefixed = `[Propiedad "${r.direccion || r.barrio}"] ${w}`;
          if (!allWarnings.includes(prefixed)) allWarnings.push(prefixed);
        });
      }
      if (allWarnings.length > 0) {
        setDupWarning({ warnings: allWarnings, onConfirm: () => { setDupWarning(null); doSaveAll(validas); } });
      } else {
        doSaveAll(validas);
      }
    };

    const openPreview = async (row) => {
      setCrPreviewErr("");
      setCrPreview({ ...row, _images: null, _loading: true });
      if (!row.photoUrl?.trim()) {
        setCrPreview({ ...row, _images: [], _loading: false });
        return;
      }
      const url = row.photoUrl.trim();
      const isImage = /\.(jpg|jpeg|png|webp|gif)(\?.*)?$/i.test(url);
      if (isImage) {
        setCrPreview({ ...row, _images: [url], _loading: false });
        return;
      }
      setCrPreview({ ...row, _images: [], _portalUrl: url, _loading: false });
    };

    const inputStyle = { fontSize: 12, padding: "6px 8px", border: "1.5px solid #EDE4D3", borderRadius: 6, width: "100%", boxSizing: "border-box", fontFamily: "inherit" };
    const labelStyle = { fontSize: 10, color: "#78716C", display: "block", marginBottom: 2, fontWeight: 500, textTransform: "uppercase", letterSpacing: "0.4px" };

    const rows = crRows;
    const saving = crSaving;
    const savedCount = crSavedCount;
    const preview = crPreview;
    const previewErr = crPreviewErr;
    const validCount = rows.filter(r => r.direccion.trim() && r.precio).length;

    return (
      <div className="alq-shell">
        <TasSidebar agent={agent} screen={navScreen} onNav={setScreen} onExit={onExit} mobileOpen={mobileOpen} onClose={() => setMobileOpen(false)} />
        <div className="alq-main">
          <TasTopBarMobile onMenuOpen={() => setMobileOpen(true)} screen={navScreen} onAgenda={() => setAgendaOpen(true)} />
          <div className="page-content">
        <Notif />
        {dupWarning && <DuplicateWarning warnings={dupWarning.warnings} onConfirm={dupWarning.onConfirm} onCancel={() => setDupWarning(null)} />}
        <div style={{ ...inner, maxWidth: 1100 }}>

          <PageHeader
            titulo="Carga rápida de propiedades"
            bajada={<>{rows.length} fila{rows.length > 1 ? "s" : ""} · {validCount} lista{validCount > 1 ? "s" : ""} para guardar{savedCount > 0 && <span style={{ color: "var(--success)", marginLeft: 8 }}>✓ {savedCount} guardada{savedCount > 1 ? "s" : ""}</span>}</>}
            acciones={
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <button onClick={() => setScreen("menu")} style={btnG}>← Volver</button>
                <button onClick={addRow} style={{ ...btnG, display: "inline-flex", alignItems: "center", gap: 5 }}>
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                  Agregar fila
                </button>
                <button
                  onClick={saveAll}
                  disabled={saving || validCount === 0}
                  style={{ ...btn, opacity: saving || validCount === 0 ? 0.6 : 1, display: "inline-flex", alignItems: "center", gap: 6 }}
                >
                  {saving
                    ? <><div style={{ width: 12, height: 12, borderRadius: "50%", border: "2px solid rgba(255,255,255,0.4)", borderTopColor: "white", animation: "spin 0.8s linear infinite" }} />Guardando…</>
                    : `Guardar ${validCount} propiedad${validCount > 1 ? "es" : ""}`
                  }
                </button>
              </div>
            }
          />
          <div style={{ marginBottom: 16 }} />

          {/* Instrucciones */}
          <div style={{ background: C.primaryBg, border: `0.5px solid ${C.primaryBorder}`, borderRadius: 8, padding: "10px 14px", marginBottom: 14, fontSize: 12, color: C.primary, lineHeight: 1.7 }}>
            <strong>Modo carga rápida:</strong> Completá cada fila con los datos de la propiedad. Los campos obligatorios son <strong>Dirección</strong> y <strong>Precio</strong>. Usá Tab para moverte entre campos. El botón <strong>👁 Vista previa</strong> muestra las fotos desde la URL que cargues.
          </div>

          {/* Tabla de carga */}
          <div style={{ overflowX: "auto" }}>
            {rows.map((row, idx) => (
              <div
                key={row._id}
                style={{
                  background: row.direccion && row.precio ? "#fff" : "#FDFAF6",
                  border: `1.5px solid ${row.direccion && row.precio ? C.primaryBorder : "#EDE4D3"}`,
                  borderRadius: 12, marginBottom: 10, padding: "14px 16px",
                  transition: "border-color 0.15s",
                }}
              >
                {/* Número de fila + acciones */}
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
                  <span style={{ fontSize: 11, fontWeight: 600, color: C.primary, background: C.primaryBg, padding: "2px 8px", borderRadius: 10, border: `0.5px solid ${C.primaryBorder}` }}>
                    Propiedad #{idx + 1}
                    {row.direccion && <span style={{ fontWeight: 400, color: "var(--color-text-secondary)", marginLeft: 6 }}>{row.direccion}</span>}
                  </span>
                  <div style={{ display: "flex", gap: 6 }}>
                    <button
                      onClick={() => openPreview(row)}
                      style={{ fontSize: 12, padding: "4px 10px", background: "#f0f4ff", color: "#1a4a8a", border: "0.5px solid #b0c4e8", borderRadius: 6, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 4 }}
                      title="Ver fotos desde la URL cargada"
                    >
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                      Vista previa
                    </button>
                    {rows.length > 1 && (
                      <button onClick={() => removeRow(row._id)} style={{ fontSize: 12, padding: "4px 8px", background: "var(--color-background-danger)", color: "var(--color-text-danger)", border: "0.5px solid var(--color-border-danger)", borderRadius: 6, cursor: "pointer" }} title="Eliminar fila">✕</button>
                    )}
                  </div>
                </div>

                {/* Fila 1: Ubicación */}
                <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr 1fr 1fr 1fr", gap: 8, marginBottom: 8 }}>
                  <div>
                    <label style={labelStyle}>Dirección *</label>
                    <input value={row.direccion} onChange={e => updateRow(row._id, "direccion", e.target.value)} placeholder="Av. Corrientes 1234 P2A" style={{ ...inputStyle, borderColor: !row.direccion ? "#f5c0c0" : "#EDE4D3" }} />
                  </div>
                  <div>
                    <label style={labelStyle}>Barrio</label>
                    <input value={row.barrio} onChange={e => updateRow(row._id, "barrio", e.target.value)} onBlur={e => normalizeRow(row._id, "barrio", e.target.value)} placeholder="Palermo" style={inputStyle} />
                  </div>
                  <div>
                    <label style={labelStyle}>Localidad</label>
                    <input value={row.localidad} onChange={e => updateRow(row._id, "localidad", e.target.value)} onBlur={e => normalizeRow(row._id, "localidad", e.target.value)} placeholder="Garín" style={inputStyle} />
                  </div>
                  <div>
                    <label style={labelStyle}>Partido</label>
                    <input value={row.partido} onChange={e => updateRow(row._id, "partido", e.target.value)} placeholder="Escobar" style={inputStyle} />
                  </div>
                  <div>
                    <label style={labelStyle}>Tipología</label>
                    <select value={row.tipologia} onChange={e => updateRow(row._id, "tipologia", e.target.value)} style={inputStyle}>
                      {TIPOLOGIAS.map(t => <option key={t}>{t}</option>)}
                    </select>
                  </div>
                </div>

                {/* Fila 2: Precio + Superficies */}
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr 1fr 1fr auto", gap: 8, marginBottom: 8, alignItems: "end" }}>
                  <div>
                    <label style={labelStyle}>Precio USD *</label>
                    <input type="number" value={row.precio} onChange={e => updateRow(row._id, "precio", e.target.value)} placeholder="150000" style={{ ...inputStyle, borderColor: !row.precio ? "#f5c0c0" : "#EDE4D3" }} />
                  </div>
                  {[["supCubierta","Cubierta m²"],["supSemicubierta","Semicum. m²"],["supDescubierta","Descub. m²"],["supBalcon","Balcón m²"],["supTotal","Total m²"]].map(([k, l]) => (
                    <div key={k}>
                      <label style={labelStyle}>{l}</label>
                      <input type="number" value={row[k]} onChange={e => updateRow(row._id, k, e.target.value)} placeholder="0" style={inputStyle} />
                    </div>
                  ))}
                  <div style={{ background: C.primaryBg, border: `0.5px solid ${C.primaryBorder}`, borderRadius: 6, padding: "6px 8px", textAlign: "center", minWidth: 60 }}>
                    <div style={{ fontSize: 9, color: C.primary, fontWeight: 600 }}>SUP COMP</div>
                    <div style={{ fontSize: 13, fontWeight: 600, color: C.primary }}>{fmt(supComp(row), 1)}</div>
                    <div style={{ fontSize: 9, color: C.primary }}>m²</div>
                  </div>
                </div>

                {/* Fila 3: Características + Comentarios + URL foto */}
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr 2fr 2fr", gap: 8 }}>
                  {[["antiguedad","Antigüedad (años)"],["dormitorios","Dormitorios"],["banos","Baños"],["estacionamiento","Cocheras"]].map(([k, l]) => (
                    <div key={k}>
                      <label style={labelStyle}>{l}</label>
                      <input type="number" value={row[k]} onChange={e => updateRow(row._id, k, e.target.value)} placeholder="0" style={inputStyle} />
                    </div>
                  ))}
                  <div>
                    <label style={labelStyle}>Comentarios</label>
                    <input value={row.comentarios} onChange={e => updateRow(row._id, "comentarios", e.target.value)} placeholder="Luminoso, piso alto, expensas bajas…" style={inputStyle} />
                  </div>
                  <div>
                    <label style={labelStyle}>URL foto / publicación</label>
                    <input
                      value={row.photoUrl}
                      onChange={e => updateRow(row._id, "photoUrl", e.target.value)}
                      placeholder="https://www.zonaprop.com.ar/..."
                      style={{ ...inputStyle, borderColor: row.photoUrl ? "#b0c4e8" : "#EDE4D3" }}
                    />
                  </div>
                </div>

              </div>
            ))}
          </div>

          {/* Botón agregar fila al final */}
          <button
            onClick={addRow}
            style={{ width: "100%", padding: "12px", background: "#f8faff", border: `1.5px dashed ${C.primaryBorder}`, borderRadius: 10, cursor: "pointer", fontSize: 13, color: C.primary, fontWeight: 500, display: "flex", alignItems: "center", justifyContent: "center", gap: 6, marginBottom: 16 }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
            Agregar otra propiedad
          </button>

          {/* Botón guardar flotante */}
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, paddingBottom: 24 }}>
            <button onClick={() => setScreen("menu")} style={btnG}>Cancelar</button>
            <button
              onClick={saveAll}
              disabled={saving || validCount === 0}
              style={{ ...btn, opacity: saving || validCount === 0 ? 0.6 : 1, display: "inline-flex", alignItems: "center", gap: 6, padding: "10px 24px", fontSize: 14 }}
            >
              {saving
                ? <><div style={{ width: 13, height: 13, borderRadius: "50%", border: "2px solid rgba(255,255,255,0.4)", borderTopColor: "white", animation: "spin 0.8s linear infinite" }} />Guardando…</>
                : `Guardar ${validCount} propiedad${validCount > 1 ? "es" : ""}`
              }
            </button>
          </div>
        </div>

        {/* ── MODAL VISTA PREVIA FOTOS ─────────────────────── */}
        {preview && (
          <div className="alq-modal-overlay" onClick={() => setCrPreview(null)}>
            <div className="alq-modal-box wide" onClick={e => e.stopPropagation()} style={{ maxWidth: 820 }}>
              <div className="alq-modal-header">
                <div>
                  <p className="alq-modal-title">Vista previa — {preview.direccion || "Sin dirección"}</p>
                  <p style={{ fontSize: 12, color: "var(--color-text-secondary)", margin: "2px 0 0" }}>
                    {preview.barrio && <>{preview.barrio} · </>}{preview.tipologia}
                    {preview.precio && <> · USD {new Intl.NumberFormat("es-AR").format(parseFloat(preview.precio))}</>}
                  </p>
                </div>
                <button className="alq-modal-close" onClick={() => setCrPreview(null)}>✕</button>
              </div>

              {/* Datos rápidos */}
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 14 }}>
                {[
                  preview.supCubierta && `Cub: ${preview.supCubierta} m²`,
                  preview.supTotal && `Total: ${preview.supTotal} m²`,
                  preview.dormitorios && `🛏 ${preview.dormitorios}`,
                  preview.banos && `🚿 ${preview.banos}`,
                  preview.estacionamiento && `🚗 ${preview.estacionamiento}`,
                  preview.antiguedad && `${preview.antiguedad} años`,
                ].filter(Boolean).map(d => (
                  <span key={d} style={{ fontSize: 12, padding: "3px 10px", background: "var(--color-background-secondary)", borderRadius: 5, border: "0.5px solid var(--color-border-tertiary)", color: "var(--color-text-secondary)" }}>{d}</span>
                ))}
              </div>

              {preview.comentarios && (
                <p style={{ fontSize: 13, color: "var(--color-text-secondary)", fontStyle: "italic", margin: "0 0 14px", lineHeight: 1.6 }}>"{preview.comentarios}"</p>
              )}

              {/* Contenido de fotos */}
              {!preview.photoUrl?.trim() ? (
                <div style={{ textAlign: "center", padding: "2rem", color: "#A8A29E", background: "#FDFAF6", borderRadius: 8 }}>
                  <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="#EDE4D3" strokeWidth="1.5" style={{ display: "block", margin: "0 auto 10px" }}><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>
                  <p style={{ margin: 0, fontSize: 13 }}>No hay URL de foto cargada para esta propiedad</p>
                  <p style={{ margin: "4px 0 0", fontSize: 12 }}>Podés agregar una URL de imagen o de la publicación en el campo correspondiente</p>
                </div>
              ) : preview._images?.length > 0 ? (
                // URL de imagen directa
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 10 }}>
                  {preview._images.map((img, i) => (
                    <div key={i} style={{ borderRadius: 8, overflow: "hidden", border: "0.5px solid #EDE4D3" }}>
                      <img src={img} alt={`Foto ${i+1}`} style={{ width: "100%", height: 200, objectFit: "cover", display: "block" }}
                        onError={e => { e.target.style.display = "none"; e.target.nextSibling.style.display = "flex"; }}
                      />
                      <div style={{ display: "none", height: 200, alignItems: "center", justifyContent: "center", background: "#EDE4D3", fontSize: 12, color: "#A8A29E" }}>No se pudo cargar</div>
                    </div>
                  ))}
                </div>
              ) : preview._portalUrl ? (
                // URL de portal — mostramos link + iframe si es posible
                <div>
                  <div style={{ background: "#f0f4ff", border: "0.5px solid #b0c4e8", borderRadius: 8, padding: "12px 16px", marginBottom: 12, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
                    <div>
                      <p style={{ margin: 0, fontSize: 12, color: "#1a4a8a", fontWeight: 600 }}>URL de publicación cargada</p>
                      <p style={{ margin: "2px 0 0", fontSize: 11, color: "#44403C", wordBreak: "break-all" }}>{preview._portalUrl}</p>
                    </div>
                    <a href={preview._portalUrl} target="_blank" rel="noopener noreferrer"
                      style={{ fontSize: 13, padding: "7px 14px", background: "#1a4a8a", color: "white", borderRadius: 7, textDecoration: "none", fontWeight: 500, whiteSpace: "nowrap", display: "inline-flex", alignItems: "center", gap: 5, flexShrink: 0 }}>
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
                      Abrir publicación
                    </a>
                  </div>
                  <div style={{ background: "#FDFAF6", border: "0.5px solid #EDE4D3", borderRadius: 8, overflow: "hidden", position: "relative" }}>
                    <iframe
                      src={preview._portalUrl}
                      style={{ width: "100%", height: 420, border: "none", display: "block" }}
                      title="Vista previa de publicación"
                      sandbox="allow-scripts allow-same-origin"
                      onError={() => setCrPreviewErr("No se pudo cargar el iframe")}
                    />
                    {previewErr && (
                      <div style={{ position: "absolute", inset: 0, background: "#FDFAF6", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 8 }}>
                        <p style={{ fontSize: 13, color: "#78716C" }}>El portal no permite previsualización embebida.</p>
                        <a href={preview._portalUrl} target="_blank" rel="noopener noreferrer"
                          style={{ fontSize: 13, padding: "7px 14px", background: "#1a4a8a", color: "white", borderRadius: 7, textDecoration: "none", fontWeight: 500 }}>
                          Abrir en nueva pestaña →
                        </a>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div style={{ textAlign: "center", padding: "1.5rem", color: "#A8A29E" }}>
                  <div style={{ width: 28, height: 28, borderRadius: "50%", border: "3px solid #EDE4D3", borderTopColor: C.primary, animation: "spin 0.8s linear infinite", margin: "0 auto 10px" }} />
                  <p style={{ margin: 0, fontSize: 13 }}>Cargando…</p>
                </div>
              )}
            </div>
          </div>
        )}
          </div>{/* page-content */}
        </div>{/* alq-main */}
      </div>
    );
  }

  // ── AGREGAR PROPIEDAD ────────────────────────────────────
  if (screen === "addprop") return (
    <div className="alq-shell">
      <TasSidebar agent={agent} screen={navScreen} onNav={setScreen} onExit={onExit} mobileOpen={mobileOpen} onClose={() => setMobileOpen(false)} />
      <div className="alq-main">
        <TasTopBarMobile onMenuOpen={() => setMobileOpen(true)} screen={navScreen} onAgenda={() => setAgendaOpen(true)} />
        <div className="page-content">
      <Notif />
      {dupWarning && <DuplicateWarning warnings={dupWarning.warnings} onConfirm={dupWarning.onConfirm} onCancel={() => setDupWarning(null)} />}
      <div style={{ ...inner, maxWidth: 820 }}>
        <PageHeader titulo="Agregar propiedad a la base" acciones={<button onClick={() => setScreen("menu")} style={btnG}>← Volver</button>} />
        <div style={{ marginTop: 18 }} />
        <div style={{ ...card, marginBottom: 12 }}>
          <h3 style={{ fontSize: 14, fontWeight: 500, margin: "0 0 12px" }}>Datos de la propiedad</h3>
          <PropFields data={propForm} onChange={(k, v) => setPropForm(p => ({ ...p, [k]: v }))} />
        </div>

        <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
          <button onClick={() => setScreen("menu")} style={btnG}>Cancelar</button>
          <button onClick={saveProp} style={btn}>Guardar propiedad</button>
        </div>
      </div>
        </div>{/* page-content */}
      </div>{/* alq-main */}
    </div>
  );

  // ── TASACIÓN paso 1 ──────────────────────────────────────
  if (screen === "tasacion" && tas.step === 1) return (
    <div className="alq-shell">
      <TasSidebar agent={agent} screen={navScreen} onNav={setScreen} onExit={onExit} mobileOpen={mobileOpen} onClose={() => setMobileOpen(false)} />
      <div className="alq-main">
        <TasTopBarMobile onMenuOpen={() => setMobileOpen(true)} screen={navScreen} onAgenda={() => setAgendaOpen(true)} />
        <div className="page-content">
      <div style={{ ...inner, maxWidth: 820 }}>
        <PageHeader titulo="Nueva tasación" bajada="Paso 1 de 3 — Datos de la propiedad a tasar" acciones={<button onClick={() => setScreen("menu")} style={btnG}>← Volver</button>} />
        <div style={{ marginTop: 18 }} />
        <div style={{ ...card, marginBottom: 12 }}>
          <PropFields data={tas.subj} onChange={(k, v) => setTas(t => ({ ...t, subj: { ...t.subj, [k]: v } }))} hidePrecio showOwner />
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <button onClick={() => setTas(t => ({ ...t, step: 2, barrio: "" }))} style={btn}>Continuar →</button>
        </div>
      </div>
        </div>{/* page-content */}
      </div>{/* alq-main */}
    </div>
  );

  // ── TASACIÓN paso 2 ──────────────────────────────────────
  if (screen === "tasacion" && tas.step === 2) {
    const totalProps = props.length;
    const selProps   = compsPool.filter(p => tas.selIds.includes(p.id));
    return (
      <div className="alq-shell">
        <TasSidebar agent={agent} screen={navScreen} onNav={setScreen} onExit={onExit} mobileOpen={mobileOpen} onClose={() => setMobileOpen(false)} />
        <div className="alq-main">
          <TasTopBarMobile onMenuOpen={() => setMobileOpen(true)} screen={navScreen} onAgenda={() => setAgendaOpen(true)} />
          <div className="page-content">
        <Notif />
        <div style={{ ...inner, maxWidth: 1200 }}>
          <PageHeader
            titulo="Selección y comparación de comparables"
            bajada="Paso 2 de 3 — Seleccioná propiedades y ajustá la ponderación para la comparación"
            acciones={<button onClick={() => setTas(t => ({ ...t, step: 1 }))} style={btnG}>← Atrás</button>}
          />
          <div style={{ marginTop: 18 }} />

          {/* Propiedad a tasar — resumen */}
          <div style={{ ...card, marginBottom: 12, background: C.primaryBg, border: `0.5px solid ${C.primaryBorder}` }}>
            <p style={{ fontSize: 11, color: C.accent, margin: "0 0 3px", fontWeight: 500 }}>Propiedad a tasar</p>
            <p style={{ fontSize: 13, fontWeight: 500, margin: "0 0 2px", color: C.primary }}>{tas.subj.direccion || "(Sin dirección)"}</p>
            <p style={{ fontSize: 12, color: "var(--color-text-secondary)", margin: 0 }}>
              {tas.subj.barrio} · {tas.subj.tipologia} · Sup. comparable: {fmt(supComp(tas.subj), 1)} m²
            </p>
          </div>

          {tas.retasarDe && (() => {
            const vivos = new Set([...props, ...mercado.avisos].map(p => String(p.id)));
            const enPool = new Set(compsPool.map(p => String(p.id)));
            const nombre = c => c.direccion || String(c.id);
            const deRespaldo = tas.retasarDe.snaps.filter(c => !vivos.has(String(c.id)) && enPool.has(String(c.id)));
            const faltan = tas.retasarDe.snaps.filter(c => !enPool.has(String(c.id)));
            return (
              <div style={{ ...card, marginBottom: 12, background: "#FFF7E0", border: "0.5px solid #E8D08A", fontSize: 12, lineHeight: 1.55 }}>
                <p style={{ margin: 0 }}><strong>Retasación.</strong> Se cargaron los {tas.retasarDe.snaps.length} comparables y las calificaciones de la tasación del {tas.retasarDe.fecha}{tas.retasarDe.valorAnterior != null ? ` (valor anterior ${fmtMoney(tas.retasarDe.valorAnterior)})` : ""}. Cambiá lo que haga falta y calculá de nuevo.</p>
                {deRespaldo.length > 0 && <p style={{ margin: "4px 0 0", color: "#7A5A00" }}>{deRespaldo.length === 1 ? "Este comparable ya no figura" : "Estos comparables ya no figuran"} en la base ni en la búsqueda web cargada; se usan los datos guardados en aquella tasación: {deRespaldo.map(nombre).join(" · ")}.</p>}
                {faltan.length > 0 && <p style={{ margin: "4px 0 0", color: "#8A1C1C" }}>No se pudieron recuperar (mientras cargan las publicaciones web pueden figurar un momento): {faltan.map(nombre).join(" · ")}. No entran en el cálculo hasta que los vuelvas a elegir.</p>}
              </div>
            );
          })()}

          {/* Filtros de búsqueda */}
          <div style={{ ...card, marginBottom: 10, display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <div className="prop-search-bar" style={{ flex: 1, minWidth: 200, margin: 0 }}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={C.primary} strokeWidth="2" style={{ flexShrink: 0 }}><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>
              <input value={tas.busqueda || ""} onChange={e => setTas(t => ({ ...t, busqueda: e.target.value, preview: null }))}
                placeholder="Buscar por dirección, barrio, tipología, comentarios…" />
              {tas.busqueda && <button onClick={() => setTas(t => ({ ...t, busqueda: "", preview: null }))} style={{ background: "none", border: "none", cursor: "pointer", color: "var(--text-muted)", fontSize: 14, padding: "0 2px" }}>✕</button>}
            </div>
            <span style={{ fontSize: 13, color: "var(--color-text-secondary)", whiteSpace: "nowrap" }}>Barrio:</span>
            <select value={tas.barrio} onChange={e => setTas(t => ({ ...t, barrio: e.target.value, preview: null }))} style={{ width: 180 }}>
              <option value="">Todos ({totalProps})</option>
              {barrios.map(b => {
                const cnt = props.filter(p => p.barrio === b).length;
                return <option key={b} value={b}>{b} ({cnt})</option>;
              })}
            </select>
            <span style={{ fontSize: 12, color: "var(--color-text-secondary)" }}>
              <strong>{matching.length}</strong> propiedad{matching.length !== 1 ? "es" : ""}
              {tas.selIds.length > 0 && <> · <strong style={{ color: C.primary }}>{tas.selIds.length} seleccionada{tas.selIds.length > 1 ? "s" : ""}</strong></>}
            </span>
            {(tas.barrio || tas.busqueda) && <button onClick={() => setTas(t => ({ ...t, barrio: "", busqueda: "", preview: null }))} style={{ fontSize: 11, padding: "3px 8px", color: "var(--color-text-secondary)", background: "var(--color-background-secondary)", border: "0.5px solid var(--color-border-tertiary)", borderRadius: 5, cursor: "pointer" }}>✕ Limpiar</button>}
          </div>

          {/* Mapa */}
          <PropMap properties={matching} highlightIds={tas.selIds} />

          {/* Publicaciones web de Comparables de mercado (opcional; nunca entran solas al cálculo) */}
          <PanelMercadoWeb
            mercado={mercado} abierto={mercadoAbierto} setAbierto={setMercadoAbierto}
            selIds={tas.selIds}
            onToggle={(id) => setTas(t => ({ ...t, selIds: t.selIds.includes(id) ? t.selIds.filter(i => i !== id) : [...t.selIds, id], preview: null }))}
            subj={tas.subj} supSubj={supComp(tas.subj)} marketDiscount={marketDiscount}
            valorCalculado={tas.preview?.resultados?.[tas.metodo || "simple"]?.vCalc || null}
            estilos={{ card, btn, btnG }}
          />

          {totalProps === 0 ? (
            <div style={{ ...card, textAlign: "center", padding: "2rem", color: "var(--color-text-secondary)", fontSize: 13 }}>
              <p style={{ marginBottom: 8 }}>No tenés propiedades cargadas en la base de datos.</p>
              <p style={{ fontSize: 12, color: "var(--color-text-tertiary)", margin: 0 }}>Agregá propiedades desde el menú → "Agregar propiedad" antes de hacer una tasación.</p>
            </div>
          ) : (
            <>
              {/* ── TABLA COMPARATIVA ─────────────────────────────── */}
              {tas.selIds.length > 0 && (
                <div style={{ ...card, marginBottom: 14, overflow: "auto" }}>
                  <p style={{ fontSize: 13, fontWeight: 500, color: C.primary, margin: "0 0 10px" }}>Tabla comparativa</p>
                  {/* Estilos locales para sticky col */}
                  <style>{`
                    .cmp-tbl { border-collapse: collapse; font-size: 11.5px; min-width: 500px; width: 100%; }
                    .cmp-tbl th, .cmp-tbl td { padding: 6px 10px; }
                    .cmp-tbl .var-col { position: sticky; left: 0; z-index: 2; background: #EDE4D3; min-width: 130px; max-width: 130px; width: 130px; font-weight: 500; color: var(--text-secondary); white-space: nowrap; border-right: 1.5px solid #EDE4D3; }
                    .cmp-tbl thead .var-col { z-index: 3; }
                    .cmp-tbl .sec-row td { background: #EDE4D3 !important; font-size: 9.5px; font-weight: 700; letter-spacing: 0.8px; text-transform: uppercase; color: #A8A29E; padding: 4px 10px; }
                    .cmp-tbl .sec-row .var-col { background: #EDE4D3 !important; }
                    .cmp-tbl tbody tr:hover td { background-color: #FDFAF6; }
                    .cmp-tbl tbody tr:hover .var-col { background: #EDE4D3 !important; }
                    .cmp-tbl td { border-bottom: 0.5px solid #EDE4D3; }
                    .pond-pills { display: flex; gap: 3px; justify-content: center; flex-wrap: nowrap; }
                    .pond-pill { border: none; border-radius: 4px; cursor: pointer; font-size: 10px; font-weight: 600; padding: 3px 7px; line-height: 1; transition: opacity 0.1s; }
                    .pond-pill:hover { opacity: 0.8; }
                  `}</style>
                  <table className="cmp-tbl">
                    <thead>
                      <tr style={{ borderBottom: `2px solid ${C.primaryBorder}` }}>
                        <th className="var-col" style={{ textAlign: "left", fontSize: 10, letterSpacing: "0.5px", color: "var(--text-secondary)" }}>Variable</th>
                        <th style={{ textAlign: "center", fontWeight: 600, color: C.primary, fontSize: 11, background: C.primaryBg, border: `0.5px solid ${C.primaryBorder}`, minWidth: 140 }}>
                          A tasar
                          <div style={{ fontSize: 9.5, fontWeight: 400, color: C.accent, marginTop: 1, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: 135 }}>{tas.subj.direccion || "(sin dirección)"}</div>
                        </th>
                        {selProps.map(p => (
                          <th key={p.id} style={{ textAlign: "center", fontWeight: 600, color: "var(--color-text-primary)", fontSize: 11, background: "#EDE4D3", minWidth: 140 }}>
                            <div style={{ display: "flex", alignItems: "center", gap: 4, justifyContent: "center" }}>
                              <input type="checkbox" checked onChange={() => setTas(t => ({ ...t, selIds: t.selIds.filter(i => i !== p.id), preview: null }))} style={{ accentColor: C.primary, cursor: "pointer", width: 12, height: 12 }} />
                              <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: 115, fontSize: 11 }}>{p.direccion || p.titulo || "Sin dirección"}</span>
                            </div>
                            <div style={{ fontSize: 9.5, fontWeight: 400, color: "var(--color-text-secondary)", marginTop: 1 }}>{p.barrio} · {p.tipologia}</div>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {/* ── Datos generales ── */}
                      {[
                        { label: "Tipología",  fn: p => p.tipologia || "—" },
                        { label: "Precio",     fn: p => p.precio ? fmtMoney(parseFloat(p.precio)) : "—" },
                        { label: "Antigüedad", fn: p => p.antiguedad ? `${p.antiguedad} a.` : "—" },
                        { label: "Dorm.",      fn: p => p.dormitorios || "—" },
                        { label: "Baños",      fn: p => p.banos || "—" },
                        { label: "Cocheras",   fn: p => p.estacionamiento || "—" },
                      ].map(({ label, fn }) => (
                        <tr key={label}>
                          <td className="var-col">{label}</td>
                          <td style={{ textAlign: "center", background: C.primaryBg }}>{label === "Precio" ? <span style={{ color: "var(--color-text-tertiary)", fontSize: 10 }}>a tasar</span> : fn(tas.subj)}</td>
                          {selProps.map(p => <td key={p.id} style={{ textAlign: "center" }}>{fn(p)}</td>)}
                        </tr>
                      ))}

                      {/* ── Superficies ── */}
                      <tr className="sec-row">
                        <td className="var-col">Superficies m²</td>
                        <td colSpan={1 + selProps.length}></td>
                      </tr>
                      {[
                        ["Cubierta",     "supCubierta"],
                        ["Semicub.",     "supSemicubierta"],
                        ["Descubierta",  "supDescubierta"],
                        ["Balcón",       "supBalcon"],
                        ["Total real",   "supTotal"],
                      ].map(([label, key]) => (
                        <tr key={key}>
                          <td className="var-col">{label}</td>
                          <td style={{ textAlign: "center", background: C.primaryBg }}>{tas.subj[key] || "—"}</td>
                          {selProps.map(p => <td key={p.id} style={{ textAlign: "center" }}>{p[key] || "—"}</td>)}
                        </tr>
                      ))}

                      {/* ── Ponderaciones ── */}
                      <tr className="sec-row">
                        <td className="var-col">Ponderación</td>
                        <td colSpan={1 + selProps.length} style={{ fontSize: 9.5, color: "#A8A29E" }}>comparativa respecto a la propiedad a tasar</td>
                      </tr>
                      {QUAL_VARS.map(v => (
                        <tr key={v}>
                          <td className="var-col" style={{ fontSize: 11 }}>{v}</td>
                          <td style={{ textAlign: "center", background: C.primaryBg }}>
                            <span style={{ fontSize: 10, color: C.primary, background: "white", padding: "2px 6px", borderRadius: 3, border: `0.5px solid ${C.primaryBorder}` }}>Base</span>
                          </td>
                          {selProps.map(p => {
                            const aq  = tas.tq[p.id] || p.qualifications || defQuals();
                            const val = aq[v] || "Equivalente";
                            // Pill buttons: −− − = + ++
                            const pillDefs = [
                              { label: "−−", optLabel: "Muy inferior",  bg: "#FCEAEA", clr: "#9B1515", activeBg: "#E53935", activeClr: "#fff" },
                              { label: "−",  optLabel: "Inferior",       bg: "#FFF0F0", clr: "#C0392B", activeBg: "#EF5350", activeClr: "#fff" },
                              { label: "=",  optLabel: "Equivalente",    bg: "#EDE4D3", clr: "#78716C",    activeBg: "#A8A29E", activeClr: "#fff" },
                              { label: "+",  optLabel: "Superior",       bg: "#F0FAF4", clr: "#2A7D50", activeBg: "#43A047", activeClr: "#fff" },
                              { label: "++", optLabel: "Muy superior",   bg: "#E6F5EE", clr: "#1A5C38", activeBg: "#2E7D32", activeClr: "#fff" },
                            ];
                            return (
                              <td key={p.id} style={{ textAlign: "center", padding: "4px 6px" }}>
                                <div className="pond-pills">
                                  {pillDefs.map(pill => {
                                    const isActive = val === pill.optLabel;
                                    const f = qualFactors?.[pill.optLabel] ?? (QUAL_OPTIONS.find(o => o.label === pill.optLabel)?.factor || 0);
                                    return (
                                      <button
                                        key={pill.optLabel}
                                        className="pond-pill"
                                        title={`${pill.optLabel} (${f >= 0 ? "+" : ""}${(f * 100).toFixed(1)}%)`}
                                        onClick={() => setTas(t => ({ ...t, tq: { ...t.tq, [p.id]: { ...(t.tq[p.id] || p.qualifications || defQuals()), [v]: pill.optLabel } }, preview: null }))}
                                        style={{
                                          background: isActive ? pill.activeBg : pill.bg,
                                          color: isActive ? pill.activeClr : pill.clr,
                                          outline: isActive ? `2px solid ${pill.activeBg}` : "none",
                                          outlineOffset: 1,
                                        }}
                                      >{pill.label}</button>
                                    );
                                  })}
                                </div>
                                {val !== "Equivalente" && (() => {
                                  const f = qualFactors?.[val] ?? (QUAL_OPTIONS.find(o => o.label === val)?.factor || 0);
                                  return <div style={{ fontSize: 9.5, marginTop: 2, color: f > 0 ? "var(--color-text-success)" : "var(--color-text-danger)", fontWeight: 600 }}>{f >= 0 ? "+" : ""}{(f * 100).toFixed(1)}%</div>;
                                })()}
                              </td>
                            );
                          })}
                        </tr>
                      ))}

                      {/* ── Valores calculados ── */}
                      <tr className="sec-row">
                        <td className="var-col">Valores calc.</td>
                        <td colSpan={1 + selProps.length}></td>
                      </tr>
                      {[
                        {
                          label: "Sup. comp.",
                          fn: p => <strong style={{ color: C.primary }}>{fmt(supComp(p), 1)} m²</strong>,
                          tasar: <strong style={{ color: C.primary }}>{fmt(supComp(tas.subj), 1)} m²</strong>,
                        },
                        {
                          label: "Val m²",
                          fn: p => {
                            const m2 = valM2(p);
                            return m2 > 0 ? <strong>USD {fmt(m2, 0)}</strong> : <span style={{ color: "var(--color-text-tertiary)" }}>—</span>;
                          },
                          tasar: <span style={{ color: "var(--color-text-tertiary)", fontSize: 10 }}>resultado</span>,
                        },
                        {
                          label: "Factor total",
                          fn: p => {
                            const aq = tas.tq[p.id] || p.qualifications || defQuals();
                            const ft = factorTotal(aq, qualFactors);
                            return <strong style={{ color: ft > 0 ? "var(--color-text-success)" : ft < 0 ? "var(--color-text-danger)" : "inherit" }}>{ft >= 0 ? "+" : ""}{(ft * 100).toFixed(1)}%</strong>;
                          },
                          tasar: <span style={{ color: "var(--color-text-tertiary)" }}>—</span>,
                        },
                        {
                          label: "Val m² aj.",
                          fn: p => {
                            const aq  = tas.tq[p.id] || p.qualifications || defQuals();
                            const m2c = valM2(p) * (1 + factorTotal(aq, qualFactors));
                            return m2c > 0 ? <strong style={{ color: C.primary }}>USD {fmt(m2c, 0)}</strong> : <span style={{ color: "var(--color-text-tertiary)" }}>—</span>;
                          },
                          tasar: <span style={{ color: "var(--color-text-tertiary)" }}>—</span>,
                        },
                        {
                          label: "Valor calc.",
                          fn: p => {
                            const aq    = tas.tq[p.id] || p.qualifications || defQuals();
                            const m2c   = valM2(p) * (1 + factorTotal(aq, qualFactors));
                            const vCalc = m2c * supComp(p);
                            return m2c > 0 ? <strong style={{ color: C.primary }}>{fmtMoney(vCalc)}</strong> : <span style={{ color: "var(--color-text-tertiary)" }}>—</span>;
                          },
                          tasar: <span style={{ color: "var(--color-text-tertiary)", fontSize: 10 }}>promedio</span>,
                        },
                      ].map(({ label, fn, tasar }) => (
                        <tr key={label} style={{ background: label === "Val m² aj." || label === "Valor calc." ? C.primaryBg : undefined }}>
                          <td className="var-col" style={{ color: label === "Valor calc." ? C.primary : undefined, fontWeight: label === "Valor calc." ? 600 : 500 }}>{label}</td>
                          <td style={{ textAlign: "center", background: C.primaryBg }}>{tasar}</td>
                          {selProps.map(p => <td key={p.id} style={{ textAlign: "center" }}>{fn(p)}</td>)}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* ── Selector de método de cálculo ── */}
              <div style={{ ...card, marginBottom: 10 }}>
                <p style={{ fontSize: 12, fontWeight: 500, color: C.primary, margin: "0 0 8px" }}>
                  Método de cálculo
                </p>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 6 }}>
                  {[
                    { id: "simple",    label: "Promedio simple",         desc: "Todos los comparables pesan igual" },
                    { id: "similitud", label: "Ponderado por similitud", desc: "Mayor peso a los más parecidos" },
                    { id: "pesos",     label: "Pesos por variable",      desc: "Ubicación vale más que vistas" },
                    { id: "combinado", label: "Combinado",               desc: "Similitud + pesos diferenciados" },
                  ].map(m => {
                    const sel = (tas.metodo || "simple") === m.id;
                    return (
                      <button key={m.id} onClick={() => setTas(t => ({ ...t, metodo: m.id, preview: null }))}
                        style={{
                          textAlign: "left", padding: "9px 12px", borderRadius: 8, cursor: "pointer",
                          border: sel ? `1.5px solid ${C.primary}` : "0.5px solid var(--color-border-tertiary)",
                          background: sel ? C.primaryBg : "var(--color-background-secondary)",
                        }}>
                        <div style={{ fontSize: 12, fontWeight: sel ? 500 : 400, color: sel ? C.primary : "var(--color-text-primary)", marginBottom: 2 }}>
                          {m.label}
                        </div>
                        <div style={{ fontSize: 11, color: "var(--color-text-secondary)" }}>{m.desc}</div>
                      </button>
                    );
                  })}
                </div>
                <p style={{ fontSize: 11, color: "var(--color-text-tertiary)", margin: "8px 0 0", lineHeight: 1.5 }}>
                  Factor de ajuste de mercado aplicado: <strong>{Math.round((marketDiscount || 0) * 100)}%</strong> de descuento sobre precios publicados.
                  Configurable en Admin → Valuación.
                </p>
              </div>

              {/* ── Lista de selección (checkboxes) ── */}
              <div style={{ display: "flex", flexDirection: "column", gap: 7, marginBottom: 14 }}>
                {matching.length === 0 && (
                  <div style={{ ...card, textAlign: "center", padding: "2rem" }}>
                    <p style={{ fontSize: 13, color: "var(--color-text-secondary)", marginBottom: 8 }}>No hay propiedades en <strong>{tas.barrio}</strong>.</p>
                    <button onClick={() => setTas(t => ({ ...t, barrio: "", preview: null }))} style={{ ...btn, fontSize: 12, padding: "6px 16px" }}>Ver todas ({totalProps})</button>
                  </div>
                )}
                {matching.map(p => {
                  const checked = tas.selIds.includes(p.id);
                  const aq      = tas.tq[p.id] || p.qualifications || defQuals();
                  const ft      = factorTotal(aq, qualFactors);
                  const m2v     = valM2(p);
                  const m2c     = m2v * (1 + ft);
                  return (
                    <div key={p.id} style={{ ...card, border: `1.5px solid ${checked ? C.primaryBorder : "#EDE4D3"}`, borderLeft: `4px solid ${checked ? C.primary : "#C9A84C"}`, background: checked ? C.primaryBg : "white", padding: "12px 16px", boxShadow: checked ? `0 2px 10px rgba(122,12,12,0.08)` : "0 1px 4px rgba(0,0,0,0.04)", borderRadius: 12, transition: "all 0.15s" }}>
                      <div style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
                        <input type="checkbox" checked={checked}
                          onChange={() => setTas(t => ({ ...t, selIds: checked ? t.selIds.filter(i => i !== p.id) : [...t.selIds, p.id], preview: null }))}
                          style={{ marginTop: 3, cursor: "pointer", accentColor: C.primary, width: 16, height: 16, flexShrink: 0 }} />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          {/* Fila título + precio */}
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8, marginBottom: 6 }}>
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontWeight: 600, fontSize: 13.5, color: "var(--color-text-primary)", marginBottom: 2 }}>{p.direccion || "Sin dirección"}</div>
                              <div style={{ fontSize: 11, color: "var(--color-text-secondary)" }}>
                                📍 {p.barrio} · {p.tipologia}
                                {p.antiguedad && <span style={{ color: "var(--color-text-tertiary)" }}> · {p.antiguedad} años</span>}
                                {p.dormitorios && <span> · 🛏 {p.dormitorios}</span>}
                                {p.banos && <span> · 🚿 {p.banos}</span>}
                              </div>
                            </div>
                            <div style={{ textAlign: "right", flexShrink: 0 }}>
                              <div style={{ fontSize: 15, fontWeight: 700, color: C.primary }}>{fmtMoney(parseFloat(p.precio))}</div>
                              {m2v > 0 && <div style={{ fontSize: 11, color: "var(--color-text-tertiary)" }}>USD {fmt(m2v, 0)}/m²</div>}
                            </div>
                          </div>
                          {/* Chips de datos clave */}
                          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                            {p.supCubierta && <span style={{ fontSize: 11, padding: "2px 8px", background: "var(--color-background-secondary)", borderRadius: 5, border: "0.5px solid var(--color-border-tertiary)", color: "var(--color-text-secondary)" }}>Cub: <strong>{p.supCubierta} m²</strong></span>}
                            {p.supSemicubierta && parseFloat(p.supSemicubierta)>0 && <span style={{ fontSize: 11, padding: "2px 8px", background: "var(--color-background-secondary)", borderRadius: 5, border: "0.5px solid var(--color-border-tertiary)", color: "var(--color-text-secondary)" }}>Semicub: <strong>{p.supSemicubierta} m²</strong></span>}
                            {p.supDescubierta && parseFloat(p.supDescubierta)>0 && <span style={{ fontSize: 11, padding: "2px 8px", background: "var(--color-background-secondary)", borderRadius: 5, border: "0.5px solid var(--color-border-tertiary)", color: "var(--color-text-secondary)" }}>Desc: <strong>{p.supDescubierta} m²</strong></span>}
                            {p.supBalcon && parseFloat(p.supBalcon)>0 && <span style={{ fontSize: 11, padding: "2px 8px", background: "var(--color-background-secondary)", borderRadius: 5, border: "0.5px solid var(--color-border-tertiary)", color: "var(--color-text-secondary)" }}>Balcón: <strong>{p.supBalcon} m²</strong></span>}
                            <span style={{ fontSize: 11, padding: "2px 8px", background: C.primaryBg, borderRadius: 5, border: `0.5px solid ${C.primaryBorder}`, color: C.accent, fontWeight: 500 }}>Comp: {fmt(supComp(p), 1)} m²</span>
                            <span style={{ fontSize: 11, padding: "2px 8px", background: ft !== 0 ? (ft > 0 ? "var(--color-background-success)" : "var(--color-background-danger)") : "var(--color-background-secondary)", borderRadius: 5, border: `0.5px solid ${ft !== 0 ? (ft > 0 ? "var(--color-border-success)" : "var(--color-border-danger)") : "var(--color-border-tertiary)"}`, color: ft !== 0 ? (ft > 0 ? "var(--color-text-success)" : "var(--color-text-danger)") : "var(--color-text-secondary)", fontWeight: 500 }}>Factor: {ft >= 0 ? "+" : ""}{(ft * 100).toFixed(1)}%</span>
                            <span style={{ fontSize: 11, padding: "2px 8px", background: C.primaryBg, borderRadius: 5, border: `0.5px solid ${C.primaryBorder}`, color: C.primary, fontWeight: 600 }}>m² aj.: USD {fmt(m2c, 0)}</span>
                            {p._tokkoId && <span style={{ fontSize: 11, padding: "2px 8px", background: "#f0faf4", color: "#2a7d50", border: "0.5px solid #a3d9b8", borderRadius: 5, fontWeight: 500 }}>Tokko</span>}
                            {safeUrl(p.photoUrl) && (
                              <a href={safeUrl(p.photoUrl)} target="_blank" rel="noopener noreferrer"
                                style={{ fontSize: 11, padding: "2px 8px", background: "#e8f0fa", color: "#1a4a8a", border: "0.5px solid #b0c4e8", borderRadius: 5, textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 3, fontWeight: 500 }}>
                                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
                                Ver publicación
                              </a>
                            )}
                          </div>
                          {p.comentarios && (
                            <div style={{ marginTop: 6, fontSize: 11, color: "var(--color-text-secondary)", fontStyle: "italic", lineHeight: 1.5 }}>
                              💬 {p.comentarios}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
            <span style={{ fontSize: 12, color: "var(--color-text-tertiary)" }}>
              {tas.selIds.length === 0 ? "Seleccioná al menos una propiedad para continuar" : `${tas.selIds.length} propiedad${tas.selIds.length > 1 ? "es" : ""} seleccionada${tas.selIds.length > 1 ? "s" : ""}`}
            </span>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              {tas.preview && (
                <button onClick={() => setTas(t => ({ ...t, preview: null }))}
                  style={{ fontSize: 12, padding: "6px 12px", color: "var(--color-text-secondary)",
                           border: "0.5px solid var(--color-border-tertiary)", borderRadius: 7,
                           cursor: "pointer", background: "transparent" }}>
                  ← Recalcular
                </button>
              )}
              <button onClick={() => tas.preview ? calcTas() : calcPreview()} disabled={!tas.selIds.length}
                style={{ ...btn, background: tas.selIds.length ? C.primary : "var(--color-background-secondary)",
                         color: tas.selIds.length ? "white" : "var(--color-text-tertiary)",
                         cursor: tas.selIds.length ? "pointer" : "default" }}>
                {tas.preview ? "Confirmar y ver tasación →" : "Calcular →"}
              </button>
            </div>
          </div>

          {/* ── Panel de preview multi-método ── */}
          {tas.preview && (() => {
            const { resultados, pct1, pct2 } = tas.preview;
            const metodoActual = tas.metodo || "simple";
            const labels = {
              simple:    "Promedio simple",
              similitud: "Ponderado por similitud",
              pesos:     "Pesos por variable",
              combinado: "Combinado",
            };
            const descs = {
              simple:    "Todos los comparables pesan igual",
              similitud: "Mayor peso a los más parecidos",
              pesos:     "Ubicación vale más que vistas",
              combinado: "Similitud + pesos diferenciados",
            };
            const valores = Object.entries(resultados).map(([, r]) => r.vCalc);
            const min = Math.min(...valores);
            const max = Math.max(...valores);
            return (
              <div style={{ ...card, border: `1.5px solid ${C.primaryBorder}`, marginTop: 10, background: C.primaryBg }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12, flexWrap: "wrap", gap: 8 }}>
                  <p style={{ fontSize: 13, fontWeight: 500, color: C.primary, margin: 0 }}>
                    Resumen de métodos de cálculo
                  </p>
                  <span style={{ fontSize: 11, color: "var(--color-text-tertiary)" }}>
                    Rango: {fmtMoney(min)} – {fmtMoney(max)}
                  </span>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 8, marginBottom: 12 }}>
                  {["simple", "similitud", "pesos", "combinado"].map(m => {
                    const r = resultados[m];
                    const isSelected = metodoActual === m;
                    const barWidth = max > 0 ? (r.vCalc / max) * 100 : 0;
                    return (
                      <button key={m} onClick={() => setTas(t => ({ ...t, metodo: m }))}
                        style={{
                          textAlign: "left", padding: "12px 14px", borderRadius: 12, cursor: "pointer",
                          border: isSelected ? `2px solid ${C.primary}` : "1px solid var(--color-border-tertiary)",
                          background: isSelected ? "white" : "var(--color-background-secondary)",
                          boxShadow: isSelected ? `0 2px 10px rgba(122,12,12,0.12)` : "none",
                          transition: "all 0.15s",
                        }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 4 }}>
                          <div style={{ fontSize: 11, fontWeight: 500, color: isSelected ? C.primary : "var(--color-text-secondary)" }}>
                            {labels[m]}
                          </div>
                          {isSelected && (
                            <span style={{ fontSize: 9, background: C.primary, color: "white", padding: "1px 5px", borderRadius: 3 }}>
                              SELECCIONADO
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: 11, color: "var(--color-text-tertiary)", marginBottom: 8, lineHeight: 1.4 }}>
                          {descs[m]}
                        </div>
                        <div style={{ fontSize: 18, fontWeight: 600, color: isSelected ? C.primary : "var(--color-text-primary)", marginBottom: 6 }}>
                          {fmtMoney(r.vCalc)}
                        </div>
                        <div style={{ height: 4, background: "var(--color-border-tertiary)", borderRadius: 2, marginBottom: 6 }}>
                          <div style={{ height: "100%", width: `${barWidth}%`, background: isSelected ? C.primary : "#C9A84C", borderRadius: 2, transition: "width 0.3s" }} />
                        </div>
                        <div style={{ fontSize: 10, color: "var(--color-text-tertiary)" }}>
                          +{pct1}%: {fmtMoney(r.v110)} · +{pct2}%: {fmtMoney(r.v120)}
                        </div>
                      </button>
                    );
                  })}
                </div>
                <div style={{ background: "var(--color-background-secondary)", borderRadius: 8, padding: "10px 14px", fontSize: 12 }}>
                  <span style={{ color: "var(--color-text-secondary)" }}>
                    Seleccionado: <strong style={{ color: C.primary }}>{labels[metodoActual]}</strong> →{" "}
                    <strong style={{ color: C.primary }}>{fmtMoney(resultados[metodoActual]?.vCalc || 0)}</strong>
                    {" "}(m² promedio: USD {fmt(resultados[metodoActual]?.avg || 0, 0)}/m²)
                  </span>
                </div>
              </div>
            );
          })()}
        </div>
          </div>{/* page-content */}
        </div>{/* alq-main */}
      </div>
    );
  }

  // ── TASACIÓN paso 3 ──────────────────────────────────────
  if (screen === "tasacion" && tas.step === 3 && tas.res) {
    const { res } = tas;
    const selProps = res.sel;
    return (
      <div className="alq-shell">
        <TasSidebar agent={agent} screen={navScreen} onNav={setScreen} onExit={onExit} mobileOpen={mobileOpen} onClose={() => setMobileOpen(false)} />
        <div className="alq-main">
          <TasTopBarMobile onMenuOpen={() => setMobileOpen(true)} screen={navScreen} onAgenda={() => setAgendaOpen(true)} />
          <div className="page-content">
        <Notif />
        <div style={{ ...inner, maxWidth: 1000 }}>
          <PageHeader
            titulo="Resultado de tasación"
            bajada="Paso 3 de 3"
            acciones={
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <button onClick={() => setTas(t => ({ ...t, step: 2 }))} style={btnG}>← Atrás</button>
                <ShareSelector tasRes={{ ...res, valorManual: tas.valorManual ? parseFloat(tas.valorManual) : null }} tasSubj={tas.subj} agent={agent} contacto={contacto} isAdmin={isAdmin} agents={agents} ops={ops} properties={props} />
              </div>
            }
          />
          <div style={{ marginTop: 18 }} />

          {tas.retasarDe?.valorAnterior != null && res.vCalc != null && (
            <div style={{ ...card, marginBottom: 12, fontSize: 12.5 }}>
              <strong>Retasación:</strong> valor anterior {fmtMoney(tas.retasarDe.valorAnterior)} ({tas.retasarDe.fecha}) → nuevo {fmtMoney(res.vCalc)}
              {tas.retasarDe.valorAnterior > 0 ? ` (${res.vCalc >= tas.retasarDe.valorAnterior ? "+" : ""}${(((res.vCalc / tas.retasarDe.valorAnterior) - 1) * 100).toFixed(1).replace(".", ",")}%)` : ""}
            </div>
          )}

          {/* Valores resultado */}
          <div style={{ ...cardRed, marginBottom: 14 }}>
            <p style={{ fontSize: 12, color: "var(--color-text-secondary)", margin: "0 0 12px" }}>{tas.subj.tipologia} · {[tas.subj.barrio, tas.subj.localidad, tas.subj.partido].filter(Boolean).join(", ")} · {tas.subj.direccion}</p>

            <p style={{ fontSize: 12, fontWeight: 500, color: "var(--color-text-secondary)", margin: "0 0 8px" }}>Valor calculado por la app</p>

            {/* Resultado principal */}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 12 }}>
              {/* Valor de mercado real */}
              <div style={{ background: C.primary, borderRadius: 12, padding: "14px 16px", color: "white", gridColumn: "1 / -1" }}>
                <div style={{ fontSize: 11, opacity: 0.75, marginBottom: 4 }}>
                  Valor de mercado real — precio al que se cierra la operación
                </div>
                <div style={{ fontSize: 26, fontWeight: 500 }}>{fmtMoney(res.vCalc)}</div>
                <div style={{ fontSize: 12, opacity: 0.7, marginTop: 4 }}>
                  m² promedio: USD {fmt(res.avg, 0)}/m²  ·  
                  Descuento aplicado: {Math.round((res.marketDiscount || 0) * 100)}%  ·  
                  Método: {
                    { simple: "Promedio simple", similitud: "Ponderado por similitud",
                      pesos: "Pesos por variable", combinado: "Combinado" }[res.metodo] || res.metodo
                  }
                </div>
              </div>
              {/* Precio de publicación sugerido */}
              {res.vPublicacion && (
                <div style={{ background: C.goldBg, border: `0.5px solid ${C.goldBorder}`, borderRadius: 12, padding: "14px 16px" }}>
                  <div style={{ fontSize: 11, color: C.gold, marginBottom: 4 }}>Precio de publicación sugerido</div>
                  <div style={{ fontSize: 20, fontWeight: 500, color: C.gold }}>{fmtMoney(res.vPublicacion)}</div>
                  <div style={{ fontSize: 11, color: C.gold, opacity: 0.8, marginTop: 3 }}>Sin descuento de mercado</div>
                </div>
              )}
              {/* Márgenes */}
              <div style={{ background: "var(--color-background-secondary)", borderRadius: 12, padding: "14px 16px" }}>
                <div style={{ fontSize: 11, color: "var(--color-text-secondary)", marginBottom: 4 }}>
                  +{res.pct1||10}% (negociación alta)
                </div>
                <div style={{ fontSize: 16, fontWeight: 500 }}>{fmtMoney(res.v110)}</div>
              </div>
              <div style={{ background: "var(--color-background-secondary)", borderRadius: 12, padding: "14px 16px" }}>
                <div style={{ fontSize: 11, color: "var(--color-text-secondary)", marginBottom: 4 }}>
                  +{res.pct2||20}% (margen amplio)
                </div>
                <div style={{ fontSize: 16, fontWeight: 500 }}>{fmtMoney(res.v120)}</div>
              </div>
            </div>

            {/* Tabla de pesos por comparable (similitud/combinado) */}
            {(res.metodo === "similitud" || res.metodo === "combinado") && (
              <div style={{ ...card, marginBottom: 10 }}>
                <p style={{ fontSize: 12, fontWeight: 500, margin: "0 0 8px" }}>Pesos aplicados a comparables</p>
                {res.sel.map((p, i) => (
                  <div key={p.id} style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 6, fontSize: 12 }}>
                    <div style={{ flex: 1, color: "var(--color-text-secondary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {p.direccion || p.titulo || p.barrio}
                    </div>
                    <div style={{ fontSize: 11, color: "var(--color-text-tertiary)", minWidth: 70 }}>
                      sim: {(res.similitudes[i] * 100).toFixed(0)}%
                    </div>
                    <div style={{ minWidth: 40, height: 6, background: "var(--color-background-secondary)", borderRadius: 3, overflow: "hidden" }}>
                      <div style={{ height: "100%", width: `${Math.round(res.weights[i] * 100)}%`, background: C.primary, borderRadius: 3 }} />
                    </div>
                    <div style={{ fontSize: 11, fontWeight: 500, minWidth: 32, color: C.primary }}>
                      {Math.round(res.weights[i] * 100)}%
                    </div>
                    <div style={{ fontSize: 11, color: "var(--color-text-secondary)", minWidth: 80 }}>
                      USD {fmt(res.m2s[i], 0)}/m²
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Porcentajes personalizables */}
            <div style={{ background: "var(--color-background-secondary)", borderRadius: 8, padding: "10px 14px", marginBottom: "0.75rem", display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
              <span style={{ fontSize: 12, color: "var(--color-text-secondary)", fontWeight: 500 }}>Ajustar porcentajes:</span>
              <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
                <span style={{ fontSize: 12, color: "var(--color-text-secondary)" }}>+</span>
                <input type="number" value={tas.pct1} onChange={e => {
                  const p1 = e.target.value;
                  setTas(t => ({ ...t, pct1: p1, res: { ...t.res, v110: res.vCalc * (1 + (parseFloat(p1)||0)/100), pct1: parseFloat(p1)||0 } }));
                }} style={{ width: 55, textAlign: "center" }} min="0" max="100" step="1" />
                <span style={{ fontSize: 12 }}>%</span>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
                <span style={{ fontSize: 12, color: "var(--color-text-secondary)" }}>+</span>
                <input type="number" value={tas.pct2} onChange={e => {
                  const p2 = e.target.value;
                  setTas(t => ({ ...t, pct2: p2, res: { ...t.res, v120: res.vCalc * (1 + (parseFloat(p2)||0)/100), pct2: parseFloat(p2)||0 } }));
                }} style={{ width: 55, textAlign: "center" }} min="0" max="100" step="1" />
                <span style={{ fontSize: 12 }}>%</span>
              </div>
              <button onClick={() => {
                const p1 = parseFloat(tas.pct1)||10, p2 = parseFloat(tas.pct2)||20;
                setTas(t => ({ ...t, res: { ...t.res, v110: res.vCalc*(1+p1/100), v120: res.vCalc*(1+p2/100), pct1: p1, pct2: p2 } }));
              }} style={{ fontSize: 11, padding: "4px 10px", background: C.primary, color: "white", border: "none", borderRadius: 6, cursor: "pointer" }}>Recalcular</button>
            </div>
            {/* Botones exportar */}
            <div style={{ marginBottom: "0.75rem", display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <button onClick={() => generateTasacionPDF(tas, agent, contacto, qualFactors)} style={{ fontSize: 12, padding: "7px 16px", background: C.primaryBg, color: C.primary, border: `0.5px solid ${C.primaryBorder}`, borderRadius: 7, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 7, fontWeight: 500 }}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><polyline points="10 9 9 9 8 9"/></svg>
                Generar PDF
              </button>
              {/* Botones compartir WA y Mail */}
              {(() => {
                const textoTas = tasText(res, tas.subj, tas.valorManual ? parseFloat(tas.valorManual) : null);
                return (<>
                  <button onClick={() => { const encoded = encodeURIComponent(textoTas); window.open(`https://wa.me/?text=${encoded}`, "_blank"); }} style={{ fontSize: 12, padding: "7px 16px", background: "#e8f8ee", color: "#1a7a4a", border: "0.5px solid #a3d9b8", borderRadius: 7, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 500 }} title="Compartir por WhatsApp">
                    💬 WhatsApp
                  </button>
                  <button onClick={() => { window.location.href = `mailto:?subject=${encodeURIComponent("Tasación " + tas.subj.tipologia + " " + tas.subj.barrio)}&body=${encodeURIComponent(textoTas)}`; }} style={{ fontSize: 12, padding: "7px 16px", background: "#e8f0fa", color: "#1a4a8a", border: "0.5px solid #a3c0e8", borderRadius: 7, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 500 }} title="Enviar por Mail">
                    ✉ Mail
                  </button>
                </>);
              })()}
              {(plantillas?.tasacion || plantillasUrls?.tasacion) && (
                <button onClick={async () => {
                  const s = tas.subj; const r = tas.res;
                  const fecha = new Date().toLocaleDateString("es-AR", { day:"2-digit", month:"long", year:"numeric" });
                  const datos = {
                    FECHA_TASACION: fecha,
                    AGENTE_NOMBRE: agent?.name||"—", AGENTE_TEL: agent?.telefono||contacto?.telefono||"—",
                    INMOBILIARIA_WEB: contacto?.web||"—", INMOBILIARIA_DIR: contacto?.direccion||"—",
                    INMOBILIARIA_EMAIL: contacto?.email||"—",
                    DIRECCION: s.direccion||"—", BARRIO: s.barrio||"—",
                    LOCALIDAD: s.localidad||"—", PARTIDO: s.partido||"—",
                    TIPOLOGIA: s.tipologia||"—",
                    SUP_CUBIERTA: s.supCubierta||"0", SUP_SEMICUBIERTA: s.supSemicubierta||"0",
                    SUP_DESCUBIERTA: s.supDescubierta||"0", BALCON: s.supBalcon||"0",
                    SUP_TOTAL: s.supTotal||"0",
                    DORMITORIOS: s.dormitorios||"—", BANOS: s.banos||"—",
                    COCHERAS: s.estacionamiento||"—", ANTIGUEDAD: s.antiguedad ? s.antiguedad+" años" : "—",
                    COMENTARIOS: s.comentarios||"",
                    PHOTO_URL: s.photoUrl||"",
                    VALOR_CALCULADO: fmtMoney(r.vCalc),
                    VALOR_PUBLICACION: fmtMoney(r.v110), VALOR_NEGOCIACION: fmtMoney(r.v120),
                    VALOR_ZONA_VENTA: fmtMoney(r.vCalc),
                    VALOR_ZONA_PRUEBA: fmtMoney(r.v110),
                    VALOR_ZONA_NOVENTA: fmtMoney(r.v120),
                    N_COMPARABLES: String(r.sel?.length||0),
                    ANIO: new Date().getFullYear().toString(),
                    ...(r.sel||[]).reduce((acc, p, i) => {
                      const n = i+1;
                      acc[`COMP${n}_DIR`]    = p.direccion||p.titulo||"—";
                      acc[`COMP${n}_BARRIO`] = p.barrio||"—";
                      acc[`COMP${n}_PRECIO`] = fmtMoney(parseFloat(p.precio));
                      acc[`COMP${n}_SUP`]    = fmt(supComp(p),1)+" m²";
                      acc[`COMP${n}_VALM2`]  = "USD "+fmt(valM2(p),0)+"/m²";
                      acc[`COMP${n}_FACTOR`] = ((factorTotal(tas.res.tq?.[p.id]||p.qualifications||{}, qualFactors))*100).toFixed(1)+"%";
                      acc[`COMP${n}_M2ADJ`]  = "USD "+fmt(valM2(p)*(1+factorTotal(tas.res.tq?.[p.id]||p.qualifications||{}, qualFactors)),0)+"/m²";
                      return acc;
                    }, {}),
                  };
                  // Usar generarDocxBackend local usando plantillas/plantillasUrls de TasaApp
                  let plantillaFile = plantillas?.tasacion || null;
                  let url = plantillasUrls?.tasacion;
                  if (!plantillaFile && url) {
                    try { plantillaFile = await DB.downloadPlantillaAsFile(url, "tasacion.docx"); } catch(e) { notify("No se pudo descargar la plantilla","error"); return; }
                  }
                  if (!plantillaFile) { notify("Cargá una plantilla Word en Configuración","error"); return; }
                  try {
                    if (!guardBackendTasa(`Tasacion_${s.direccion||s.barrio||"propiedad"}.docx`)) return;
                    notify("Generando Word…");
                    const fd = new FormData();
                    fd.append("plantilla", plantillaFile, "tasacion.docx");
                    fd.append("datos", JSON.stringify(datos));
                    fd.append("nombre", `Tasacion_${s.direccion||s.barrio||"propiedad"}.docx`.replace(/[^a-zA-Z0-9_\-.]/g,"_"));
                    const res2 = await fetch(`${BACKEND_URL_ACTIVE}/api/generar-docx`, { method:"POST", body:fd });
                    if (!res2.ok) { const e = await res2.json().catch(()=>({error:"Error"})); RenderBackend.setOffline(); addLog("error","backend","Error al generar Word tasación",e.error||`HTTP ${res2.status}`); notify(e.error||"Error al generar Word","error"); return; }
                    RenderBackend.setOnline();
                    addLog("info","backend","Word de tasación generado OK",`Tasacion_${s.direccion||s.barrio||"propiedad"}.docx`);
                    const blob = await res2.blob();
                    const a = document.createElement("a"); a.href = URL.createObjectURL(blob);
                    a.download = `Tasacion_${s.direccion||s.barrio||"propiedad"}.docx`.replace(/[^a-zA-Z0-9_\-.]/g,"_");
                    a.click(); URL.revokeObjectURL(a.href);
                    notify("Word generado ✓");
                  } catch(e) { RenderBackend.setOffline(); addLog("error","backend","Excepción al generar Word tasación",e.message); notify("Error: "+e.message,"error"); }
                }} style={{ fontSize: 12, padding: "7px 16px", background: "var(--color-background-secondary)", color: "var(--color-text-primary)", border: "0.5px solid var(--color-border-tertiary)", borderRadius: 7, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 7, fontWeight: 500 }}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
                  Generar Word
                </button>
              )}
            </div>

            {/* Informe con profundidad elegible (etapa E): bloques A–F, PDF y Word */}
            <PanelInforme
              tasData={tas} agent={agent} contacto={contacto} qualFactors={qualFactors} h={HELPERS_INFORME}
              mercado={mercado.datos?.estadisticas && mercado.datos?.busqueda ? { busqueda: mercado.datos.busqueda, estadisticas: mercado.datos.estadisticas } : null}
              extras={mercado.avisos}
              generarAnalisis={generarAnalisis}
              onAnalisis={(a) => setTas(t => ({ ...t, analisis: a }))}
            />

            {/* Valor sugerido por el agente */}
            <div style={{ background: "var(--color-background-secondary)", borderRadius: 12, padding: "12px 14px", marginBottom: "1.25rem", border: "0.5px solid var(--color-border-tertiary)" }}>
              <p style={{ fontSize: 12, fontWeight: 500, margin: "0 0 8px" }}>Valor sugerido por el agente <span style={{ fontSize: 11, fontWeight: 400, color: "var(--color-text-tertiary)" }}>(opcional)</span></p>
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10, flexWrap: "wrap" }}>
                <span style={{ fontSize: 13, color: "var(--color-text-secondary)" }}>USD</span>
                <input type="number" value={tas.valorManual} onChange={e => setTas(t => ({ ...t, valorManual: e.target.value }))} placeholder="Ingresá un valor sugerido" style={{ width: 200, boxSizing: "border-box" }} />
                {tas.valorManual && <span style={{ fontSize: 12, color: "var(--color-text-tertiary)" }}>→ se incluirá al compartir</span>}
              </div>
              {tas.valorManual && parseFloat(tas.valorManual) > 0 && (
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 10 }}>
                  <div style={{ background: C.goldBg, borderRadius: 8, padding: "10px 12px", border: `0.5px solid ${C.goldBorder}` }}>
                    <div style={{ fontSize: 11, color: C.gold, marginBottom: 3 }}>Valor sugerido</div>
                    <div style={{ fontSize: 18, fontWeight: 600, color: C.gold }}>{fmtMoney(parseFloat(tas.valorManual))}</div>
                  </div>
                  <div style={{ background: "var(--color-background-secondary)", borderRadius: 8, padding: "10px 12px" }}>
                    <div style={{ fontSize: 11, color: "var(--color-text-secondary)", marginBottom: 3 }}>+10%</div>
                    <div style={{ fontSize: 18, fontWeight: 500 }}>{fmtMoney(parseFloat(tas.valorManual) * 1.1)}</div>
                  </div>
                  <div style={{ background: "var(--color-background-secondary)", borderRadius: 8, padding: "10px 12px" }}>
                    <div style={{ fontSize: 11, color: "var(--color-text-secondary)", marginBottom: 3 }}>+20%</div>
                    <div style={{ fontSize: 18, fontWeight: 500 }}>{fmtMoney(parseFloat(tas.valorManual) * 1.2)}</div>
                  </div>
                </div>
              )}
            </div>

            {/* Detalle del cálculo */}
            <div style={{ background: "var(--color-background-secondary)", borderRadius: 8, padding: "10px 12px", marginBottom: 12 }}>
              <div style={{ fontSize: 12, fontWeight: 500, marginBottom: 7 }}>Detalle del cálculo</div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 6, fontSize: 12 }}>
                <div><span style={{ color: "var(--color-text-secondary)" }}>Sup. comparable: </span><strong>{fmt(supComp(tas.subj), 1)} m²</strong></div>
                <div><span style={{ color: "var(--color-text-secondary)" }}>Sup. total real: </span><strong>{fmt(parseFloat(tas.subj.supTotal) || supComp(tas.subj), 1)} m²</strong></div>
                <div><span style={{ color: "var(--color-text-secondary)" }}>Val m² prom. ajustado: </span><strong>USD {fmt(res.avg, 0)}/m²</strong></div>
                <div><span style={{ color: "var(--color-text-secondary)" }}>Comparables usados: </span><strong>{res.sel.length}</strong></div>
                <div style={{ gridColumn: "1 / -1", borderTop: "0.5px solid var(--color-border-tertiary)", paddingTop: 6, marginTop: 2 }}>
                  <span style={{ color: "var(--color-text-secondary)", fontSize: 11 }}>
                    Fórmula: Val calculado = Prom. m² ajustado × Sup. comparable propiedad a tasar = USD {fmt(res.avg, 0)} × {fmt(supComp(tas.subj), 1)} m² = <strong style={{ color: C.primary }}>{fmtMoney(res.vCalc)}</strong>
                  </span>
                </div>
              </div>
            </div>

            {/* Tabla de comparables usados */}
            <p style={{ fontSize: 12, fontWeight: 500, margin: "0 0 8px" }}>Comparables utilizados</p>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                <thead>
                  <tr style={{ borderBottom: `1.5px solid ${C.primaryBorder}`, background: C.primaryBg }}>
                    <th style={{ padding: "8px 10px", textAlign: "left", fontWeight: 600, color: C.primary, fontSize: 11 }}>Propiedad</th>
                    <th style={{ padding: "8px 10px", textAlign: "right", fontWeight: 600, color: C.primary, fontSize: 11 }}>Precio</th>
                    <th style={{ padding: "8px 10px", textAlign: "right", fontWeight: 600, color: C.primary, fontSize: 11 }}>Sup. comp.</th>
                    <th style={{ padding: "8px 10px", textAlign: "right", fontWeight: 600, color: C.primary, fontSize: 11 }}>Val m²</th>
                    <th style={{ padding: "8px 10px", textAlign: "right", fontWeight: 600, color: C.primary, fontSize: 11 }}>Factor</th>
                    <th style={{ padding: "8px 10px", textAlign: "right", fontWeight: 600, color: C.primary, fontSize: 11 }}>Val m² ajust.</th>
                    <th style={{ padding: "8px 10px", textAlign: "right", fontWeight: 600, color: C.primary, fontSize: 11 }}>Valor calc.</th>
                  </tr>
                </thead>
                <tbody>
                  {selProps.map((p, i) => {
                    const aq    = res.tq[p.id] || p.qualifications || defQuals();
                    const ft    = factorTotal(aq, qualFactors);
                    const m2v   = valM2(p);
                    const m2c   = res.m2s[i];
                    const vCalcComp = m2c * supComp(tas.subj);
                    return (
                      <tr key={p.id} style={{ borderBottom: "0.5px solid var(--color-border-tertiary)" }}>
                        <td style={{ padding: "8px 10px" }}>
                          <div style={{ fontWeight: 500 }}>{p.direccion || p.titulo || p.barrio}</div>
                          <div style={{ fontSize: 11, color: "var(--color-text-tertiary)" }}>{p.barrio} · {p.tipologia}</div>
                          {esWeb(p) && <div style={{ fontSize: 10.5, color: "#8A5A00" }}>{leyendaWeb(p, !res.tq[p.id])}</div>}
                          {res.tq[p.id] && <Badge text="ponderación ajustada" color="primary" />}
                        </td>
                        <td style={{ padding: "8px 10px", textAlign: "right" }}>{fmtMoney(parseFloat(p.precio))}</td>
                        <td style={{ padding: "8px 10px", textAlign: "right" }}>{fmt(supComp(p), 1)} m²</td>
                        <td style={{ padding: "8px 10px", textAlign: "right" }}>USD {fmt(m2v, 0)}</td>
                        <td style={{ padding: "8px 10px", textAlign: "right", color: ft > 0 ? "var(--color-text-success)" : ft < 0 ? "var(--color-text-danger)" : "inherit", fontWeight: 500 }}>{ft >= 0 ? "+" : ""}{(ft * 100).toFixed(1)}%</td>
                        <td style={{ padding: "8px 10px", textAlign: "right", fontWeight: 600, color: C.primary }}>USD {fmt(m2c, 0)}</td>
                        <td style={{ padding: "8px 10px", textAlign: "right", fontWeight: 600, color: C.primary }}>{fmtMoney(vCalcComp)}</td>
                      </tr>
                    );
                  })}
                  {/* Fila promedio */}
                  <tr style={{ background: C.primaryBg, borderTop: `2px solid ${C.primaryBorder}` }}>
                    <td style={{ padding: "10px 10px", fontWeight: 700, color: C.primary }}>PROMEDIO / RESULTADO</td>
                    <td></td>
                    <td></td>
                    <td></td>
                    <td></td>
                    <td style={{ padding: "10px 10px", textAlign: "right", fontWeight: 700, color: C.primary }}>USD {fmt(res.avg, 0)}/m²</td>
                    <td style={{ padding: "10px 10px", textAlign: "right", fontWeight: 700, fontSize: 14, color: C.primary }}>{fmtMoney(res.vCalc)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", flexWrap: "wrap" }}>
            <button onClick={() => { setScreen("menu"); setTas({ step: 1, subj: defProp(), selIds: [], tq: {}, barrio: "", res: null, valorManual: "" }); }} style={btnG}>Descartar</button>
            <button onClick={finalizeTas} style={btn}>Guardar tasación</button>
          </div>
        </div>
          </div>{/* page-content */}
        </div>{/* alq-main */}
      </div>
    );
  }


  // ── BASE DE DATOS ─────────────────────────────────────────
  if (screen === "database") {
    const dbSearch = filterB.startsWith("__search__") ? filterB.replace("__search__","") : "";
    const filtered = props.filter(p => {
      if (dbSearch) {
        const q = dbSearch.toLowerCase();
        const hay = [p.direccion, p.barrio, p.tipologia, p.comentarios, p.dormitorios, p.banos, p.fecha].join(" ").toLowerCase();
        if (!hay.includes(q)) return false;
      } else {
        if (filterB && filterB !== "" && !p.barrio?.toLowerCase().includes(filterB.toLowerCase())) return false;
      }
      if (filterTipo   && p.tipologia !== filterTipo)                                    return false;
      if (filterFuente === "tokko"  && !p._tokkoId)                                      return false;
      if (filterFuente === "manual" &&  p._tokkoId)                                      return false;
      if (filterCiudad && (p._ciudad || p.barrio) !== filterCiudad)                      return false;
      return true;
    });
    const allSel   = filtered.length > 0 && filtered.every(p => selPIds.includes(p.id));
    const selTexts = filtered.filter(p => selPIds.includes(p.id)).map((p, i) => `${i+1}. ${buildPropText(p, agent?.name, agent?.telefono, contacto)}`).join("\n\n");
    return (
      <div className="alq-shell">
        <TasSidebar agent={agent} screen={navScreen} onNav={setScreen} onExit={onExit} mobileOpen={mobileOpen} onClose={() => setMobileOpen(false)} />
        <div className="alq-main">
          <TasTopBarMobile onMenuOpen={() => setMobileOpen(true)} screen={navScreen} onAgenda={() => setAgendaOpen(true)} />
          <div className="page-content">
        <Notif />
        <div style={inner}>
          <PageHeader
            titulo={`Base de datos (${filtered.length}${filtered.length !== props.filter(p=>p.tipo==="base").length ? " de " + props.filter(p=>p.tipo==="base").length : ""})`}
            acciones={<button onClick={() => setScreen("menu")} style={btnG}>← Volver</button>}
          />
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginTop: 14 }}>
              {/* Búsqueda por texto */}
              <div className="prop-search-bar" style={{ minWidth: 220, margin: 0 }}>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke={C.primary} strokeWidth="2" style={{ flexShrink: 0 }}><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>
                <input
                  value={dbSearch}
                  onChange={e => { setFilterB("__search__" + e.target.value); setSelPIds([]); }}
                  placeholder="Buscar propiedad…"
                />
                {dbSearch && <button onClick={() => { setFilterB(""); setSelPIds([]); }} style={{ background: "none", border: "none", cursor: "pointer", color: "var(--text-muted)", fontSize: 14 }}>✕</button>}
              </div>
              <select value={dbSearch ? "" : filterB} onChange={e => { setFilterB(e.target.value); setSelPIds([]); }} style={{ width: 150 }}>
                <option value="">Todos los barrios</option>
                {barrios.map(b => <option key={b} value={b}>{b}</option>)}
              </select>
              <select value={filterTipo} onChange={e => { setFilterTipo(e.target.value); setSelPIds([]); }} style={{ width: 140 }}>
                <option value="">Todas las tipologías</option>
                {tipologias2.map(t => <option key={t} value={t}>{t}</option>)}
              </select>
              <select value={filterFuente} onChange={e => { setFilterFuente(e.target.value); setSelPIds([]); }} style={{ width: 130 }}>
                <option value="">Todas las fuentes</option>
                <option value="tokko">Tokko Broker</option>
                <option value="manual">Ingreso manual</option>
              </select>
              {(filterB||filterTipo||filterFuente||filterCiudad) && (
                <button onClick={() => { setFilterB(""); setFilterTipo(""); setFilterFuente(""); setFilterCiudad(""); setSelPIds([]); }}
                  style={{ fontSize: 11, padding: "4px 9px", color: "var(--color-text-danger)", border: "0.5px solid var(--color-border-danger)", borderRadius: 5, cursor: "pointer", background: "var(--color-background-danger)", whiteSpace: "nowrap" }}>
                  ✕ Limpiar filtros
                </button>
              )}
              {selPIds.length > 0 && <ShareBtn text={selTexts} label={`Compartir (${selPIds.length})`} />}
              {selPIds.length > 0 && isAdmin && <button onClick={delProps} style={{ fontSize: 12, background: "var(--color-background-danger)", color: "var(--color-text-danger)", border: "0.5px solid var(--color-border-danger)", padding: "5px 11px", borderRadius: 6, cursor: "pointer" }}>Eliminar {selPIds.length}</button>}
              {isAdmin && (
                <button onClick={importFromTokko} disabled={tokkoLoading || repairLoading}
                  style={{ fontSize: 12, padding: "5px 12px", background: tokkoLoading ? "var(--color-background-secondary)" : "#1a3a2a", color: tokkoLoading ? "var(--color-text-tertiary)" : "white", border: "none", borderRadius: 6, cursor: (tokkoLoading||repairLoading) ? "default" : "pointer", display: "inline-flex", alignItems: "center", gap: 6, whiteSpace: "nowrap" }}>
                  {tokkoLoading
                    ? <><div style={{ width: 9, height: 9, borderRadius: "50%", border: "2px solid #A8A29E", borderTopColor: "transparent", animation: "spin 0.8s linear infinite", flexShrink: 0 }} />Importando…</>
                    : "⬇ Importar desde Tokko"}
                </button>
              )}
              {isAdmin && (
                <button onClick={repairTokkoData} disabled={repairLoading || tokkoLoading}
                  title="Completa los campos vacíos de propiedades importadas desde Tokko sin tocar lo que editaste manualmente"
                  style={{ fontSize: 12, padding: "5px 12px", background: repairLoading ? "var(--color-background-secondary)" : C.primaryBg, color: repairLoading ? "var(--color-text-tertiary)" : C.primary, border: "0.5px solid " + C.primaryBorder, borderRadius: 6, cursor: (repairLoading||tokkoLoading) ? "default" : "pointer", display: "inline-flex", alignItems: "center", gap: 6, whiteSpace: "nowrap" }}>
                  {repairLoading
                    ? <><div style={{ width: 9, height: 9, borderRadius: "50%", border: "2px solid " + C.primaryBorder, borderTopColor: C.primary, animation: "spin 0.8s linear infinite", flexShrink: 0 }} />Reparando…</>
                    : "🔧 Reparar datos Tokko"}
                </button>
              )}
              {tokkoResult && (
                <span style={{ fontSize: 11, color: "var(--color-text-secondary)", whiteSpace: "nowrap" }}>
                  ✓ {tokkoResult.imported} nuevas · {tokkoResult.skipped} ya cargadas{tokkoResult.errors > 0 ? ` · ${tokkoResult.errors} errores` : ""}
                </span>
              )}
              {repairResult && (
                <span style={{ fontSize: 11, color: "var(--color-text-secondary)", whiteSpace: "nowrap" }}>
                  🔧 {repairResult.repaired} reparadas · {repairResult.skipped} sin cambios{repairResult.errors > 0 ? " · " + repairResult.errors + " errores" : ""}
                </span>
              )}
          </div>
          <div style={{ display: "flex", gap: 8, marginBottom: 14, marginTop: 14, position: "sticky", top: 0, zIndex: 10, background: "#FFFFFF", paddingTop: 6, paddingBottom: 6 }}>
            {["lista", "mapa", "estadisticas"].map(t => <button key={t} onClick={() => setDbTab(t)} style={tabBtn(dbTab === t)}>{t === "lista" ? "Lista" : t === "mapa" ? "Mapa" : "Estadísticas"}</button>)}
          </div>
          {dbTab === "mapa" && <PropMap properties={filtered} highlightIds={selPIds} />}
          {dbTab === "estadisticas" && <StatsPanel properties={filtered} agents={agents} ops={ops} isAdmin={isAdmin} />}
          {editProp && (
            <div className="alq-modal-overlay" onClick={e => { if (e.target === e.currentTarget) setEditProp(null); }}>
              <div className="alq-modal-box wide">
                <div className="alq-modal-header">
                  <p className="alq-modal-title">✏ Editando propiedad</p>
                  <button className="alq-modal-close" onClick={() => setEditProp(null)}>✕</button>
                </div>
                <PropFields data={editProp} onChange={(k, v) => setEditProp(p => ({ ...p, [k]: v }))} />
                <div style={{ marginTop: 12 }}>
                  <p style={{ fontSize: 12, fontWeight: 500, color: "var(--color-text-secondary)", margin: "0 0 8px" }}>Calificaciones</p>
                  <QualRow quals={editProp.qualifications || defQuals()} onChange={(v, val) => setEditProp(p => ({ ...p, qualifications: { ...(p.qualifications || defQuals()), [v]: val } }))} />
                </div>
                <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 16, gap: 8 }}>
                  <button onClick={() => setEditProp(null)} style={{ fontSize: 13, padding: "8px 16px", background: "var(--color-background-secondary)", border: "0.5px solid var(--color-border-tertiary)", borderRadius: 7, cursor: "pointer", color: "var(--color-text-secondary)" }}>Cancelar</button>
                  <button onClick={updateProp} style={btn}>Guardar cambios</button>
                </div>
              </div>
            </div>
          )}
          {dbTab === "lista" && (
            <>
              <div style={{ ...card, padding: "7px 12px", marginBottom: 8, display: "flex", alignItems: "center", gap: 10, fontSize: 12, color: "var(--color-text-secondary)" }}>
                <input type="checkbox" checked={allSel} onChange={() => allSel ? setSelPIds(prev => prev.filter(id => !filtered.map(p => p.id).includes(id))) : setSelPIds(prev => [...new Set([...prev, ...filtered.map(p => p.id)])])} style={{ accentColor: C.primary }} />
                <span>Seleccionar todas ({filtered.length})</span>
              </div>
              <div className="prop-grid">
                {filtered.map(p => {
                  const sel = selPIds.includes(p.id);
                  const isTas = p.tipo === "tasacion";
                  const isExpanded = expandedIds.has(p.id);
                  const toggleExpand = () => setExpandedIds(prev => {
                    const next = new Set(prev);
                    next.has(p.id) ? next.delete(p.id) : next.add(p.id);
                    return next;
                  });
                  return (
                    <div key={p.id} style={{ ...card, border: `1.5px solid ${sel ? C.primaryBorder : isTas ? "rgba(122,12,12,0.25)" : "#EDE4D3"}`, borderLeft: `4px solid ${sel ? C.primary : isTas ? C.primary : "#C9A84C"}`, padding: "14px 16px", background: sel ? C.primaryBg : "white", boxShadow: "0 2px 8px rgba(0,0,0,0.05)", borderRadius: 12, display: "flex", flexDirection: "column" }}>
                      {/* ── Fila superior: checkbox + dirección + precio + acciones ── */}
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 8, marginBottom: 8 }}>
                        <div style={{ display: "flex", alignItems: "flex-start", gap: 10, minWidth: 0, flex: 1 }}>
                          <input type="checkbox" checked={sel} onChange={() => setSelPIds(prev => sel ? prev.filter(id => id !== p.id) : [...prev, p.id])} style={{ marginTop: 4, accentColor: C.primary, flexShrink: 0, width: 15, height: 15 }} />
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 4, flexWrap: "wrap" }}>
                              <span style={{ fontWeight: 600, fontSize: 14, color: "var(--color-text-primary)" }}>{p.direccion || "(Sin dirección)"}</span>
                              <Badge text={p.tipo === "tasacion" ? "Tasación" : "Base"} color={p.tipo === "tasacion" ? "primary" : ""} />
                              {p._tokkoId
                                ? <span style={{ fontSize: 10, padding: "1px 7px", background: "#f0faf4", color: "#2a7d50", border: "0.5px solid #a3d9b8", borderRadius: 4, fontWeight: 500 }}>Tokko</span>
                                : <span style={{ fontSize: 10, padding: "1px 7px", background: "var(--color-background-secondary)", color: "var(--color-text-tertiary)", border: "0.5px solid var(--color-border-tertiary)", borderRadius: 4 }}>Manual</span>}
                            </div>
                            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", fontSize: 12, color: "var(--color-text-secondary)" }}>
                              <span>📍 {p.barrio || "—"}</span>
                              <span>·</span>
                              <span>{p.tipologia}</span>
                              {p.dormitorios && <><span>·</span><span>🛏 {p.dormitorios} dorm.</span></>}
                              {p.banos && <><span>·</span><span>🚿 {p.banos} baños</span></>}
                              <span>·</span><span style={{ color: "var(--color-text-tertiary)" }}>{p.fecha}</span>
                            </div>
                          </div>
                        </div>
                        {/* Precio destacado */}
                        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4, flexShrink: 0 }}>
                          <span style={{ fontWeight: 700, fontSize: 16, color: C.primary }}>{fmtMoney(parseFloat(p.precio))}</span>
                          {valM2(p) > 0 && <span style={{ fontSize: 11, color: "var(--color-text-secondary)" }}>USD {fmt(valM2(p), 0)}/m²</span>}
                          {supComp(p) > 0 && <span style={{ fontSize: 11, color: "var(--color-text-tertiary)" }}>{fmt(supComp(p), 1)} m² comp.</span>}
                        </div>
                      </div>

                      {/* ── Sección expandible ── */}
                      {isExpanded && (<>
                        {/* Grilla de superficies y valores */}
                        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(110px, 1fr))", gap: 7, marginBottom: 10 }}>
                          {[
                            { label: "Cubierta", val: p.supCubierta ? `${p.supCubierta} m²` : null, warn: !p.supCubierta },
                            { label: "Semicubierta", val: parseFloat(p.supSemicubierta) > 0 ? `${p.supSemicubierta} m²` : null },
                            { label: "Descubierta", val: parseFloat(p.supDescubierta) > 0 ? `${p.supDescubierta} m²` : null },
                            { label: "Balcón", val: parseFloat(p.supBalcon) > 0 ? `${p.supBalcon} m²` : null },
                            { label: "Sup. comp.", val: supComp(p) > 0 ? `${fmt(supComp(p), 1)} m²` : null, warn: supComp(p) === 0, highlight: true },
                            { label: "Sup. total", val: p.supTotal ? `${p.supTotal} m²` : null, warn: !p.supTotal },
                          ].filter(it => it.val || it.warn).map(({ label, val, warn, highlight }) => (
                            <div key={label} style={{ background: warn ? "#fff8f0" : highlight ? C.primaryBg : "var(--color-background-secondary)", borderRadius: 7, padding: "7px 9px", border: `0.5px solid ${warn ? "#f5c080" : highlight ? C.primaryBorder : "var(--color-border-tertiary)"}` }}>
                              <div style={{ fontSize: 10, color: warn ? "#c07000" : "var(--color-text-tertiary)", marginBottom: 2, fontWeight: 500 }}>{label}</div>
                              {val
                                ? <div style={{ fontSize: 13, fontWeight: 600, color: highlight ? C.primary : "var(--color-text-primary)" }}>{val}</div>
                                : <div style={{ fontSize: 11, color: "#c07000" }}>⚠ Sin dato</div>}
                            </div>
                          ))}
                          {valM2(p) > 0 && (
                            <div style={{ background: C.primaryBg, borderRadius: 7, padding: "7px 9px", border: `0.5px solid ${C.primaryBorder}` }}>
                              <div style={{ fontSize: 10, color: C.accent, marginBottom: 2, fontWeight: 500 }}>Val m²</div>
                              <div style={{ fontSize: 13, fontWeight: 600, color: C.primary }}>USD {fmt(valM2(p), 0)}</div>
                            </div>
                          )}
                          {valM2(p) > 0 && (
                            <div style={{ background: "var(--color-background-secondary)", borderRadius: 7, padding: "7px 9px", border: "0.5px solid var(--color-border-tertiary)" }}>
                              <div style={{ fontSize: 10, color: "var(--color-text-tertiary)", marginBottom: 2, fontWeight: 500 }}>Factor pond.</div>
                              <div style={{ fontSize: 13, fontWeight: 600, color: factorTotal(p.qualifications || {}, qualFactors) > 0 ? "var(--color-text-success)" : factorTotal(p.qualifications || {}, qualFactors) < 0 ? "var(--color-text-danger)" : "var(--color-text-primary)" }}>
                                {factorTotal(p.qualifications || {}, qualFactors) >= 0 ? "+" : ""}{(factorTotal(p.qualifications || {}, qualFactors) * 100).toFixed(1)}%
                              </div>
                            </div>
                          )}
                          {p.ambientes && (
                            <div style={{ background: "var(--color-background-secondary)", borderRadius: 7, padding: "7px 9px", border: "0.5px solid var(--color-border-tertiary)" }}>
                              <div style={{ fontSize: 10, color: "var(--color-text-tertiary)", marginBottom: 2, fontWeight: 500 }}>Ambientes</div>
                              <div style={{ fontSize: 13, fontWeight: 600 }}>{p.ambientes}</div>
                            </div>
                          )}
                          {p.orientacion && (
                            <div style={{ background: "var(--color-background-secondary)", borderRadius: 7, padding: "7px 9px", border: "0.5px solid var(--color-border-tertiary)" }}>
                              <div style={{ fontSize: 10, color: "var(--color-text-tertiary)", marginBottom: 2, fontWeight: 500 }}>Orientación</div>
                              <div style={{ fontSize: 13, fontWeight: 600 }}>{p.orientacion}</div>
                            </div>
                          )}
                        </div>

                        {/* Comparables usados (solo para tasaciones) */}
                        {p.tipo === "tasacion" && (() => {
                          const op = ops.find(o => o.tipo === "Tasación" && o.propId === p.id);
                          if (!op || !op.comparables?.length) return null;
                          return (
                            <div style={{ marginBottom: 10, borderTop: `0.5px solid ${C.primaryBorder}`, paddingTop: 9 }}>
                              <div style={{ fontSize: 11, fontWeight: 600, color: C.primary, marginBottom: 7, display: "flex", alignItems: "center", gap: 5 }}>
                                🔍 Comparables utilizados ({op.comparables.length}) <span style={{ fontSize: 10, background: C.primaryBg, color: C.accent, padding: "1px 6px", borderRadius: 3, border: `0.5px solid ${C.primaryBorder}` }}>Solo agentes</span>
                              </div>
                              <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                                {op.comparables.map((c, ci) => {
                                  const propComp = props.find(pr => pr.id === c.id);
                                  return (
                                    <div key={ci} style={{ background: "var(--color-background-secondary)", borderRadius: 7, padding: "7px 11px", fontSize: 11, display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8, flexWrap: "wrap", border: "0.5px solid var(--color-border-tertiary)" }}>
                                      <div>
                                        <span style={{ fontWeight: 500, color: "var(--color-text-primary)" }}>{c.direccion || c.titulo || c.barrio || "—"}</span>
                                        <span style={{ color: "var(--color-text-tertiary)", marginLeft: 6 }}>{c.barrio} · {c.tipologia}</span>
                                        {c.ponderacionModificada && <span style={{ marginLeft: 6, fontSize: 10, padding: "1px 5px", background: C.primaryBg, color: C.primary, borderRadius: 3, border: `0.5px solid ${C.primaryBorder}` }}>ponderación ajustada</span>}
                                      </div>
                                      <div style={{ display: "flex", gap: 12, flexShrink: 0 }}>
                                        <div style={{ textAlign: "right" }}>
                                          <div style={{ color: "var(--color-text-tertiary)" }}>Precio</div>
                                          <div style={{ fontWeight: 500 }}>{fmtMoney(parseFloat(c.precio))}</div>
                                        </div>
                                        <div style={{ textAlign: "right" }}>
                                          <div style={{ color: "var(--color-text-tertiary)" }}>Val m² ajust.</div>
                                          <div style={{ fontWeight: 600, color: C.primary }}>USD {fmt(c.m2Ajustado, 0)}</div>
                                        </div>
                                        {c.ponderacionModificada && propComp && (() => {
                                          const tqEntry = op.tq || {};
                                          const aq = tqEntry[c.id] || propComp.qualifications || defQuals();
                                          return (
                                            <div style={{ textAlign: "right" }}>
                                              <div style={{ color: "var(--color-text-tertiary)" }}>Factor</div>
                                              <div style={{ fontWeight: 500, color: factorTotal(aq, qualFactors) >= 0 ? "var(--color-text-success)" : "var(--color-text-danger)" }}>
                                                {factorTotal(aq, qualFactors) >= 0 ? "+" : ""}{(factorTotal(aq, qualFactors) * 100).toFixed(1)}%
                                              </div>
                                            </div>
                                          );
                                        })()}
                                      </div>
                                    </div>
                                  );
                                })}
                                {op.tq && Object.keys(op.tq).length > 0 && (
                                  <div style={{ background: C.primaryBg, borderRadius: 7, padding: "8px 11px", border: `0.5px solid ${C.primaryBorder}`, marginTop: 2 }}>
                                    <div style={{ fontSize: 10, fontWeight: 600, color: C.primary, marginBottom: 6, textTransform: "uppercase", letterSpacing: "0.5px" }}>Ponderables modificados</div>
                                    {Object.entries(op.tq).map(([propId, quals]) => {
                                      const compProp = op.comparables.find(c => String(c.id) === String(propId));
                                      if (!compProp) return null;
                                      return (
                                        <div key={propId} style={{ marginBottom: 5 }}>
                                          <div style={{ fontSize: 11, fontWeight: 500, color: C.accent, marginBottom: 3 }}>{compProp.direccion || compProp.titulo || compProp.barrio}</div>
                                          <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                                            {Object.entries(quals).filter(([, v]) => v !== "Equivalente").map(([varName, val]) => {
                                              const opt = QUAL_OPTIONS.find(o => o.label === val);
                                              return (
                                                <span key={varName} style={{ fontSize: 10, padding: "2px 7px", borderRadius: 4, background: (opt?.factor || 0) < 0 ? "var(--color-background-danger)" : "var(--color-background-success)", color: (opt?.factor || 0) < 0 ? "var(--color-text-danger)" : "var(--color-text-success)", border: `0.5px solid ${(opt?.factor || 0) < 0 ? "var(--color-border-danger)" : "var(--color-border-success)"}` }}>
                                                  {varName}: {val}
                                                </span>
                                              );
                                            })}
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        })()}

                        {/* Aviso datos faltantes Tokko */}
                        {p._missingFields?.length > 0 && (
                          <div style={{ marginBottom: 8, padding: "5px 10px", background: "#fff8f0", borderRadius: 6, fontSize: 11, color: "#885500", border: "0.5px solid #f5c080", display: "flex", alignItems: "center", gap: 6 }}>
                            ⚠ Tokko no tiene datos de {p._missingFields.join(" ni ")} para esta propiedad. Podés completarlos manualmente con "Editar".
                          </div>
                        )}
                        {p.comentarios && (
                          <div style={{ marginBottom: 8, padding: "7px 10px", background: "var(--color-background-secondary)", borderRadius: 6, fontSize: 12, color: "var(--color-text-secondary)", borderLeft: `3px solid ${C.primaryBorder}`, lineHeight: 1.5 }}>
                            💬 {p.comentarios}
                          </div>
                        )}
                        {safeUrl(p.photoUrl) && (
                          <div style={{ marginBottom: 8, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                            {/\.(jpg|jpeg|png|webp|gif)(\?.*)?$/i.test(p.photoUrl) ? (
                              <a href={safeUrl(p.photoUrl)} target="_blank" rel="noopener noreferrer" style={{ display: "inline-block", borderRadius: 7, overflow: "hidden", border: `0.5px solid ${C.primaryBorder}`, flexShrink: 0 }}>
                                <img src={safeUrl(p.photoUrl)} alt="foto" style={{ width: 100, height: 68, objectFit: "cover", display: "block" }} onError={e => { e.target.style.display = "none"; }} />
                              </a>
                            ) : null}
                            <a href={safeUrl(p.photoUrl)} target="_blank" rel="noopener noreferrer"
                              style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 11, padding: "4px 10px", background: "#e8f0fa", color: "#1a4a8a", border: "0.5px solid #b0c4e8", borderRadius: 6, textDecoration: "none", whiteSpace: "nowrap" }}>
                              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
                              Ver publicación / foto
                            </a>
                          </div>
                        )}
                      </>)}

                      {/* ── Barra de acciones ── */}
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", paddingTop: 8, borderTop: "0.5px solid var(--color-border-tertiary)", marginTop: "auto" }}>
                        {safeUrl(p._tokkoUrl) && (
                          <a href={safeUrl(p._tokkoUrl)} target="_blank" rel="noopener noreferrer"
                            style={{ fontSize: 11, padding: "5px 10px", background: "#f0faf4", color: "#2a7d50", border: "0.5px solid #a3d9b8", borderRadius: 6, textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 4, whiteSpace: "nowrap" }}>
                            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
                            Ver en Tokko
                          </a>
                        )}
                        <ShareSelector key={"share-" + p.id} prop={p} agent={agent} contacto={contacto} isAdmin={isAdmin} agents={agents} ops={ops} properties={props} />
                        {p.tipo === "tasacion" && (() => {
                          const op = ops.find(o => o.tipo === "Tasación" && o.propId === p.id);
                          if (!op) return null;
                          const tasData = tasDataDesdeOp(op, p, HELPERS_INFORME);
                          const textoWA = [`📊 TASACIÓN — ${p.tipologia} en ${p.barrio}`, `📍 ${p.direccion}`, `💰 Valor: ${fmtMoney(op.valorCalc)}`, `📈 +${op.pct1||10}%: ${fmtMoney(op.v110)} · +${op.pct2||20}%: ${fmtMoney(op.v120)}`, op.valorManual ? `💡 Sugerido: ${fmtMoney(op.valorManual)}` : "", "", "─────────────────────────", ...(contacto?.inmobiliaria?[`🏢 ${contacto.inmobiliaria}`]:[]), ...(agent?.name?[`👤 ${agent.name}`]:[]), ...(agent?.telefono?[`📱 ${agent.telefono}`]:[]), ...(contacto?.email?[`✉️ ${contacto.email}`]:[])].filter(Boolean).join("\n");
                          return (<>
                            <button onClick={() => generateTasacionPDF(tasData, agent, contacto, qualFactors)} style={{ fontSize: 11, padding: "5px 10px", background: C.primaryBg, color: C.primary, border: `0.5px solid ${C.primaryBorder}`, borderRadius: 6, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 4 }}>
                              📄 PDF
                            </button>
                            <button onClick={() => retasar(op)} title="Volver a tasar con los mismos comparables y calificaciones" style={{ fontSize: 11, padding: "5px 10px", background: "var(--color-background-primary)", color: C.primary, border: `0.5px solid ${C.primaryBorder}`, borderRadius: 6, cursor: "pointer" }}>🔄 Retasar</button>
                            <InformeDesplegable tasData={tasData} agent={agent} contacto={contacto} qualFactors={qualFactors} h={HELPERS_INFORME} generarAnalisis={generarAnalisis} onAnalisis={guardarAnalisisOp(op)} />
                            {(plantillas?.tasacion || plantillasUrls?.tasacion) && (
                              <button onClick={async () => {
                                const s = tasData.subj; const r = tasData.res;
                                const fecha = new Date().toLocaleDateString("es-AR", { day:"2-digit", month:"long", year:"numeric" });
                                const datos = {
                                  FECHA_TASACION: fecha,
                                  AGENTE_NOMBRE: agent?.name||"—", AGENTE_TEL: agent?.telefono||contacto?.telefono||"—",
                                  INMOBILIARIA_WEB: contacto?.web||"—", INMOBILIARIA_DIR: contacto?.direccion||"—",
                                  INMOBILIARIA_EMAIL: contacto?.email||"—",
                                  DIRECCION: s.direccion||"—", BARRIO: s.barrio||"—",
                                  LOCALIDAD: s.localidad||"—", PARTIDO: s.partido||"—",
                                  TIPOLOGIA: s.tipologia||"—",
                                  SUP_CUBIERTA: s.supCubierta||"0", SUP_SEMICUBIERTA: s.supSemicubierta||"0",
                                  SUP_DESCUBIERTA: s.supDescubierta||"0", BALCON: s.supBalcon||"0",
                                  SUP_TOTAL: s.supTotal||"0",
                                  DORMITORIOS: s.dormitorios||"—", BANOS: s.banos||"—",
                                  COCHERAS: s.estacionamiento||"—", ANTIGUEDAD: s.antiguedad ? s.antiguedad+" años" : "—",
                                  VALOR_CALCULADO: fmtMoney(r.vCalc), VALOR_PUBLICACION: fmtMoney(r.v110), VALOR_NEGOCIACION: fmtMoney(r.v120),
                                  VALOR_ZONA_VENTA: fmtMoney(r.vCalc), VALOR_ZONA_PRUEBA: fmtMoney(r.v110), VALOR_ZONA_NOVENTA: fmtMoney(r.v120),
                                  N_COMPARABLES: String(r.sel?.length||0), ANIO: new Date().getFullYear().toString(),
                                  ...(r.sel||[]).reduce((acc, cp, i) => {
                                    const n = i+1;
                                    acc[`COMP${n}_DIR`]    = cp.direccion||cp.titulo||"—";
                                    acc[`COMP${n}_BARRIO`] = cp.barrio||"—";
                                    acc[`COMP${n}_PRECIO`] = fmtMoney(parseFloat(cp.precio));
                                    acc[`COMP${n}_SUP`]    = fmt(supComp(cp),1)+" m²";
                                    acc[`COMP${n}_VALM2`]  = "USD "+fmt(valM2(cp),0)+"/m²";
                                    acc[`COMP${n}_FACTOR`] = ((factorTotal(r.tq?.[cp.id]||cp.qualifications||{}, qualFactors))*100).toFixed(1)+"%";
                                    acc[`COMP${n}_M2ADJ`]  = "USD "+fmt(valM2(cp)*(1+factorTotal(r.tq?.[cp.id]||cp.qualifications||{}, qualFactors)),0)+"/m²";
                                    return acc;
                                  }, {}),
                                };
                                let plantillaFile = plantillas?.tasacion || null;
                                if (!plantillaFile && plantillasUrls?.tasacion) {
                                  try { plantillaFile = await DB.downloadPlantillaAsFile(plantillasUrls.tasacion, "tasacion.docx"); } catch(e) { notify("No se pudo descargar la plantilla","error"); return; }
                                }
                                if (!plantillaFile) { notify("Cargá una plantilla Word en Configuración","error"); return; }
                                try {
                                  if (!guardBackendTasa(`Tasacion_${s.direccion||s.barrio||"propiedad"}.docx`)) return;
                                  notify("Generando Word…");
                                  const fd = new FormData();
                                  fd.append("plantilla", plantillaFile, "tasacion.docx");
                                  fd.append("datos", JSON.stringify(datos));
                                  fd.append("nombre", `Tasacion_${s.direccion||s.barrio||"propiedad"}.docx`.replace(/[^a-zA-Z0-9_\-.]/g,"_"));
                                  const res2 = await fetch(`${BACKEND_URL_ACTIVE}/api/generar-docx`, { method:"POST", body:fd });
                                  if (!res2.ok) { const e = await res2.json().catch(()=>({error:"Error"})); RenderBackend.setOffline(); addLog("error","backend","Error al generar Word tasación (listado)",e.error||`HTTP ${res2.status}`); notify(e.error||"Error al generar Word","error"); return; }
                                  RenderBackend.setOnline();
                                  addLog("info","backend","Word de tasación generado OK (listado)",`Tasacion_${s.direccion||s.barrio||"propiedad"}.docx`);
                                  const blob = await res2.blob();
                                  const a = document.createElement("a"); a.href = URL.createObjectURL(blob);
                                  a.download = `Tasacion_${s.direccion||s.barrio||"propiedad"}.docx`.replace(/[^a-zA-Z0-9_\-.]/g,"_");
                                  a.click(); URL.revokeObjectURL(a.href);
                                  notify("Word generado ✓");
                                } catch(e) { RenderBackend.setOffline(); addLog("error","backend","Excepción al generar Word tasación (listado)",e.message); notify("Error: "+e.message,"error"); }
                              }} style={{ fontSize: 11, padding: "5px 10px", background: "var(--color-background-secondary)", color: "var(--color-text-primary)", border: "0.5px solid var(--color-border-tertiary)", borderRadius: 6, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 4 }}>
                                📝 Word
                              </button>
                            )}
                            <button onClick={() => { const encoded = encodeURIComponent(textoWA); window.open(`https://wa.me/?text=${encoded}`, "_blank"); }} style={{ fontSize: 11, padding: "5px 10px", background: "#e8f8ee", color: "#1a7a4a", border: "0.5px solid #a3d9b8", borderRadius: 6, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 4 }} title="Enviar por WhatsApp">
                              💬 WA
                            </button>
                            <button onClick={() => { window.location.href = `mailto:?subject=${encodeURIComponent("Tasación " + p.tipologia + " " + p.barrio)}&body=${encodeURIComponent(textoWA)}`; }} style={{ fontSize: 11, padding: "5px 10px", background: "#e8f0fa", color: "#1a4a8a", border: "0.5px solid #a3c0e8", borderRadius: 6, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 4 }} title="Enviar por Mail">
                              ✉ Mail
                            </button>
                          </>);
                        })()}
                        {p.tipo === "base" && (() => {
                          const textoBase = buildPropText(p, agent?.name, agent?.telefono, contacto);
                          return (<>
                            <button onClick={() => {
                              const tasData = { subj: { ...p, direccion: p.direccion, barrio: p.barrio, tipologia: p.tipologia, supTotal: p.supTotal }, res: { vCalc: parseFloat(p.precio)||0, v110: (parseFloat(p.precio)||0)*1.1, v120: (parseFloat(p.precio)||0)*1.2, pct1: 10, pct2: 20, sel: [], tq: {} }, valorManual: null };
                              generateTasacionPDF(tasData, agent, contacto, qualFactors);
                            }} style={{ fontSize: 11, padding: "5px 10px", background: C.primaryBg, color: C.primary, border: `0.5px solid ${C.primaryBorder}`, borderRadius: 6, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 4 }}>
                              📄 PDF
                            </button>
                            <button onClick={() => { const encoded = encodeURIComponent(textoBase); window.open(`https://wa.me/?text=${encoded}`, "_blank"); }} style={{ fontSize: 11, padding: "5px 10px", background: "#e8f8ee", color: "#1a7a4a", border: "0.5px solid #a3d9b8", borderRadius: 6, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 4 }} title="Compartir por WhatsApp">
                              💬 WA
                            </button>
                            <button onClick={() => { window.location.href = `mailto:?subject=${encodeURIComponent(p.tipologia + " en " + p.barrio)}&body=${encodeURIComponent(textoBase)}`; }} style={{ fontSize: 11, padding: "5px 10px", background: "#e8f0fa", color: "#1a4a8a", border: "0.5px solid #a3c0e8", borderRadius: 6, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 4 }} title="Enviar por Mail">
                              ✉ Mail
                            </button>
                          </>);
                        })()}
                        <div style={{ marginLeft: "auto", display: "flex", gap: 6, alignItems: "center" }}>
                          <button onClick={toggleExpand} style={{ fontSize: 11, padding: "4px 10px", background: "var(--color-background-secondary)", border: "0.5px solid var(--color-border-tertiary)", borderRadius: 6, cursor: "pointer", color: "var(--color-text-secondary)" }}>
                            {isExpanded ? "Ver menos ▴" : "Ver más ▾"}
                          </button>
                          <button onClick={() => setEditProp({ ...p })} style={{ fontSize: 12, padding: "5px 10px" }}>✏ Editar</button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
          </div>{/* page-content */}
        </div>{/* alq-main */}
      </div>
    );
  }

  // ── CONTACTOS TOKKO ─────────────────────────────────────────
  if (screen === "contacts") {
    const filteredContacts = tokkoContacts.filter(c => {
      if (contactsFilter.tipo && c.tipo !== contactsFilter.tipo) return false;
      if (contactsFilter.buscar) {
        const q = contactsFilter.buscar.toLowerCase();
        if (!c.nombre.toLowerCase().includes(q) && !c.email.toLowerCase().includes(q) && !c.telefono.includes(q)) return false;
      }
      return true;
    });
    const propietarios = tokkoContacts.filter(c => c.tipo === "propietario").length;
    const interesados  = tokkoContacts.filter(c => c.tipo === "interesado").length;
    return (
      <div className="alq-shell">
        <TasSidebar agent={agent} screen={navScreen} onNav={setScreen} onExit={onExit} mobileOpen={mobileOpen} onClose={() => setMobileOpen(false)} />
        <div className="alq-main">
          <TasTopBarMobile onMenuOpen={() => setMobileOpen(true)} screen={navScreen} onAgenda={() => setAgendaOpen(true)} />
          <div className="page-content">
        <Notif />
        <div style={inner}>
          <PageHeader
            titulo="Contactos Tokko"
            acciones={
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <button onClick={() => setScreen("menu")} style={btnG}>← Volver</button>
                <button onClick={importTokkoContacts} disabled={contactsLoading}
                  style={{ fontSize: 12, padding: "5px 12px", background: contactsLoading ? "var(--color-background-secondary)" : C.primary, color: contactsLoading ? "var(--color-text-tertiary)" : "white", border: "none", borderRadius: 6, cursor: contactsLoading ? "default" : "pointer", display: "inline-flex", alignItems: "center", gap: 5 }}>
                  {contactsLoading
                    ? <><div style={{ width: 9, height: 9, borderRadius: "50%", border: "2px solid #A8A29E", borderTopColor: "transparent", animation: "spin 0.8s linear infinite" }} /> Importando…</>
                    : "↻ Actualizar contactos"}
                </button>
              </div>
            }
          />
          <div style={{ marginTop: 14 }} />

          {/* KPIs */}
          {tokkoContacts.length > 0 && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(120px,1fr))", gap: 10, marginBottom: 14 }}>
              {[
                { l: "Total", v: tokkoContacts.length, c: C.kpiRed },
                { l: "Propietarios", v: propietarios, c: C.kpiBlue },
                { l: "Interesados", v: interesados, c: C.kpiGreen },
                { l: "Con propiedades", v: tokkoContacts.filter(c => c.propIds.length > 0).length, c: C.kpiBlue },
              ].map(({ l, v, c }) => (
                <div key={l} style={{ background: c.bg, borderRadius: 8, padding: "10px 12px", borderLeft: `3px solid ${c.border}` }}>
                  <div style={{ fontSize: 11, color: "var(--color-text-secondary)", marginBottom: 2 }}>{l}</div>
                  <div style={{ fontSize: 20, fontWeight: 500, color: c.text }}>{v}</div>
                </div>
              ))}
            </div>
          )}

          {/* Filtros */}
          <div style={{ ...card, marginBottom: 12, display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
            <input value={contactsFilter.buscar} onChange={e => setContactsFilter(p => ({ ...p, buscar: e.target.value }))}
              placeholder="Buscar por nombre, email o teléfono…" style={{ flex: 1, minWidth: 180, boxSizing: "border-box" }} />
            <select value={contactsFilter.tipo} onChange={e => setContactsFilter(p => ({ ...p, tipo: e.target.value }))} style={{ width: 150 }}>
              <option value="">Todos los tipos</option>
              <option value="propietario">Propietarios</option>
              <option value="interesado">Interesados</option>
            </select>
            {(contactsFilter.buscar || contactsFilter.tipo) && (
              <button onClick={() => setContactsFilter({ tipo: "", buscar: "" })}
                style={{ fontSize: 11, padding: "4px 9px", color: "var(--color-text-danger)", border: "0.5px solid var(--color-border-danger)", borderRadius: 5, cursor: "pointer", background: "var(--color-background-danger)" }}>
                ✕ Limpiar
              </button>
            )}
            <span style={{ fontSize: 12, color: "var(--color-text-secondary)" }}>{filteredContacts.length} contacto{filteredContacts.length !== 1 ? "s" : ""}</span>
          </div>

          {/* Sin contactos */}
          {tokkoContacts.length === 0 && !contactsLoading && (
            <div style={{ ...card, textAlign: "center", padding: "2rem" }}>
              <p style={{ fontSize: 13, color: "var(--color-text-secondary)", marginBottom: 10 }}>No hay contactos cargados todavía.</p>
              <button onClick={importTokkoContacts} style={btn}>Importar contactos desde Tokko</button>
            </div>
          )}

          {/* Lista */}
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {filteredContacts.map(c => {
              const isSelected = selectedContact?.id === c.id;
              return (
                <div key={c.id} style={{ ...card, border: `0.5px solid ${isSelected ? C.primaryBorder : "var(--color-border-tertiary)"}`, background: isSelected ? C.primaryBg : "var(--color-background-primary)" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 8 }}>
                    <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
                      {/* Avatar */}
                      <div style={{ width: 38, height: 38, background: c.tipo === "propietario" ? C.kpiBlue.bg : C.kpiGreen.bg, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 13, fontWeight: 500, color: c.tipo === "propietario" ? C.kpiBlue.text : C.kpiGreen.text, flexShrink: 0, border: `1.5px solid ${c.tipo === "propietario" ? C.kpiBlue.border : C.kpiGreen.border}` }}>
                        {c.nombre.split(" ").map(w => w[0]).join("").slice(0, 2).toUpperCase()}
                      </div>
                      <div>
                        <div style={{ display: "flex", alignItems: "center", gap: 7, marginBottom: 2, flexWrap: "wrap" }}>
                          <span style={{ fontWeight: 500, fontSize: 13 }}>{c.nombre}</span>
                          <span style={{ fontSize: 10, padding: "1px 7px", background: c.tipo === "propietario" ? C.kpiBlue.bg : C.kpiGreen.bg, color: c.tipo === "propietario" ? C.kpiBlue.text : C.kpiGreen.text, border: `0.5px solid ${c.tipo === "propietario" ? C.kpiBlue.border : C.kpiGreen.border}`, borderRadius: 4, fontWeight: 500 }}>
                            {c.tipo === "propietario" ? "Propietario" : "Interesado"}
                          </span>
                          {c.propIds.length > 0 && <span style={{ fontSize: 10, padding: "1px 7px", background: C.primaryBg, color: C.primary, border: `0.5px solid ${C.primaryBorder}`, borderRadius: 4 }}>{c.propIds.length} prop.</span>}
                        </div>
                        <div style={{ fontSize: 12, color: "var(--color-text-secondary)", display: "flex", gap: 12, flexWrap: "wrap" }}>
                          {c.email && <span>✉ {c.email}</span>}
                          {c.telefono && <span>📱 {c.telefono}</span>}
                        </div>
                      </div>
                    </div>
                    <button onClick={() => setSelectedContact(isSelected ? null : c)}
                      style={{ fontSize: 11, padding: "4px 10px", background: isSelected ? C.primaryBg : "var(--color-background-secondary)", color: isSelected ? C.primary : "var(--color-text-secondary)", border: `0.5px solid ${isSelected ? C.primaryBorder : "var(--color-border-tertiary)"}`, borderRadius: 6, cursor: "pointer" }}>
                      {isSelected ? "Cerrar" : "Ver detalle"}
                    </button>
                  </div>

                  {/* Detalle expandido */}
                  {isSelected && (
                    <div style={{ marginTop: 12, paddingTop: 12, borderTop: `0.5px solid ${C.primaryBorder}` }}>
                      {/* Propiedades del contacto */}
                      {c.propiedades.length > 0 && (
                        <div style={{ marginBottom: 10 }}>
                          <p style={{ fontSize: 12, fontWeight: 500, color: C.primary, margin: "0 0 7px" }}>🏠 Propiedades asociadas ({c.propiedades.length})</p>
                          <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                            {c.propiedades.map(p => {
                              const stats = propStats[p.id];
                              return (
                                <div key={p.id} style={{ background: "var(--color-background-secondary)", borderRadius: 7, padding: "8px 10px", fontSize: 12 }}>
                                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
                                    <div>
                                      <span style={{ fontWeight: 500 }}>{p.direccion || "(Sin dirección)"}</span>
                                      <span style={{ fontSize: 11, color: "var(--color-text-secondary)", marginLeft: 6 }}>{p.barrio} · {p.tipologia}</span>
                                    </div>
                                    <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                                      <span style={{ fontWeight: 500, color: C.primary }}>{fmtMoney(parseFloat(p.precio))}</span>
                                      {!stats && p._tokkoId && (
                                        <button onClick={() => loadPropStats(p.id, p._tokkoId)}
                                          style={{ fontSize: 10, padding: "2px 7px", background: C.primaryBg, color: C.primary, border: `0.5px solid ${C.primaryBorder}`, borderRadius: 4, cursor: "pointer" }}>
                                          Ver estadísticas
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                  {/* Stats de publicación */}
                                  {stats && (
                                    <div style={{ display: "flex", gap: 12, marginTop: 6, fontSize: 11, color: "var(--color-text-secondary)" }}>
                                      <span>👁 {stats.visitas} visitas</span>
                                      <span>✉ {stats.consultas} consultas</span>
                                      {stats.favoritos > 0 && <span>❤ {stats.favoritos} favoritos</span>}
                                      {stats.publicado && <span>📅 Publicado: {stats.publicado.slice(0,10)}</span>}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                      {/* Notas */}
                      {c.comentarios && (
                        <div style={{ padding: "7px 10px", background: "var(--color-background-secondary)", borderRadius: 6, fontSize: 12, color: "var(--color-text-secondary)", borderLeft: `3px solid ${C.primaryBorder}` }}>
                          💬 {c.comentarios}
                        </div>
                      )}
                      {/* Compartir */}
                      <div style={{ marginTop: 8 }}>
                        <ShareBtn text={
                          [`👤 ${c.nombre}`, c.tipo === "propietario" ? "Propietario" : "Interesado", c.email ? "✉ " + c.email : "", c.telefono ? "📱 " + c.telefono : "", ...(c.propiedades.length > 0 ? ["", "🏠 Propiedades:", ...c.propiedades.map(p => "• " + p.direccion + ", " + p.barrio + " — " + fmtMoney(parseFloat(p.precio)))] : [])].filter(Boolean).join("\n")
                        } label="Compartir ficha" small />
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
          </div>{/* page-content */}
        </div>{/* alq-main */}
      </div>
    );
  }

  // ── PROPIETARIOS ─────────────────────────────────────────────
  if (screen === "propietarios") {
    const filteredPropietarios = propietarios.filter(p => {
      if (propFilterBuscar) {
        const q = propFilterBuscar.toLowerCase();
        if (!(p.nombre||"").toLowerCase().includes(q) &&
            !(p.telefono||"").toLowerCase().includes(q) &&
            !(p.propiedad_dir||"").toLowerCase().includes(q)) return false;
      }
      if (propFilterOrigen && p.origen !== propFilterOrigen) return false;
      return true;
    });

    const recsPendientes = recordatorios.filter(r => r.estado === "pendiente");

    // Programar recordatorio
    const openRecModal = () => {
      const selPrps = propietarios.filter(p => selPropIds.includes(p.id));
      if (!selPrps.length) { notify("Seleccioná al menos un propietario", "error"); return; }
      setRecModal({
        propietarios: selPrps,
        asunto: "",
        mensaje: "",
        canal: "whatsapp",
        fechaEnvio: "",
        incluirPdf: false,
        step: 1,
      });
    };

    const saveRecordatorios = async () => {
      if (!recModal.asunto.trim()) { notify("El asunto es obligatorio", "error"); return; }
      if (!recModal.fechaEnvio)    { notify("Indicá la fecha de envío", "error"); return; }
      try {
        for (const prop of recModal.propietarios) {
          const rec = {
            agente_id:            String(agent.id),
            agente_nombre:        agent.name,
            propietario_id:       prop.id ? String(prop.id) : null,
            propietario_nombre:   prop.nombre,
            propietario_telefono: prop.telefono || null,
            asunto:               recModal.asunto,
            mensaje_personalizado:recModal.mensaje || null,
            fecha_envio:          new Date(recModal.fechaEnvio).toISOString(),
            estado:               "pendiente",
            canal:                recModal.canal,
            incluir_pdf_tasacion: recModal.incluirPdf,
            tasacion_op_id:       prop.tasacion_op_id || null,
            created_at:           new Date().toISOString(),
          };
          const rows = await DB.insertRecordatorio(rec, tenantId);
          const saved = rows[0] || rec;
          setRecordatorios(prev => [saved, ...prev]);
        }
        notify(`✅ ${recModal.propietarios.length} recordatorio${recModal.propietarios.length > 1 ? "s" : ""} programado${recModal.propietarios.length > 1 ? "s" : ""}`);
        addLog("ok", "datos", `Recordatorios programados para ${recModal.propietarios.length} propietario${recModal.propietarios.length > 1 ? "s" : ""}`, recModal.asunto);
      } catch(e) { notify("Error: " + e.message, "error"); return; }
      setRecModal(null);
      setSelPropIds([]);
    };

    const cancelarRec = async (recId) => {
      if (!window.confirm("¿Cancelar este recordatorio?")) return;
      try {
        await DB.cancelRecordatorio(recId);
        setRecordatorios(prev => prev.map(r => r.id === recId ? { ...r, estado: "cancelado" } : r));
        notify("Recordatorio cancelado");
      } catch(e) { notify("Error: " + e.message, "error"); }
    };

    const estadoRec = (rec) => {
      if (rec.estado === "enviado")   return { label: "Enviado",   bg: "#e6f5ee", color: "#1a7a4a", border: "#a3d9b8" };
      if (rec.estado === "cancelado") return { label: "Cancelado", bg: "var(--color-background-danger)", color: "var(--color-text-danger)", border: "var(--color-border-danger)" };
      const now = new Date();
      const fe  = new Date(rec.fecha_envio);
      if (fe < now) return { label: "Pendiente (vencido)", bg: "#fff3d6", color: "#8a5a00", border: "#d4a84c" };
      return { label: "Pendiente", bg: C.primaryBg, color: C.primary, border: C.primaryBorder };
    };

    const allSelected = filteredPropietarios.length > 0 && filteredPropietarios.every(p => selPropIds.includes(p.id));

    return (
      <div className="alq-shell">
        <TasSidebar agent={agent} screen={navScreen} onNav={setScreen} onExit={onExit} mobileOpen={mobileOpen} onClose={() => setMobileOpen(false)} />
        <div className="alq-main">
          <TasTopBarMobile onMenuOpen={() => setMobileOpen(true)} screen={navScreen} onAgenda={() => setAgendaOpen(true)} />
          <div className="page-content">
        <Notif />

        {/* Modal de programación de recordatorio */}
        {recModal && (
          <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", zIndex: 9000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
            <div style={{ background: "#fff", borderRadius: 16, padding: "24px 28px", maxWidth: 540, width: "100%", boxShadow: "0 8px 40px rgba(0,0,0,0.18)", border: `1.5px solid ${C.primaryBorder}` }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 18 }}>
                <div>
                  <h3 style={{ fontSize: 16, fontWeight: 600, color: C.primary, margin: 0 }}>📅 Programar recordatorio</h3>
                  <p style={{ fontSize: 12, color: "var(--color-text-secondary)", margin: "3px 0 0" }}>
                    {recModal.propietarios.length} propietario{recModal.propietarios.length > 1 ? "s" : ""} seleccionado{recModal.propietarios.length > 1 ? "s" : ""}
                  </p>
                </div>
                <button onClick={() => setRecModal(null)} style={{ background: "none", border: "none", cursor: "pointer", fontSize: 20, color: "#A8A29E", padding: "0 4px" }}>✕</button>
              </div>

              {/* Propietarios incluidos */}
              <div style={{ background: C.primaryBg, border: `0.5px solid ${C.primaryBorder}`, borderRadius: 8, padding: "10px 12px", marginBottom: 16 }}>
                <p style={{ fontSize: 11, fontWeight: 600, color: C.primary, margin: "0 0 6px", textTransform: "uppercase", letterSpacing: "0.5px" }}>Propietarios</p>
                <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  {recModal.propietarios.map(p => (
                    <div key={p.id || p.nombre} style={{ fontSize: 12, display: "flex", alignItems: "center", gap: 8 }}>
                      <span style={{ fontWeight: 500 }}>{p.nombre}</span>
                      {p.telefono && <span style={{ color: "var(--color-text-secondary)" }}>📱 {p.telefono}</span>}
                      {p.propiedad_dir && <span style={{ color: "var(--color-text-tertiary)" }}>· {p.propiedad_dir}</span>}
                    </div>
                  ))}
                </div>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                <div>
                  <label style={{ fontSize: 12, color: "var(--color-text-secondary)", display: "block", marginBottom: 4 }}>Asunto *</label>
                  <input value={recModal.asunto} onChange={e => setRecModal(m => ({ ...m, asunto: e.target.value }))}
                    placeholder="Seguimiento tasación, renovación de contrato…"
                    style={{ width: "100%", boxSizing: "border-box", border: !recModal.asunto.trim() ? "1.5px solid #f5c0c0" : undefined }} />
                </div>
                <div>
                  <label style={{ fontSize: 12, color: "var(--color-text-secondary)", display: "block", marginBottom: 4 }}>Mensaje personalizado (opcional)</label>
                  <textarea value={recModal.mensaje} onChange={e => setRecModal(m => ({ ...m, mensaje: e.target.value }))}
                    placeholder="Hola [nombre], te contactamos desde Inmobiliaria Álvarez…"
                    rows={3} style={{ width: "100%", boxSizing: "border-box", resize: "vertical", fontFamily: "inherit", fontSize: 13, padding: "7px 10px", border: "0.5px solid #EDE4D3", borderRadius: 6, lineHeight: 1.5 }} />
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                  <div>
                    <label style={{ fontSize: 12, color: "var(--color-text-secondary)", display: "block", marginBottom: 4 }}>Fecha y hora de envío *</label>
                    <input type="datetime-local" value={recModal.fechaEnvio} onChange={e => setRecModal(m => ({ ...m, fechaEnvio: e.target.value }))}
                      style={{ width: "100%", boxSizing: "border-box" }} min={new Date().toISOString().slice(0,16)} />
                  </div>
                  <div>
                    <label style={{ fontSize: 12, color: "var(--color-text-secondary)", display: "block", marginBottom: 4 }}>Canal</label>
                    <select value={recModal.canal} onChange={e => setRecModal(m => ({ ...m, canal: e.target.value }))} style={{ width: "100%", boxSizing: "border-box" }}>
                      <option value="whatsapp">📱 WhatsApp</option>
                      <option value="email">📧 Email</option>
                      <option value="ambos">📱 + 📧 Ambos</option>
                    </select>
                  </div>
                </div>
                {/* Checkbox incluir PDF */}
                <label style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer", padding: "10px 12px", background: C.primaryBg, borderRadius: 8, border: `0.5px solid ${C.primaryBorder}` }}>
                  <input type="checkbox" checked={recModal.incluirPdf} onChange={e => setRecModal(m => ({ ...m, incluirPdf: e.target.checked }))}
                    style={{ accentColor: C.primary, width: 16, height: 16, cursor: "pointer" }} />
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 500, color: C.primary }}>Incluir PDF de tasación</div>
                    <div style={{ fontSize: 11, color: "var(--color-text-secondary)" }}>Adjuntar el informe de tasación realizado al recordatorio</div>
                  </div>
                </label>
              </div>

              <div style={{ display: "flex", gap: 10, marginTop: 20, justifyContent: "flex-end" }}>
                <button onClick={() => setRecModal(null)} style={btnG}>Cancelar</button>
                <button onClick={saveRecordatorios} style={btn}>
                  Programar {recModal.propietarios.length} recordatorio{recModal.propietarios.length > 1 ? "s" : ""}
                </button>
              </div>
            </div>
          </div>
        )}

        <div style={{ ...inner, maxWidth: 1100 }}>
          <PageHeader
            titulo="👤 Propietarios"
            bajada={<>{propietarios.length} propietario{propietarios.length !== 1 ? "s" : ""} registrado{propietarios.length !== 1 ? "s" : ""}{recsPendientes.length > 0 && <span style={{ color: "#8a5a00", marginLeft: 8 }}>· {recsPendientes.length} recordatorio{recsPendientes.length > 1 ? "s" : ""} pendiente{recsPendientes.length > 1 ? "s" : ""}</span>}</>}
            acciones={
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <button onClick={() => setScreen("menu")} style={btnG}>← Volver</button>
                {selPropIds.length > 0 && (
                  <button onClick={openRecModal} style={{ ...btn, display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <span>📅</span> Programar recordatorio ({selPropIds.length})
                  </button>
                )}
              </div>
            }
          />
          <div style={{ marginTop: 14 }} />

          {/* Filtros */}
          <div style={{ ...card, marginBottom: 12, display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
            <div className="prop-search-bar" style={{ flex: 1, minWidth: 200, margin: 0 }}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={C.primary} strokeWidth="2" style={{ flexShrink: 0 }}><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>
              <input value={propFilterBuscar} onChange={e => setPropFilterBuscar(e.target.value)}
                placeholder="Buscar por nombre, teléfono, dirección…" />
              {propFilterBuscar && <button onClick={() => setPropFilterBuscar("")} style={{ background: "none", border: "none", cursor: "pointer", color: "var(--text-muted)", fontSize: 14, padding: "0 2px" }}>✕</button>}
            </div>
            <select value={propFilterOrigen} onChange={e => setPropFilterOrigen(e.target.value)} style={{ width: 160 }}>
              <option value="">Todos los orígenes</option>
              <option value="app">App (tasación)</option>
              <option value="chatbot">Chatbot (Álva)</option>
            </select>
            {(propFilterBuscar || propFilterOrigen) && (
              <button onClick={() => { setPropFilterBuscar(""); setPropFilterOrigen(""); }}
                style={{ fontSize: 11, padding: "4px 9px", color: "var(--color-text-danger)", border: "0.5px solid var(--color-border-danger)", borderRadius: 5, cursor: "pointer", background: "var(--color-background-danger)" }}>
                ✕ Limpiar
              </button>
            )}
            <span style={{ fontSize: 12, color: "var(--color-text-secondary)" }}>{filteredPropietarios.length} resultado{filteredPropietarios.length !== 1 ? "s" : ""}</span>
          </div>

          {/* Tabla de propietarios */}
          {filteredPropietarios.length === 0 ? (
            <div style={{ ...card, textAlign: "center", padding: "2.5rem", color: "var(--color-text-secondary)" }}>
              <p style={{ fontSize: 22, margin: "0 0 10px" }}>👤</p>
              <p style={{ fontSize: 14, margin: "0 0 6px" }}>No hay propietarios registrados</p>
              <p style={{ fontSize: 12, color: "var(--color-text-tertiary)", margin: 0 }}>
                Los propietarios aparecen al completar el campo correspondiente en el Paso 1 de una tasación, o cuando el chatbot Álva registra un recordatorio.
              </p>
            </div>
          ) : (
            <div style={{ ...card, overflow: "hidden", padding: 0 }}>
              {/* Cabecera de tabla */}
              <div style={{ display: "grid", gridTemplateColumns: "36px 1fr 140px 200px 160px 140px 100px", gap: 0, background: C.primaryBg, borderBottom: `1.5px solid ${C.primaryBorder}`, padding: "10px 16px", alignItems: "center" }}>
                <input type="checkbox" checked={allSelected} onChange={e => setSelPropIds(e.target.checked ? filteredPropietarios.map(p => p.id) : [])}
                  style={{ accentColor: C.primary, width: 15, height: 15, cursor: "pointer" }} />
                {["Propietario", "Teléfono / WA", "Propiedad tasada", "Valor tasación", "Recordatorio", "Origen"].map(h => (
                  <div key={h} style={{ fontSize: 10, fontWeight: 700, color: C.primary, textTransform: "uppercase", letterSpacing: "0.6px" }}>{h}</div>
                ))}
              </div>

              {/* Filas */}
              {filteredPropietarios.map((p, idx) => {
                const isSel = selPropIds.includes(p.id);
                const recs  = recordatorios.filter(r => String(r.propietario_id) === String(p.id));
                const pendientes = recs.filter(r => r.estado === "pendiente");
                const ultimo = recs[0];

                return (
                  <div key={p.id || idx} style={{ display: "grid", gridTemplateColumns: "36px 1fr 140px 200px 160px 140px 100px", gap: 0, padding: "12px 16px", borderBottom: "0.5px solid var(--color-border-tertiary)", alignItems: "center", background: isSel ? C.primaryBg : "var(--color-background-primary)", transition: "background 0.1s" }}>
                    {/* Checkbox */}
                    <input type="checkbox" checked={isSel} onChange={e => setSelPropIds(prev => e.target.checked ? [...prev, p.id] : prev.filter(i => i !== p.id))}
                      style={{ accentColor: C.primary, width: 15, height: 15, cursor: "pointer" }} />
                    {/* Nombre */}
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 500 }}>{p.nombre}</div>
                      <div style={{ fontSize: 11, color: "var(--color-text-secondary)", marginTop: 1 }}>
                        {p.agente_nombre && <span>👤 {p.agente_nombre}</span>}
                        {p.fecha_tasacion && <span style={{ marginLeft: 8 }}>📅 {p.fecha_tasacion}</span>}
                      </div>
                    </div>
                    {/* Teléfono */}
                    <div>
                      {p.telefono
                        ? <a href={`https://wa.me/${p.telefono.replace(/\D/g,"")}`} target="_blank" rel="noopener noreferrer"
                            style={{ fontSize: 12, color: "#1a7a4a", textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 4 }}>
                            <span>📱</span>{p.telefono}
                          </a>
                        : <span style={{ fontSize: 12, color: "var(--color-text-tertiary)" }}>—</span>}
                    </div>
                    {/* Propiedad */}
                    <div>
                      {p.propiedad_dir
                        ? <div>
                            <div style={{ fontSize: 12, fontWeight: 500 }}>{p.propiedad_dir}</div>
                            <div style={{ fontSize: 11, color: "var(--color-text-secondary)" }}>{p.propiedad_barrio}{p.propiedad_tipo ? ` · ${p.propiedad_tipo}` : ""}</div>
                          </div>
                        : <span style={{ fontSize: 12, color: "var(--color-text-tertiary)" }}>—</span>}
                    </div>
                    {/* Valor tasación */}
                    <div style={{ fontSize: 13, fontWeight: 500, color: C.primary }}>
                      {p.valor_tasacion ? fmtMoney(p.valor_tasacion) : <span style={{ color: "var(--color-text-tertiary)" }}>—</span>}
                    </div>
                    {/* Estado recordatorio */}
                    <div>
                      {pendientes.length > 0
                        ? <span style={{ fontSize: 11, padding: "3px 8px", background: "#fff3d6", color: "#8a5a00", border: "0.5px solid #d4a84c", borderRadius: 4, display: "inline-block" }}>
                            ⏳ {pendientes.length} pendiente{pendientes.length > 1 ? "s" : ""}
                          </span>
                        : ultimo
                          ? <span style={{ fontSize: 11, color: "var(--color-text-secondary)" }}>{ultimo.estado === "enviado" ? "✅ Enviado" : "—"}</span>
                          : <span style={{ fontSize: 11, color: "var(--color-text-tertiary)" }}>Sin recordatorio</span>}
                    </div>
                    {/* Origen */}
                    <div>
                      {p.origen === "chatbot"
                        ? <span style={{ fontSize: 10, padding: "2px 7px", background: "#e8f0fa", color: "#1a4a8a", border: "0.5px solid #a3c0e8", borderRadius: 4 }}>🤖 Álva</span>
                        : <span style={{ fontSize: 10, padding: "2px 7px", background: C.primaryBg, color: C.primary, border: `0.5px solid ${C.primaryBorder}`, borderRadius: 4 }}>📋 App</span>}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Recordatorios programados */}
          {recordatorios.length > 0 && (
            <div style={{ marginTop: 24 }}>
              <h3 style={{ fontSize: 14, fontWeight: 600, color: C.primary, margin: "0 0 12px", display: "flex", alignItems: "center", gap: 7 }}>
                📅 Recordatorios programados
                <span style={{ fontSize: 11, fontWeight: 400, background: C.primaryBg, color: C.primary, border: `0.5px solid ${C.primaryBorder}`, borderRadius: 10, padding: "2px 8px" }}>{recordatorios.length}</span>
              </h3>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {recordatorios.slice(0, 20).map((r, idx) => {
                  const est = estadoRec(r);
                  const fe  = r.fecha_envio ? new Date(r.fecha_envio).toLocaleString("es-AR", { day:"2-digit", month:"2-digit", year:"2-digit", hour:"2-digit", minute:"2-digit" }) : "—";
                  return (
                    <div key={r.id || idx} style={{ ...card, display: "flex", alignItems: "center", gap: 12, padding: "12px 16px", borderLeft: `3px solid ${est.color}`, flexWrap: "wrap" }}>
                      <div style={{ flex: 1, minWidth: 180 }}>
                        <div style={{ fontSize: 13, fontWeight: 500 }}>{r.propietario_nombre}</div>
                        <div style={{ fontSize: 12, color: "var(--color-text-secondary)", marginTop: 2 }}>
                          {r.asunto}
                          {r.incluir_pdf_tasacion && <span style={{ marginLeft: 8, fontSize: 10, background: C.primaryBg, color: C.primary, border: `0.5px solid ${C.primaryBorder}`, borderRadius: 3, padding: "1px 5px" }}>📄 con PDF</span>}
                        </div>
                      </div>
                      <div style={{ fontSize: 12, color: "var(--color-text-secondary)" }}>
                        📅 {fe} · {r.canal === "whatsapp" ? "📱 WA" : r.canal === "email" ? "📧 Email" : "📱+📧"}
                      </div>
                      <span style={{ fontSize: 11, padding: "3px 8px", background: est.bg, color: est.color, border: `0.5px solid ${est.border}`, borderRadius: 4, whiteSpace: "nowrap" }}>
                        {est.label}
                      </span>
                      {r.estado === "pendiente" && (
                        <button onClick={() => cancelarRec(r.id)}
                          style={{ fontSize: 11, padding: "3px 8px", color: "var(--color-text-danger)", border: "0.5px solid var(--color-border-danger)", borderRadius: 4, cursor: "pointer", background: "var(--color-background-danger)", whiteSpace: "nowrap" }}>
                          Cancelar
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
          </div>{/* page-content */}
        </div>{/* alq-main */}
      </div>
    );
  }

  // ── HISTORIAL ─────────────────────────────────────────────────
  if (screen === "historial") return (
    <div className="alq-shell">
      <TasSidebar agent={agent} screen={navScreen} onNav={setScreen} onExit={onExit} mobileOpen={mobileOpen} onClose={() => setMobileOpen(false)} />
      <div className="alq-main">
        <TasTopBarMobile onMenuOpen={() => setMobileOpen(true)} screen={navScreen} onAgenda={() => setAgendaOpen(true)} />
        <div className="page-content">
      <div style={inner}>
        <PageHeader
          titulo="Historial"
          acciones={
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <button onClick={() => setScreen("menu")} style={btnG}>← Volver</button>
              {["tasaciones", "operaciones"].map(t => <button key={t} onClick={() => setActiveTab(t)} style={tabBtn(activeTab === t)}>{t === "tasaciones" ? "Mis tasaciones" : "Todas las operaciones"}</button>)}
            </div>
          }
        />
        <div style={{ marginTop: 14 }} />
        {activeTab === "tasaciones" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
            {!myOps.filter(o => o.tipo === "Tasación").length && <div style={{ ...card, textAlign: "center", color: "var(--color-text-secondary)", fontSize: 13 }}>Todavía no realizaste tasaciones</div>}
            {myOps.filter(o => o.tipo === "Tasación").map(op => (
              <div key={op.id} style={card}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 8, marginBottom: op.comparables?.length ? 10 : 0 }}>
                  <div><span style={{ fontWeight: 500, fontSize: 13 }}>{op.detalle}</span><br /><span style={{ fontSize: 11, color: "var(--color-text-secondary)" }}>{op.fecha}</span></div>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                    {op.valorCalc != null && (
                      <div style={{ textAlign: "right", fontSize: 12 }}>
                        <div><span style={{ color: "var(--color-text-secondary)" }}>Calculado: </span><strong style={{ color: C.primary }}>{fmtMoney(op.valorCalc)}</strong></div>
                        <div style={{ color: "var(--color-text-tertiary)" }}>+{op.pct1||10}%: {fmtMoney(op.v110)} · +{op.pct2||20}%: {fmtMoney(op.v120)}</div>
                        {op.valorManual && <div style={{ color: C.gold, marginTop: 2 }}>Sugerido: <strong>{fmtMoney(op.valorManual)}</strong></div>}
                      </div>
                    )}
                    {op.valorCalc != null && (
                      <button onClick={() => retasar(op)} title="Volver a tasar con los mismos comparables y calificaciones" style={{ fontSize: 11, padding: "5px 10px", background: "var(--color-background-primary)", color: C.primary, border: `0.5px solid ${C.primaryBorder}`, borderRadius: 6, cursor: "pointer" }}>
                        🔄 Retasar
                      </button>
                    )}
                    {op.valorCalc != null && (
                      <button onClick={() => {
                        const prop = props.find(p => p.id === op.propId);
                        generateTasacionPDF(tasDataDesdeOp(op, prop, HELPERS_INFORME), agent, contacto, qualFactors);
                      }} style={{ fontSize: 11, padding: "5px 10px", background: C.primaryBg, color: C.primary, border: `0.5px solid ${C.primaryBorder}`, borderRadius: 6, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 5 }}>
                        📄 PDF
                      </button>
                    )}
                    {op.valorCalc != null && <InformeDesplegable tasData={tasDataDesdeOp(op, props.find(p => p.id === op.propId), HELPERS_INFORME)} agent={agent} contacto={contacto} qualFactors={qualFactors} h={HELPERS_INFORME} generarAnalisis={generarAnalisis} onAnalisis={guardarAnalisisOp(op)} />}
                    {op.valorCalc != null && <ShareBtn text={[`Tasación: ${op.detalle}`,`Valor: ${fmtMoney(op.valorCalc)}`,`+${op.pct1||10}%: ${fmtMoney(op.v110)}`,`+${op.pct2||20}%: ${fmtMoney(op.v120)}`,"","─────────────────────────",...(contacto?.inmobiliaria?[`🏢 ${contacto.inmobiliaria}`]:[]),...(agent?.name?[`👤 Agente: ${agent.name}`]:[]),...(contacto?.telefono?[`📞 ${contacto.telefono}`]:[]),...(contacto?.email?[`✉️  ${contacto.email}`]:[]),...(contacto?.web?[`🌐 ${contacto.web}`]:[])].join("\n")} small />}
                    {op.valorCalc != null && (() => {
                      const texto = [`Tasación: ${op.detalle}`,`Valor: ${fmtMoney(op.valorCalc)}`,`+${op.pct1||10}%: ${fmtMoney(op.v110)}`,`+${op.pct2||20}%: ${fmtMoney(op.v120)}`,"","─────────────────────────",...(contacto?.inmobiliaria?[`🏢 ${contacto.inmobiliaria}`]:[]),...(agent?.name?[`👤 Agente: ${agent.name}`]:[]),...(contacto?.telefono?[`📞 ${contacto.telefono}`]:[]),...(contacto?.email?[`✉️  ${contacto.email}`]:[]),...(contacto?.web?[`🌐 ${contacto.web}`]:[])].join("\n");
                      return (<>
                        <button onClick={() => { const encoded = encodeURIComponent(texto); window.open(`https://wa.me/?text=${encoded}`, "_blank"); }} style={{ fontSize: 11, padding: "5px 10px", background: "#e8f8ee", color: "#1a7a4a", border: "0.5px solid #a3d9b8", borderRadius: 6, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 4 }} title="Enviar por WhatsApp">💬 WA</button>
                        <button onClick={() => { window.location.href = `mailto:?subject=${encodeURIComponent("Tasación " + op.detalle)}&body=${encodeURIComponent(texto)}`; }} style={{ fontSize: 11, padding: "5px 10px", background: "#e8f0fa", color: "#1a4a8a", border: "0.5px solid #a3c0e8", borderRadius: 6, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 4 }} title="Enviar por Mail">✉ Mail</button>
                      </>);
                    })()}
                  </div>
                </div>
                {op.comparables?.length > 0 && (
                  <div style={{ borderTop: `0.5px solid ${C.primaryBorder}`, paddingTop: 8 }}>
                    <p style={{ fontSize: 11, fontWeight: 500, color: C.primary, margin: "0 0 6px" }}>🔍 Comparables utilizados ({op.comparables.length}) <span style={{ fontSize: 10, background: C.primaryBg, color: C.accent, padding: "1px 6px", borderRadius: 3, border: `0.5px solid ${C.primaryBorder}`, marginLeft: 4 }}>Solo agentes</span></p>
                    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                      {op.comparables.map((c, i) => (
                        <div key={i} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "6px 10px", background: "var(--color-background-secondary)", borderRadius: 6, fontSize: 11, flexWrap: "wrap", gap: 6, border: "0.5px solid var(--color-border-tertiary)" }}>
                          <div>
                            <span style={{ color: "var(--color-text-secondary)", fontWeight: 500 }}>{c.direccion || c.titulo || c.barrio}</span>
                            <span style={{ fontSize: 10, color: "var(--color-text-tertiary)", marginLeft: 6 }}>{c.barrio} · {c.tipologia}</span>
                            {c.ponderacionModificada && <span style={{ marginLeft: 6, fontSize: 10, padding: "1px 5px", background: C.primaryBg, color: C.primary, borderRadius: 3, border: `0.5px solid ${C.primaryBorder}` }}>ponderación ajustada</span>}
                          </div>
                          <div style={{ display: "flex", gap: 12 }}>
                            <span style={{ color: "var(--color-text-tertiary)" }}>{fmtMoney(parseFloat(c.precio))}</span>
                            <span style={{ color: C.primary, fontWeight: 500 }}>USD {fmt(c.m2Ajustado, 0)}/m²</span>
                          </div>
                        </div>
                      ))}
                      {/* Ponderables detalle */}
                      {op.tq && Object.keys(op.tq).length > 0 && (
                        <div style={{ background: C.primaryBg, borderRadius: 7, padding: "8px 11px", border: `0.5px solid ${C.primaryBorder}`, marginTop: 3 }}>
                          <div style={{ fontSize: 10, fontWeight: 600, color: C.primary, marginBottom: 6, textTransform: "uppercase", letterSpacing: "0.5px" }}>Ponderables modificados</div>
                          {Object.entries(op.tq).map(([propId, quals]) => {
                            const compInfo = op.comparables.find(c => String(c.id) === String(propId));
                            if (!compInfo) return null;
                            const nonEq = Object.entries(quals).filter(([, v]) => v !== "Equivalente");
                            if (!nonEq.length) return null;
                            return (
                              <div key={propId} style={{ marginBottom: 5 }}>
                                <div style={{ fontSize: 11, fontWeight: 500, color: C.accent, marginBottom: 3 }}>{compInfo.direccion || compInfo.barrio}</div>
                                <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                                  {nonEq.map(([varName, val]) => {
                                    const opt = QUAL_OPTIONS.find(o => o.label === val);
                                    return (
                                      <span key={varName} style={{ fontSize: 10, padding: "2px 7px", borderRadius: 4, background: (opt?.factor || 0) < 0 ? "var(--color-background-danger)" : "var(--color-background-success)", color: (opt?.factor || 0) < 0 ? "var(--color-text-danger)" : "var(--color-text-success)", border: `0.5px solid ${(opt?.factor || 0) < 0 ? "var(--color-border-danger)" : "var(--color-border-success)"}` }}>
                                        {varName}: {val}
                                      </span>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
        {activeTab === "operaciones" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
            {!ops.length && <div style={{ ...card, textAlign: "center", color: "var(--color-text-secondary)", fontSize: 13 }}>No hay operaciones registradas</div>}
            {[...ops].reverse().map(op => {
              const ag = agents.find(a => a.id === op.agentId);
              return (
                <div key={op.id} style={{ ...card, padding: "9px 14px", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                  <div><Badge text={op.tipo} color={op.tipo === "Tasación" ? "primary" : ""} /><span style={{ fontSize: 12, marginLeft: 8 }}>{op.detalle}</span></div>
                  <div style={{ textAlign: "right", fontSize: 11, color: "var(--color-text-secondary)" }}><div>{ag?.name}</div><div>{op.fecha}</div></div>
                </div>
              );
            })}
          </div>
        )}
      </div>
        </div>{/* page-content */}
      </div>{/* alq-main */}
    </div>
  );

  // ── ADMIN ──────────────────────────────────────────────────
  if (screen === "admin" && isAdmin) return (
    <div className="alq-shell">
      <TasSidebar agent={agent} screen={navScreen} onNav={setScreen} onExit={onExit} mobileOpen={mobileOpen} onClose={() => setMobileOpen(false)} />
      <div className="alq-main">
        <TasTopBarMobile onMenuOpen={() => setMobileOpen(true)} screen={navScreen} onAgenda={() => setAgendaOpen(true)} />
        <div className="page-content">
      <Notif />
      <div style={inner}>
        <PageHeader
          titulo="Panel de administración"
          acciones={
            <div style={{ display: "flex", gap: 8 }}>
            {["agents", "app", "valuacion", ...(whatsappHabilitado ? ["chatbot"] : []), "registro"].map(t => <button key={t} onClick={() => { setAdminTab(t); if (t === "registro") loadLogs(); if (t === "chatbot") loadTasRecordatorios(); }} style={tabBtn(adminTab === t)}>{t === "agents" ? "Agentes" : t === "app" ? "Configuración" : t === "valuacion" ? "Valuación" : t === "chatbot" ? "⚡ Bot WhatsApp" : "📋 Registro"}</button>)}
            </div>
          }
        />
        <div style={{ marginTop: 14 }} />

        {adminTab === "agents" && (
          <>
            <div style={{ ...card, marginBottom: 14 }}>
              <h3 style={{ fontSize: 13, fontWeight: 500, margin: "0 0 10px" }}>Agregar nuevo agente</h3>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 9, alignItems: "end" }}>
                <div><label style={{ fontSize: 11, color: "var(--color-text-secondary)", display: "block", marginBottom: 3 }}>Nombre</label><input value={newAForm.name} onChange={e => setNewAForm(p => ({ ...p, name: e.target.value }))} placeholder="Juan Pérez" style={{ width: "100%", boxSizing: "border-box" }} /></div>
                <div><label style={{ fontSize: 11, color: "var(--color-text-secondary)", display: "block", marginBottom: 3 }}>Email</label><input type="email" value={newAForm.email} onChange={e => setNewAForm(p => ({ ...p, email: e.target.value }))} placeholder="agente@empresa.com" style={{ width: "100%", boxSizing: "border-box" }} /></div>
                <div><label style={{ fontSize: 11, color: "var(--color-text-secondary)", display: "block", marginBottom: 3 }}>Contraseña</label><input type="password" value={newAForm.password} onChange={e => setNewAForm(p => ({ ...p, password: e.target.value }))} placeholder="••••" style={{ width: "100%", boxSizing: "border-box" }} /></div>
                <div><label style={{ fontSize: 11, color: "var(--color-text-secondary)", display: "block", marginBottom: 3 }}>Teléfono</label><input value={newAForm.telefono} onChange={e => setNewAForm(p => ({ ...p, telefono: e.target.value }))} placeholder="+54 11 1234-5678" style={{ width: "100%", boxSizing: "border-box" }} /></div>
                <div><label style={{ fontSize: 11, color: "var(--color-text-secondary)", display: "block", marginBottom: 3 }}>Rol</label><select value={newAForm.role} onChange={e => setNewAForm(p => ({ ...p, role: e.target.value }))} style={{ width: "100%", boxSizing: "border-box" }}><option value="agent">Agente</option><option value="admin">Admin</option></select></div>
                <button onClick={saveNewAgent} style={{ ...btn, height: 36 }}>+ Agregar</button>
              </div>
            </div>
            {editAgent && (
              <div style={{ ...card, border: `0.5px solid ${C.goldBorder}`, marginBottom: 14 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
                  <h3 style={{ fontSize: 13, fontWeight: 500, margin: 0 }}>Editando: {editAgent.name}</h3>
                  <button onClick={() => setEditAgent(null)} style={{ fontSize: 12 }}>Cancelar</button>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 9, alignItems: "end" }}>
                  <div><label style={{ fontSize: 11, color: "var(--color-text-secondary)", display: "block", marginBottom: 3 }}>Nombre</label><input value={editAgent.name} onChange={e => setEditAgent(p => ({ ...p, name: e.target.value }))} style={{ width: "100%", boxSizing: "border-box" }} /></div>
                  <div><label style={{ fontSize: 11, color: "var(--color-text-secondary)", display: "block", marginBottom: 3 }}>Email</label><input type="email" value={editAgent.email} onChange={e => setEditAgent(p => ({ ...p, email: e.target.value }))} style={{ width: "100%", boxSizing: "border-box" }} /></div>
                  <div><label style={{ fontSize: 11, color: "var(--color-text-secondary)", display: "block", marginBottom: 3 }}>Contraseña</label><input type="password" value={editAgent.password} onChange={e => setEditAgent(p => ({ ...p, password: e.target.value }))} style={{ width: "100%", boxSizing: "border-box" }} /></div>
                  <div><label style={{ fontSize: 11, color: "var(--color-text-secondary)", display: "block", marginBottom: 3 }}>Teléfono</label><input value={editAgent.telefono||""} onChange={e => setEditAgent(p => ({ ...p, telefono: e.target.value }))} placeholder="+54 11 1234-5678" style={{ width: "100%", boxSizing: "border-box" }} /></div>
                  <div><label style={{ fontSize: 11, color: "var(--color-text-secondary)", display: "block", marginBottom: 3 }}>Rol</label><select value={editAgent.role} onChange={e => setEditAgent(p => ({ ...p, role: e.target.value }))} style={{ width: "100%", boxSizing: "border-box" }}><option value="agent">Agente</option><option value="admin">Admin</option></select></div>
                </div>
                <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 10 }}><button onClick={saveEditAgent} style={btn}>Guardar cambios</button></div>
              </div>
            )}
            <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
              {agents.map(a => {
                const isSelf = a.id === agent.id;
                return (
                  <div key={a.id} style={{ ...card, padding: "10px 14px", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                    <div>
                      <div style={{ display: "flex", alignItems: "center", gap: 7, marginBottom: 2, flexWrap: "wrap" }}>
                        <span style={{ fontWeight: 500, fontSize: 13 }}>{a.name}</span>
                        <Badge text={a.role === "admin" ? "Admin" : "Agente"} color={a.role === "admin" ? "primary" : "gold"} />
                        {isSelf && <span style={{ fontSize: 11, color: "var(--color-text-tertiary)" }}>(vos)</span>}
                        {!a.activo && <Badge text="Inactivo" />}
                      </div>
                      <span style={{ fontSize: 12, color: "var(--color-text-secondary)" }}>{a.email}{a.telefono ? `  ·  📱 ${a.telefono}` : ""}</span>
                    </div>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      <button onClick={() => setEditAgent({ ...a })} style={{ fontSize: 11, padding: "4px 9px" }}>Editar</button>
                      {!isSelf && <>
                        <button onClick={() => toggleRole(a.id)} style={{ fontSize: 11, padding: "4px 9px" }}>{a.role === "admin" ? "→ Agente" : "→ Admin"}</button>
                        <button onClick={() => toggleActivo(a.id)} style={{ fontSize: 11, padding: "4px 9px" }}>{a.activo ? "Desactivar" : "Activar"}</button>
                        <button onClick={() => delAgent(a.id)} style={{ fontSize: 11, padding: "4px 9px", color: "var(--color-text-danger)" }}>Eliminar</button>
                      </>}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Rendimiento del personal */}
            <div style={{ ...card, background: "var(--color-background-secondary)", marginTop: 6 }}>
              <p style={{ fontSize: 13, fontWeight: 500, margin: "0 0 10px", color: C.primary }}>Rendimiento del personal</p>
              <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
                {agents.filter(a => a.activo).map(a => {
                  const aTas  = ops.filter(o => o.agentId === a.id && o.tipo === "Tasación");
                  const aProps = props.filter(p => p.agentId === a.id);
                  const last  = [...aTas].sort((x, y) => (y.fecha || "").localeCompare(x.fecha || ""))[0];
                  return (
                    <div key={a.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 10px", background: "var(--color-background-primary)", borderRadius: 7, fontSize: 12, flexWrap: "wrap", gap: 6 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <div style={{ width: 28, height: 28, background: C.primary, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", color: "white", fontSize: 11, fontWeight: 500, flexShrink: 0 }}>
                          {a.name.split(" ").map(w => w[0]).join("").slice(0, 2).toUpperCase()}
                        </div>
                        <div>
                          <div style={{ fontWeight: 500 }}>{a.name}</div>
                          {last && <div style={{ fontSize: 10, color: "var(--color-text-tertiary)" }}>Última tasación: {last.fecha}</div>}
                        </div>
                      </div>
                      <div style={{ display: "flex", gap: 12 }}>
                        <div style={{ textAlign: "center" }}>
                          <div style={{ fontSize: 16, fontWeight: 500, color: C.primary }}>{aTas.length}</div>
                          <div style={{ fontSize: 10, color: "var(--color-text-tertiary)" }}>tasaciones</div>
                        </div>
                        <div style={{ textAlign: "center" }}>
                          <div style={{ fontSize: 16, fontWeight: 500, color: C.kpiBlue.text }}>{aProps.length}</div>
                          <div style={{ fontSize: 10, color: "var(--color-text-tertiary)" }}>propiedades</div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </>
        )}

        {adminTab === "valuacion" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>

            {/* CABECERA */}
            <div style={{ ...card, background: C.primaryBg, border: `0.5px solid ${C.primaryBorder}`, padding: "12px 16px" }}>
              <p style={{ fontSize: 13, fontWeight: 500, color: C.primary, margin: "0 0 4px" }}>Configuración de métodos de valuación</p>
              <p style={{ fontSize: 12, color: "var(--color-text-secondary)", margin: 0, lineHeight: 1.6 }}>
                Estos parámetros afectan el cálculo de tasaciones para todos los agentes.
                Modificar con criterio: cada cambio impacta directamente en los valores calculados.
              </p>
            </div>

            {/* SECCIÓN 1: Factor de ajuste de mercado */}
            <div style={card}>
              <h3 style={{ fontSize: 13, fontWeight: 500, margin: "0 0 4px" }}>Factor de ajuste de mercado</h3>
              <p style={{ fontSize: 12, color: "var(--color-text-secondary)", margin: "0 0 12px", lineHeight: 1.6 }}>
                Descuento que se aplica a los precios de publicación de los comparables para estimar el precio real de cierre.
                En el mercado del GBA Norte, esta brecha suele ser del 8% al 15%.
              </p>

              {/* Secuencia lógica */}
              <div style={{ background: "var(--color-background-secondary)", borderRadius: 8, padding: "12px 14px", marginBottom: 12, fontSize: 12 }}>
                <div style={{ fontWeight: 500, marginBottom: 8, color: "var(--color-text-secondary)", fontSize: 11, textTransform: "uppercase", letterSpacing: "0.5px" }}>
                  Secuencia de cálculo
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                  {[
                    "Precio publicado comparable",
                    "÷",
                    ["Sup. comparable ponderada", "(cub + semi×0.5 + desc×0.2 + bal×0.33)"],
                    "=",
                    "USD/m² publicado",
                    "×",
                    [`(1 − ${Math.round((marketDiscount||0)*100)}%) descuento mercado`, true],
                    "×",
                    "ajuste calificaciones",
                    "×",
                    "Sup. propiedad a tasar",
                    "=",
                    ["Valor de mercado real", "primary"],
                  ].map((item, idx) => {
                    if (typeof item === "string" && ["÷","×","="].includes(item)) return <span key={idx} style={{ color: "var(--color-text-tertiary)" }}>{item}</span>;
                    const isArr = Array.isArray(item);
                    const label = isArr ? item[0] : item;
                    const variant = isArr ? item[1] : false;
                    return (
                      <div key={idx} style={{
                        padding: "5px 10px", borderRadius: 6, fontSize: 11,
                        background: variant === "primary" ? C.primary : variant ? C.primaryBg : "var(--color-background-primary)",
                        border: variant === "primary" ? "none" : `0.5px solid ${variant ? C.primaryBorder : "var(--color-border-tertiary)"}`,
                        color: variant === "primary" ? "white" : variant ? C.primary : "inherit",
                        fontWeight: variant ? 500 : 400,
                      }}>
                        {label}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
                <div style={{ flex: 1, minWidth: 200 }}>
                  <input type="range" min="0" max="25" step="1"
                    value={Math.round((marketDiscount||0)*100)}
                    onChange={e => setMarketDiscount(parseFloat(e.target.value) / 100)}
                    style={{ width: "100%" }}
                  />
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10, color: "var(--color-text-tertiary)" }}>
                    <span>0% (sin descuento)</span>
                    <span>25%</span>
                  </div>
                </div>
                <div style={{ textAlign: "center", minWidth: 80 }}>
                  <div style={{ fontSize: 24, fontWeight: 500, color: C.primary }}>
                    {Math.round((marketDiscount||0)*100)}%
                  </div>
                  <div style={{ fontSize: 10, color: "var(--color-text-secondary)" }}>descuento</div>
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                  {[
                    {v:0,    l:"Sin descuento"},
                    {v:0.05, l:"5% — mercado activo"},
                    {v:0.08, l:"8% — GBA Norte (recomendado)"},
                    {v:0.12, l:"12% — mercado lento"},
                    {v:0.15, l:"15% — sobreoferta"},
                  ].map(({v,l}) => (
                    <button key={v} onClick={() => setMarketDiscount(v)}
                      style={{ fontSize: 11, padding: "3px 10px", borderRadius: 5, border: "0.5px solid",
                        background: Math.abs((marketDiscount||0)-v)<0.001 ? C.primaryBg : "var(--color-background-secondary)",
                        color:      Math.abs((marketDiscount||0)-v)<0.001 ? C.primary    : "var(--color-text-secondary)",
                        borderColor:Math.abs((marketDiscount||0)-v)<0.001 ? C.primaryBorder : "var(--color-border-tertiary)",
                        cursor: "pointer" }}>
                      {l}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* SECCIÓN 2: Factores de calificación */}
            <div style={card}>
              <h3 style={{ fontSize: 13, fontWeight: 500, margin: "0 0 4px" }}>Factores de calificación (impacto por nivel)</h3>
              <p style={{ fontSize: 12, color: "var(--color-text-secondary)", margin: "0 0 12px", lineHeight: 1.6 }}>
                Cuánto ajusta el precio de un comparable cada nivel de calificación. "Superior" en +2.5% significa que ese comparable vale un 2.5% más que la propiedad a tasar.
              </p>
              <div style={{ background: "var(--color-background-secondary)", borderRadius: 8, padding: "10px 14px", marginBottom: 12, fontSize: 12 }}>
                <div style={{ fontWeight: 500, marginBottom: 6, color: "var(--color-text-secondary)", fontSize: 11, textTransform: "uppercase", letterSpacing: "0.5px" }}>Cómo se usa</div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                  <span style={{ fontSize: 11, background: "var(--color-background-primary)", border: "0.5px solid var(--color-border-tertiary)", borderRadius: 5, padding: "4px 9px" }}>Variable: Ubicación = "Superior"</span>
                  <span>→</span>
                  <span style={{ fontSize: 11, background: C.primaryBg, border: `0.5px solid ${C.primaryBorder}`, borderRadius: 5, padding: "4px 9px", color: C.primary }}>factor = +{((qualFactors["Superior"]||0.025)*100).toFixed(1)}%</span>
                  <span>→</span>
                  <span style={{ fontSize: 11, background: "var(--color-background-primary)", border: "0.5px solid var(--color-border-tertiary)", borderRadius: 5, padding: "4px 9px" }}>m² comparable × (1 + factor)</span>
                </div>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 8 }}>
                {Object.entries(qualFactors).map(([label, factor]) => (
                  <div key={label} style={{ background: "var(--color-background-secondary)", borderRadius: 8, padding: "10px 12px" }}>
                    <div style={{ fontSize: 11, color: "var(--color-text-secondary)", marginBottom: 6 }}>{label}</div>
                    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <input type="number" value={(factor * 100).toFixed(1)} step="0.5"
                        onChange={e => {
                          const v = parseFloat(e.target.value) / 100;
                          if (!isNaN(v)) setQualFactors(prev => ({ ...prev, [label]: v }));
                        }}
                        style={{ width: 70, boxSizing: "border-box", fontSize: 13 }}
                      />
                      <span style={{ fontSize: 12, color: "var(--color-text-secondary)" }}>%</span>
                    </div>
                    <div style={{ fontSize: 10, color: factor > 0 ? "#1A7A4A" : factor < 0 ? C.primary : "var(--color-text-tertiary)", marginTop: 4 }}>
                      {factor > 0 ? "Encarece" : factor < 0 ? "Abarata" : "Neutro"} el comparable
                    </div>
                  </div>
                ))}
              </div>
              <div style={{ display: "flex", gap: 8, marginTop: 10, justifyContent: "flex-end" }}>
                <button onClick={() => setQualFactors(DEFAULT_FACTORS)}
                  style={{ fontSize: 12, padding: "5px 12px", color: "var(--color-text-secondary)", border: "0.5px solid var(--color-border-tertiary)", borderRadius: 6, cursor: "pointer", background: "var(--color-background-secondary)" }}>
                  Restaurar valores por defecto
                </button>
              </div>
            </div>

            {/* SECCIÓN 3: Pesos por variable */}
            <div style={card}>
              <h3 style={{ fontSize: 13, fontWeight: 500, margin: "0 0 4px" }}>Pesos relativos por variable (métodos "Pesos" y "Combinado")</h3>
              <p style={{ fontSize: 12, color: "var(--color-text-secondary)", margin: "0 0 12px", lineHeight: 1.6 }}>
                Qué tanto pesa cada variable al ajustar el precio. Un peso mayor amplifica el impacto de esa variable. Solo afecta los métodos "Pesos por variable" y "Combinado".
              </p>
              <div style={{ background: "var(--color-background-secondary)", borderRadius: 8, padding: "10px 14px", marginBottom: 12, fontSize: 11 }}>
                <div style={{ fontWeight: 500, marginBottom: 6, color: "var(--color-text-secondary)", fontSize: 11, textTransform: "uppercase", letterSpacing: "0.5px" }}>Cómo se usa</div>
                <div style={{ lineHeight: 1.8, color: "var(--color-text-secondary)" }}>
                  Si Ubicación = "Superior" (+2.5%) y peso = 2.5×, el aporte real es +6.25% en lugar de +2.5%.<br/>
                  Si Vistas = "Superior" (+2.5%) y peso = 0.5×, el aporte real es +1.25% en lugar de +2.5%.<br/>
                  Los pesos se normalizan internamente para que la escala global se mantenga consistente.
                </div>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {QUAL_VARS.map(v => {
                  const peso = qualWeights[v] || 1;
                  const maxPeso = 3;
                  return (
                    <div key={v} style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <div style={{ minWidth: 160, fontSize: 12, color: "var(--color-text-secondary)" }}>{v}</div>
                      <input type="range" min="0.1" max={maxPeso} step="0.1" value={peso}
                        onChange={e => setQualWeights(prev => ({ ...prev, [v]: parseFloat(e.target.value) }))}
                        style={{ flex: 1 }}
                      />
                      <div style={{ minWidth: 36, textAlign: "center", fontSize: 12, fontWeight: 500,
                        color: peso > 1.5 ? "#1A7A4A" : peso < 0.7 ? C.primary : "var(--color-text-primary)" }}>
                        ×{peso.toFixed(1)}
                      </div>
                      <div style={{ minWidth: 64, height: 6, background: "var(--color-background-secondary)", borderRadius: 3, overflow: "hidden" }}>
                        <div style={{ height: "100%", width: `${(peso / maxPeso) * 100}%`, background: C.primary, borderRadius: 3 }} />
                      </div>
                    </div>
                  );
                })}
              </div>
              <div style={{ display: "flex", gap: 8, marginTop: 10, justifyContent: "flex-end" }}>
                <button onClick={() => setQualWeights(DEFAULT_QUAL_WEIGHTS)}
                  style={{ fontSize: 12, padding: "5px 12px", color: "var(--color-text-secondary)", border: "0.5px solid var(--color-border-tertiary)", borderRadius: 6, cursor: "pointer", background: "var(--color-background-secondary)" }}>
                  Restaurar valores por defecto
                </button>
              </div>
            </div>

            {/* SECCIÓN 4: Márgenes de publicación por defecto */}
            <div style={card}>
              <h3 style={{ fontSize: 13, fontWeight: 500, margin: "0 0 4px" }}>Márgenes de publicación por defecto</h3>
              <p style={{ fontSize: 12, color: "var(--color-text-secondary)", margin: "0 0 12px", lineHeight: 1.6 }}>
                Porcentajes que se suman al valor calculado para generar los rangos de publicación. El agente puede ajustarlos en cada tasación.
              </p>
              <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-end" }}>
                <div>
                  <label style={{ fontSize: 11, color: "var(--color-text-secondary)", display: "block", marginBottom: 3 }}>Margen 1 — publicación estándar (%)</label>
                  <input type="number" defaultValue="10" min="0" max="50" style={{ width: 100, boxSizing: "border-box" }} />
                </div>
                <div>
                  <label style={{ fontSize: 11, color: "var(--color-text-secondary)", display: "block", marginBottom: 3 }}>Margen 2 — negociación amplia (%)</label>
                  <input type="number" defaultValue="20" min="0" max="50" style={{ width: 100, boxSizing: "border-box" }} />
                </div>
                <div style={{ padding: "8px 14px", background: "var(--color-background-secondary)", borderRadius: 8, fontSize: 12, color: "var(--color-text-secondary)", lineHeight: 1.6 }}>
                  Valor real: USD 150.000<br/>
                  +10%: <strong>USD 165.000</strong><br/>
                  +20%: <strong>USD 180.000</strong>
                </div>
              </div>
            </div>

          </div>
        )}

        {adminTab === "registro" && (() => {
          const nivelColor = {
            ok:    { bg: "#f0faf4", border: "#2a7d50", dot: "#2a7d50" },
            info:  { bg: "#f0f5ff", border: "#2a50aa", dot: "#2a50aa" },
            warn:  { bg: "#fdf8e8", border: "#b8860b", dot: "#b8860b" },
            error: { bg: "#fff5f5", border: "#790202", dot: "#790202" },
          };
          const catIcon = { auth: "🔑", import: "⬇", repair: "🔧", datos: "🏠", config: "⚙️", backup: "💾", sync: "↻", "": "📌" };
          const CATS = [
            { k: "",       label: "Todos" },
            { k: "auth",   label: "🔑 Auth" },
            { k: "import", label: "⬇ Import" },
            { k: "repair", label: "🔧 Repair" },
            { k: "datos",  label: "🏠 Datos" },
            { k: "config", label: "⚙️ Config" },
            { k: "backup", label: "💾 Backup" },
            { k: "sync",   label: "↻ Sync" },
          ];
          return (
            <LogPanel
              appLogs={appLogs} logsLoading={logsLoading} loadLogs={loadLogs}
              nivelColor={nivelColor} catIcon={catIcon} CATS={CATS} card={card} tabBtn={tabBtn}
            />
          );
        })()}

        {adminTab === "chatbot" && (() => {
          const DIAS = ["Lunes","Martes","Miércoles","Jueves","Viernes","Sábado","Domingo"];
          const ub = (k,v) => setBotConfig(p=>({...p,[k]:v}));
          const toggleDia = (d) => setBotConfig(p=>({...p,diasHabiles:p.diasHabiles.includes(d)?p.diasHabiles.filter(x=>x!==d):[...p.diasHabiles,d]}));
          const saveBotConfig = async () => {
            setSavingBot(true);
            try {
              await DB.setConfig("bot_config", botConfig, tenantId);
              setNotif({msg:"Configuración del bot guardada",type:"success"}); setTimeout(()=>setNotif(null),3000);
            } catch(e) { setNotif({msg:"Error: "+e.message,type:"error"}); setTimeout(()=>setNotif(null),3000); }
            setSavingBot(false);
          };
          const agentesWA = agents.filter(a => a.telefono);
          const recordatoriosPendientes = tasRecordatorios.filter(r => r.estado === "pendiente");
          const recordatoriosEnviados   = tasRecordatorios.filter(r => r.estado !== "pendiente");
          return (
          <div>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:"1.25rem",flexWrap:"wrap",gap:10}}>
              <div>
                <h2 style={{fontSize:17,fontWeight:600,margin:0,color:C.primary}}>⚡ Integración Bot WhatsApp</h2>
                <p style={{fontSize:11,color:"var(--color-text-tertiary)",margin:"3px 0 0"}}>Configuración del asistente virtual Álva — compartida entre módulos</p>
              </div>
              <div style={{display:"flex",gap:8,alignItems:"center"}}>
                <div style={{display:"flex",alignItems:"center",gap:8,padding:"6px 12px",background:botConfig.botActivo?"#e6f5ee":"#FDFAF6",borderRadius:7,border:`0.5px solid ${botConfig.botActivo?"#a3d9b8":"#EDE4D3"}`}}>
                  <span style={{fontSize:12,color:botConfig.botActivo?"#1a7a4a":"#78716C"}}>Bot {botConfig.botActivo?"activo":"inactivo"}</span>
                  <div onClick={()=>ub("botActivo",!botConfig.botActivo)} style={{width:38,height:20,borderRadius:10,background:botConfig.botActivo?C.primary:"#EDE4D3",cursor:"pointer",position:"relative",transition:"background 0.2s"}}>
                    <div style={{position:"absolute",top:2,left:botConfig.botActivo?18:2,width:16,height:16,borderRadius:"50%",background:"white",transition:"left 0.2s",boxShadow:"0 1px 3px rgba(0,0,0,0.3)"}}/>
                  </div>
                </div>
                <button onClick={saveBotConfig} disabled={savingBot} style={{...btn,opacity:savingBot?0.6:1}}>
                  {savingBot?"Guardando…":"💾 Guardar configuración"}
                </button>
              </div>
            </div>

            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:14}}>
              {/* Columna izquierda */}
              <div style={{display:"flex",flexDirection:"column",gap:14}}>

                {/* Identidad */}
                <div style={card}>
                  <div style={{fontSize:13,fontWeight:600,marginBottom:12,color:C.primary}}>🤖 Identidad del bot</div>
                  <div style={{display:"flex",flexDirection:"column",gap:10}}>
                    <div>
                      <label style={{fontSize:11,color:"var(--color-text-secondary)",display:"block",marginBottom:3}}>Nombre del bot</label>
                      <input value={botConfig.botNombre} onChange={e=>ub("botNombre",e.target.value)} style={{width:"100%",boxSizing:"border-box"}} placeholder="Álva"/>
                    </div>
                    <div>
                      <label style={{fontSize:11,color:"var(--color-text-secondary)",display:"block",marginBottom:3}}>Número de WhatsApp del bot <span style={{color:"#A8A29E"}}>(con código país: 5491112345678)</span></label>
                      <input value={botConfig.botNumeroWA} onChange={e=>ub("botNumeroWA",e.target.value)} style={{width:"100%",boxSizing:"border-box"}} placeholder="5491112345678"/>
                    </div>
                    <div>
                      <label style={{fontSize:11,color:"var(--color-text-secondary)",display:"block",marginBottom:3}}>Código de acceso para agentes internos</label>
                      <input value={botConfig.codigoAgente} onChange={e=>ub("codigoAgente",e.target.value)} style={{width:"100%",boxSizing:"border-box"}} placeholder="p.ej: ALV2025"/>
                    </div>
                    <div>
                      <label style={{fontSize:11,color:"var(--color-text-secondary)",display:"block",marginBottom:3}}>Email para resumen diario</label>
                      <input type="email" value={botConfig.emailInmobiliaria} onChange={e=>ub("emailInmobiliaria",e.target.value)} style={{width:"100%",boxSizing:"border-box"}} placeholder="admin@inmobiliaria.com"/>
                      <p style={{fontSize:10,color:"var(--color-text-tertiary)",margin:"3px 0 0"}}>El bot envía el resumen de conversaciones a este email a las 20:00 hs</p>
                    </div>
                  </div>
                </div>

                {/* Horario */}
                <div style={card}>
                  <div style={{fontSize:13,fontWeight:600,marginBottom:12,color:C.primary}}>🕐 Horario de atención activa</div>
                  <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10,marginBottom:12}}>
                    <div>
                      <label style={{fontSize:11,color:"var(--color-text-secondary)",display:"block",marginBottom:3}}>Desde</label>
                      <input type="time" value={botConfig.horaDesde} onChange={e=>ub("horaDesde",e.target.value)} style={{width:"100%",boxSizing:"border-box"}}/>
                    </div>
                    <div>
                      <label style={{fontSize:11,color:"var(--color-text-secondary)",display:"block",marginBottom:3}}>Hasta</label>
                      <input type="time" value={botConfig.horaHasta} onChange={e=>ub("horaHasta",e.target.value)} style={{width:"100%",boxSizing:"border-box"}}/>
                    </div>
                  </div>
                  <div style={{fontSize:11,color:"var(--color-text-secondary)",marginBottom:8}}>Días hábiles:</div>
                  <div style={{display:"flex",gap:6,flexWrap:"wrap"}}>
                    {DIAS.map(d=>(
                      <button key={d} onClick={()=>toggleDia(d)}
                        style={{fontSize:11,padding:"4px 10px",borderRadius:5,cursor:"pointer",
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

                {/* Mensajes */}
                <div style={card}>
                  <div style={{fontSize:13,fontWeight:600,marginBottom:12,color:C.primary}}>💬 Mensajes del bot</div>
                  <div style={{display:"flex",flexDirection:"column",gap:12}}>
                    <div>
                      <label style={{fontSize:11,color:"var(--color-text-secondary)",display:"block",marginBottom:3}}>Mensaje de bienvenida</label>
                      <textarea value={botConfig.mensajeBienvenida} onChange={e=>ub("mensajeBienvenida",e.target.value)} rows={3} style={{width:"100%",boxSizing:"border-box",resize:"vertical"}}/>
                    </div>
                    <div>
                      <label style={{fontSize:11,color:"var(--color-text-secondary)",display:"block",marginBottom:3}}>Respuesta fuera de horario hábil</label>
                      <textarea value={botConfig.mensajeHorasHabiles} onChange={e=>ub("mensajeHorasHabiles",e.target.value)} rows={3} style={{width:"100%",boxSizing:"border-box",resize:"vertical"}}/>
                    </div>
                    <div>
                      <label style={{fontSize:11,color:"var(--color-text-secondary)",display:"block",marginBottom:3}}>Instrucciones para reclamos</label>
                      <textarea value={botConfig.mensajesReclamo} onChange={e=>ub("mensajesReclamo",e.target.value)} rows={3} style={{width:"100%",boxSizing:"border-box",resize:"vertical"}}/>
                    </div>
                  </div>
                </div>

                {/* Agentes autorizados */}
                <div style={card}>
                  <div style={{fontSize:13,fontWeight:600,marginBottom:8,color:C.primary}}>👥 Agentes autorizados en el bot</div>
                  <p style={{fontSize:11,color:"var(--color-text-secondary)",margin:"0 0 10px",lineHeight:1.6}}>Agentes con teléfono WA registrado en la sección Agentes. Para agregar o quitar agentes, editá sus datos en la pestaña <strong>Agentes</strong>.</p>
                  {agentesWA.length === 0 ? (
                    <div style={{fontSize:12,color:"var(--color-text-tertiary)",padding:"10px 0"}}>
                      Ningún agente tiene teléfono WhatsApp registrado. Agregá el campo <em>telefonoWA</em> en la pestaña Agentes.
                    </div>
                  ) : (
                    <div style={{display:"flex",flexDirection:"column",gap:6}}>
                      {agentesWA.map(a=>(
                        <div key={a.id} style={{display:"flex",alignItems:"center",justifyContent:"space-between",padding:"8px 12px",background:"var(--color-background-secondary)",borderRadius:7,border:"0.5px solid var(--color-border-tertiary)"}}>
                          <div>
                            <span style={{fontSize:13,fontWeight:500}}>{a.name}</span>
                            <span style={{fontSize:11,color:"var(--color-text-secondary)",marginLeft:8}}>{a.telefono}</span>
                          </div>
                          <span style={{fontSize:10,padding:"2px 7px",borderRadius:3,background:a.role==="admin"?C.primaryBg:"#EDE4D3",color:a.role==="admin"?C.primary:"#78716C",border:`0.5px solid ${a.role==="admin"?C.primaryBorder:"#EDE4D3"}`}}>{a.role==="admin"?"Admin":"Agente"}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Vista previa bienvenida */}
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

            {/* Recordatorios */}
            <div style={{marginTop:14}}>
              <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:10}}>
                <div style={{fontSize:13,fontWeight:600,color:C.primary}}>📅 Recordatorios de tasaciones</div>
                <button onClick={loadTasRecordatorios} style={{...btn,fontSize:11}} disabled={loadingRec}>
                  {loadingRec?"Cargando…":"↻ Actualizar"}
                </button>
              </div>
              <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:12}}>
                <div style={card}>
                  <div style={{fontSize:12,fontWeight:600,marginBottom:10,color:"#1a7a4a"}}>⏳ Pendientes ({recordatoriosPendientes.length})</div>
                  {recordatoriosPendientes.length===0 ? (
                    <p style={{fontSize:12,color:"var(--color-text-tertiary)",margin:0}}>Sin recordatorios pendientes</p>
                  ) : recordatoriosPendientes.map(r=>(
                    <div key={r.id} style={{padding:"8px 10px",borderRadius:6,border:"0.5px solid #a3d9b8",background:"#f0fff6",marginBottom:6}}>
                      <div style={{fontSize:12,fontWeight:500}}>{r.propietario_nombre}</div>
                      <div style={{fontSize:11,color:"#44403C",marginTop:2}}>{r.asunto}</div>
                      <div style={{fontSize:10,color:"var(--color-text-tertiary)",marginTop:2}}>📅 {r.fecha_recordatorio?.slice(0,10)} · {r.agente_nombre}</div>
                    </div>
                  ))}
                </div>
                <div style={card}>
                  <div style={{fontSize:12,fontWeight:600,marginBottom:10,color:"var(--color-text-secondary)"}}>✅ Enviados ({recordatoriosEnviados.length})</div>
                  {recordatoriosEnviados.length===0 ? (
                    <p style={{fontSize:12,color:"var(--color-text-tertiary)",margin:0}}>Sin recordatorios enviados</p>
                  ) : recordatoriosEnviados.slice(0,8).map(r=>(
                    <div key={r.id} style={{padding:"8px 10px",borderRadius:6,border:"0.5px solid #EDE4D3",background:"var(--color-background-secondary)",marginBottom:6}}>
                      <div style={{fontSize:12,fontWeight:500}}>{r.propietario_nombre}</div>
                      <div style={{fontSize:11,color:"#44403C",marginTop:2}}>{r.asunto}</div>
                      <div style={{fontSize:10,color:"var(--color-text-tertiary)",marginTop:2}}>📅 {r.fecha_recordatorio?.slice(0,10)} · {r.agente_nombre}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>);
        })()}

        {adminTab === "app" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={card}>
              <h3 style={{ fontSize: 13, fontWeight: 500, margin: "0 0 10px" }}>Nombre de la aplicación</h3>
              <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                <input value={appName} onChange={e => setAppName(e.target.value)} placeholder="TasaApp" style={{ width: 240, boxSizing: "border-box" }} />
                <span style={{ fontSize: 12, color: "var(--color-text-secondary)" }}>Se guarda automáticamente en Supabase</span>
              </div>
            </div>
            <div style={card}>
              <h3 style={{ fontSize: 13, fontWeight: 500, margin: "0 0 4px" }}>Logo de la empresa</h3>
              <p style={{ fontSize: 12, color: "var(--color-text-secondary)", margin: "0 0 10px" }}>Grande y centrado en el login · pequeño en el header. Se guarda automáticamente.</p>
              <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                <input type="file" ref={logoRef} accept="image/*" onChange={handleLogo} style={{ display: "none" }} />
                <button onClick={() => logoRef.current?.click()} style={btn}>Subir logo</button>
                {logoUrl && <><img src={logoUrl} alt="preview" style={{ height: 44, borderRadius: 8, objectFit: "contain", border: "0.5px solid var(--color-border-tertiary)" }} /><button onClick={() => setLogoUrl(null)} style={{ fontSize: 12, color: "var(--color-text-danger)" }}>Quitar</button></>}
                {!logoUrl && <span style={{ fontSize: 12, color: "var(--color-text-tertiary)" }}>Sin logo cargado</span>}
              </div>
            </div>
            <div style={card}>
              <h3 style={{ fontSize: 13, fontWeight: 500, margin: "0 0 6px" }}>Pantalla de login</h3>
              <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", fontSize: 13, color: "var(--color-text-secondary)" }}>
                <input type="checkbox" checked={showHint} onChange={e => setShowHint(e.target.checked)} style={{ accentColor: C.primary, width: 15, height: 15 }} />
                Mostrar email y contraseña sugeridos en el login
              </label>
              <p style={{ fontSize: 11, color: "var(--color-text-tertiary)", margin: "6px 0 0" }}>Desactivá esto una vez que todos tus agentes tengan sus propias credenciales.</p>
            </div>

            <div style={card}>
              <h3 style={{ fontSize: 13, fontWeight: 500, margin: "0 0 4px" }}>Datos de contacto de la inmobiliaria</h3>
              <p style={{ fontSize: 12, color: "var(--color-text-secondary)", margin: "0 0 12px" }}>Se incluyen automáticamente al final de cada tasación o ficha que se comparte.</p>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 10 }}>
                <div>
                  <label style={{ fontSize: 11, color: "var(--color-text-secondary)", display: "block", marginBottom: 3 }}>Nombre de la inmobiliaria</label>
                  <input value={contacto.inmobiliaria} onChange={e => setContacto(p => ({ ...p, inmobiliaria: e.target.value }))} placeholder="Inmobiliaria ejemplo" style={{ width: "100%", boxSizing: "border-box" }} />
                </div>
                <div>
                  <label style={{ fontSize: 11, color: "var(--color-text-secondary)", display: "block", marginBottom: 3 }}>Teléfono</label>
                  <input value={contacto.telefono} onChange={e => setContacto(p => ({ ...p, telefono: e.target.value }))} placeholder="+54 11 1234-5678" style={{ width: "100%", boxSizing: "border-box" }} />
                </div>
                <div>
                  <label style={{ fontSize: 11, color: "var(--color-text-secondary)", display: "block", marginBottom: 3 }}>Email de contacto</label>
                  <input type="email" value={contacto.email} onChange={e => setContacto(p => ({ ...p, email: e.target.value }))} placeholder="info@inmobiliaria.com" style={{ width: "100%", boxSizing: "border-box" }} />
                </div>
                <div>
                  <label style={{ fontSize: 11, color: "var(--color-text-secondary)", display: "block", marginBottom: 3 }}>Sitio web</label>
                  <input value={contacto.web} onChange={e => setContacto(p => ({ ...p, web: e.target.value }))} placeholder="www.inmobiliaria.com" style={{ width: "100%", boxSizing: "border-box" }} />
                </div>
              </div>
              <div style={{ marginTop: 10, padding: "8px 12px", background: C.primaryBg, borderRadius: 8, fontSize: 12, color: C.primary, border: `0.5px solid ${C.primaryBorder}`, lineHeight: 1.7 }}>
                <strong>Vista previa al compartir:</strong><br />
                {contacto.inmobiliaria && `🏢 ${contacto.inmobiliaria}  `}
                {`👤 Agente: [nombre del agente]  `}
                {`📱 [teléfono del agente]  `}
                {contacto.telefono && `📞 ${contacto.telefono}  `}
                {contacto.email && `✉️ ${contacto.email}  `}
                {contacto.web && `🌐 ${contacto.web}`}
                {!contacto.inmobiliaria && !contacto.telefono && !contacto.email && !contacto.web && <span style={{ color: "var(--color-text-tertiary)" }}>Completá los campos para ver la vista previa.</span>}
              </div>
            </div>
            <div style={{ ...card, border: `0.5px solid ${C.primaryBorder}`, padding: 0, overflow: "hidden" }}>
              <div style={{ padding: "12px 16px 0", fontWeight: 600, fontSize: 13, color: C.primary }}>📄 Plantillas Word y Backend</div>
              <div style={{ padding: "12px 16px 16px" }}>
                <ConfigPlantillas
                  plantillas={plantillas}
                  setPlantillas={setPlantillas}
                  plantillasUrls={plantillasUrls}
                  setPlantillasUrls={setPlantillasUrls}
                  docFormats={docFormats}
                  setDocFormats={setDocFormats}
                  notify={msg => { setNotif({msg, type:"success"}); setTimeout(()=>setNotif(null),3200); }}
                  qualFactors={qualFactors}
                  setQualFactors={setQualFactors}
                  DEFAULT_FACTORS={DEFAULT_FACTORS}
                  mostrarFactores={false}
                  tenantId={tenantId}
                />
              </div>
            </div>
            <div style={{ ...card, background: C.primaryBg, border: `0.5px solid ${C.primaryBorder}` }}>
              <h3 style={{ fontSize: 13, fontWeight: 500, margin: "0 0 6px", color: C.primary }}>Copia de seguridad</h3>
              <p style={{ fontSize: 12, color: "var(--color-text-secondary)", margin: "0 0 10px", lineHeight: 1.6 }}>Descargá todos los datos como archivo JSON. Podés mandarlo por Gmail o WhatsApp como respaldo, o restaurarlo en otro dispositivo.</p>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 8 }}>
                <button onClick={exportData} style={btn}>⬇ Descargar backup</button>
                <button onClick={() => importRef.current?.click()} style={{ ...btn, background: "var(--color-background-secondary)", color: "var(--color-text-primary)", border: "0.5px solid var(--color-border-secondary)" }}>⬆ Restaurar backup</button>
                <input type="file" ref={importRef} accept=".json" onChange={importData} style={{ display: "none" }} />
              </div>
              {impErr && <p style={{ fontSize: 12, color: "var(--color-text-danger)", margin: "0 0 8px" }}>{impErr}</p>}
            </div>
            <div style={{ ...card, border: "0.5px solid var(--color-border-danger)" }}>
              <h3 style={{ fontSize: 13, fontWeight: 500, margin: "0 0 6px", color: "var(--color-text-danger)" }}>Zona de peligro</h3>
              <p style={{ fontSize: 12, color: "var(--color-text-secondary)", margin: "0 0 10px" }}>Restablece todos los datos a los valores iniciales. No se puede deshacer.</p>
              <button onClick={resetData} style={{ fontSize: 12, padding: "6px 14px", background: "var(--color-background-danger)", color: "var(--color-text-danger)", border: "0.5px solid var(--color-border-danger)", borderRadius: 6, cursor: "pointer" }}>Restablecer todo</button>
            </div>
          </div>
        )}
      </div>
        </div>{/* page-content */}
      </div>{/* alq-main */}
    </div>
  );

  // ── AYUDA ──────────────────────────────────────────────────
  if (screen === "help") return (
    <div className="alq-shell">
      <TasSidebar agent={agent} screen={navScreen} onNav={setScreen} onExit={onExit} mobileOpen={mobileOpen} onClose={() => setMobileOpen(false)} />
      <div className="alq-main">
        <TasTopBarMobile onMenuOpen={() => setMobileOpen(true)} screen={navScreen} onAgenda={() => setAgendaOpen(true)} />
        <div className="page-content">
      <div style={{ ...inner, maxWidth: 820 }}>
        <PageHeader
          titulo="Centro de ayuda"
          acciones={
            <div style={{ display: "flex", gap: 8 }}>
              {["tutorial", "formulas"].map(t => <button key={t} onClick={() => setHelpTab(t)} style={tabBtn(helpTab === t)}>{t === "tutorial" ? "Tutorial" : "Fórmulas"}</button>)}
            </div>
          }
        />
        <div style={{ marginTop: 14 }} />
        {helpTab === "tutorial" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {[
              { title: "¿Cómo ingresar? (nuevos usuarios)", steps: ["Solo un administrador puede crear usuarios. Pedile al admin que cree tu cuenta desde Admin → Agentes → + Agregar.", "Una vez que tengas email y contraseña, ingresás en la pantalla de login.", "Si olvidás la contraseña, el administrador puede cambiártela desde el panel."] },
              { title: "Hacer una tasación", steps: ["Menú → 'Nueva tasación'.", "Completá dirección, barrio, tipología y superficies. No pongas precio — eso es lo que vas a calcular.", "En el paso 2 filtrá por barrio y tildá los comparables que quieras usar.", "Al tildar una propiedad podés ajustar sus ponderaciones para esta tasación sin modificar la base.", "Hacé clic en 'Calcular tasación' → verás valor calculado, +10% y +20%.", "Compartí con el botón 'Compartir tasación' (WhatsApp, mail, etc.).", "Guardá la tasación — queda en tu historial y en la base de datos."] },
              { title: "Agregar una propiedad", steps: ["Menú → 'Agregar propiedad'.", "Completá dirección, barrio, tipología, precio, superficies y características.", "Ponderá las 7 variables de calificación — son importantes para comparaciones precisas.", "Guardá. Queda disponible como comparable en futuras tasaciones."] },
              { title: "Base de datos y filtros", steps: ["Menú → 'Ver base de datos'.", "Filtrá por barrio, tipología, fuente (Tokko / Manual) o ciudad. Podés combinar todos los filtros a la vez.", "Botón 'Limpiar filtros' para ver todo de nuevo.", "Cada propiedad muestra un badge verde 'Tokko' o gris 'Manual' según su origen.", "Pestañas: Lista / Mapa / Estadísticas.", "En Lista: editá o eliminá (solo admins). Tildá varias y compartí sus fichas.", "En Mapa: pines sobre OpenStreetMap. Los rojos son los seleccionados.", "En Estadísticas: los números responden a los filtros activos. Si filtrás por Palermo, las estadísticas son solo de Palermo."] },
              { title: "Importar desde Tokko Broker", steps: ["En la base de datos, el botón '⬇ Importar desde Tokko' trae todas las propiedades disponibles de tu cuenta.", "Las propiedades ya cargadas se saltan automáticamente para no duplicar.", "Las coordenadas GPS de Tokko se cargan al mapa directamente, sin necesidad de geocodificar.", "Si Tokko no tiene el dato de superficie para una propiedad, aparece ⚠ en los campos correspondientes. Podés completarlos con 'Editar'."] },
              { title: "Contactos Tokko", steps: ["Desde el menú o desde la base de datos, tocá 'Contactos Tokko'.", "Se importan propietarios e interesados desde tu cuenta de Tokko.", "Cada contacto muestra sus propiedades asociadas con precio y ubicación.", "Podés hacer clic en 'Ver estadísticas' en cada propiedad para ver visitas, consultas y favoritos.", "Usá los filtros para buscar por nombre, email, teléfono o tipo (propietario/interesado).", "El botón '↻ Actualizar contactos' trae los datos más recientes de Tokko."] },
              { title: "Sincronización en tiempo real", steps: ["La app usa Supabase Realtime para sincronizar cambios instantáneamente.", "Cuando el punto verde 'En vivo' aparece en el menú, cualquier cambio que haga otro agente aparece en tu pantalla en menos de 1 segundo automáticamente.", "Si ves 'Sin conexión' (punto rojo), la app intentará reconectarse sola cada 5 segundos.", "El botón '↻ Forzar actualización' sirve para recargar manualmente si lo necesitás.", "Los datos se cargan siempre al iniciar sesión."] },
              { title: "Compartir información", steps: ["Al tocar 'Compartir' en cualquier propiedad o tasación, se abre un panel con checkboxes.", "Elegís exactamente qué incluir: datos generales, superficies, valor m², resultado de tasación, comentarios y datos de contacto.", "Después de elegir, el botón 'Enviar' comparte solo lo seleccionado.", "En Android/iOS se abre el menú nativo (WhatsApp, mail, etc.). En PC copia al portapapeles."] },
              { title: "Compartir información", steps: ["En resultado de tasación: botón 'Compartir tasación'.", "En base de datos: botón 'Ficha' por propiedad, o seleccioná varias y usá 'Compartir (N)'.", "En historial: botón de compartir en cada tasación.", "En Android/iOS se abre el menú nativo. En PC copia al portapapeles."] },
              ...(isAdmin ? [
                { title: "Gestión de agentes (Admin)", steps: ["Admin → Agentes → completá los datos → + Agregar.", "Para editar hacé clic en 'Editar'.", "Para cambiar el rol usá '→ Admin' o '→ Agente'.", "Para desactivar temporalmente usá 'Desactivar'.", "Para eliminar usá 'Eliminar'."] },
                { title: "Configuración (Admin)", steps: ["Admin → Configuración.", "Nombre de la app: se actualiza al instante y se guarda en Supabase.", "Logo: subí una imagen — aparece en el login (grande) y en el header (pequeño).", "Pantalla de login: desactivá el hint de credenciales cuando todos los agentes tengan su cuenta.", "Backup: descargá un JSON con todos los datos. Mandalo por Gmail o WhatsApp como respaldo."] }
              ] : [])
            ].map(({ title, steps }) => (
              <div key={title} style={card}>
                <h3 style={{ fontSize: 13, fontWeight: 500, margin: "0 0 9px", color: C.primary }}>{title}</h3>
                <ol style={{ margin: 0, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 5 }}>
                  {steps.map((s, i) => <li key={i} style={{ fontSize: 12, color: "var(--color-text-secondary)", lineHeight: 1.5 }}>{s}</li>)}
                </ol>
              </div>
            ))}
          </div>
        )}
        {helpTab === "formulas" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {[
              { t: "1. Superficie comparable", f: "Sup. comp. = Cubierta + Semicubierta×0.5 + Descubierta×0.2 + Balcón×0.33", e: "No todas las superficies valen igual. Cubierta=100%, Semicubierta=50%, Descubierta=20%, Balcón=33%. Esta superficie se usa para los cálculos. La 'Sup. Total real' es informativa para el cliente." },
              { t: "2. Valor del m² de cada comparable", f: "Val m² = Precio / Superficie comparable", e: "Divide el precio de venta por la superficie comparable. Resultado: valor real del m² de mercado para esa propiedad." },
              { t: "3. Factor total de ponderación", f: "Factor total = suma de los 7 factores de calificación", e: "Muy inferior −5%, Inferior −2.5%, Normal 0%, Superior +2.5%, Muy superior +5%. Usás esto para reflejar diferencias entre el comparable y la propiedad que tasás." },
              { t: "4. Valor del m² comparable ajustado", f: "Val m² comp. = Val m² × (1 + Factor total)", e: "Ajusta el m² del comparable. Si vale USD 2.000/m² y tiene factor +5%, su m² ajustado es USD 2.100/m²." },
              { t: "5. Valor promedio del m² comparable", f: "Val m² promedio = promedio de todos los Val m² comp. seleccionados", e: "Promedio aritmético de los m² ajustados de todos los comparables elegidos. Representa el valor de mercado del m² para la propiedad a tasar." },
              { t: "6. Valor de la propiedad calculado", f: "Valor = Val m² promedio × Superficie total real", e: "Multiplica el m² promedio ajustado por la superficie total real. +10% = precio inicial de publicación razonable. +20% = techo de negociación agresiva." },
            ].map(({ t, f, e }) => (
              <div key={t} style={card}>
                <h3 style={{ fontSize: 13, fontWeight: 500, margin: "0 0 7px", color: C.primary }}>{t}</h3>
                <div style={{ background: C.primaryBg, border: `0.5px solid ${C.primaryBorder}`, borderRadius: 7, padding: "7px 12px", marginBottom: 7, fontFamily: "monospace", fontSize: 12, color: C.primaryDark || C.primary }}>{f}</div>
                <p style={{ fontSize: 12, color: "var(--color-text-secondary)", margin: 0, lineHeight: 1.6 }}>{e}</p>
              </div>
            ))}
          </div>
        )}
      </div>
        </div>{/* page-content */}
      </div>{/* alq-main */}
    </div>
  );

  return null;
}

// ═══════════════════════════════════════════════════════════════
// MÓDULO DE ALQUILERES
// ═══════════════════════════════════════════════════════════════

const ALQ_INDICES = {
  ICL: {
    "2024-09":3.52,"2024-10":3.81,"2024-11":4.12,"2024-12":3.88,
    "2025-01":4.12,"2025-02":4.45,"2025-03":3.97,"2025-04":4.23,
    "2025-05":4.01,"2025-06":3.89,"2025-07":4.34,"2025-08":4.56,
    "2025-09":4.78,"2025-10":5.12,"2025-11":4.89,"2025-12":4.67,
    "2026-01":5.23,"2026-02":4.91,"2026-03":5.04,"2026-04":4.78,
    "2026-05":3.80, // Fuente: BCRA (publicado ~21/05/2026) — actualizar cuando se confirme el valor mensual oficial
  },
  IPC: {
    "2024-09":3.50,"2024-10":2.40,"2024-11":2.40,"2024-12":2.70,
    "2025-01":2.90,"2025-02":2.40,"2025-03":3.70,"2025-04":3.10,
    "2025-05":3.30,"2025-06":3.20,"2025-07":3.50,"2025-08":3.80,
    "2025-09":3.60,"2025-10":3.90,"2025-11":3.70,"2025-12":3.40,
    "2026-01":3.80,"2026-02":3.20,"2026-03":2.90,"2026-04":2.70,
    // IPC mayo 2026: se publica ~13/06/2026 — agregar cuando el INDEC lo difunda
  },
};


// ─── Exportación del módulo ────────────────────────────────────────────────────
// TasaAppInner recibe { agent: initialAgent, onExit, config }
// config puede incluir logoUrl, appName en el futuro (Fase 2)
export default function ModuloTasaciones({ agent, onExit, config = {}, whatsappHabilitado = true, sharedState = {}, onEvent = () => {} }) {
  const { tokkoKey = null, backendUrl = null, tenantId = null } = config;
  const [agendaOpen, setAgendaOpen] = useState(false);
  return (
    <>
      <TasaAppInner
        onExit={onExit}
        initialAgent={agent}
        whatsappHabilitado={whatsappHabilitado}
        sharedState={sharedState}
        onEvent={onEvent}
        tokkoKey={tokkoKey}
        backendUrl={backendUrl}
        tenantId={tenantId}
        agendaOpen={agendaOpen}
        setAgendaOpen={setAgendaOpen}
      />
      {agendaOpen && tenantId && (
        <RecordatoriosPanel
          tenantId={tenantId}
          agentEmail={agent?.email}
          agentNombre={agent?.name}
          agentTgId={agent?.telegram_chat_id || null}
          moduloOrigen="tasaciones"
          backendUrl={backendUrl}
          onClose={() => setAgendaOpen(false)}
        />
      )}
    </>
  );
}
