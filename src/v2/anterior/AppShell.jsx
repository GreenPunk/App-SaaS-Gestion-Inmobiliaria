import { useState, useEffect, useRef } from "react";
import { DB, Auth, sbFetch, rowsToObj } from "./shared/supabase.js";
import { INIT_AGENTS, RenderBackend } from "./shared/utils.js";
import { Logo, injectGlobalStyles } from "./shared/ui.jsx";
import ModuloTasaciones from "./modulos/ModuloTasaciones.jsx";
import ModuloAlquileres from "./modulos/ModuloAlquileres.jsx";
import ModuloLeadsEmprendimientos from "./modulos/ModuloLeadsEmprendimientos.jsx";
import ModuloConsumosServicios from "./modulos/ModuloConsumosServicios.jsx";
import SuperAdmin       from "./modulos/SuperAdmin.jsx";
import AgentePanel, { limpiarHistorialAgente } from "./shared/AgentePanel.jsx";
import WhatsAppPanel from "./shared/WhatsAppPanel.jsx";

// Inyectar estilos globales (idempotente — solo la primera vez)
injectGlobalStyles();

// ─── Rate limiting — anti fuerza bruta (VULN-04) ─────────────────────────────
// Supabase Auth ya tiene protección nativa, pero mantenemos esta capa extra en memoria.
const LOGIN_ATTEMPTS = {};
const MAX_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000;

