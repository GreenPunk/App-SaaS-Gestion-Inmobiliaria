// ─── migrate-auth.mjs ────────────────────────────────────────────────────────
// Script de migración ONE-TIME: crea usuarios en Supabase Auth para cada
// agente existente en la tabla `agents`, usando su email y password actual.
//
// REQUISITOS:
//   npm install @supabase/supabase-js
//
// USO (PowerShell):
//   $env:SUPABASE_URL="https://sjsrdprjriwuefasmqjz.supabase.co"
//   $env:SUPABASE_SERVICE_KEY="tu-service-role-key-aqui"
//   node migrate-auth.mjs
//
// La service_role key la encontrás en: Supabase → Settings → API → service_role
// ⚠️ NUNCA subas esta key al repo ni la dejes en el código.
//
// Qué hace:
//   1. Lee todos los agentes de la tabla `agents`
//   2. Crea un usuario en Supabase Auth por cada uno (email + password)
//   3. Actualiza `agents.auth_id` con el UUID del usuario creado
//   4. Si el usuario ya existe en Auth, lo omite sin error
// ─────────────────────────────────────────────────────────────────────────────

import { createClient } from "@supabase/supabase-js";

const SB_URL         = process.env.SUPABASE_URL;
const SB_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY;

if (!SB_URL || !SB_SERVICE_KEY) {
  console.error("❌ Faltan variables de entorno: SUPABASE_URL y SUPABASE_SERVICE_KEY");
  process.exit(1);
}

const sb = createClient(SB_URL, SB_SERVICE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

// Fetch directo a la REST API (mismo patrón que la app)
async function sbFetch(path, opts = {}) {
  const res = await fetch(`${SB_URL}/rest/v1/${path}`, {
    ...opts,
    headers: {
      "apikey": SB_SERVICE_KEY,
      "Authorization": `Bearer ${SB_SERVICE_KEY}`,
      "Content-Type": "application/json",
      "Prefer": "return=representation",
      ...(opts.headers || {}),
    },
  });
  const text = await res.text();
  return text ? JSON.parse(text) : [];
}

async function main() {
  console.log("🔄 Leyendo agentes desde Supabase...");
  const rows = await sbFetch("agents?select=id,data,tenant_id");

  // rowsToObj: aplana {id, data} → objeto plano
  const agents = rows.map(r => ({ ...r.data, _sbId: r.id, tenant_id: r.tenant_id }));
  console.log(`📋 ${agents.length} agentes encontrados\n`);

  for (const agent of agents) {
    const email    = agent.email;
    const password = agent.password;
    const name     = agent.name || email;

    if (!email || !password) {
      console.log(`⚠️  Saltando ${name} — sin email o password`);
      continue;
    }

    process.stdout.write(`👤 ${email} ... `);

    // Intentar crear usuario en Supabase Auth
    const { data, error } = await sb.auth.admin.createUser({
      email,
      password,
      email_confirm: true,       // confirmar email directamente, sin enviar correo
      user_metadata: { name },
    });

    if (error) {
      if (error.message.includes("already been registered") || error.code === "email_exists") {
        console.log("ya existe en Auth ✓");
        // Buscar el usuario existente para obtener su auth_id
        const { data: listData } = await sb.auth.admin.listUsers();
        const existing = listData?.users?.find(u => u.email === email);
        if (existing) {
          await sbFetch(`agents?id=eq.${agent._sbId}`, {
            method: "PATCH",
            body: JSON.stringify({ data: { ...agent, auth_id: existing.id } }),
          });
        }
      } else {
        console.log(`❌ Error: ${error.message}`);
      }
      continue;
    }

    // Actualizar auth_id en la tabla agents
    const authId = data.user.id;
    await sbFetch(`agents?id=eq.${agent._sbId}`, {
      method: "PATCH",
      body: JSON.stringify({ data: { ...agent, auth_id: authId } }),
    });

    console.log(`✅ creado (${authId.slice(0, 8)}...)`);
  }

  console.log("\n✅ Migración completada.");
  console.log("ℹ️  Podés verificar los usuarios en: Supabase → Authentication → Users");
  console.log("ℹ️  Próximo paso: deployar AppShell.jsx y supabase.js actualizados.");
}

main().catch(e => { console.error("❌ Error fatal:", e.message); process.exit(1); });
