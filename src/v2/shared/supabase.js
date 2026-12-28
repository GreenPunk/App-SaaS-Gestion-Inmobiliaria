// ─── SUPABASE — credenciales y helpers compartidos ───────────────────────────
// Para migrar a otro proyecto Supabase: cambiá solo estas dos constantes.
// En Fase 2 (multi-tenant) estas vendrán por props/config del tenant.

export const SB_URL = "https://sjsrdprjriwuefasmqjz.supabase.co";

// ⚠️ SEGURIDAD: Clave anon de Supabase — visible en el bundle JS.
// NUNCA usar service_role key aquí.
// Para producción robusta: implementar RLS en Supabase.
// Ver: https://supabase.com/docs/guides/auth/row-level-security
export const SB_KEY = "sb_publishable_s4maUZCAkBrxd2CC_rcskg_ao0bFJmP";

// ─── Supabase Auth — cliente oficial solo para autenticación ─────────────────
// Usamos el SDK únicamente para auth (signIn, signOut, getSession).
// El resto de operaciones DB siguen usando sbFetch directo (sin dependencia extra).
import { createClient } from "@supabase/supabase-js";
const _supabase = createClient(SB_URL, SB_KEY);

export const Auth = {
  signIn: (email, password) =>
    _supabase.auth.signInWithPassword({ email, password }),
  signOut: () =>
    _supabase.auth.signOut(),
  getSession: () =>
    _supabase.auth.getSession(),
  onAuthChange: (callback) =>
    _supabase.auth.onAuthStateChange(callback),
};

// ─── Fetch genérico contra la REST API de Supabase ───────────────────────────
export async function sbFetch(path, opts = {}) {
  // Si hay sesión activa de Auth, usar su token JWT en lugar de la anon key.
  // Esto permite que RLS funcione correctamente cuando se implemente.
  let authToken = SB_KEY;
  try {
    const { data } = await _supabase.auth.getSession();
    if (data?.session?.access_token) authToken = data.session.access_token;
  } catch {}

  const res = await fetch(`${SB_URL}/rest/v1/${path}`, {
    ...opts,
    headers: {
      "apikey": SB_KEY,
      "Authorization": `Bearer ${authToken}`,
      "Content-Type": "application/json",
      "Prefer": opts.prefer || "return=representation",
      ...(opts.headers || {}),
    },
  });
  if (!res.ok) { const e = await res.text(); throw new Error(e); }
  const t = await res.text();
  return t ? JSON.parse(t) : [];
}

