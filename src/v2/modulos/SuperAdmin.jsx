import { useState, useEffect, useCallback } from "react";
import { DBSuper } from "../shared/superadmin-db.js";

// ─── SuperAdmin ───────────────────────────────────────────────────────────────
// Solo accesible para agent.role === "superadmin".
// Props: { agent, onExit, config }

const ESTADOS = ["activa", "suspendida", "trial"];
const MODULOS_DISPONIBLES = ["tasaciones", "alquileres", "whatsapp", "agenteIA", "leads", "agenda"];

const ESTADO_COLOR = { activa: "#1a7a4a", trial: "#8a5a00", suspendida: "#7A0C0C" };
const ESTADO_BG    = { activa: "#e6f5ee", trial: "#fff3d6", suspendida: "#fceaea" };

// ── Helpers de estilo ─────────────────────────────────────────────────────────
const card = {
  background: "white",
  border: "1px solid #EDE4D3",
  borderRadius: 12,
  padding: "1.25rem",
  boxShadow: "0 1px 4px rgba(0,0,0,0.05)",
};

const btn = (variant = "primary") => ({
  border: "none",
  borderRadius: 8,
  padding: "8px 16px",
  fontSize: 13,
  fontWeight: 600,
  cursor: "pointer",
  transition: "opacity 0.15s",
  ...(variant === "primary"   ? { background: "#790202", color: "white" } : {}),
  ...(variant === "secondary" ? { background: "transparent", color: "#790202", border: "1.5px solid #790202" } : {}),
  ...(variant === "ghost"     ? { background: "transparent", color: "#78716C", border: "1px solid #D6CBB5" } : {}),
  ...(variant === "danger"    ? { background: "#fceaea", color: "#7A0C0C", border: "1px solid rgba(122,12,12,0.2)" } : {}),
});

const tabBtn = (active) => ({
  padding: "8px 18px",
  border: "none",
  borderBottom: active ? "2px solid #790202" : "2px solid transparent",
  background: "transparent",
  color: active ? "#790202" : "#78716C",
  fontWeight: active ? 700 : 400,
  fontSize: 14,
  cursor: "pointer",
  transition: "all 0.15s",
});

const input = {
  width: "100%",
  boxSizing: "border-box",
  border: "1px solid #D6CBB5",
  borderRadius: 8,
  padding: "8px 10px",
  fontSize: 13,
  outline: "none",
};

const label = (text, hint = null) => (
  <div style={{ marginBottom: 4 }}>
    <label style={{ fontSize: 12, color: "#78716C", display: "block" }}>{text}</label>
    {hint && <span style={{ fontSize: 11, color: "#A8A29E", display: "block", marginTop: 1 }}>{hint}</span>}
  </div>
);

function Badge({ text, color, bg }) {
  return (
    <span style={{ fontSize: 11, fontWeight: 600, color, background: bg || color + "18", padding: "2px 8px", borderRadius: 4, textTransform: "uppercase", letterSpacing: "0.5px" }}>
      {text}
    </span>
  );
}

function Notify({ msg, onClose }) {
  useEffect(() => { if (msg) { const t = setTimeout(onClose, 3500); return () => clearTimeout(t); } }, [msg, onClose]);
  if (!msg) return null;
  const isErr = msg.startsWith("❌");
  return (
    <div style={{ position: "fixed", bottom: 24, left: "50%", transform: "translateX(-50%)", background: isErr ? "#fceaea" : "#e6f5ee", border: `1.5px solid ${isErr ? "#e8a0a0" : "#a3d9b8"}`, borderRadius: 10, padding: "11px 20px", zIndex: 9999, fontSize: 13, fontWeight: 600, color: isErr ? "#7A0C0C" : "#1a7a4a", boxShadow: "0 4px 20px rgba(0,0,0,0.1)", maxWidth: 420, whiteSpace: "pre-wrap" }}>
      {msg}
    </div>
  );
}

