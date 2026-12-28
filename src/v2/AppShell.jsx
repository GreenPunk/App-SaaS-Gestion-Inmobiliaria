import { useState, useEffect, useRef } from "react";
import { DB, Auth, sbFetch, rowsToObj } from "./shared/supabase.js";
import { INIT_AGENTS, RenderBackend } from "./shared/utils.js";
import { Logo, injectGlobalStyles } from "./shared/ui.jsx";
import ModuloTasaciones from "./modulos/ModuloTasaciones.jsx";
import ModuloAlquileres from "./modulos/ModuloAlquileres.jsx";
import ModuloLeadsEmprendimientos from "./modulos/ModuloLeadsEmprendimientos.jsx";
import ModuloConsumosServicios from "./modulos/ModuloConsumosServicios.jsx";
import ModuloComparables from "./modulos/ModuloComparables.jsx";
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
export default function AppShell({ soloWhatsapp = false }) {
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

  // Hub de módulos (sidebar): estado del menú lateral en mobile
  const [hubSidebarOpen, setHubSidebarOpen] = useState(false);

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

  // ── Auto-ingreso: si el tenant activo tiene un único módulo de negocio
  // habilitado, se entra directo a ese módulo (sin pasar por el menú lateral).
  // No aplica a superadmin sin tenant seleccionado (ahí no hay módulos que mostrar).
  useEffect(() => {
    if (!agent || modulo) return;
    if (agent.role === "superadmin" && !selectedTenant) return;
    if (tenantModulos === null || tenantModulos === undefined) return; // null = plan sin restricciones → mostrar menú
    const principales = ["tasaciones", "alquileres", "leads_emprendimientos", "comparables"].filter(m => tenantModulos.includes(m));
    if (principales.length === 1 && !tenantModulos.includes("consumos_servicios")) {
      setModulo(principales[0]);
    }
  }, [agent, modulo, tenantModulos, selectedTenant]);

  // ── Modo /whatsapp para superadmin: elegir la inmobiliaria solo ───────────
  // El superadmin no tiene tenant propio, así que en la app principal tiene que
  // elegir uno. En /whatsapp no queremos ese paso: se toman las inmobiliarias que
  // tienen el inbox de WhatsApp habilitado y, si hay una sola (o ya se eligió una
  // antes en este dispositivo), se entra directo. Solo pregunta si hay varias.
  const candidatosWhatsapp = tenantsList.filter(t => t.modulos == null || t.modulos.includes("whatsapp_inbox"));
  const waTenantGuardado = (() => { try { return localStorage.getItem("wa_tenant_id"); } catch { return null; } })();
  const waGuardadoValido = candidatosWhatsapp.some(t => t.id === waTenantGuardado);

  useEffect(() => {
    if (!soloWhatsapp || !agent || agent.role !== "superadmin" || selectedTenant) return;
    const elegido = candidatosWhatsapp.find(t => t.id === waTenantGuardado)
      || (candidatosWhatsapp.length === 1 ? candidatosWhatsapp[0] : null);
    if (elegido) selectTenantForModule(elegido);
  }, [soloWhatsapp, agent, tenantsList, selectedTenant]); // eslint-disable-line react-hooks/exhaustive-deps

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
    <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "#FDFAF6", flexDirection: "column", gap: 16 }}>
      <div style={{ width: 44, height: 44, border: "3px solid #e8a0a0", borderTopColor: "#790202", borderRadius: "50%", animation: "spin 0.9s linear infinite" }} />
      <span style={{ fontSize: 14, color: "#790202" }}>Conectando con la base de datos…</span>
    </div>
  );

  // ── Login ──────────────────────────────────────────────────────────────────
  if (!agent) return (
    <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "#FDFAF6", padding: "1rem", boxSizing: "border-box" }}>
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
              name="email"
              autoComplete="username"
              style={{ width: "100%", boxSizing: "border-box" }}
            />
          </div>
          <div>
            <label style={{ fontSize: 13, color: "#7a1a1a", display: "block", marginBottom: 4 }}>Contraseña</label>
            <input
              type="password"
              name="password"
              autoComplete="current-password"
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

  // ── Modo "solo WhatsApp" (ruta /whatsapp) ──────────────────────────────────
  // Acceso directo al inbox de WhatsApp, pensado para instalarlo en el celular
  // como una app aparte. Usa el mismo login y la misma sesión de Supabase Auth
  // que la app principal (ya se resolvió arriba: loading, login y tenant), pero
  // muestra solo el panel de WhatsApp a pantalla completa, sin menú de módulos.
  if (soloWhatsapp) {
    const eligiendo  = agent?.role === "superadmin" && !selectedTenant;
    const sinTenant  = !eligiendo && !activeTenantId;
    const sinPermiso = !eligiendo && !sinTenant && !moduloHabilitado("whatsapp_inbox");
    const estiloMsg  = { textAlign: "center", maxWidth: 340, color: "#075E54" };
    const linkApp    = <a href="/" style={{ color: "#075E54", fontWeight: 600 }}>Ir a la app</a>;
    let contenido;
    if (eligiendo && tenantsList.length > 0 && candidatosWhatsapp.length === 0) {
      contenido = (
        <div style={estiloMsg}>
          <p style={{ fontSize: 15, margin: "0 0 14px" }}>Ninguna inmobiliaria tiene el inbox de WhatsApp habilitado.</p>
          {linkApp}
        </div>
      );
    } else if (eligiendo && candidatosWhatsapp.length > 1 && !waGuardadoValido) {
      contenido = (
        <div style={estiloMsg}>
          <p style={{ fontSize: 15, margin: "0 0 14px" }}>¿Con qué inmobiliaria querés usar el WhatsApp?</p>
          {candidatosWhatsapp.map(t => (
            <button
              key={t.id}
              onClick={() => { try { localStorage.setItem("wa_tenant_id", t.id); } catch { /* sin storage: solo no se recuerda */ } selectTenantForModule(t); }}
              style={{ display: "block", width: "100%", margin: "0 0 10px", padding: "12px", borderRadius: 10, border: "1px solid #075E54", background: "white", color: "#075E54", fontWeight: 600, fontSize: 15, cursor: "pointer" }}
            >
              {t.nombre}
            </button>
          ))}
        </div>
      );
    } else if (eligiendo) {
      contenido = <span style={{ fontSize: 14, color: "#075E54" }}>Cargando WhatsApp…</span>;
    } else if (sinTenant || sinPermiso) {
      contenido = (
        <div style={estiloMsg}>
          <p style={{ fontSize: 15, margin: "0 0 14px" }}>
            {sinTenant ? "Este usuario no tiene una inmobiliaria asignada." : "Este usuario no tiene habilitado el inbox de WhatsApp."}
          </p>
          {linkApp}
        </div>
      );
    } else {
      contenido = (
        <WhatsAppPanel
          tenantId={activeTenantId}
          agentId={agent?.id}
          agentNombre={agent?.name}
          backendUrl={tenantConfig?.backendUrl}
          modoPagina
        />
      );
    }
    return (
      <div style={{ height: "100dvh", background: "#ECE5DD", display: "flex", alignItems: "center", justifyContent: "center", padding: "1rem", boxSizing: "border-box" }}>
        {contenido}
      </div>
    );
  }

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

  if (modulo === "comparables") {
    return (
      <ModuloComparables
        key={activeTenantId ?? "__global__"}
        agent={agent}
        onExit={() => { setModulo(null); if (agent?.role === "superadmin") setSelectedTenant(null); }}
        config={{
          logoUrl,
          tenantId: activeTenantId,
          backendUrl: tenantConfig?.backendUrl,
        }}
      />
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
        onIngresarTenant={async (tenant) => {
          await selectTenantForModule(tenant);
          setModulo(null);
        }}
      />
    );
  }

  // ── Hub de módulos — menú lateral (sidebar) ────────────────────────────────
  // Reemplaza la vieja grilla de "tarjetas de módulo": ahora se accede a los
  // módulos activos del tenant desde un menú lateral, al estilo del layout de
  // Magic Patterns. Solo se listan los módulos habilitados — si un módulo no
  // está en el plan del tenant, directamente no aparece (antes se mostraba
  // como tarjeta deshabilitada). Si el tenant tiene un único módulo de negocio
  // activo, el efecto de más arriba entra directo a él y esta pantalla ni se ve.
  const esSuperAdmin = agent?.role === "superadmin";
  const esAdmin      = agent?.role === "admin" || esSuperAdmin;
  const sinTenantSeleccionado = esSuperAdmin && !selectedTenant;

  const MODULOS_MENU = [
    {
      key: "tasaciones", label: "Tasaciones",
      icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4M7 8h10M7 12h5"/></svg>,
    },
    {
      key: "alquileres", label: "Gestión de alquileres",
      icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 22V12h6v10"/></svg>,
    },
    {
      key: "leads_emprendimientos", label: "Leads emprendimientos",
      icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="12" cy="8" r="4"/><path d="M4 21v-1a8 8 0 0 1 16 0v1"/></svg>,
    },
    {
      key: "comparables", label: "Comparables de mercado",
      icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 5-6"/></svg>,
    },
  ];
  const modulosMenuHabilitados = sinTenantSeleccionado ? [] : MODULOS_MENU.filter(m => moduloHabilitado(m.key));
  const consumosHabilitado = !sinTenantSeleccionado && moduloHabilitado("consumos_servicios");

  const irAModulo = (key) => { setHubSidebarOpen(false); setModulo(key); };

  return (
    <div className="app-shell">
      {/* Overlay para cerrar el menú en mobile */}
      <div className={`sidebar-overlay${hubSidebarOpen ? " mobile-open" : ""}`} onClick={() => setHubSidebarOpen(false)} />

      <div className={`sidebar${hubSidebarOpen ? " mobile-open" : ""}`}>
        <div className="sidebar-logo">
          <div className="logo-box">
            <Logo logoUrl={logoUrl} size={30} />
            <div>
              <div className="logo-name">{appName}</div>
              <div className="logo-sub">Panel de gestión</div>
            </div>
          </div>
        </div>

        {esSuperAdmin && (
          <div className="sidebar-section">
            <div className="sidebar-label">Operar como</div>
            {tenantsList.map(t => (
              <button
                key={t.id}
                className={`nav-item${selectedTenant?.id === t.id ? " active" : ""}`}
                onClick={() => selectTenantForModule(t)}
              >
                <span className="nav-icon">🏢</span>{t.nombre}
              </button>
            ))}
            {selectedTenant && (
              <button className="nav-item" onClick={async () => { setSelectedTenant(null); setTenantModulos(null); setTenantConfig({}); await loadAppConfig(null); }}>
                <span className="nav-icon">✕</span>Ninguna
              </button>
            )}
          </div>
        )}

        <div className="sidebar-section">
          <div className="sidebar-label">Módulos</div>
          {sinTenantSeleccionado ? (
            <div style={{ fontSize: 11.5, color: "rgba(255,255,255,0.35)", padding: "2px 8px", lineHeight: 1.5 }}>
              Seleccioná una inmobiliaria arriba para ver sus módulos activos.
            </div>
          ) : modulosMenuHabilitados.length === 0 ? (
            <div style={{ fontSize: 11.5, color: "rgba(255,255,255,0.35)", padding: "2px 8px", lineHeight: 1.5 }}>
              Este plan no tiene módulos activos.
            </div>
          ) : (
            modulosMenuHabilitados.map(m => (
              <button key={m.key} className="nav-item" onClick={() => irAModulo(m.key)}>
                <span className="nav-icon">{m.icon}</span>{m.label}
              </button>
            ))
          )}
        </div>

        {consumosHabilitado && (
          <div className="sidebar-section">
            <div className="sidebar-label">Personal</div>
            <button className="nav-item" onClick={() => irAModulo("consumos_servicios")}>
              <span className="nav-icon">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M13 2L3 14h7l-1 8 10-12h-7l1-8z"/></svg>
              </span>
              Consumos de servicios
            </button>
          </div>
        )}

        {/* Acceso a SuperAdmin — posición fija, solo visible con rol autorizado */}
        {esSuperAdmin && (
          <div className="sidebar-section">
            <div className="sidebar-label">Sistema</div>
            <button className="nav-item" onClick={() => irAModulo("superadmin")}>
              <span className="nav-icon">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>
              </span>
              SuperAdmin
            </button>
          </div>
        )}

        <div className="sidebar-footer">
          <div className="user-card">
            <div className="user-avatar">{(agent.name || "?").charAt(0).toUpperCase()}</div>
            <div>
              <div className="user-name">{agent.name}</div>
              <div className="user-role">{esSuperAdmin ? "SuperAdmin" : esAdmin ? "Admin" : "Agente"}</div>
            </div>
          </div>
          <button
            onClick={logout}
            style={{ width: "100%", marginTop: 10, fontSize: 12, padding: "7px", color: "rgba(255,255,255,0.6)", border: "1px solid rgba(255,255,255,0.15)", borderRadius: 8, cursor: "pointer", background: "transparent" }}
          >
            Salir
          </button>
        </div>
      </div>

      <div className="main-content">
        <div className="topbar">
          <button className="appshell-hamburger" onClick={() => setHubSidebarOpen(true)} aria-label="Abrir menú">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#44403C" strokeWidth="2"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg>
          </button>
          <span className="topbar-title">{esSuperAdmin && selectedTenant ? selectedTenant.nombre : appName}</span>
        </div>

        <div className="page-content" style={{ minHeight: "calc(100vh - 56px)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", textAlign: "center" }}>
          {sinTenantSeleccionado ? (
            <>
              <div style={{ fontSize: 30, marginBottom: 10 }}>🏢</div>
              <h2 style={{ fontSize: 18, color: "var(--text-primary)", margin: "0 0 6px" }}>Seleccioná una inmobiliaria</h2>
              <p style={{ fontSize: 13, color: "var(--text-muted)", maxWidth: 320 }}>
                Elegí un tenant en "Operar como" para ver y usar sus módulos activos.
              </p>
            </>
          ) : (
            <>
              <h2 style={{ fontSize: 18, color: "var(--text-primary)", margin: "0 0 6px" }}>Hola, {(agent.name || "").split(" ")[0]}</h2>
              <p style={{ fontSize: 13, color: "var(--text-muted)", maxWidth: 320 }}>
                Elegí un módulo del menú de la izquierda para empezar.
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
