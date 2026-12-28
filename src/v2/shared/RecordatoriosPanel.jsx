/**
 * RecordatoriosPanel.jsx — Panel de agenda / recordatorios
 * ─────────────────────────────────────────────────────────────
 * Componente reutilizable para ModuloTasaciones y ModuloAlquileres.
 * Props:
 *   tenantId      — uuid del tenant activo
 *   agentEmail    — email del agente logueado
 *   agentNombre   — nombre del agente logueado
 *   agentTgId     — telegram_chat_id del agente (null si no vinculado)
 *   moduloOrigen  — 'tasaciones' | 'alquileres' | 'agenteIA'
 *   onClose       — fn para cerrar el panel
 *   backendUrl    — URL del backend en Render
 */

import { useState, useEffect, useCallback } from "react";

// ─── Constantes ───────────────────────────────────────────────
const SB_URL = "https://sjsrdprjriwuefasmqjz.supabase.co";
const SB_KEY = "sb_publishable_s4maUZCAkBrxd2CC_rcskg_ao0bFJmP";

const ESTADO_STYLE = {
  pendiente:  { bg: "#fef3c7", color: "#92400e", dot: "#f59e0b", label: "Pendiente" },
  enviado:    { bg: "#d1fae5", color: "#065f46", dot: "#10b981", label: "Enviado" },
  cancelado:  { bg: "#f3f4f6", color: "#6b7280", dot: "#9ca3af", label: "Cancelado" },
};

const DIAS_SEMANA = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
const MESES = ["Enero","Febrero","Marzo","Abril","Mayo","Junio","Julio","Agosto","Septiembre","Octubre","Noviembre","Diciembre"];

// ─── Helpers ──────────────────────────────────────────────────
async function sbFetch(path, opts = {}) {
  const res = await fetch(`${SB_URL}/rest/v1/${path}`, {
    ...opts,
    headers: {
      "apikey": SB_KEY,
      "Authorization": `Bearer ${SB_KEY}`,
      "Content-Type": "application/json",
      "Prefer": opts.prefer || "return=representation",
      ...(opts.headers || {}),
    },
  });
  if (!res.ok) { const e = await res.text(); throw new Error(e); }
  const t = await res.text();
  return t ? JSON.parse(t) : [];
}