// ─── AppShell ─────────────────────────────────────────────────────────────────
// Maneja: carga inicial, login (Supabase Auth), hub de módulos y despacho.
export default function AppShell() {
  const [loading,   setLoading]   = useState(true);
  const [agent,     setAgent]     = useState(null);
  const [modulo,    setModulo]    = useState(null);
  const [login,     setLogin]     = useState({ email: "", password: "", error: "" });
  const [appName,   setAppName]   = useState("Álvarez Inmobiliaria");
  const [logoUrl,   setLogoUrl]   = useState(null);

  // Config de tenant (módulos habilitados + credenciales)
  const [tenantModulos, setTenantModulos] = useState(null);
  const [tenantConfig,  setTenantConfig]  = useState({});

  // Superadmin: tenant seleccionado para operar (null = sin seleccionar)
  const [tenantsList,    setTenantsList]    = useState([]);
  const [selectedTenant, setSelectedTenant] = useState(null); // { id, nombre, modulos, tokko_key, render_url }

  // Estado compartido de plantillas
  const [plantillas,     setPlantillas]     = useState({ tasacion: null, contrato: null, recibo: null, liquidacion: null });
  const [plantillasUrls, setPlantillasUrls] = useState({ tasacion: null, contrato: null, recibo: null, liquidacion: null });
  const [docFormats,     setDocFormats]     = useState({ tasacion: "word", contrato: "word", recibo: "word", liquidacion: "word" });

  // Event Bus — estado compartido entre módulos
  const [sharedState, setSharedState] = useState({
    agentes: null,
    config:  null,
    whatsappAbrir: null, // WA-MEJ-06: último pedido de "abrir chat de este lead"
  });

  const emitEvent = (tipo, payload) => {
    setSharedState(prev => {
      switch (tipo) {
        case "agentes.cambiados":  return { ...prev, agentes: payload };
        case "config.actualizada": return { ...prev, config: { ...prev.config, ...payload } };
        // WA-MEJ-06: ModuloLeadsEmprendimientos no importa WhatsAppPanel
        // directo (desacoplado a propósito), así que el pedido de "abrir
        // el chat de este lead" viaja por acá. Se guarda en sharedState y
        // se lo pasamos a WhatsAppPanel como prop más abajo.
        case "whatsapp.abrirChat":  return { ...prev, whatsappAbrir: payload };
        default: return prev;
      }
    });
  };

  // ── Cargar config de app (appName, logo, plantillas) ─────────────────────
  // SHELL-BUG-01 fix: recibe tenantId como parámetro explícito para no depender
  // del estado `agent` que puede no estar seteado aún en la carga inicial.
  const loadAppConfig = async (tenantId = null) => {
    try {
      const [cfgName, cfgLogo, cfgUrls, cfgFormats] = await Promise.all([
        DB.getConfig("appName",  "Álvarez Inmobiliaria", tenantId),
        DB.getConfig("logoUrl",  null, tenantId),
        DB.getConfig("plantillasUrls", { tasacion: null, contrato: null, recibo: null, liquidacion: null }, tenantId),
        DB.getConfig("docFormats", { tasacion: "word", contrato: "word", recibo: "word", liquidacion: "word" }, tenantId),
      ]);
      setAppName(cfgName);
      setLogoUrl(cfgLogo);
      if (cfgUrls)    setPlantillasUrls(cfgUrls);
      if (cfgFormats) setDocFormats(cfgFormats);
    } catch(e) { console.warn("AppShell loadAppConfig:", e.message); }
  };

  // ── Buscar perfil del agente por email tras autenticación ────────────────
  // Solo descarga UN agente (el que se logueó) — no toda la tabla (VULN-07 fix).
  const loadAgentProfile = async (email) => {
    try {
      const rows = await DB.getAgentByEmail(email);
      if (!rows.length) return null;
      return rowsToObj(rows)[0];
    } catch(e) {
      console.warn("loadAgentProfile:", e.message);
      return null;
    }
  };

  // ── Carga de config de tenant tras login ─────────────────────────────────
  const loadTenantConfig = async (agente) => {
    if (agente.role === "superadmin") {
      // Superadmin: cargar lista de todos los tenants para el selector
      setTenantModulos(null);
      setTenantConfig({});
      // SHELL-BUG-01 fix: superadmin no tiene tenant propio, cargar config global (null)
      await loadAppConfig(null);
      try {
        const rows = await sbFetch("tenants?select=id,nombre,modulos,tokko_key,render_url&order=nombre.asc");
        setTenantsList(rows || []);
      } catch(e) { console.warn("loadTenantConfig (superadmin):", e.message); }
      return;
    }
    if (!agente.tenant_id) {
      setTenantModulos(null);
      setTenantConfig({});
      await loadAppConfig(null);
      return;
    }
    try {
      const rows = await sbFetch(`tenants?id=eq.${agente.tenant_id}&select=modulos,tokko_key,render_url`);
      const tenant = rows[0] || {};
      setTenantModulos(tenant.modulos || null);
      setTenantConfig({
        tokkoKey:   tenant.tokko_key  || null,
        backendUrl: tenant.render_url || null,
      });
      // SHELL-BUG-01 fix: cargar config de app con el tenantId correcto del agente
      await loadAppConfig(agente.tenant_id);
    } catch(e) {
      console.warn("loadTenantConfig:", e.message);
      setTenantModulos(null);
      setTenantConfig({});
    }
  };

  // ── Seleccionar tenant para operar (solo superadmin) ──────────────────────
  // SHELL-BUG-02 fix: también recarga la config de app (appName, logo, plantillas)
  // del tenant seleccionado para evitar que se muestren los datos de Álvarez.
  const selectTenantForModule = async (tenant) => {
    setSelectedTenant(tenant);
    setTenantModulos(tenant.modulos || null);
    setTenantConfig({
      tokkoKey:   tenant.tokko_key  || null,
      backendUrl: tenant.render_url || null,
    });
    await loadAppConfig(tenant.id);
  };

  // ── Carga inicial — detectar sesión activa de Supabase Auth ──────────────
  // Si ya hay sesión (recarga de página / tab), restaurar el agente sin pedir login.
  // SHELL-BUG-01 fix: loadAppConfig(null) en el arranque solo carga config global.
  // La config real del tenant se carga en loadTenantConfig con el tenantId correcto.
  useEffect(() => {
    (async () => {
      await loadAppConfig(null);
      try {
        const { data } = await Auth.getSession();
        if (data?.session?.user?.email) {
          const perfil = await loadAgentProfile(data.session.user.email);
          if (perfil && perfil.activo) {
            setAgent(perfil);
            await loadTenantConfig(perfil);
          } else {
            // Sesión de Auth activa pero agente inactivo o no encontrado
            await Auth.signOut();
          }
        }
      } catch(e) { console.warn("AppShell session check:", e.message); }
      setLoading(false);
    })();

    // Listener para cambios de sesión (expiración de token, signOut desde otra tab)
    const { data: { subscription } } = Auth.onAuthChange(async (event, session) => {
      if (event === "SIGNED_OUT" || !session) {
        // Limpiar historial del chat al expirar sesión
        // Usamos una referencia al agente actual antes de limpiar el estado
        setAgent(prev => {
          if (prev) limpiarHistorialAgente(prev.tenant_id, prev.email);
          return null;
        });
        setModulo(null);
        setTenantModulos(null);
        setTenantConfig({});
      }
    });
    return () => subscription.unsubscribe();
  }, []);

  // ── Módulos disponibles ───────────────────────────────────────────────────
  const moduloHabilitado = (nombre) => {
    if (tenantModulos === null) return true;
    return tenantModulos.includes(nombre);
  };

  // ── Login con Supabase Auth ───────────────────────────────────────────────
  const doLogin = async () => {
    const email = login.email.trim();
    const password = login.password;

    // Rate limiting en memoria (capa extra sobre la protección nativa de Supabase Auth)
    const record = LOGIN_ATTEMPTS[email] || { count: 0, lockedUntil: 0 };
    if (Date.now() < record.lockedUntil) {
      const mins = Math.ceil((record.lockedUntil - Date.now()) / 60000);
      setLogin(p => ({ ...p, error: `Cuenta bloqueada. Intentá en ${mins} min.` }));
      return;
    }

    setLogin(p => ({ ...p, error: "" }));

    // 1. Autenticar con Supabase Auth
    const { error: authError } = await Auth.signIn(email, password);
    if (authError) {
      record.count = (record.count || 0) + 1;
      if (record.count >= MAX_ATTEMPTS) {
        record.lockedUntil = Date.now() + LOCKOUT_MS;
        record.count = 0;
      }
      LOGIN_ATTEMPTS[email] = record;
      setLogin(p => ({ ...p, error: "Email o contraseña incorrectos" }));
      return;
    }

    // 2. Buscar perfil del agente en la tabla agents
    const perfil = await loadAgentProfile(email);
    if (!perfil) {
      await Auth.signOut();
      setLogin(p => ({ ...p, error: "No se encontró el perfil del usuario" }));
      return;
    }
    if (!perfil.activo) {
      await Auth.signOut();
      setLogin(p => ({ ...p, error: "Usuario inactivo. Contactá al administrador." }));
      return;
    }

    // 3. Login exitoso
    delete LOGIN_ATTEMPTS[email];
    setAgent(perfil);
    await loadTenantConfig(perfil);

    DB.insertLog({
      ts: new Date().toISOString(), nivel: "ok", categoria: "auth",
      mensaje: `Inicio de sesión: ${perfil.name}`, detalle: perfil.email, agente: perfil.name,
    });

    // Warm-up del backend Render en segundo plano
    RenderBackend.warmup(perfil.name, (e) => {
      DB.insertLog({ ts: new Date().toISOString(), ...e });
    });
  };

  const logout = async () => {
    DB.insertLog({
      ts: new Date().toISOString(), nivel: "info", categoria: "auth",
      mensaje: `Cierre de sesión: ${agent?.name || ""}`, detalle: "", agente: agent?.name || "Sistema",
    });
    // Limpiar historial del chat de este agente antes de cerrar sesión
    // para que el próximo usuario que use el mismo navegador no vea sus mensajes
    limpiarHistorialAgente(activeTenantId, agent?.email);
    await Auth.signOut();
    setAgent(null);
    setModulo(null);
    setTenantModulos(null);
    setTenantConfig({});
    setLogin({ email: "", password: "", error: "" });
  };

  // ── Pantalla de carga ──────────────────────────────────────────────────────
  if (loading) return (
    <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "#fff", flexDirection: "column", gap: 16 }}>
      <div style={{ width: 44, height: 44, border: "3px solid #e8a0a0", borderTopColor: "#790202", borderRadius: "50%", animation: "spin 0.9s linear infinite" }} />
      <span style={{ fontSize: 14, color: "#790202" }}>Conectando con la base de datos…</span>
    </div>
  );

  // ── Login ──────────────────────────────────────────────────────────────────
  if (!agent) return (
    <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "#fff", padding: "1rem", boxSizing: "border-box" }}>
      <div style={{ background: "white", borderRadius: 16, padding: "2.5rem 2rem", width: "100%", maxWidth: 400, boxSizing: "border-box", border: "1px solid #e8a0a0", boxShadow: "0 4px 24px rgba(121,2,2,0.1)" }}>
        <div style={{ textAlign: "center", marginBottom: "2rem" }}>
          {logoUrl
            ? <img src={logoUrl} alt="logo" style={{ height: 80, maxWidth: 240, borderRadius: 12, objectFit: "contain", marginBottom: 14 }} />
            : <div style={{ width: 70, height: 70, background: "#790202", borderRadius: 14, display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 14px" }}>
                <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>
              </div>}
          <h1 style={{ fontSize: 24, fontWeight: 700, margin: "0 0 4px", color: "#790202", letterSpacing: "-0.5px" }}>{appName}</h1>
          <p style={{ fontSize: 12, color: "#9e3030", margin: 0, letterSpacing: "1px", textTransform: "uppercase" }}>Sistema de gestión inmobiliaria</p>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div>
            <label style={{ fontSize: 13, color: "#7a1a1a", display: "block", marginBottom: 4 }}>Email</label>
            <input
              value={login.email}
              onChange={e => setLogin(p => ({ ...p, email: e.target.value }))}
              onKeyDown={e => e.key === "Enter" && doLogin()}
              placeholder="Ingresá tu email"
              type="email"
              style={{ width: "100%", boxSizing: "border-box" }}
            />
          </div>
          <div>
            <label style={{ fontSize: 13, color: "#7a1a1a", display: "block", marginBottom: 4 }}>Contraseña</label>
            <input
              type="password"
              value={login.password}
              onChange={e => setLogin(p => ({ ...p, password: e.target.value }))}
              onKeyDown={e => e.key === "Enter" && doLogin()}
              placeholder="••••"
              style={{ width: "100%", boxSizing: "border-box" }}
            />
          </div>
          {login.error && <p style={{ fontSize: 13, color: "var(--color-text-danger)", margin: 0 }}>{login.error}</p>}
          <button
            onClick={doLogin}
            style={{ background: "#790202", color: "white", border: "none", padding: "11px", borderRadius: 8, cursor: "pointer", fontWeight: 600, fontSize: 15, marginTop: 4 }}
          >
            Ingresar
          </button>
        </div>
        {/* VULN-08: hint de credenciales demo eliminado */}
      </div>
    </div>
  );

  // ── Despacho a módulos ─────────────────────────────────────────────────────
  // Para superadmin: usar el tenant seleccionado; para admin normal: usar su propio tenant
  const activeTenantId = agent?.role === "superadmin"
    ? (selectedTenant?.id || null)
    : (agent?.tenant_id || null);

  // DIAG TEMPORAL — log para depurar cruce de datos entre tenants
  console.log("[AppShell] activeTenantId:", activeTenantId, "| agent.role:", agent?.role, "| agent.tenant_id:", agent?.tenant_id, "| selectedTenant:", selectedTenant?.id, selectedTenant?.nombre);

  if (modulo === "tasaciones") {
    return (
      <>
        {/* key en ModuloTasaciones: remount completo al cambiar tenant */}
        <ModuloTasaciones
          key={activeTenantId ?? "__global__"}
          agent={agent}
          onExit={() => { setModulo(null); if (agent?.role === "superadmin") setSelectedTenant(null); }}
          config={{ logoUrl, appName, ...tenantConfig, tenantId: activeTenantId }}
          whatsappHabilitado={moduloHabilitado("whatsapp")}
          sharedState={sharedState}
          onEvent={emitEvent}
        />
        {moduloHabilitado("agenteIA") && (
          <AgentePanel tenantId={activeTenantId} agentEmail={agent?.email} agentNombre={agent?.name} agentRole={agent?.role} backendUrl={tenantConfig?.backendUrl} />
        )}
      </>
    );
  }

  if (modulo === "alquileres") {
    return (
      <>
        {/* key en ModuloAlquileres: remount garantizado al cambiar tenant */}
        <ModuloAlquileres
          key={activeTenantId ?? "__global__"}
          agent={agent}
          onExit={() => { setModulo(null); if (agent?.role === "superadmin") setSelectedTenant(null); }}
          config={{
            logoUrl,
            isAdmin: agent?.role === "admin" || agent?.role === "superadmin",
            contacto: null,
            plantillas, setPlantillas,
            plantillasUrls, setPlantillasUrls,
            docFormats, setDocFormats,
            tenantId: activeTenantId,
          }}
          whatsappHabilitado={moduloHabilitado("whatsapp")}
          sharedState={sharedState}
          onEvent={emitEvent}
        />
        {moduloHabilitado("agenteIA") && (
          <AgentePanel tenantId={activeTenantId} agentEmail={agent?.email} agentNombre={agent?.name} agentRole={agent?.role} backendUrl={tenantConfig?.backendUrl} />
        )}
      </>
    );
  }

  if (modulo === "leads_emprendimientos") {
  return (
    <>
      {/* key en ModuloLeadsEmprendimientos: remount completo al cambiar tenant */}
      <ModuloLeadsEmprendimientos
        key={activeTenantId ?? "__global__"}
        agent={agent}
        onExit={() => { setModulo(null); if (agent?.role === "superadmin") setSelectedTenant(null); }}
        config={{
          logoUrl,
          isAdmin: agent?.role === "admin" || agent?.role === "superadmin",
          tenantId: activeTenantId,
          backendUrl: tenantConfig?.backendUrl,   // ← única línea nueva acá
        }}
        sharedState={sharedState}
        onEvent={emitEvent}
      />
      {moduloHabilitado("agenteIA") && (
        <AgentePanel tenantId={activeTenantId} agentEmail={agent?.email} agentNombre={agent?.name} agentRole={agent?.role} backendUrl={tenantConfig?.backendUrl} />
      )}
      {moduloHabilitado("whatsapp_inbox") && (
        <WhatsAppPanel tenantId={activeTenantId} agentId={agent?.id} agentNombre={agent?.name} backendUrl={tenantConfig?.backendUrl} abrirChat={sharedState.whatsappAbrir} />
      )}
    </>
  );
}

  if (modulo === "consumos_servicios") {
    return (
      <ModuloConsumosServicios
        key={activeTenantId ?? "__global__"}
        agent={agent}
        onExit={() => { setModulo(null); if (agent?.role === "superadmin") setSelectedTenant(null); }}
        config={{ logoUrl, tenantId: activeTenantId }}
        sharedState={sharedState}
        onEvent={emitEvent}
      />
    );
  }

  if (modulo === "superadmin") {
    return (
      <SuperAdmin
        agent={agent}
        onExit={() => setModulo(null)}
        config={{ logoUrl, appName }}
        onEvent={emitEvent}
      />
    );
  }

  // ── Hub de módulos ─────────────────────────────────────────────────────────
  const esSuperAdmin = agent?.role === "superadmin";
  const esAdmin      = agent?.role === "admin" || esSuperAdmin;

  return (
    <div style={{ minHeight: "100vh", background: "#fff", display: "flex", flexDirection: "column" }}>
      {/* Header */}
      <div style={{ background: "white", borderBottom: "2px solid #EBEBEB", padding: "0 1.5rem", height: 56, display: "flex", alignItems: "center", justifyContent: "space-between", boxShadow: "0 1px 4px rgba(0,0,0,0.05)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <Logo logoUrl={logoUrl} />
          <span style={{ fontWeight: 700, fontSize: 15, color: "#790202" }}>{appName}</span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "4px 10px 4px 7px", background: "#fff5f5", border: "0.5px solid #e8a0a0", borderRadius: 20 }}>
            <div style={{ width: 22, height: 22, background: "#790202", borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
            </div>
            <span style={{ fontSize: 12, color: "#790202", fontWeight: 500 }}>{agent.name}</span>
            {esSuperAdmin && (
              <span style={{ fontSize: 10, background: "#4a0a9e", color: "white", padding: "1px 6px", borderRadius: 3 }}>SuperAdmin</span>
            )}
            {!esSuperAdmin && esAdmin && (
              <span style={{ fontSize: 10, background: "#790202", color: "white", padding: "1px 6px", borderRadius: 3 }}>Admin</span>
            )}
          </div>
          <button
            onClick={logout}
            style={{ fontSize: 12, padding: "5px 12px", color: "var(--color-text-secondary)", border: "0.5px solid var(--color-border-tertiary)", borderRadius: 20, cursor: "pointer", background: "transparent" }}
          >
            Salir
          </button>
        </div>
      </div>

      {/* Contenido del hub */}
      <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: "2rem 1rem" }}>

        {/* Selector de tenant para superadmin */}
        {esSuperAdmin && (
          <div style={{ marginBottom: "2rem", width: "100%", maxWidth: 560 }}>
            <div style={{ background: "#f5f0ff", border: "1.5px solid #c4a8f0", borderRadius: 12, padding: "1rem 1.2rem" }}>
              <div style={{ fontSize: 11, fontWeight: 600, color: "#4a0a9e", marginBottom: 8, textTransform: "uppercase", letterSpacing: "0.5px" }}>
                Operar como — inmobiliaria
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {tenantsList.map(t => (
                  <button
                    key={t.id}
                    onClick={() => selectTenantForModule(t)}
                    style={{
                      padding: "6px 14px", borderRadius: 20, fontSize: 12, cursor: "pointer",
                      fontWeight: selectedTenant?.id === t.id ? 700 : 400,
                      background: selectedTenant?.id === t.id ? "#4a0a9e" : "white",
                      color:      selectedTenant?.id === t.id ? "white"   : "#4a0a9e",
                      border:     `1.5px solid ${selectedTenant?.id === t.id ? "#4a0a9e" : "#c4a8f0"}`,
                      transition: "all 0.15s",
                    }}
                  >
                    {t.nombre}
                  </button>
                ))}
                {selectedTenant && (
                  <button
                    onClick={async () => { setSelectedTenant(null); setTenantModulos(null); setTenantConfig({}); await loadAppConfig(null); }}
                    style={{ padding: "6px 14px", borderRadius: 20, fontSize: 12, cursor: "pointer", background: "transparent", color: "#999", border: "1.5px solid #ddd" }}
                  >
                    ✕ Ninguna
                  </button>
                )}
              </div>
              {selectedTenant && (
                <div style={{ fontSize: 11, color: "#4a0a9e", marginTop: 8, opacity: 0.8 }}>
                  Operando como admin de: <strong>{selectedTenant.nombre}</strong>
                </div>
              )}
              {!selectedTenant && (
                <div style={{ fontSize: 11, color: "#999", marginTop: 8 }}>
                  Sin tenant seleccionado — los módulos operarán sin filtro de datos
                </div>
              )}
            </div>
          </div>
        )}

        <div style={{ textAlign: "center", marginBottom: "2.5rem" }}>
          <h2 style={{ fontSize: 22, fontWeight: 700, color: "#790202", margin: "0 0 6px", letterSpacing: "-0.5px" }}>¿Qué módulo querés abrir?</h2>
          <p style={{ fontSize: 13, color: "#888", margin: 0 }}>Seleccioná una opción para continuar</p>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 20, maxWidth: esSuperAdmin ? 840 : 560, width: "100%" }}>

          {/* Tasaciones */}
          {moduloHabilitado("tasaciones") ? (
            esSuperAdmin && !selectedTenant ? (
              <ModuloBloqueadoSinTenant nombre="Tasaciones" />
            ) : (
              <button
                onClick={() => setModulo("tasaciones")}
                style={{ background: "#790202", border: "none", borderRadius: 16, padding: "2rem 1.5rem", cursor: "pointer", textAlign: "left", color: "white", transition: "all 0.15s", boxShadow: "0 4px 20px rgba(121,2,2,0.25)" }}
              >
                <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="1.5" style={{ marginBottom: 14, display: "block", opacity: 0.9 }}>
                  <rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4M7 8h10M7 12h5"/>
                </svg>
                <div style={{ fontWeight: 700, fontSize: 18, marginBottom: 5, letterSpacing: "-0.3px" }}>Tasaciones</div>
                <div style={{ fontSize: 12, opacity: 0.75, lineHeight: 1.5 }}>Base de datos, comparables, cálculo de valor por m², Tokko Broker</div>
              </button>
            )
          ) : (
            <ModuloNoDisponible nombre="Tasaciones" />
          )}

          {/* Alquileres */}
          {moduloHabilitado("alquileres") ? (
            esSuperAdmin && !selectedTenant ? (
              <ModuloBloqueadoSinTenant nombre="Alquileres" />
            ) : (
              <button
                onClick={() => setModulo("alquileres")}
                style={{ background: "white", border: "2px solid #790202", borderRadius: 16, padding: "2rem 1.5rem", cursor: "pointer", textAlign: "left", color: "#790202", transition: "all 0.15s", boxShadow: "0 4px 20px rgba(121,2,2,0.08)" }}
              >
                <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#790202" strokeWidth="1.5" style={{ marginBottom: 14, display: "block", opacity: 0.85 }}>
                  <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>
                  <path d="M9 22V12h6v10"/>
                  <line x1="3" y1="16" x2="21" y2="16" strokeDasharray="2 2"/>
                </svg>
                <div style={{ fontWeight: 700, fontSize: 18, marginBottom: 5, letterSpacing: "-0.3px" }}>Gestión de alquileres</div>
                <div style={{ fontSize: 12, color: "#9e3030", lineHeight: 1.5 }}>Contratos, cobros, liquidaciones, índices ICL/IPC, reportes</div>
              </button>
            )
          ) : (
            <ModuloNoDisponible nombre="Alquileres" />
          )}

          {/* Leads Emprendimientos */}
          {moduloHabilitado("leads_emprendimientos") ? (
            esSuperAdmin && !selectedTenant ? (
              <ModuloBloqueadoSinTenant nombre="Leads emprendimientos" />
            ) : (
              <button
                onClick={() => setModulo("leads_emprendimientos")}
                style={{ background: "white", border: "2px solid #790202", borderRadius: 16, padding: "2rem 1.5rem", cursor: "pointer", textAlign: "left", color: "#790202", transition: "all 0.15s", boxShadow: "0 4px 20px rgba(121,2,2,0.08)" }}
              >
                <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#790202" strokeWidth="1.5" style={{ marginBottom: 14, display: "block", opacity: 0.85 }}>
                  <circle cx="12" cy="8" r="4"/><path d="M4 21v-1a8 8 0 0 1 16 0v1"/>
                </svg>
                <div style={{ fontWeight: 700, fontSize: 18, marginBottom: 5, letterSpacing: "-0.3px" }}>Leads emprendimientos</div>
                <div style={{ fontSize: 12, color: "#9e3030", lineHeight: 1.5 }}>Tablero de leads, reparto por agente, bitácora de seguimiento</div>
              </button>
            )
          ) : (
            <ModuloNoDisponible nombre="Leads emprendimientos" />
          )}

          {/* SuperAdmin — solo visible para role === "superadmin" */}
          {esSuperAdmin && (
            <button
              onClick={() => setModulo("superadmin")}
              style={{ background: "white", border: "2px solid #4a0a9e", borderRadius: 16, padding: "2rem 1.5rem", cursor: "pointer", textAlign: "left", color: "#4a0a9e", transition: "all 0.15s", boxShadow: "0 4px 20px rgba(74,10,158,0.08)" }}
            >
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#4a0a9e" strokeWidth="1.5" style={{ marginBottom: 14, display: "block", opacity: 0.85 }}>
                <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/>
              </svg>
              <div style={{ fontWeight: 700, fontSize: 18, marginBottom: 5, letterSpacing: "-0.3px" }}>SuperAdmin</div>
              <div style={{ fontSize: 12, color: "#7a4aae", lineHeight: 1.5 }}>Inmobiliarias, planes, módulos, logs del sistema</div>
            </button>
          )}

        </div>

        {/* Consumos de Servicios — módulo personal, separado del resto */}
        {moduloHabilitado("consumos_servicios") && (
          <div style={{ marginTop: "1.5rem", width: "100%", maxWidth: esSuperAdmin ? 840 : 560 }}>
            <div style={{ fontSize: 11, letterSpacing: "1.5px", textTransform: "uppercase", color: "#bbb", marginBottom: 10, textAlign: "center" }}>
              Personal
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 20 }}>
              {esSuperAdmin && !selectedTenant ? (
                <ModuloBloqueadoSinTenant nombre="Consumos de Servicios" />
              ) : (
                <button
                  onClick={() => setModulo("consumos_servicios")}
                  style={{ background: "white", border: "2px solid #C9A84C", borderRadius: 16, padding: "2rem 1.5rem", cursor: "pointer", textAlign: "left", color: "#8A5A00", transition: "all 0.15s", boxShadow: "0 4px 20px rgba(201,168,76,0.15)" }}
                >
                  <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#8A5A00" strokeWidth="1.5" style={{ marginBottom: 14, display: "block", opacity: 0.85 }}>
                    <path d="M13 2L3 14h7l-1 8 10-12h-7l1-8z"/>
                  </svg>
                  <div style={{ fontWeight: 700, fontSize: 18, marginBottom: 5, letterSpacing: "-0.3px" }}>Consumos de Servicios</div>
                  <div style={{ fontSize: 12, color: "#a67c00", lineHeight: 1.5 }}>Luz, gas, bomba de agua, alquiler y Visa — uso personal</div>
                </button>
              )}
            </div>
          </div>
        )}

        <p style={{ fontSize: 11, color: "#bbb", marginTop: "2rem", textAlign: "center" }}>
          Inmobiliaria Álvarez · CMZC 486 · Sistema de gestión interna
        </p>
      </div>
    </div>
  );
}

// ── Módulo no disponible en el plan ──────────────────────────────────────────
function ModuloNoDisponible({ nombre }) {
  return (
    <div style={{ background: "#fafafa", border: "2px dashed #ddd", borderRadius: 16, padding: "2rem 1.5rem", textAlign: "left", color: "#bbb" }}>
      <div style={{ fontWeight: 700, fontSize: 18, marginBottom: 5 }}>{nombre}</div>
      <div style={{ fontSize: 12, lineHeight: 1.5 }}>Módulo no disponible en tu plan.<br/>Contactá a tu administrador.</div>
    </div>
  );
}

function ModuloBloqueadoSinTenant({ nombre }) {
  return (
    <div style={{ background: "#faf8ff", border: "2px dashed #c4a8f0", borderRadius: 16, padding: "2rem 1.5rem", textAlign: "left", color: "#9a7dc0" }}>
      <div style={{ fontSize: 22, marginBottom: 10 }}>🏢</div>
      <div style={{ fontWeight: 700, fontSize: 18, marginBottom: 5 }}>{nombre}</div>
      <div style={{ fontSize: 12, lineHeight: 1.5 }}>Seleccioná una inmobiliaria arriba<br/>para acceder a este módulo.</div>
    </div>
  );
}