// ── Input con toggle de visibilidad para campos sensibles ─────────────────────
function SecretInput({ value, onChange, placeholder = "" }) {
  const [visible, setVisible] = useState(false);
  return (
    <div style={{ position: "relative" }}>
      <input
        style={{ ...input, paddingRight: 38 }}
        type={visible ? "text" : "password"}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        autoComplete="off"
      />
      <button
        type="button"
        onClick={() => setVisible(v => !v)}
        style={{ position: "absolute", right: 8, top: "50%", transform: "translateY(-50%)", background: "none", border: "none", cursor: "pointer", padding: 2, color: "#A8A29E", lineHeight: 1 }}
        title={visible ? "Ocultar" : "Mostrar"}
      >
        {visible
          ? <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>
          : <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
        }
      </button>
    </div>
  );
}

// ── Modal: nueva inmobiliaria ─────────────────────────────────────────────────
function ModalNuevoTenant({ onSave, onClose }) {
  const [form, setForm] = useState({
    nombre: "", cuit: "", email: "", estado: "trial",
    resp_nombre: "", resp_telefono: "", resp_cargo: "",
    direccion: "", ciudad: "", provincia: "", telefono: "", web: "",
  });
  const [saving, setSaving] = useState(false);
  const set = (k, v) => setForm(p => ({ ...p, [k]: v }));

  const handleSave = async () => {
    if (!form.nombre.trim() || !form.email.trim()) return;
    setSaving(true);
    await onSave(form);
    setSaving(false);
  };

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", padding: "1rem" }}>
      <div style={{ ...card, maxWidth: 500, width: "100%", padding: "1.75rem", maxHeight: "90vh", overflowY: "auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
          <h3 style={{ margin: 0, fontSize: 17, color: "#790202", fontWeight: 700 }}>Nueva inmobiliaria</h3>
          <button onClick={onClose} style={{ background: "none", border: "none", fontSize: 20, cursor: "pointer", color: "#A8A29E" }}>✕</button>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>

          <p style={{ margin: "4px 0 6px", fontSize: 11, fontWeight: 700, color: "#A8A29E", textTransform: "uppercase", letterSpacing: "0.5px" }}>Datos básicos</p>
          <div>{label("Nombre *")}<input style={input} value={form.nombre} onChange={e => set("nombre", e.target.value)} placeholder="Ej: Inmobiliaria García" /></div>
          <div>{label("Email *")}<input style={input} type="email" value={form.email} onChange={e => set("email", e.target.value)} placeholder="contacto@inmobiliaria.com" /></div>
          <div>{label("CUIT")}<input style={input} value={form.cuit} onChange={e => set("cuit", e.target.value)} placeholder="20-12345678-9" /></div>
          <div>
            {label("Estado")}
            <select style={{ ...input }} value={form.estado} onChange={e => set("estado", e.target.value)}>
              {ESTADOS.map(e => <option key={e} value={e}>{e.charAt(0).toUpperCase() + e.slice(1)}</option>)}
            </select>
          </div>

          <p style={{ margin: "8px 0 6px", fontSize: 11, fontWeight: 700, color: "#A8A29E", textTransform: "uppercase", letterSpacing: "0.5px" }}>Responsable de cuenta</p>
          <div>{label("Nombre")}<input style={input} value={form.resp_nombre} onChange={e => set("resp_nombre", e.target.value)} placeholder="Ej: María García" /></div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <div>{label("Teléfono")}<input style={input} value={form.resp_telefono} onChange={e => set("resp_telefono", e.target.value)} placeholder="+54 9 11 ..." /></div>
            <div>{label("Cargo")}<input style={input} value={form.resp_cargo} onChange={e => set("resp_cargo", e.target.value)} placeholder="Dueño / Gerente" /></div>
          </div>

          <p style={{ margin: "8px 0 6px", fontSize: 11, fontWeight: 700, color: "#A8A29E", textTransform: "uppercase", letterSpacing: "0.5px" }}>Datos de la inmobiliaria</p>
          <div>{label("Dirección")}<input style={input} value={form.direccion} onChange={e => set("direccion", e.target.value)} placeholder="Av. Corrientes 1234" /></div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <div>{label("Ciudad")}<input style={input} value={form.ciudad} onChange={e => set("ciudad", e.target.value)} placeholder="Buenos Aires" /></div>
            <div>{label("Provincia")}<input style={input} value={form.provincia} onChange={e => set("provincia", e.target.value)} placeholder="Buenos Aires" /></div>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <div>{label("Teléfono")}<input style={input} value={form.telefono} onChange={e => set("telefono", e.target.value)} placeholder="+54 11 ..." /></div>
            <div>{label("Web")}<input style={input} value={form.web} onChange={e => set("web", e.target.value)} placeholder="www.inmobiliaria.com.ar" /></div>
          </div>
        </div>

        <div style={{ display: "flex", gap: 10, marginTop: 20, justifyContent: "flex-end" }}>
          <button style={btn("ghost")} onClick={onClose}>Cancelar</button>
          <button style={btn("primary")} onClick={handleSave} disabled={saving || !form.nombre || !form.email}>
            {saving ? "Guardando…" : "Crear inmobiliaria"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── SubPanel: Personal con acceso (agentes del tenant) ────────────────────────
function AgentesDelTenant({ tenantId, tenantNombre }) {
  const [agentes, setAgentes] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!tenantId) return;
    setLoading(true);
    DBSuper.listAgentsByTenant(tenantId).then(rows => {
      // Los datos del agente viven en la columna `data` (JSONB)
      const parsed = rows.map(r => ({
        id: r.id,
        ...(typeof r.data === "object" ? r.data : {}),
      }));
      setAgentes(parsed);
      setLoading(false);
    });
  }, [tenantId]);

  if (loading) return <p style={{ fontSize: 13, color: "#A8A29E", margin: "8px 0" }}>Cargando agentes…</p>;
  if (agentes.length === 0) return (
    <div style={{ fontSize: 13, color: "#A8A29E", padding: "12px 0" }}>
      Sin agentes registrados en esta inmobiliaria.
      <br />
      <span style={{ fontSize: 11 }}>Crear usuario en Supabase Auth → insertar fila en tabla <code>agents</code> con <code>tenant_id</code>.</span>
    </div>
  );

  const ROLE_COLOR = { superadmin: "#790202", admin: "#1a5fa8", agente: "#1a7a4a" };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      {agentes.map((ag, i) => (
        <div key={ag.id ?? i} style={{ display: "flex", alignItems: "center", gap: 12, padding: "8px 10px", borderRadius: 8, background: "#F5EFE4", border: "1px solid #EDE4D3" }}>
          {/* Avatar inicial */}
          <div style={{ width: 32, height: 32, borderRadius: "50%", background: ROLE_COLOR[ag.role] || "#78716C", display: "flex", alignItems: "center", justifyContent: "center", color: "white", fontSize: 13, fontWeight: 700, flexShrink: 0 }}>
            {(ag.name || ag.email || "?")[0].toUpperCase()}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 600, fontSize: 13, color: "#44403C" }}>{ag.name || "—"}</div>
            <div style={{ fontSize: 11, color: "#A8A29E", marginTop: 1 }}>{ag.email}</div>
          </div>
          <div style={{ display: "flex", gap: 6, alignItems: "center", flexShrink: 0 }}>
            {ag.role && (
              <span style={{ fontSize: 10, fontWeight: 700, color: ROLE_COLOR[ag.role] || "#78716C", background: (ROLE_COLOR[ag.role] || "#78716C") + "15", padding: "2px 7px", borderRadius: 4, textTransform: "uppercase", letterSpacing: "0.3px" }}>
                {ag.role}
              </span>
            )}
            <span style={{ fontSize: 10, fontWeight: 600, color: ag.activo ? "#1a7a4a" : "#A8A29E", background: ag.activo ? "#e6f5ee" : "#F5EFE4", padding: "2px 7px", borderRadius: 4 }}>
              {ag.activo ? "Activo" : "Inactivo"}
            </span>
          </div>
        </div>
      ))}
      <p style={{ fontSize: 11, color: "#A8A29E", margin: "4px 0 0" }}>
        Para agregar o modificar agentes: tabla <code>agents</code> en Supabase + usuario en Authentication.
      </p>
    </div>
  );
}