function formatFechaLocal(date) {
  // YYYY-MM-DD en zona local
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function fechaHoraISO(fechaStr, horaStr) {
  // Combina "2026-06-15" + "08:00" → ISO string en zona local
  return new Date(`${fechaStr}T${horaStr}:00`).toISOString();
}

function formatFechaDisplay(isoStr) {
  if (!isoStr) return "";
  const d = new Date(isoStr);
  return d.toLocaleDateString("es-AR", { weekday: "short", day: "2-digit", month: "short", year: "numeric" });
}

function formatHoraDisplay(isoStr) {
  if (!isoStr) return "";
  const d = new Date(isoStr);
  return d.toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" });
}

// ─── Formulario de nuevo recordatorio ────────────────────────
function FormRecordatorio({ tenantId, agentEmail, agentNombre, agentTgId, moduloOrigen, onGuardado, onCancel, fechaInicial }) {
  const hoy = formatFechaLocal(new Date());
  const [form, setForm] = useState({
    destino_nombre:  "",
    destino_email:   "",
    propietario_telefono: "",
    asunto:          "",
    mensaje_personalizado: "",
    fecha:           fechaInicial || hoy,
    hora:            "08:00",
    canal_email:     true,
    canal_telegram:  !!agentTgId,
    modulo:          moduloOrigen || "tasaciones",
  });
  const [guardando, setGuardando] = useState(false);
  const [error, setError]         = useState(null);

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  const handleGuardar = async () => {
    if (!form.destino_nombre.trim()) return setError("El nombre del destinatario es obligatorio.");
    if (!form.asunto.trim())         return setError("El asunto es obligatorio.");
    if (!form.fecha)                  return setError("La fecha es obligatoria.");
    setError(null);
    setGuardando(true);
    try {
      const fechaEnvioISO = fechaHoraISO(form.fecha, form.hora);
      const payload = {
        tenant_id:            tenantId,
        agente_id:            agentEmail,
        agente_nombre:        agentNombre,
        agente_email:         agentEmail,
        agente_tg_id:         agentTgId || null,
        propietario_nombre:   form.destino_nombre,
        propietario_email:    form.destino_email || null,
        propietario_telefono: form.propietario_telefono || null,
        destino_email:        form.destino_email || null,
        asunto:               form.asunto,
        mensaje_personalizado: form.mensaje_personalizado || null,
        fecha_envio:          fechaEnvioISO,
        hora_envio:           form.hora + ":00",
        estado:               "pendiente",
        canal:                "email",
        canal_email:          form.canal_email,
        canal_telegram:       form.canal_telegram && !!agentTgId,
        enviado_email:        false,
        enviado_tg:           false,
        modulo:               form.modulo,
      };
      await sbFetch("tas_recordatorios", { method: "POST", body: JSON.stringify(payload) });
      onGuardado();
    } catch(e) {
      setError("Error al guardar: " + e.message);
    } finally {
      setGuardando(false);
    }
  };

  const inp = {
    width: "100%", boxSizing: "border-box", padding: "9px 12px",
    border: "1.5px solid #e5e7eb", borderRadius: 8, fontSize: 13,
    outline: "none", color: "#222", background: "white",
    fontFamily: "inherit",
  };
  const lbl = { fontSize: 11, fontWeight: 700, color: "#6b7280", textTransform: "uppercase", letterSpacing: "0.4px", marginBottom: 4, display: "block" };

  return (
    <div style={{ padding: "1.25rem 1.5rem" }}>
      <div style={{ fontWeight: 700, fontSize: 16, color: "#790202", marginBottom: 20 }}>
        🔔 Nuevo recordatorio
      </div>

      {error && (
        <div style={{ background: "#fef2f2", border: "1px solid #fca5a5", borderRadius: 8, padding: "8px 12px", color: "#991b1b", fontSize: 13, marginBottom: 14 }}>
          {error}
        </div>
      )}

      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        {/* Destino */}
        <div>
          <label style={lbl}>Nombre del destinatario *</label>
          <input style={inp} value={form.destino_nombre} onChange={e => set("destino_nombre", e.target.value)} placeholder="Ej: Juan Pérez" />
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <div>
            <label style={lbl}>Email del destinatario</label>
            <input style={inp} type="email" value={form.destino_email} onChange={e => set("destino_email", e.target.value)} placeholder="email@ejemplo.com" />
          </div>
          <div>
            <label style={lbl}>Teléfono (WhatsApp)</label>
            <input style={inp} value={form.propietario_telefono} onChange={e => set("propietario_telefono", e.target.value)} placeholder="+54 9 11 ..." />
          </div>
        </div>

        {/* Asunto y mensaje */}
        <div>
          <label style={lbl}>Asunto *</label>
          <input style={inp} value={form.asunto} onChange={e => set("asunto", e.target.value)} placeholder="Ej: Seguimiento visita propiedad Salta 400" />
        </div>

        <div>
          <label style={lbl}>Mensaje</label>
          <textarea
            value={form.mensaje_personalizado}
            onChange={e => set("mensaje_personalizado", e.target.value)}
            rows={4}
            placeholder="Escribí el texto del email que recibirá el destinatario..."
            style={{ ...inp, resize: "vertical", lineHeight: 1.6 }}
          />
        </div>

        {/* Fecha y hora */}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <div>
            <label style={lbl}>Fecha de envío *</label>
            <input style={inp} type="date" value={form.fecha} min={hoy} onChange={e => set("fecha", e.target.value)} />
          </div>
          <div>
            <label style={lbl}>Hora de envío</label>
            <input style={inp} type="time" value={form.hora} onChange={e => set("hora", e.target.value)} />
            <div style={{ fontSize: 11, color: "#9ca3af", marginTop: 3 }}>Default: 08:00 si no aclarás</div>
          </div>
        </div>

        {/* Canales */}
        <div>
          <label style={lbl}>Canales de notificación</label>
          <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
            <label style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 13, cursor: "pointer" }}>
              <input type="checkbox" checked={form.canal_email} onChange={e => set("canal_email", e.target.checked)} style={{ width: 15, height: 15 }} />
              ✉️ Email automático al destinatario
            </label>
            <label style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 13, cursor: agentTgId ? "pointer" : "not-allowed", opacity: agentTgId ? 1 : 0.45 }}
              title={!agentTgId ? "Vinculá tu Telegram en perfil para activar este canal" : ""}>
              <input type="checkbox" checked={form.canal_telegram && !!agentTgId} disabled={!agentTgId} onChange={e => set("canal_telegram", e.target.checked)} style={{ width: 15, height: 15 }} />
              📱 Aviso por Telegram (con texto para copiar a WA)
            </label>
          </div>
          {!agentTgId && (
            <div style={{ fontSize: 11, color: "#f59e0b", marginTop: 5 }}>
              ⚠️ Telegram no vinculado — el aviso llegará solo por email
            </div>
          )}
        </div>

        {/* Botones */}
        <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 6 }}>
          <button onClick={onCancel} style={{ padding: "9px 18px", borderRadius: 8, border: "1.5px solid #e5e7eb", background: "white", color: "#555", fontSize: 13, cursor: "pointer", fontWeight: 500 }}>
            Cancelar
          </button>
          <button onClick={handleGuardar} disabled={guardando} style={{ padding: "9px 22px", borderRadius: 8, border: "none", background: "#790202", color: "white", fontSize: 13, cursor: "pointer", fontWeight: 700, opacity: guardando ? 0.7 : 1 }}>
            {guardando ? "Guardando…" : "Guardar recordatorio"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Vista Calendario ─────────────────────────────────────────
function VistaCalendario({ recordatorios, mesActual, onCambiarMes, onClickDia, onNuevo }) {
  const año = mesActual.getFullYear();
  const mes  = mesActual.getMonth();

  const primerDia     = new Date(año, mes, 1).getDay();
  const diasEnMes     = new Date(año, mes + 1, 0).getDate();
  const hoyStr        = formatFechaLocal(new Date());

  // Agrupar recordatorios por fecha local
  const recPorDia = {};
  recordatorios.forEach(r => {
    if (!r.fecha_envio) return;
    const d = new Date(r.fecha_envio);
    const key = formatFechaLocal(d);
    if (!recPorDia[key]) recPorDia[key] = [];
    recPorDia[key].push(r);
  });

  const celdas = [];
  // Celdas vacías antes del primer día
  for (let i = 0; i < primerDia; i++) celdas.push(null);
  // Días del mes
  for (let d = 1; d <= diasEnMes; d++) celdas.push(d);

  return (
    <div style={{ padding: "1rem 1.25rem" }}>
      {/* Header mes */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
        <button onClick={() => onCambiarMes(-1)} style={{ background: "none", border: "1px solid #e5e7eb", borderRadius: 8, padding: "5px 12px", cursor: "pointer", fontSize: 16, color: "#555" }}>‹</button>
        <div style={{ fontWeight: 700, fontSize: 15, color: "#222" }}>{MESES[mes]} {año}</div>
        <button onClick={() => onCambiarMes(1)}  style={{ background: "none", border: "1px solid #e5e7eb", borderRadius: 8, padding: "5px 12px", cursor: "pointer", fontSize: 16, color: "#555" }}>›</button>
      </div>

      {/* Grilla días semana */}
      <div className="alq-cal-week-grid" style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 4, marginBottom: 6 }}>
        {DIAS_SEMANA.map(d => (
          <div key={d} style={{ textAlign: "center", fontSize: 11, fontWeight: 700, color: "#9ca3af", padding: "4px 0" }}>{d}</div>
        ))}
      </div>

      {/* Grilla celdas */}
      <div className="alq-cal-week-grid" style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 4 }}>
        {celdas.map((dia, i) => {
          if (!dia) return <div key={`e-${i}`} />;
          const fechaStr = `${año}-${String(mes + 1).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
          const recs     = recPorDia[fechaStr] || [];
          const esHoy    = fechaStr === hoyStr;
          const tienePend = recs.some(r => r.estado === "pendiente");

          return (
            <div
              key={fechaStr}
              onClick={() => onClickDia(fechaStr, recs)}
              style={{
                minHeight: 52, borderRadius: 8, padding: "5px 4px 4px",
                background: esHoy ? "#fff5f5" : "white",
                border: esHoy ? "2px solid #790202" : "1.5px solid #f0f0f0",
                cursor: "pointer",
                transition: "all 0.1s",
                position: "relative",
              }}
              onMouseEnter={e => e.currentTarget.style.background = esHoy ? "#fff0f0" : "#f9fafb"}
              onMouseLeave={e => e.currentTarget.style.background = esHoy ? "#fff5f5" : "white"}
            >
              <div style={{ fontSize: 12, fontWeight: esHoy ? 800 : 500, color: esHoy ? "#790202" : "#374151", textAlign: "center" }}>{dia}</div>
              {recs.length > 0 && (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 2, justifyContent: "center", marginTop: 3 }}>
                  {recs.slice(0, 3).map((r, ri) => {
                    const st = ESTADO_STYLE[r.estado] || ESTADO_STYLE.pendiente;
                    return <div key={ri} style={{ width: 7, height: 7, borderRadius: "50%", background: st.dot }} />;
                  })}
                  {recs.length > 3 && <div style={{ fontSize: 9, color: "#9ca3af" }}>+{recs.length - 3}</div>}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Botón nuevo */}
      <button
        onClick={onNuevo}
        style={{ marginTop: 18, width: "100%", padding: "10px", background: "#790202", color: "white", border: "none", borderRadius: 10, fontSize: 13, fontWeight: 700, cursor: "pointer" }}
      >
        + Nuevo recordatorio
      </button>
    </div>
  );
}

// ─── Vista Lista ──────────────────────────────────────────────
function VistaLista({ recordatorios, onNuevo, onCancelar }) {
  const [filtro, setFiltro] = useState("pendiente");

  const filtrados = filtro === "todos" ? recordatorios : recordatorios.filter(r => r.estado === filtro);

  return (
    <div style={{ padding: "1rem 1.25rem" }}>
      {/* Filtros */}
      <div style={{ display: "flex", gap: 6, marginBottom: 14, flexWrap: "wrap" }}>
        {["todos", "pendiente", "enviado", "cancelado"].map(f => (
          <button key={f} onClick={() => setFiltro(f)} style={{
            padding: "4px 12px", borderRadius: 20, fontSize: 12, cursor: "pointer", border: "none",
            fontWeight: filtro === f ? 700 : 400,
            background: filtro === f ? "#790202" : "#f5f5f5",
            color: filtro === f ? "white" : "#555",
          }}>
            {f === "todos" ? `Todos (${recordatorios.length})` : f === "pendiente" ? `Pendientes (${recordatorios.filter(r=>r.estado==="pendiente").length})` : f === "enviado" ? "Enviados" : "Cancelados"}
          </button>
        ))}
      </div>

      {/* Lista */}
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {filtrados.length === 0 ? (
          <div style={{ textAlign: "center", padding: "2rem", color: "#bbb", fontSize: 13 }}>No hay recordatorios {filtro !== "todos" ? `en estado "${filtro}"` : ""}.</div>
        ) : (
          filtrados.map(r => {
            const st = ESTADO_STYLE[r.estado] || ESTADO_STYLE.pendiente;
            return (
              <div key={r.id} style={{ background: "white", border: "1.5px solid #f0f0f0", borderRadius: 10, padding: "0.85rem 1rem", display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
                <div style={{ flex: 1 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
                    <div style={{ width: 8, height: 8, borderRadius: "50%", background: st.dot, flexShrink: 0 }} />
                    <div style={{ fontWeight: 600, fontSize: 13, color: "#222" }}>{r.asunto}</div>
                  </div>
                  <div style={{ fontSize: 12, color: "#666", marginBottom: 3 }}>
                    Para: <strong>{r.propietario_nombre}</strong>
                    {r.destino_email || r.propietario_email ? ` · ${r.destino_email || r.propietario_email}` : ""}
                  </div>
                  {r.mensaje_personalizado && (
                    <div style={{ fontSize: 12, color: "#888", fontStyle: "italic", marginBottom: 3, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: 320 }}>
                      "{r.mensaje_personalizado}"
                    </div>
                  )}
                  <div style={{ fontSize: 11, color: "#9ca3af", display: "flex", gap: 10 }}>
                    <span>📅 {formatFechaDisplay(r.fecha_envio)} {formatHoraDisplay(r.fecha_envio)}</span>
                    <span>{r.canal_email ? "✉️" : ""} {r.canal_telegram ? "📱" : ""}</span>
                  </div>
                </div>
                <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 6 }}>
                  <span style={{ fontSize: 11, background: st.bg, color: st.color, borderRadius: 10, padding: "2px 8px", fontWeight: 600, whiteSpace: "nowrap" }}>{st.label}</span>
                  {r.estado === "pendiente" && (
                    <button
                      onClick={() => onCancelar(r.id)}
                      style={{ fontSize: 11, color: "#9ca3af", background: "none", border: "1px solid #e5e7eb", borderRadius: 6, padding: "2px 8px", cursor: "pointer" }}
                    >
                      Cancelar
                    </button>
                  )}
                  {r.propietario_telefono && (
                    <a href={`https://wa.me/54${r.propietario_telefono.replace(/\D/g,"")}${r.mensaje_personalizado ? `?text=${encodeURIComponent(r.mensaje_personalizado)}` : ""}`} target="_blank" rel="noreferrer"
                      style={{ fontSize: 11, color: "#25d366", textDecoration: "none", border: "1px solid #d1fae5", borderRadius: 6, padding: "2px 8px" }}>
                      💬 WA
                    </a>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      <button onClick={onNuevo} style={{ marginTop: 14, width: "100%", padding: "10px", background: "#790202", color: "white", border: "none", borderRadius: 10, fontSize: 13, fontWeight: 700, cursor: "pointer" }}>
        + Nuevo recordatorio
      </button>
    </div>
  );
}

// ─── Modal detalle de día ─────────────────────────────────────
function ModalDia({ fecha, recordatorios, onClose, onNuevo, onCancelar }) {
  const d = new Date(fecha + "T12:00:00");
  const titulo = d.toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long" });

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.4)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 9999, padding: "1rem" }}
      onClick={onClose}>
      <div style={{ background: "white", borderRadius: 16, padding: "1.5rem", width: "100%", maxWidth: 460, maxHeight: "80vh", overflow: "auto", boxShadow: "0 20px 60px rgba(0,0,0,0.2)" }}
        onClick={e => e.stopPropagation()}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <div style={{ fontWeight: 700, fontSize: 15, color: "#222", textTransform: "capitalize" }}>📅 {titulo}</div>
          <button onClick={onClose} style={{ background: "none", border: "none", cursor: "pointer", fontSize: 20, color: "#9ca3af" }}>✕</button>
        </div>

        {recordatorios.length === 0 ? (
          <div style={{ textAlign: "center", color: "#bbb", fontSize: 13, padding: "1rem 0" }}>Sin recordatorios este día.</div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 12 }}>
            {recordatorios.map(r => {
              const st = ESTADO_STYLE[r.estado] || ESTADO_STYLE.pendiente;
              return (
                <div key={r.id} style={{ background: "#f9fafb", border: "1px solid #e5e7eb", borderRadius: 8, padding: "0.75rem" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                    <div style={{ fontWeight: 600, fontSize: 13, color: "#222", marginBottom: 2 }}>{r.asunto}</div>
                    <span style={{ fontSize: 10, background: st.bg, color: st.color, borderRadius: 8, padding: "2px 6px", fontWeight: 700, marginLeft: 8, flexShrink: 0 }}>{st.label}</span>
                  </div>
                  <div style={{ fontSize: 12, color: "#666" }}>Para: {r.propietario_nombre} · {formatHoraDisplay(r.fecha_envio)}</div>
                  {r.mensaje_personalizado && <div style={{ fontSize: 12, color: "#888", fontStyle: "italic", marginTop: 3 }}>"{r.mensaje_personalizado}"</div>}
                  <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
                    {r.propietario_telefono && (
                      <a href={`https://wa.me/54${r.propietario_telefono.replace(/\D/g,"")}${r.mensaje_personalizado ? `?text=${encodeURIComponent(r.mensaje_personalizado)}` : ""}`}
                        target="_blank" rel="noreferrer"
                        style={{ fontSize: 11, color: "#25d366", border: "1px solid #d1fae5", borderRadius: 6, padding: "2px 8px", textDecoration: "none" }}>
                        💬 Enviar WA
                      </a>
                    )}
                    {r.estado === "pendiente" && (
                      <button onClick={() => onCancelar(r.id)} style={{ fontSize: 11, color: "#9ca3af", background: "none", border: "1px solid #e5e7eb", borderRadius: 6, padding: "2px 8px", cursor: "pointer" }}>
                        Cancelar
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <button onClick={() => { onClose(); onNuevo(fecha); }}
          style={{ width: "100%", padding: "9px", background: "#790202", color: "white", border: "none", borderRadius: 8, fontSize: 13, fontWeight: 700, cursor: "pointer" }}>
          + Agregar recordatorio para este día
        </button>
      </div>
    </div>
  );
}

// ─── Componente principal ─────────────────────────────────────
export default function RecordatoriosPanel({ tenantId, agentEmail, agentNombre, agentTgId, moduloOrigen, onClose, backendUrl }) {
  const [vista,          setVista]          = useState("calendario"); // "calendario" | "lista" | "form"
  const [recordatorios,  setRecordatorios]  = useState([]);
  const [cargando,       setCargando]       = useState(true);
  const [mesActual,      setMesActual]      = useState(() => { const h = new Date(); return new Date(h.getFullYear(), h.getMonth(), 1); });
  const [diaModal,       setDiaModal]       = useState(null); // { fecha, recs }
  const [fechaInicialForm, setFechaInicialForm] = useState(null);
  const [error,          setError]          = useState(null);

  const cargar = useCallback(async () => {
    if (!tenantId) return;
    setCargando(true);
    try {
      const data = await sbFetch(`tas_recordatorios?tenant_id=eq.${tenantId}&order=fecha_envio.asc&limit=200`);
      setRecordatorios(data);
    } catch(e) {
      setError("Error al cargar recordatorios: " + e.message);
    } finally {
      setCargando(false);
    }
  }, [tenantId]);

  useEffect(() => { cargar(); }, [cargar]);

  const cancelarRecordatorio = async (id) => {
    try {
      await sbFetch(`tas_recordatorios?id=eq.${id}`, { method: "PATCH", body: JSON.stringify({ estado: "cancelado" }) });
      setRecordatorios(prev => prev.map(r => r.id === id ? { ...r, estado: "cancelado" } : r));
      setDiaModal(null);
    } catch(e) {
      setError("Error al cancelar: " + e.message);
    }
  };

  const cambiarMes = (delta) => {
    setMesActual(m => new Date(m.getFullYear(), m.getMonth() + delta, 1));
  };

  const abrirNuevoConFecha = (fechaStr) => {
    setFechaInicialForm(fechaStr);
    setVista("form");
  };

  const pendientesHoy = recordatorios.filter(r => {
    if (r.estado !== "pendiente") return false;
    const hoy = formatFechaLocal(new Date());
    return r.fecha_envio?.startsWith(hoy);
  }).length;

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", display: "flex", alignItems: "flex-end", justifyContent: "flex-end", zIndex: 8000, padding: "1rem" }}
      onClick={onClose}>
      <div
        style={{ background: "#f8f9fa", borderRadius: 18, width: "100%", maxWidth: 480, maxHeight: "92vh", display: "flex", flexDirection: "column", boxShadow: "0 24px 80px rgba(0,0,0,0.25)", overflow: "hidden" }}
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div style={{ background: "#790202", padding: "1rem 1.25rem", display: "flex", justifyContent: "space-between", alignItems: "center", flexShrink: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            {vista !== "calendario" && (
              <button onClick={() => setVista("calendario")} style={{ background: "rgba(255,255,255,0.2)", border: "none", borderRadius: 6, color: "white", padding: "4px 8px", cursor: "pointer", fontSize: 16 }}>‹</button>
            )}
            <div>
              <div style={{ color: "white", fontWeight: 700, fontSize: 15 }}>
                {vista === "calendario" ? "🗓 Agenda" : vista === "lista" ? "📋 Lista" : "🔔 Nuevo recordatorio"}
              </div>
              {pendientesHoy > 0 && vista === "calendario" && (
                <div style={{ color: "rgba(255,255,255,0.8)", fontSize: 11 }}>{pendientesHoy} recordatorio{pendientesHoy > 1 ? "s" : ""} para hoy</div>
              )}
            </div>
          </div>
          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
            {vista === "calendario" && (
              <button onClick={() => setVista("lista")} style={{ background: "rgba(255,255,255,0.2)", border: "none", borderRadius: 6, color: "white", padding: "5px 10px", fontSize: 11, cursor: "pointer", fontWeight: 600 }}>
                ☰ Lista
              </button>
            )}
            <button onClick={onClose} style={{ background: "rgba(255,255,255,0.2)", border: "none", borderRadius: 6, color: "white", padding: "5px 9px", cursor: "pointer", fontSize: 17, lineHeight: 1 }}>✕</button>
          </div>
        </div>

        {/* Error */}
        {error && (
          <div style={{ padding: "8px 1.25rem", background: "#fef2f2", color: "#991b1b", fontSize: 12, flexShrink: 0 }}>
            {error} <button onClick={() => setError(null)} style={{ background: "none", border: "none", cursor: "pointer", color: "#991b1b", fontWeight: 700 }}>✕</button>
          </div>
        )}

        {/* Contenido scrolleable */}
        <div style={{ flex: 1, overflowY: "auto" }}>
          {cargando ? (
            <div style={{ padding: "3rem", textAlign: "center", color: "#9ca3af" }}>Cargando agenda…</div>
          ) : vista === "calendario" ? (
            <VistaCalendario
              recordatorios={recordatorios}
              mesActual={mesActual}
              onCambiarMes={cambiarMes}
              onClickDia={(fechaStr, recs) => setDiaModal({ fecha: fechaStr, recs })}
              onNuevo={() => setVista("form")}
            />
          ) : vista === "lista" ? (
            <VistaLista
              recordatorios={recordatorios}
              onNuevo={() => setVista("form")}
              onCancelar={cancelarRecordatorio}
            />
          ) : (
            <FormRecordatorio
              tenantId={tenantId}
              agentEmail={agentEmail}
              agentNombre={agentNombre}
              agentTgId={agentTgId}
              moduloOrigen={moduloOrigen}
              fechaInicial={fechaInicialForm}
              onGuardado={() => { cargar(); setVista("calendario"); setFechaInicialForm(null); }}
              onCancel={() => { setVista("calendario"); setFechaInicialForm(null); }}
            />
          )}
        </div>
      </div>

      {/* Modal de día */}
      {diaModal && (
        <ModalDia
          fecha={diaModal.fecha}
          recordatorios={diaModal.recs}
          onClose={() => setDiaModal(null)}
          onNuevo={abrirNuevoConFecha}
          onCancelar={cancelarRecordatorio}
        />
      )}
    </div>
  );
}
