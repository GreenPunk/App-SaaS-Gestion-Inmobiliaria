// ─── SUPERADMIN DB — helpers exclusivos del módulo SuperAdmin ────────────────
// Usa el mismo sbFetch/credenciales de shared/supabase.js.
// Solo accesible para agentes con role === "superadmin".

import { sbFetch } from "./supabase.js";

// ── Tenants ───────────────────────────────────────────────────────────────────

export const DBSuper = {

  // Listar todos los tenants
  listTenants: () =>
    sbFetch("tenants?select=*&order=fecha_alta.asc").catch(() => []),

  // Insertar tenant nuevo
  insertTenant: (data) =>
    sbFetch("tenants", {
      method: "POST",
      body: JSON.stringify(data),
      headers: { "Prefer": "return=representation" },
    }),

  // Actualizar tenant existente
  updateTenant: (id, data) =>
    sbFetch(`tenants?id=eq.${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
      headers: { "Prefer": "return=representation" },
    }),

  // ── Agentes por tenant ────────────────────────────────────────────────────

  // Listar agentes de un tenant específico
  listAgentsByTenant: (tenantId) =>
    sbFetch(`agents?tenant_id=eq.${tenantId}&select=id,data,tenant_id&order=id.asc`)
      .catch(() => []),

  // ── Tenant secrets ────────────────────────────────────────────────────────
  // NOTA: tenant_secrets tiene RLS que bloquea acceso anon/authenticated.
  // Estos métodos funcionan SOLO si la app usa service_role key (backend proxy).
  // Con la anon key del frontend retornan error silencioso → la UI muestra
  // los campos sensibles desde la tabla `tenants` con toggle de visibilidad.

  // Leer todos los secrets de un tenant
  listSecrets: (tenantId) =>
    sbFetch(`tenant_secrets?tenant_id=eq.${tenantId}&select=key,value&order=key.asc`)
      .catch(() => []),

  // Upsert un secret (insert o update si ya existe la key)
  upsertSecret: (tenantId, key, value) =>
    sbFetch("tenant_secrets", {
      method: "POST",
      body: JSON.stringify({ tenant_id: tenantId, key, value }),
      headers: { "Prefer": "return=minimal,resolution=merge-duplicates" },
    }).catch(() => null),

  // Upsert múltiples secrets de una vez
  upsertSecrets: async (tenantId, secretsObj) => {
    // secretsObj = { supabase_key: "...", tokko_key: "...", ... }
    const entries = Object.entries(secretsObj).filter(([, v]) => v !== undefined && v !== null);
    for (const [key, value] of entries) {
      await DBSuper.upsertSecret(tenantId, key, value);
    }
  },

  // ── Super logs ────────────────────────────────────────────────────────────

  // Listar logs, opcionalmente filtrados por tenant
  listLogs: (tenantId = null, limit = 200) => {
    const filter = tenantId ? `&tenant_id=eq.${tenantId}` : "";
    return sbFetch(`super_logs?select=*,tenants(nombre)&order=created_at.desc&limit=${limit}${filter}`)
      .catch(() => []);
  },

  // Insertar log de acción superadmin
  insertLog: (tenantId, accion, detalle, superadminEmail) =>
    sbFetch("super_logs", {
      method: "POST",
      body: JSON.stringify({ tenant_id: tenantId, accion, detalle, superadmin_email: superadminEmail }),
      headers: { "Prefer": "return=minimal" },
    }).catch(() => {}),

  // ── Estadísticas ──────────────────────────────────────────────────────────

  // Contadores de tenants agrupados por estado
  getStats: async () => {
    try {
      const tenants = await sbFetch("tenants?select=estado");
      const stats = {
        total: tenants.length,
        porEstado: { activa: 0, trial: 0, suspendida: 0 },
      };
      tenants.forEach(t => {
        if (stats.porEstado[t.estado] !== undefined) stats.porEstado[t.estado]++;
      });
      return stats;
    } catch { return null; }
  },
};