// ── Panel lateral: configurar tenant ─────────────────────────────────────────
function PanelTenant({ tenant, onSave, onClose }) {
  const [form, setForm] = useState({
    nombre:            tenant.nombre           || "",
    cuit:              tenant.cuit             || "",
    email:             tenant.email            || "",
    estado:            tenant.estado           || "trial",
    resp_nombre:       tenant.resp_nombre      || "",
    resp_telefono:     tenant.resp_telefono    || "",
    resp_cargo:        tenant.resp_cargo       || "",
    direccion:         tenant.direccion        || "",
    ciudad:            tenant.ciudad           || "",
    provincia:         tenant.provincia        || "",
    telefono:          tenant.telefono         || "",
    web:               tenant.web             || "",
    supabase_url:      tenant.supabase_url      || "",
    supabase_key:      tenant.supabase_key      || "",
    render_url:        tenant.render_url        || "",
    tokko_key:         tenant.tokko_key         || "",
    whatsapp_instance: tenant.whatsapp_instance || "",
    modulos:           tenant.modulos           || ["tasaciones"],
  });
  const [saving, setSaving] = useState(false);
  const [tabPanel, setTabPanel] = useState("config"); // "config" | "agentes"
  const set = (k, v) => setForm(p => ({ ...p, [k]: v }));

  const toggleModulo = (mod) => {
    const curr = form.modulos || [];
    set("modulos", curr.includes(mod) ? curr.filter(m => m !== mod) : [...curr, mod]);
  };

  const handleSave = async () => {
    setSaving(true);
    await onSave(tenant.id, form);
    setSaving(false);
  };

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.35)", zIndex: 1000, display: "flex", justifyContent: "flex-end" }}>
      <div style={{ width: "100%", maxWidth: 480, background: "white", height: "100%", overflowY: "auto", boxShadow: "-4px 0 24px rgba(0,0,0,0.12)", display: "flex", flexDirection: "column" }}>

        {/* Header del panel */}
        <div style={{ padding: "1.25rem 1.75rem 0", flexShrink: 0 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
            <h3 style={{ margin: 0, fontSize: 17, color: "#790202", fontWeight: 700 }}>Configurar tenant</h3>
            <button onClick={onClose} style={{ background: "none", border: "none", fontSize: 20, cursor: "pointer", color: "#A8A29E" }}>✕</button>
          </div>
          {/* Sub-tabs dentro del panel */}
          <div style={{ display: "flex", gap: 0, borderBottom: "1px solid #EDE4D3" }}>
            <button style={tabBtn(tabPanel === "config")} onClick={() => setTabPanel("config")}>⚙️ Configuración</button>
            <button style={tabBtn(tabPanel === "agentes")} onClick={() => setTabPanel("agentes")}>👥 Personal con acceso</button>
          </div>
        </div>

        {/* Contenido scrollable */}
        <div style={{ flex: 1, overflowY: "auto", padding: "1.25rem 1.75rem", display: "flex", flexDirection: "column", gap: 16 }}>

          {tabPanel === "config" && (
            <>
              {/* Datos básicos */}
              <div style={{ ...card }}>
                <p style={{ margin: "0 0 12px", fontSize: 12, fontWeight: 700, color: "#78716C", textTransform: "uppercase", letterSpacing: "0.5px" }}>Datos básicos</p>
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  <div>{label("Nombre")}<input style={input} value={form.nombre} onChange={e => set("nombre", e.target.value)} /></div>
                  <div>{label("Email")}<input style={input} type="email" value={form.email} onChange={e => set("email", e.target.value)} /></div>
                  <div>{label("CUIT")}<input style={input} value={form.cuit} onChange={e => set("cuit", e.target.value)} /></div>
                  <div>
                    {label("Estado")}
                    <select style={{ ...input }} value={form.estado} onChange={e => set("estado", e.target.value)}>
                      {ESTADOS.map(e => <option key={e} value={e}>{e.charAt(0).toUpperCase() + e.slice(1)}</option>)}
                    </select>
                  </div>
                </div>
              </div>

              {/* Responsable de cuenta */}
              <div style={{ ...card }}>
                <p style={{ margin: "0 0 12px", fontSize: 12, fontWeight: 700, color: "#78716C", textTransform: "uppercase", letterSpacing: "0.5px" }}>Responsable de cuenta</p>
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  <div>{label("Nombre")}<input style={input} value={form.resp_nombre} onChange={e => set("resp_nombre", e.target.value)} placeholder="Ej: María García" /></div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                    <div>{label("Teléfono")}<input style={input} value={form.resp_telefono} onChange={e => set("resp_telefono", e.target.value)} placeholder="+54 9 11 ..." /></div>
                    <div>{label("Cargo")}<input style={input} value={form.resp_cargo} onChange={e => set("resp_cargo", e.target.value)} placeholder="Dueño / Gerente" /></div>
                  </div>
                </div>
              </div>

              {/* Datos de la inmobiliaria */}
              <div style={{ ...card }}>
                <p style={{ margin: "0 0 12px", fontSize: 12, fontWeight: 700, color: "#78716C", textTransform: "uppercase", letterSpacing: "0.5px" }}>Datos de la inmobiliaria</p>
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  <div>{label("Dirección")}<input style={input} value={form.direccion} onChange={e => set("direccion", e.target.value)} placeholder="Av. Corrientes 1234" /></div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                    <div>{label("Ciudad")}<input style={input} value={form.ciudad} onChange={e => set("ciudad", e.target.value)} placeholder="Buenos Aires" /></div>
                    <div>{label("Provincia")}<input style={input} value={form.provincia} onChange={e => set("provincia", e.target.value)} placeholder="Buenos Aires" /></div>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                    <div>{label("Teléfono")}<input style={input} value={form.telefono} onChange={e => set("telefono", e.target.value)} placeholder="+54 11 ..." /></div>
                    <div>{label("Web")}<input style={input} value={form.web} onChange={e => set("web", e.target.value)} placeholder="www.inmobiliaria.com.ar" /></div>
                  </div>
                </div>
              </div>

              {/* Módulos habilitados */}
              <div style={{ ...card }}>
                <p style={{ margin: "0 0 4px", fontSize: 12, fontWeight: 700, color: "#78716C", textTransform: "uppercase", letterSpacing: "0.5px" }}>Módulos habilitados</p>
                <p style={{ margin: "0 0 12px", fontSize: 11, color: "#A8A29E" }}>Los módulos activos aparecen en el menú del tenant.</p>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  {MODULOS_DISPONIBLES.map(mod => {
                    const active = (form.modulos || []).includes(mod);
                    return (
                      <button
                        key={mod}
                        onClick={() => toggleModulo(mod)}
                        style={{ padding: "6px 14px", borderRadius: 20, border: active ? "none" : "1.5px solid #D6CBB5", background: active ? "#790202" : "transparent", color: active ? "white" : "#78716C", fontSize: 13, fontWeight: 600, cursor: "pointer", transition: "all 0.15s" }}
                      >
                        {mod.charAt(0).toUpperCase() + mod.slice(1)}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Credenciales técnicas */}
              <div style={{ ...card }}>
                <p style={{ margin: "0 0 4px", fontSize: 12, fontWeight: 700, color: "#78716C", textTransform: "uppercase", letterSpacing: "0.5px" }}>Credenciales técnicas</p>
                <p style={{ margin: "0 0 12px", fontSize: 11, color: "#A8A29E" }}>
                  Los campos con 👁 contienen datos sensibles — se ocultan por defecto. Hacé click en el ícono para ver/editar.
                </p>
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>

                  <div>
                    {label("Supabase URL", "URL del proyecto Supabase del tenant. Ej: https://abcxyz.supabase.co")}
                    <input style={input} value={form.supabase_url} onChange={e => set("supabase_url", e.target.value)} placeholder="https://xxx.supabase.co" />
                  </div>

                  <div>
                    {label("Supabase Key (anon) 👁", "Clave pública del proyecto. Nunca compartir la service_role key aquí.")}
                    <SecretInput value={form.supabase_key} onChange={e => set("supabase_key", e.target.value)} placeholder="eyJhbGciOi..." />
                  </div>

                  <div>
                    {label("Render URL (backend)", "URL del servicio backend del tenant en Render. Ej: https://app-xxx.onrender.com")}
                    <input style={input} value={form.render_url} onChange={e => set("render_url", e.target.value)} placeholder="https://app-xxx.onrender.com" />
                  </div>

                  <div>
                    {label("Tokko Key 👁", "API key de Tokko Broker para consultar propiedades y enriquecer leads.")}
                    <SecretInput value={form.tokko_key} onChange={e => set("tokko_key", e.target.value)} placeholder="API key de Tokko Broker" />
                  </div>

                  <div>
                    {label("WhatsApp Instance", "ID de la instancia de OpenClaw vinculada al número de WA del tenant.")}
                    <input style={input} value={form.whatsapp_instance} onChange={e => set("whatsapp_instance", e.target.value)} placeholder="ID de instancia OpenClaw" />
                  </div>
                </div>

                {/* Aviso sobre DEUDA-02 */}
                <div style={{ marginTop: 12, padding: "8px 12px", background: "#fffbeb", border: "1px solid #fcd34d", borderRadius: 8, fontSize: 11, color: "#92400e" }}>
                  ⚠️ <strong>DEUDA-02:</strong> Estas credenciales se guardan en la tabla <code>tenants</code>. Cuando se implemente el backend proxy con service_role key, se migrarán a <code>tenant_secrets</code> (tabla ya creada, RLS estricto activo).
                </div>
              </div>
            </>
          )}

          {tabPanel === "agentes" && (
            <div style={{ ...card }}>
              <p style={{ margin: "0 0 4px", fontSize: 12, fontWeight: 700, color: "#78716C", textTransform: "uppercase", letterSpacing: "0.5px" }}>Personal con acceso</p>
              <p style={{ margin: "0 0 14px", fontSize: 11, color: "#A8A29E" }}>Agentes registrados en esta inmobiliaria. Solo lectura — la gestión se hace directamente en Supabase.</p>
              <AgentesDelTenant tenantId={tenant.id} tenantNombre={tenant.nombre} />
            </div>
          )}
        </div>

        {/* Footer con acciones — solo en tab config */}
        {tabPanel === "config" && (
          <div style={{ padding: "1rem 1.75rem", borderTop: "1px solid #EDE4D3", display: "flex", gap: 10, justifyContent: "flex-end", flexShrink: 0, background: "white" }}>
            <button style={btn("ghost")} onClick={onClose}>Cancelar</button>
            <button style={btn("primary")} onClick={handleSave} disabled={saving}>
              {saving ? "Guardando…" : "Guardar cambios"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Pestaña: Inmobiliarias ────────────────────────────────────────────────────
function TabInmobiliarias({ agent, notify, onIngresarTenant }) {
  const [tenants, setTenants]         = useState([]);
  const [loading, setLoading]         = useState(true);
  const [showModal, setShowModal]     = useState(false);
  const [editTenant, setEditTenant]   = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setTenants(await DBSuper.listTenants());
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  const handleCreate = async (form) => {
    try {
      await DBSuper.insertTenant(form);
      await DBSuper.insertLog(null, "tenant_creado", { nombre: form.nombre }, agent.email);
      notify("✅ Inmobiliaria creada");
      setShowModal(false);
      load();
    } catch(e) { notify("❌ Error: " + e.message); }
  };

  const handleUpdate = async (id, form) => {
    try {
      await DBSuper.updateTenant(id, form);
      await DBSuper.insertLog(id, "tenant_actualizado", { nombre: form.nombre }, agent.email);
      notify("✅ Cambios guardados");
      setEditTenant(null);
      load();
    } catch(e) { notify("❌ Error: " + e.message); }
  };

  if (loading) return <p style={{ color: "#78716C", fontSize: 14, padding: "2rem 0" }}>Cargando…</p>;

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
        <p style={{ margin: 0, fontSize: 13, color: "#78716C" }}>{tenants.length} inmobiliaria{tenants.length !== 1 ? "s" : ""} registrada{tenants.length !== 1 ? "s" : ""}</p>
        <button style={btn("primary")} onClick={() => setShowModal(true)}>+ Nueva inmobiliaria</button>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {tenants.map(t => (
          <div
            key={t.id}
            onClick={() => onIngresarTenant && onIngresarTenant(t)}
            style={{ ...card, display: "flex", alignItems: "center", gap: 14, cursor: onIngresarTenant ? "pointer" : "default", transition: "box-shadow 0.15s, border-color 0.15s" }}
            onMouseEnter={e => { if (onIngresarTenant) { e.currentTarget.style.borderColor = "#790202"; e.currentTarget.style.boxShadow = "0 2px 10px rgba(121,2,2,0.08)"; } }}
            onMouseLeave={e => { e.currentTarget.style.borderColor = "#EDE4D3"; e.currentTarget.style.boxShadow = "0 1px 4px rgba(0,0,0,0.05)"; }}
            title={onIngresarTenant ? `Ingresar a ${t.nombre}` : undefined}
          >
            <div style={{ width: 40, height: 40, background: "#fff5f5", border: "1px solid #e8a0a0", borderRadius: 10, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#790202" strokeWidth="2"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: 14, color: "#44403C", marginBottom: 4 }}>{t.nombre}</div>
              <div style={{ fontSize: 12, color: "#78716C", marginBottom: 6 }}>
                {t.email}{t.cuit ? ` · CUIT ${t.cuit}` : ""}
                {t.resp_nombre ? ` · ${t.resp_nombre}` : ""}
                {t.resp_telefono ? ` · ${t.resp_telefono}` : ""}
              </div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                <Badge text={t.estado} color={ESTADO_COLOR[t.estado] || "#44403C"} bg={ESTADO_BG[t.estado]} />
                {(t.modulos || []).map(m => (
                  <span key={m} style={{ fontSize: 11, color: "#78716C", background: "#F5EFE4", padding: "2px 7px", borderRadius: 4 }}>{m}</span>
                ))}
              </div>
            </div>
            <div style={{ flexShrink: 0, display: "flex", gap: 8 }}>
              {onIngresarTenant && (
                <button style={btn("primary")} onClick={(e) => { e.stopPropagation(); onIngresarTenant(t); }}>
                  Ingresar →
                </button>
              )}
              <button style={btn("ghost")} onClick={(e) => { e.stopPropagation(); setEditTenant(t); }}>Configurar</button>
            </div>
          </div>
        ))}

        {tenants.length === 0 && (
          <div style={{ ...card, textAlign: "center", padding: "3rem", color: "#A8A29E", fontSize: 14 }}>
            No hay inmobiliarias registradas todavía.
          </div>
        )}
      </div>

      {showModal && <ModalNuevoTenant onSave={handleCreate} onClose={() => setShowModal(false)} />}
      {editTenant && <PanelTenant tenant={editTenant} onSave={handleUpdate} onClose={() => setEditTenant(null)} />}
    </div>
  );
}

// ── Pestaña: Logs ─────────────────────────────────────────────────────────────
function TabLogs() {
  const [logs,    setLogs]    = useState([]);
  const [tenants, setTenants] = useState([]);
  const [filter,  setFilter]  = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      const [l, t] = await Promise.all([DBSuper.listLogs(), DBSuper.listTenants()]);
      setLogs(l);
      setTenants(t);
      setLoading(false);
    })();
  }, []);

  const filtered = filter ? logs.filter(l => l.tenant_id === filter) : logs;

  const fmt = (ts) => {
    const d = new Date(ts);
    return d.toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric" })
      + " " + d.toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" });
  };

  if (loading) return <p style={{ color: "#78716C", fontSize: 14, padding: "2rem 0" }}>Cargando…</p>;

  return (
    <div>
      <div style={{ marginBottom: 14 }}>
        <select style={{ ...input, maxWidth: 280 }} value={filter} onChange={e => setFilter(e.target.value)}>
          <option value="">Todas las inmobiliarias</option>
          {tenants.map(t => <option key={t.id} value={t.id}>{t.nombre}</option>)}
        </select>
      </div>

      <div style={{ ...card, padding: 0, overflow: "hidden" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
          <thead>
            <tr style={{ background: "#F5EFE4", borderBottom: "1px solid #EDE4D3" }}>
              <th style={{ padding: "10px 14px", textAlign: "left", color: "#78716C", fontWeight: 600 }}>Fecha</th>
              <th style={{ padding: "10px 14px", textAlign: "left", color: "#78716C", fontWeight: 600 }}>Inmobiliaria</th>
              <th style={{ padding: "10px 14px", textAlign: "left", color: "#78716C", fontWeight: 600 }}>Acción</th>
              <th style={{ padding: "10px 14px", textAlign: "left", color: "#78716C", fontWeight: 600 }}>SuperAdmin</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map(l => (
              <tr key={l.id} style={{ borderBottom: "1px solid #EDE4D3" }}>
                <td style={{ padding: "9px 14px", color: "#78716C", whiteSpace: "nowrap" }}>{fmt(l.created_at)}</td>
                <td style={{ padding: "9px 14px", fontWeight: 500 }}>{l.tenants?.nombre || "—"}</td>
                <td style={{ padding: "9px 14px" }}>{l.accion}</td>
                <td style={{ padding: "9px 14px", color: "#78716C" }}>{l.superadmin_email || "—"}</td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr><td colSpan={4} style={{ padding: "2rem", textAlign: "center", color: "#A8A29E" }}>Sin registros</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ── Pestaña: Estado del sistema ───────────────────────────────────────────────
function TabEstado() {
  const [stats,   setStats]   = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    DBSuper.getStats().then(s => { setStats(s); setLoading(false); });
  }, []);

  if (loading) return <p style={{ color: "#78716C", fontSize: 14, padding: "2rem 0" }}>Cargando…</p>;
  if (!stats)  return <p style={{ color: "#78716C", fontSize: 14 }}>No se pudo cargar el estado.</p>;

  const StatCard = ({ label: lbl, value, color = "#790202" }) => (
    <div style={{ ...card, textAlign: "center", padding: "1.5rem" }}>
      <div style={{ fontSize: 36, fontWeight: 800, color, letterSpacing: "-1px" }}>{value}</div>
      <div style={{ fontSize: 12, color: "#78716C", marginTop: 4 }}>{lbl}</div>
    </div>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <div>
        <p style={{ margin: "0 0 10px", fontSize: 12, fontWeight: 700, color: "#78716C", textTransform: "uppercase", letterSpacing: "0.5px" }}>Totales</p>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 12 }}>
          <StatCard label="Total" value={stats.total} color="#790202" />
          <StatCard label="Activas" value={stats.porEstado.activa} color="#1a7a4a" />
          <StatCard label="En trial" value={stats.porEstado.trial} color="#8a5a00" />
          <StatCard label="Suspendidas" value={stats.porEstado.suspendida} color="#7A0C0C" />
        </div>
      </div>
    </div>
  );
}

// ── Componente principal ──────────────────────────────────────────────────────
export default function SuperAdmin({ agent, onExit, config, onIngresarTenant }) {
  const [tab,    setTab]    = useState("inmobiliarias");
  const [notify, setNotify] = useState("");

  if (agent?.role !== "superadmin") return null;

  return (
    <div style={{ minHeight: "100vh", background: "#FDFAF6", display: "flex", flexDirection: "column" }}>
      {/* Header */}
      <div style={{ background: "white", borderBottom: "2px solid #EDE4D3", padding: "0 1.5rem", height: 56, display: "flex", alignItems: "center", justifyContent: "space-between", boxShadow: "0 1px 4px rgba(0,0,0,0.05)", flexShrink: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{ width: 30, height: 30, background: "#790202", borderRadius: 8, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>
          </div>
          <span style={{ fontWeight: 700, fontSize: 15, color: "#790202" }}>SuperAdmin</span>
          <span style={{ fontSize: 12, color: "#A8A29E" }}>·</span>
          <span style={{ fontSize: 12, color: "#78716C" }}>{config?.appName || "Gestión Inmobiliaria"}</span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ fontSize: 12, color: "#78716C" }}>{agent.name}</span>
          <button
            onClick={onExit}
            style={{ fontSize: 12, padding: "5px 12px", color: "#78716C", border: "0.5px solid #D6CBB5", borderRadius: 20, cursor: "pointer", background: "transparent" }}
          >
            ← Volver
          </button>
        </div>
      </div>

      {/* Tabs principales */}
      <div style={{ background: "white", borderBottom: "1px solid #EDE4D3", padding: "0 1.5rem", display: "flex", gap: 4 }}>
        <button style={tabBtn(tab === "inmobiliarias")} onClick={() => setTab("inmobiliarias")}>🏢 Inmobiliarias</button>
        <button style={tabBtn(tab === "logs")}          onClick={() => setTab("logs")}>📋 Log de acciones</button>
        <button style={tabBtn(tab === "estado")}        onClick={() => setTab("estado")}>📊 Estado del sistema</button>
      </div>

      {/* Contenido */}
      <div style={{ flex: 1, padding: "1.5rem", maxWidth: 900, width: "100%", margin: "0 auto", boxSizing: "border-box" }}>
        {tab === "inmobiliarias" && <TabInmobiliarias agent={agent} notify={(m) => setNotify(m)} onIngresarTenant={onIngresarTenant} />}
        {tab === "logs"          && <TabLogs />}
        {tab === "estado"        && <TabEstado />}
      </div>

      <Notify msg={notify} onClose={() => setNotify("")} />
    </div>
  );
}