// ─── DB — helpers para el módulo Tasaciones y datos globales ─────────────────
export const DB = {
  // ── list: filtra por tenant_id cuando se pasa.
  // SEGURIDAD: sin tenantId devuelve array vacío para evitar cruce de datos entre tenants.
  // Para leer todos los tenants (superadmin), usar DB.listAll(tbl).
  list: (tbl, tenantId) => {
    if (!tenantId) return Promise.resolve([]);
    return sbFetch(`${tbl}?select=id,data&order=id.asc&tenant_id=eq.${tenantId}`);
  },
  // listAll: sin filtro de tenant — exclusivo para superadmin (reportes, logs globales).
  listAll: (tbl) => sbFetch(`${tbl}?select=id,data&order=id.asc`),

  // Agents: trae también tenant_id (columna separada, no está dentro de data)
  // SEGURIDAD: sin tenantId devuelve vacío. Para todos los agentes usar DB.listAllAgents().
  listAgents: (tenantId) => {
    if (!tenantId) return Promise.resolve([]);
    return sbFetch(`agents?select=id,data,tenant_id&order=id.asc&tenant_id=eq.${tenantId}`);
  },
  // listAllAgents: sin filtro — exclusivo para superadmin.
  listAllAgents: () => sbFetch(`agents?select=id,data,tenant_id&order=id.asc`),

  // Buscar un agente por email (para login con Supabase Auth)
  getAgentByEmail: (email) =>
    sbFetch(`agents?select=id,data,tenant_id&data->>email=eq.${encodeURIComponent(email)}&limit=1`),

  // Datos del tenant en sí (fila de `tenants`, no `data` jsonb de otra tabla).
  // Se usa, por ejemplo, para leer `render_url` y despertar el backend en
  // Render al entrar a un módulo que depende de que esté corriendo.
  getTenant: (tenantId) => {
    if (!tenantId) return Promise.resolve(null);
    return sbFetch(`tenants?id=eq.${tenantId}&select=id,nombre,render_url`)
      .then(rows => rows[0] || null)
      .catch(() => null);
  },

  // ── Cuentas Personales (módulo Consumos de Servicios) ──────────────────────
  // Lee el contrato de alquiler propio de Ale desde `alq_contratos` (tabla del
  // módulo Alquileres, tenant "Inmobiliaria Álvarez" — SÍ, es una lectura
  // cross-tenant intencional: Ale es inquilino de un contrato gestionado por
  // su propia inmobiliaria. Funciona porque las policies de alq_contratos son
  // anon_full_access (sin RLS real por tenant todavía, ver nota de seguridad
  // arriba). El id de contrato y el tenant_id de origen están guardados en
  // serv_config (tipo: "cuentas_personales_config").
  getContratoAlquilerPropio: async (contratoId) => {
    if (!contratoId) return null;
    const rows = await sbFetch(`alq_contratos?id=eq.${contratoId}&select=id,data`);
    return rows[0]?.data || null;
  },
  // Últimos pagos de ese contrato (para leer montoContrato/pctAplicado del
  // período vigente — el aumento por ICL se registra ahí, no en el contrato).
  getPagosContratoAlquiler: async (contratoId) => {
    if (!contratoId) return [];
    const rows = await sbFetch(`alq_pagos?data->>contratoId=eq.${contratoId}&select=id,data&order=id.desc&limit=6`);
    return rows.map(r => r.data);
  },
  // Cotización del dólar tarjeta (oficial + 30%), vía dolarapi.com — mismo
  // criterio que la fórmula del Excel original (K3 = K2 * 1.3).
  getCotizacionDolarTarjeta: async () => {
    try {
      const res = await fetch("https://dolarapi.com/v1/dolares/tarjeta");
      if (!res.ok) return null;
      const data = await res.json();
      return { compra: data.compra, venta: data.venta, fecha: data.fechaActualizacion };
    } catch {
      return null;
    }
  },

  // insert: siempre incluye tenant_id en el payload si se pasa.
  insert: (tbl, data, tenantId) => {
    const payload = tenantId ? { data, tenant_id: tenantId } : { data };
    return sbFetch(tbl, { method: "POST", body: JSON.stringify(payload) });
  },

  update: (tbl, id, data)  => sbFetch(`${tbl}?id=eq.${id}`, { method: "PATCH", body: JSON.stringify({ data }) }),
  remove: (tbl, id)        => sbFetch(`${tbl}?id=eq.${id}`, { method: "DELETE", prefer: "return=minimal" }),

  // clearAll: con tenantId borra SOLO los registros de ese tenant.
  // Sin tenantId borra TODO — solo usar desde superadmin o tests.
  // CRÍTICO: nunca llamar sin tenantId desde código de módulo.
  clearAll: async (tbl, tenantId) => {
    try {
      const filter = tenantId ? `tenant_id=eq.${tenantId}` : `id=neq.0`;
      await sbFetch(`${tbl}?${filter}`, { method: "DELETE", prefer: "return=minimal" });
    } catch {}
  },

  // Registro de eventos — tabla app_logs
  // Siempre incluir tenant_id para no mezclar logs entre inmobiliarias.
  insertLog: (entry) =>
    sbFetch("app_logs", { method: "POST", body: JSON.stringify(entry), headers: { "Prefer": "return=minimal" } })
      .catch(() => {}),
  // listLogs: filtra por tenant cuando se pasa.
  // SEGURIDAD: sin tenantId devuelve vacío. Para ver todos los logs usar DB.listAllLogs().
  listLogs: (limit = 200, tenantId) => {
    if (!tenantId) return Promise.resolve([]);
    return sbFetch(`app_logs?select=*&order=ts.desc&limit=${limit}&tenant_id=eq.${tenantId}`).catch(() => []);
  },
  // listAllLogs: sin filtro de tenant — para el panel de superadmin.
  listAllLogs: (limit = 200) =>
    sbFetch(`app_logs?select=*&order=ts.desc&limit=${limit}`).catch(() => []),

  // Configuración global (clave/valor) — con aislamiento por tenant
  setConfig: (key, val, tenantId) => {
    const payload = tenantId ? { key, value: val, tenant_id: tenantId } : { key, value: val };
    return sbFetch("app_config", {
      method: "POST",
      body: JSON.stringify(payload),
      headers: { "Prefer": "resolution=merge-duplicates,return=representation" },
    });
  },
  // getConfig: con tenantId lee config del tenant. Sin tenantId lee config global (tenant_id IS NULL).
  getConfig: async (key, def = null, tenantId) => {
    try {
      const filter = tenantId
        ? `&tenant_id=eq.${tenantId}`
        : `&tenant_id=is.null`;
      const rows = await sbFetch(`app_config?key=eq.${encodeURIComponent(key)}${filter}&select=value`);
      return rows[0] != null ? rows[0].value : def;
    } catch { return def; }
  },

  // ── Storage: plantillas .docx — path con prefijo por tenant ───────────────
  // Con tenantId: `{tenantId}/plantillas/{tipo}.docx`  → aislado por inmobiliaria
  // Sin tenantId: `plantillas/{tipo}.docx`             → comportamiento anterior
  uploadPlantilla: async (tipo, file, tenantId) => {
    const path = tenantId ? `${tenantId}/plantillas/${tipo}.docx` : `plantillas/${tipo}.docx`;
    const res = await fetch(`${SB_URL}/storage/v1/object/${path}`, {
      method: "POST",
      headers: {
        "apikey": SB_KEY,
        "Authorization": `Bearer ${SB_KEY}`,
        "Content-Type": "application/octet-stream",
        "x-upsert": "true",
      },
      body: file,
    });
    if (!res.ok) { const e = await res.text(); throw new Error(e); }
    return `${SB_URL}/storage/v1/object/public/${path}?t=${Date.now()}`;
  },
  deletePlantilla: async (tipo, tenantId) => {
    const path = tenantId ? `${tenantId}/plantillas/${tipo}.docx` : `plantillas/${tipo}.docx`;
    const res = await fetch(`${SB_URL}/storage/v1/object/${path}`, {
      method: "DELETE",
      headers: { "apikey": SB_KEY, "Authorization": `Bearer ${SB_KEY}` },
    });
    return res.ok;
  },
  downloadPlantillaAsFile: async (url, nombre) => {
    const res = await fetch(url + "?t=" + Date.now());
    if (!res.ok) throw new Error("No se pudo descargar la plantilla desde Supabase");
    const blob = await res.blob();
    return new File(
      [blob],
      nombre,
      { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }
    );
  },

  // ── Propietarios de tasaciones (tas_propietarios) ─────────────────────────
  // SEGURIDAD: sin tenantId devuelve vacío.
  listPropietarios: (tenantId) => {
    if (!tenantId) return Promise.resolve([]);
    return sbFetch(`tas_propietarios?select=*&order=created_at.desc&tenant_id=eq.${tenantId}`).catch(() => []);
  },
  insertPropietario: (data, tenantId) => {
    const payload = tenantId ? { ...data, tenant_id: tenantId } : data;
    return sbFetch("tas_propietarios", {
      method: "POST",
      body: JSON.stringify(payload),
      headers: { "Prefer": "resolution=merge-duplicates,return=representation" },
    });
  },
  updatePropietario: (id, data) =>
    sbFetch(`tas_propietarios?id=eq.${id}`, { method: "PATCH", body: JSON.stringify(data) }),

  // ── Recordatorios (tas_recordatorios) ────────────────────────────────────
  // SEGURIDAD: sin tenantId devuelve vacío.
  listRecordatorios: (tenantId) => {
    if (!tenantId) return Promise.resolve([]);
    return sbFetch(`tas_recordatorios?select=*&order=created_at.desc&tenant_id=eq.${tenantId}`).catch(() => []);
  },
  insertRecordatorio: (data, tenantId) => {
    const payload = tenantId ? { ...data, tenant_id: tenantId } : data;
    return sbFetch("tas_recordatorios", {
      method: "POST",
      body: JSON.stringify(payload),
      headers: { "Prefer": "return=representation" },
    });
  },
  updateRecordatorio: (id, data) =>
    sbFetch(`tas_recordatorios?id=eq.${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  cancelRecordatorio: (id) =>
    sbFetch(`tas_recordatorios?id=eq.${id}`, {
      method: "PATCH",
      body: JSON.stringify({ estado: "cancelado" }),
    }),

  // ── Adjuntos del módulo Consumos de Servicios ──────────────────────────────
  // Sube la foto/PDF de una factura (Edenor/Naturgy/Visa) al bucket público
  // `serv-adjuntos` — mismo patrón que `subirAdjunto` (leads), con su propio
  // bucket para no mezclar archivos de módulos distintos. `fuente` agrupa el
  // archivo (ej. "edenor", "naturgy", "visa"), el nombre lleva timestamp para
  // no pisar archivos previos con el mismo nombre.
  subirFacturaServicio: async (tenantId, fuente, file) => {
    const nombreSeguro = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const path = `serv-adjuntos/${tenantId}/${fuente}/${Date.now()}-${nombreSeguro}`;
    const res = await fetch(`${SB_URL}/storage/v1/object/${path}`, {
      method: "POST",
      headers: {
        "apikey": SB_KEY,
        "Authorization": `Bearer ${SB_KEY}`,
        "Content-Type": file.type || "application/octet-stream",
        "x-upsert": "true",
      },
      body: file,
    });
    if (!res.ok) { const e = await res.text(); throw new Error(e); }
    return { url: `${SB_URL}/storage/v1/object/public/${path}`, nombre: file.name };
  },
};

// ─── DBAlq — helpers exclusivos del módulo Alquileres ────────────────────────
// Con tenantId filtra por tenant. Sin tenantId devuelve todo (superadmin).
export const DBAlq = {
  // SEGURIDAD: sin tenantId devuelve vacío — nunca exponer datos de otro tenant.
  // Para leer sin filtro (superadmin global) usar DBAlq.listAll(tbl).
  list: (tbl, tenantId) => {
    if (!tenantId) return Promise.resolve([]);
    return sbFetch(`${tbl}?select=id,data&order=id.asc&tenant_id=eq.${tenantId}`);
  },
  listAll: (tbl) => sbFetch(`${tbl}?select=id,data&order=id.asc`),
  // insert: siempre incluye tenant_id en el payload si se pasa.
  insert: (tbl, data, tenantId) => {
    const payload = tenantId ? { data, tenant_id: tenantId } : { data };
    return sbFetch(tbl, { method: "POST", body: JSON.stringify(payload) });
  },
  update: (tbl, id, data) => sbFetch(`${tbl}?id=eq.${id}`, { method: "PATCH", body: JSON.stringify({ data }) }),
  remove: (tbl, id)       => sbFetch(`${tbl}?id=eq.${id}`, { method: "DELETE", prefer: "return=minimal" }),
};

// ─── DBLeads — helpers exclusivos del módulo Leads Emprendimientos ───────────
// Mismo estilo que DBAlq. Tablas con columnas explícitas (no jsonb genérico):
// emp_lead_estados, emp_leads, emp_lead_eventos.
export const DBLeads = {
  // Estados del pipeline (por tenant, ordenados)
  listEstados: (tenantId) =>
    sbFetch(`emp_lead_estados?select=*&order=orden.asc&tenant_id=eq.${tenantId}`),
  createEstado: (data, tenantId) =>
    sbFetch("emp_lead_estados", { method: "POST", body: JSON.stringify({ ...data, tenant_id: tenantId }) }),
  // Editar nombre/color/SLA de un estado existente (no se puede tocar el
  // tenant_id ni el id, solo las características visuales/de configuración).
  updateEstado: (id, data) =>
    sbFetch(`emp_lead_estados?id=eq.${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  // Solo se llama si el caller ya verificó que no hay leads en ese estado —
  // ver chequeo en el modal antes de ofrecer el botón de borrar.
  eliminarEstado: (id) =>
    sbFetch(`emp_lead_estados?id=eq.${id}`, { method: "DELETE", prefer: "return=minimal" }),

  // Leads — con filtros opcionales por estado / agente / fuente
  listLeads: (tenantId, filtros = {}) => {
    let q = `emp_leads?select=*&order=created_at.desc&tenant_id=eq.${tenantId}`;
    if (filtros.estado_id) q += `&estado_id=eq.${filtros.estado_id}`;
    if (filtros.agente_id) q += `&agente_id=eq.${filtros.agente_id}`;
    if (filtros.fuente)    q += `&fuente=eq.${encodeURIComponent(filtros.fuente)}`;
    return sbFetch(q);
  },

  // Alta manual — para consultas que entran por otro canal (llamada, WhatsApp
  // directo, alguien que se acerca a la oficina). lead_id_externo se genera acá
  // porque no viene de ningún mail, pero la tabla lo pide NOT NULL + unique.
  createLead: (data, tenantId) =>
    sbFetch("emp_leads", {
      method: "POST",
      body: JSON.stringify({ ...data, lead_id_externo: crypto.randomUUID(), tenant_id: tenantId }),
    }),

  // Cambia estado del lead y registra el evento en la bitácora automáticamente.
  // También pisa estado_actualizado_en con el momento exacto del cambio —
  // es lo que alimenta la barra de tiempo en el tablero (cuánto lleva el
  // lead en el estado actual).
  updateLeadEstado: (id, estadoAnteriorId, estadoNuevoId, agenteId) =>
    sbFetch(`emp_leads?id=eq.${id}`, {
      method: "PATCH",
      // El objetivo de "requiere_confirmacion" es del paso anterior — al
      // cambiar de estado se resetea, así el próximo estado arranca sin
      // confirmar (ver BotonObjetivo en el módulo).
      body: JSON.stringify({ estado_id: estadoNuevoId, estado_actualizado_en: new Date().toISOString(), objetivo_cumplido: false, objetivo_cumplido_en: null }),
    })
      .then(r => { DBLeads.addEvento(id, agenteId, "cambio_estado", null, estadoAnteriorId, estadoNuevoId); return r; }),

  // Igual que updateLeadEstado pero para el pase automático por SLA vencido
  // (nadie lo tocó, lo movió el reloj) — mismo tipo de evento "cambio_estado"
  // pero con un detalle que lo distingue en la bitácora de un cambio manual.
  moverLeadPorSlaVencido: (id, estadoAnteriorId, estadoNuevoId, slaHoras) =>
    sbFetch(`emp_leads?id=eq.${id}`, {
      method: "PATCH",
      body: JSON.stringify({ estado_id: estadoNuevoId, estado_actualizado_en: new Date().toISOString(), objetivo_cumplido: false, objetivo_cumplido_en: null }),
    })
      .then(r => {
        DBLeads.addEvento(id, null, "cambio_estado", `Movido automáticamente — superó el SLA de ${slaHoras} h en el estado anterior.`, estadoAnteriorId, estadoNuevoId);
        return r;
      }),

  // ANTES reasignaba el agente sin dejar rastro en la bitácora (a diferencia
  // de updateLeadEstado, que sí). Ahora sigue el mismo patrón: registra quién
  // reasignó y de qué agente a qué agente, para reconstruir el recorrido
  // completo del lead.
  updateLeadAgente: (id, agenteAnteriorId, agenteNuevoId, autorId) =>
    sbFetch(`emp_leads?id=eq.${id}`, { method: "PATCH", body: JSON.stringify({ agente_id: agenteNuevoId }) })
      .then(r => { DBLeads.addEvento(id, autorId, "reasignacion", null, null, null, agenteAnteriorId, agenteNuevoId); return r; }),

  // Marca/desmarca si ya se cumplió el objetivo del estado actual del lead
  // (ej. "mensaje enviado"). No se registra en la bitácora — es un flag de
  // trabajo, no un evento del recorrido del lead.
  updateLeadObjetivo: (id, cumplido) =>
    sbFetch(`emp_leads?id=eq.${id}`, {
      method: "PATCH",
      body: JSON.stringify({ objetivo_cumplido: cumplido, objetivo_cumplido_en: cumplido ? new Date().toISOString() : null }),
    }),

  // Dispara la revisión de SLA vencidos en el servidor (Edge Function) —
  // además del cron cada 20 min, se llama cada vez que alguien abre el
  // Tablero, para no tener que esperar al próximo ciclo. Es best-effort:
  // si falla (o la función todavía no está desplegada), no rompe la carga
  // de la pantalla — el cron de todas formas la cubre en el peor caso.
  //
  // OJO: la función lógicamente se llama "revisar-leads-vencidos", pero al
  // desplegarla quedó con el slug/URL "quick-responder" (quirk del deploy
  // vía MCP). Si el día de mañana se vuelve a desplegar con el slug
  // correcto, actualizar esta URL.
  revisarLeadsVencidos: () =>
    fetch(`${SB_URL}/functions/v1/quick-responder`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` },
    }).then(r => r.json()).catch(() => null),

  // Bitácora — nunca se borra, un registro por evento.
  // agenteAnteriorId/agenteNuevoId son para tipo "reasignacion" (igual patrón
  // que estadoAnteriorId/estadoNuevoId para "cambio_estado").
  // Si el evento es una nota, además cachea el texto en emp_leads para poder
  // mostrarlo en el tablero sin traer toda la bitácora por cada lead.
  addEvento: (leadId, agenteId, tipo, detalle = null, estadoAnteriorId = null, estadoNuevoId = null, agenteAnteriorId = null, agenteNuevoId = null) => {
    const req = sbFetch("emp_lead_eventos", {
      method: "POST",
      body: JSON.stringify({
        lead_id: leadId, agente_id: agenteId, tipo, detalle,
        estado_anterior_id: estadoAnteriorId, estado_nuevo_id: estadoNuevoId,
        agente_anterior_id: agenteAnteriorId, agente_nuevo_id: agenteNuevoId,
      }),
    });
    if (tipo === "nota" && detalle) {
      req.then(() =>
        sbFetch(`emp_leads?id=eq.${leadId}`, {
          method: "PATCH",
          body: JSON.stringify({ ultima_nota: detalle, ultima_nota_fecha: new Date().toISOString() }),
        })
      ).catch(() => {});
    }
    return req;
  },
  listEventos: (leadId) =>
    sbFetch(`emp_lead_eventos?select=*&lead_id=eq.${leadId}&order=created_at.desc`),

  // Eventos de un conjunto de leads (para estadísticas). emp_lead_eventos no
  // tiene tenant_id propio — se filtra por los ids de leads que el caller ya
  // cargó para su tenant (evita depender de embedded-filter de PostgREST).
  listEventosPorLeads: (leadIds, tipo) => {
    if (!leadIds || !leadIds.length) return Promise.resolve([]);
    let q = `emp_lead_eventos?select=*&lead_id=in.(${leadIds.join(",")})&order=created_at.asc`;
    if (tipo) q += `&tipo=eq.${encodeURIComponent(tipo)}`;
    return sbFetch(q);
  },

  // Color y "activo en leads" del agente — viven dentro de agents.data (jsonb).
  // IMPORTANTE: un PATCH sobre `data` reemplaza toda la columna, no mergea.
  // Por eso traemos el `data` actual del agente y mergeamos antes de guardar,
  // igual que hace el resto del sistema (nunca patchear jsonb parcial).
  updateAgenteLeadsConfig: async (agentId, color, activo) => {
    const rows = await sbFetch(`agents?id=eq.${agentId}&select=id,data`);
    const current = rows[0]?.data || {};
    return sbFetch(`agents?id=eq.${agentId}`, {
      method: "PATCH",
      body: JSON.stringify({ data: { ...current, color, activo_leads: activo } }),
    });
  },

  // ── Adjuntos (Fase 10) — PDF o imagen para mandar por WhatsApp/mail ────────
  // WhatsApp Web (wa.me) y mailto no soportan adjuntar archivos por link, así
  // que se sube a Supabase Storage (bucket público `emp-adjuntos`) y se
  // comparte la URL dentro del mensaje. `carpeta` agrupa el archivo (ej.
  // `leads/123` para un adjunto puntual de ese lead, `respuestas` para el
  // adjunto por defecto de una plantilla) — mismo patrón de paths que
  // `uploadPlantilla`, con nombre de archivo prefijado con timestamp para no
  // pisar archivos previos con el mismo nombre.
  subirAdjunto: async (tenantId, carpeta, file) => {
    const nombreSeguro = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const path = `emp-adjuntos/${tenantId}/${carpeta}/${Date.now()}-${nombreSeguro}`;
    const res = await fetch(`${SB_URL}/storage/v1/object/${path}`, {
      method: "POST",
      headers: {
        "apikey": SB_KEY,
        "Authorization": `Bearer ${SB_KEY}`,
        "Content-Type": file.type || "application/octet-stream",
        "x-upsert": "true",
      },
      body: file,
    });
    if (!res.ok) { const e = await res.text(); throw new Error(e); }
    return { url: `${SB_URL}/storage/v1/object/public/${path}`, nombre: file.name };
  },

  // ── Respuestas rápidas (emp_respuestas_rapidas) ────────────────────────────
  // Plantillas de mensaje reutilizables por cualquier agente al contactar un
  // lead por WhatsApp o mail. Compartidas a nivel tenant (no por agente).
  listRespuestasRapidas: (tenantId) =>
    sbFetch(`emp_respuestas_rapidas?select=*&order=orden.asc,id.asc&tenant_id=eq.${tenantId}&activo=eq.true`),
  createRespuestaRapida: (data, tenantId) =>
    sbFetch("emp_respuestas_rapidas", { method: "POST", body: JSON.stringify({ ...data, tenant_id: tenantId }) }),
  updateRespuestaRapida: (id, data) =>
    sbFetch(`emp_respuestas_rapidas?id=eq.${id}`, {
      method: "PATCH",
      body: JSON.stringify({ ...data, updated_at: new Date().toISOString() }),
    }),
  // Borrado lógico (activo=false) en vez de DELETE, para no perder el
  // historial si alguna vez se quiere auditar qué mensajes se mandaban.
  deleteRespuestaRapida: (id) =>
    sbFetch(`emp_respuestas_rapidas?id=eq.${id}`, { method: "PATCH", body: JSON.stringify({ activo: false }) }),

  // ── Archivos (emp_archivos) ─────────────────────────────────────────────────
  // Repositorio de links a archivos guardados en una carpeta pública de Drive
  // (listas de precios, planos, brochures) para adjuntar rápido al mandar un
  // WhatsApp o mail. Solo se guarda título + link acá; el archivo en sí vive
  // en Drive, no en Supabase Storage. Mismo patrón que respuestas rápidas
  // (compartido a nivel tenant, borrado lógico con activo=false).
  listArchivos: (tenantId) =>
    sbFetch(`emp_archivos?select=*&order=orden.asc,id.asc&tenant_id=eq.${tenantId}&activo=eq.true`),
  createArchivo: (data, tenantId) =>
    sbFetch("emp_archivos", { method: "POST", body: JSON.stringify({ ...data, tenant_id: tenantId }) }),
  updateArchivo: (id, data) =>
    sbFetch(`emp_archivos?id=eq.${id}`, {
      method: "PATCH",
      body: JSON.stringify({ ...data, updated_at: new Date().toISOString() }),
    }),
  deleteArchivo: (id) =>
    sbFetch(`emp_archivos?id=eq.${id}`, { method: "PATCH", body: JSON.stringify({ activo: false }) }),
};

// ─── Utilidad: convierte filas {id, data, ...extras} de Supabase a objetos planos ─
export const rowsToObj = rows => rows.map(r => {
  const { data, id, ...extras } = r;
  return { ...extras, ...(data || {}), id, _sbId: id };
});

// ─── DBUnidades — módulo "Unidades / Lista de precios" (Tortugas Woods y
// futuros emprendimientos: el filtro por `emprendimiento` es lo que permite
// cargar más de un proyecto sin tocar el esquema) ─────────────────────────────
//
// Nota (sesión cocheras/baulera): `emp_unidades` ya tiene en Supabase las
// columnas `cochera_cubierta` / `cochera_semicubierta` / `baulera` (boolean)
// — se usan para registrar la preferencia del lead que reserva o compra la
// unidad, NO como inventario propio (la cochera/baulera no tiene código de
// unidad individual en la lista de precios). Además existen
// `emp_unidad_eventos` (bitácora de cambios de estado, calcada de
// `emp_lead_eventos`) y `emp_extras_precio` (precios de referencia de
// cochera cubierta / semicubierta / baulera, independientes de cualquier
// unidad — 3 filas por emprendimiento, ya sembradas). Las tres tablas ya
// existían en la base pero no estaban conectadas desde el frontend; quedan
// conectadas acá.
export const DBUnidades = {
  listUnidades: (tenantId, emprendimiento) =>
    sbFetch(
      `emp_unidades?select=*&tenant_id=eq.${tenantId}&emprendimiento=eq.${encodeURIComponent(emprendimiento)}&order=edificio.asc,piso.asc,uf.asc`
    ),

  // Lista de emprendimientos con unidades cargadas para este tenant (para un
  // selector, el día que haya más de uno).
  listEmprendimientos: (tenantId) =>
    sbFetch(`emp_unidades?select=emprendimiento&tenant_id=eq.${tenantId}`),

  // Precios de referencia de cochera cubierta / semicubierta / baulera —
  // se pagan aparte de la unidad, no están ligadas a un código individual.
  listExtras: (tenantId, emprendimiento) =>
    sbFetch(
      `emp_extras_precio?select=*&tenant_id=eq.${tenantId}&emprendimiento=eq.${encodeURIComponent(emprendimiento)}&order=id.asc`
    ),

  // Cambia el estado de una unidad (disponible/reservado/vendido), con nota,
  // lead asociado y preferencia de cochera/baulera opcionales (incluyendo
  // `extrasTramo`: qué tramo de precio -lista/-10%/-15%/-20%- se usó para
  // cotizar la unidad y la cochera/baulera elegida, unificados en un solo
  // tramo desde la Fase 9.7). `anticipoPct`: % de anticipo usado para
  // calcular la cuota de esa operación (default 35%, editable — sesión
  // 24/7/2026). Registra automáticamente el cambio en `emp_unidad_eventos`
  // (bitácora — nunca se borra, mismo patrón que `emp_lead_eventos`),
  // incluyendo quién lo hizo (agenteId) y a qué lead quedó asociado, para
  // poder reconstruir después "qué unidad + a qué precio/anticipo + a quién".
  updateEstado: (unidad, { estado, leadId = null, nota = null, cocheraCubierta = false, cocheraSemicubierta = false, baulera = false, extrasTramo = null, anticipoPct = null, agenteId = null }) => {
    const patch = sbFetch(`emp_unidades?id=eq.${unidad.id}`, {
      method: "PATCH",
      body: JSON.stringify({
        estado, lead_id: leadId, nota,
        cochera_cubierta: cocheraCubierta, cochera_semicubierta: cocheraSemicubierta, baulera,
        extras_tramo: extrasTramo,
        anticipo_pct: anticipoPct,
        updated_at: new Date().toISOString(),
      }),
    });
    return patch.then(rows => {
      sbFetch("emp_unidad_eventos", {
        method: "POST",
        body: JSON.stringify({
          tenant_id: unidad.tenant_id, unidad_id: unidad.id, lead_id: leadId, agente_id: agenteId,
          estado, cochera_cubierta: cocheraCubierta, cochera_semicubierta: cocheraSemicubierta, baulera,
          extras_tramo: extrasTramo, anticipo_pct: anticipoPct, nota,
        }),
      }).catch(() => {});
      return rows;
    });
  },

  // Historial de cambios de una unidad (bitácora — no se usa todavía en la
  // UI, ver plan, pero queda disponible para cuando se quiera mostrar).
  listEventosUnidad: (unidadId) =>
    sbFetch(`emp_unidad_eventos?select=*&unidad_id=eq.${unidadId}&order=created_at.desc`),
};
