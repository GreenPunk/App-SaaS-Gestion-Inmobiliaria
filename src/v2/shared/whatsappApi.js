/**
 * shared/whatsappApi.js
 * ─────────────────────────────────────────────────────────────
 * Capa de datos del módulo de WhatsApp. NO tiene JSX ni UI — es la única
 * parte de este módulo que otros módulos (como ModuloLeadsEmprendimientos)
 * pueden importar. La UI completa (inbox, chat) vive en WhatsAppPanel.jsx,
 * que nadie más que AppShell necesita conocer.
 *
 * Si el día de mañana cambia el inbox visual, este archivo no se toca.
 * Si cambia el inbox pero se mantiene el mismo "contrato" (enviar mensaje +
 * resumen por lead), ningún otro módulo se entera.
 * ─────────────────────────────────────────────────────────────
 */

import { useState, useEffect, useCallback } from "react";
import { sbFetch, DBLeads } from "./supabase.js";

// Mismo default que AgentePanel.jsx — así, si no se pasa backendUrl
// explícito, igual funciona.
const DEFAULT_BACKEND = "https://backend-alvarez-inmobiliaria.onrender.com";

// ── Mandar un mensaje (usado por el popup de contacto de Leads y por el
// inbox de WhatsAppPanel) ────────────────────────────────────────────────
export async function enviarWhatsApp({ tenantId, telefono, mensaje, leadId = null, agenteId = null, backendUrl }) {
  const base = backendUrl || DEFAULT_BACKEND;
  const res = await fetch(`${base}/api/whatsapp/send`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tenantId, telefono, mensaje, leadId, agenteId }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) throw new Error(data.error || "Error al enviar WhatsApp");
  return data;
}

// ── Hook: resumen de WhatsApp por lead, para pintar badges en la ficha o
// fila de cada lead (último mensaje, hace cuánto, si está sin leer, quién
// habló último). Se actualiza solo cada 20s mientras el componente que lo
// usa esté montado — no hace falta que el inbox esté abierto. ─────────────
export function useWhatsappResumenPorLead(tenantId, activo = true) {
  const [resumen, setResumen] = useState({}); // { [leadId]: {...} }

  const cargar = useCallback(async () => {
    if (!tenantId) return;
    try {
      const rows = await sbFetch(
        `emp_whatsapp_conversaciones?tenant_id=eq.${tenantId}&lead_id=not.is.null&select=id,lead_id,ultimo_mensaje,ultimo_mensaje_direccion,ultimo_mensaje_fecha,ultimo_entrante_fecha,no_leidos`
      );
      const map = {};
      for (const r of rows) {
        map[r.lead_id] = {
          conversacionId: r.id,
          ultimoMensaje: r.ultimo_mensaje,
          ultimaDireccion: r.ultimo_mensaje_direccion, // "entrante" | "saliente"
          fecha: r.ultimo_mensaje_fecha,
          ultimoEntranteFecha: r.ultimo_entrante_fecha, // WA-MEJ-09 (base): para calcular ventana de 24hs
          sinLeer: r.no_leidos || 0,
        };
      }
      setResumen(map);
    } catch (e) {
      console.warn("[whatsappApi] useWhatsappResumenPorLead:", e.message);
    }
  }, [tenantId]);

  useEffect(() => {
    if (!activo || !tenantId) return;
    cargar();
    const id = setInterval(cargar, 20000);
    return () => clearInterval(id);
  }, [cargar, activo, tenantId]);

  return resumen;
}

// ── WA-MEJ-04: plantillas aprobadas por Meta ─────────────────────────────
// Trae el listado ya normalizado desde el backend (real si están cargadas
// WHATSAPP_TOKEN/WABA_ID en Render, simulado si no — ver emp-whatsapp.js).
// Devuelve { ok, simulado, plantillas }.
export async function obtenerPlantillasWhatsApp({ tenantId, backendUrl } = {}) {
  const base = backendUrl || DEFAULT_BACKEND;
  const res = await fetch(`${base}/api/whatsapp/templates?tenantId=${encodeURIComponent(tenantId || "")}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) throw new Error(data.error || "Error al traer las plantillas de WhatsApp");
  return data;
}

// Manda un mensaje de plantilla. `variables` es un array de strings, en el
// mismo orden que los {{1}}, {{2}}... del body de la plantilla elegida. Si
// la plantilla tiene un header de imagen/documento, el backend lo adjunta
// solo — acá no hace falta mandar ningún archivo.
export async function enviarPlantillaWhatsApp({ tenantId, telefono, templateName, language, variables = [], leadId = null, agenteId = null, headerMediaUrl = null, backendUrl }) {
  const base = backendUrl || DEFAULT_BACKEND;
  const res = await fetch(`${base}/api/whatsapp/send-template`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tenantId, telefono, templateName, language, variables, leadId, agenteId, headerMediaUrl }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) throw new Error(data.error || "Error al enviar la plantilla de WhatsApp");
  return data;
}

// ── WA-MEJ-11/12: envío masivo de una plantilla aprobada ─────────────────
// Mismo patrón fetch-y-tirar-error que enviarPlantillaWhatsApp, pero pega
// contra el endpoint /send-template-masivo (emp-whatsapp.js), que procesa
// la lista completa de destinatarios del lado del backend — throttle entre
// envíos y bitácora en emp_whatsapp_envios_masivos incluidos.
export async function enviarPlantillaMasivaWhatsApp({ tenantId, destinatarios, templateName, language, variables, agenteId, headerMediaUrl = null, backendUrl }) {
  const res = await fetch(`${backendUrl}/api/whatsapp/send-template-masivo`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tenantId, destinatarios, templateName, language, variables, agenteId, headerMediaUrl }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || `Error al enviar el envío masivo (HTTP ${res.status})`);
  }
  return data; // { ok, envioId, total, enviados, fallidos, detalle }
}

// ── WA-MEJ-31: contador de mensajes "en frío" (business-initiated)
// disponibles hoy — el tope sale siempre fresco de Meta del lado del
// backend (nunca se cachea acá ni en Supabase, así queda al día solo si
// Meta sube o baja el tier de la cuenta) y el "usado" se calcula contra
// nuestra propia base. Devuelve { ok, simulado, tier, tierReconocido, tope,
// usados, disponibles, calculadoEn }. `tope`/`disponibles` vienen `null`
// cuando el tier es ilimitado, no reconocido, o todavía no hay credenciales
// de Meta cargadas (modo prueba).
export async function obtenerLimiteMensajeriaWhatsApp({ tenantId, backendUrl } = {}) {
  const base = backendUrl || DEFAULT_BACKEND;
  const res = await fetch(`${base}/api/whatsapp/limite-mensajeria?tenantId=${encodeURIComponent(tenantId || "")}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) throw new Error(data.error || "Error al obtener el límite de mensajería de WhatsApp");
  return data;
}

// ── WA-MEJ-09 (base): ¿está abierta la ventana de 24hs? ──────────────────
// La ventana se abre con el ÚLTIMO MENSAJE DEL CONTACTO (no con el último
// mensaje de la conversación en general, que puede ser nuestro) — por eso
// se calcula sobre `ultimo_entrante_fecha`, columna que mantiene
// actualizarUltimoMensaje() en el backend cada vez que llega un mensaje
// entrante. Se usa para decidir si el panel deja escribir texto libre o
// exige elegir una plantilla aprobada.
export function ventanaAbierta(conversacion) {
  if (!conversacion?.ultimo_entrante_fecha) return false;
  const ms = Date.now() - new Date(conversacion.ultimo_entrante_fecha).getTime();
  return ms < 24 * 60 * 60 * 1000;
}

// ── Medidor de la ventana de 24hs: cuánto tiempo queda ───────────────────
// Misma base que ventanaAbierta() (último mensaje ENTRANTE del contacto),
// pero devuelve los milisegundos que faltan para que se cierre (0 si ya
// está cerrada). `ahora` se recibe por parámetro para que el panel pueda
// refrescar la cuenta regresiva con su propio reloj (y para poder testear).
export function ventanaRestanteMs(conversacion, ahora = Date.now()) {
  if (!conversacion?.ultimo_entrante_fecha) return 0;
  const cierre = new Date(conversacion.ultimo_entrante_fecha).getTime() + 24 * 60 * 60 * 1000;
  return Math.max(0, cierre - ahora);
}

// "3 h 20 min", "2 h", "45 min". Redondea hacia arriba al minuto, así nunca
// se ve "0 min" mientras la ventana todavía está abierta.
export function formatearRestante(ms) {
  const totalMin = Math.max(1, Math.ceil(ms / 60000));
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

// ── Medidor de mensajes gratis del mes (tope de Meta: 1.000 mensajes de
// servicio por número por mes, desde el 1/10/2026) ────────────────────────
// Devuelve { ok, gratisTope, gratisUsados, gratisRestantes,
// plantillasEntregadas, mesDesde, reinicio, calculadoEn }. Lo calcula el
// backend contra nuestra base (ver /mensajes-gratis en emp-whatsapp.js).
export async function obtenerMensajesGratisWhatsApp({ tenantId, backendUrl } = {}) {
  const base = backendUrl || DEFAULT_BACKEND;
  const res = await fetch(`${base}/api/whatsapp/mensajes-gratis?tenantId=${encodeURIComponent(tenantId || "")}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) throw new Error(data.error || "Error al obtener el contador de mensajes gratis de WhatsApp");
  return data;
}

// ── Helper de formato, opcional — "hace 3h", "hace 2d", etc. Cada módulo
// puede usarlo o armar el suyo propio; no es parte obligatoria del contrato.
export function hacecuanto(fechaIso) {
  if (!fechaIso) return "";
  const ms = Date.now() - new Date(fechaIso).getTime();
  const min = Math.floor(ms / 60000);
  if (min < 1) return "recién";
  if (min < 60) return `hace ${min} min`;
  const horas = Math.floor(min / 60);
  if (horas < 24) return `hace ${horas}h`;
  const dias = Math.floor(horas / 24);
  return `hace ${dias}d`;
}

// ── WA-MEJ-01: guardar un contacto de WhatsApp como lead nuevo ───────────
// Se usa desde WhatsAppPanel cuando el agente abre una conversación que
// todavía no tiene lead_id asociado (alguien que escribió por WhatsApp sin
// venir de mail/Excel, o que no matcheó por teléfono con ningún lead
// existente — ver buscarLeadPorTelefono en emp-whatsapp.js).
//
// A propósito NO importa DBLeads de supabase.js: ese objeto vive pensado
// para ModuloLeadsEmprendimientos.jsx, y este archivo es la capa de datos
// de WhatsApp — mismo criterio de desacople que el resto del módulo (ver
// cabecera de WhatsAppPanel.jsx). Se arma el insert a mano contra sbFetch,
// calcando el mismo criterio que DBLeads.createLead y crearLeadManual en
// ModuloLeadsEmprendimientos: fuente "whatsapp" fija (viene de acá, no hay
// ambigüedad como en el alta manual), estado inicial = el que tenga
// nombre "nuevo" en el pipeline del tenant, y una nota en la bitácora para
// dejar registro de dónde salió el lead.
export async function guardarComoLead({ tenantId, conversacionId, telefono, nombre, agenteId = null }) {
  if (!tenantId || !conversacionId || !telefono) throw new Error("Faltan datos para crear el lead (tenantId/conversacionId/telefono).");
  const nombreLimpio = (nombre || "").trim();
  if (!nombreLimpio) throw new Error("El nombre es obligatorio para crear el lead.");

  const estados = await sbFetch(`emp_lead_estados?tenant_id=eq.${tenantId}&select=id,nombre&order=orden.asc`);
  const estadoNuevo = estados.find(e => e.nombre === "nuevo");
  if (!estadoNuevo) throw new Error("No se encontró el estado \"nuevo\" del pipeline de leads para este tenant.");

  const leadRows = await sbFetch("emp_leads", {
    method: "POST",
    body: JSON.stringify({
      nombre: nombreLimpio,
      telefono,
      fuente: "whatsapp",
      estado_id: estadoNuevo.id,
      agente_id: agenteId || null,
      lead_id_externo: crypto.randomUUID(),
      tenant_id: tenantId,
    }),
  });
  const lead = leadRows[0];

  // Linkear la conversación al lead recién creado — a partir de acá el
  // resumen de WhatsApp por lead (useWhatsappResumenPorLead) y el badge en
  // ModuloLeadsEmprendimientos lo empiezan a ver solos, sin tocar nada más.
  await sbFetch(`emp_whatsapp_conversaciones?id=eq.${conversacionId}`, {
    method: "PATCH",
    body: JSON.stringify({ lead_id: lead.id }),
  });

  // Nota en la bitácora — mismo patrón que crearLeadManual. Best-effort: si
  // falla, el lead ya quedó creado y linkeado, no tiene sentido revertir
  // todo por esto.
  await sbFetch("emp_lead_eventos", {
    method: "POST",
    body: JSON.stringify({
      lead_id: lead.id,
      agente_id: agenteId || null,
      tipo: "nota",
      detalle: "Lead creado desde una conversación de WhatsApp",
    }),
  }).catch(() => {});

  return lead;
}

// ── WA-MEJ-02: mandar un archivo (imagen/video/audio/documento) ──────────
// Se manda por `link`: primero se sube el archivo a Supabase Storage
// (bucket emp-adjuntos, mismo helper DBLeads.subirAdjunto que ya usa el
// módulo de Leads para adjuntos) y se le pasa esa URL pública al backend, que la
// reenvía a Meta. Solo funciona con la ventana de 24hs abierta — el
// backend valida esto de nuevo (no confiar solo en que la UI ya lo chequeó).
//
// OJO privacidad: a diferencia de subir por media_id a Meta (que expira
// solo a los 30 días y requiere token para verse), el archivo acá queda
// público en Supabase Storage sin fecha de vencimiento — cualquiera con el
// link puede verlo. Está bien para folletos/fotos de unidades; para algo
// sensible (DNI, comprobantes) valdría la pena revisar esto más adelante.
const LIMITES_MEDIA_BYTES = {
  image: 5 * 1024 * 1024,
  video: 16 * 1024 * 1024,
  audio: 16 * 1024 * 1024,
  document: 100 * 1024 * 1024,
};
const NOMBRES_MEDIA = { image: "imágenes", video: "videos", audio: "audios", document: "documentos" };

function tipoMediaDesdeArchivo(file) {
  const mime = file.type || "";
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("audio/")) return "audio";
  return "document";
}

export async function enviarArchivoWhatsApp({ tenantId, conversacionId, telefono, file, leadId = null, agenteId = null, backendUrl }) {
  if (!tenantId || !conversacionId || !telefono || !file) throw new Error("Faltan datos para enviar el archivo.");

  const mediaTipo = tipoMediaDesdeArchivo(file);
  const limite = LIMITES_MEDIA_BYTES[mediaTipo];
  if (file.size > limite) {
    throw new Error(`El archivo pesa ${(file.size / 1024 / 1024).toFixed(1)}MB — supera el límite de Meta para ${NOMBRES_MEDIA[mediaTipo]} (${(limite / 1024 / 1024).toFixed(0)}MB).`);
  }

  const subido = await DBLeads.subirAdjunto(tenantId, `whatsapp/${conversacionId}`, file);

  const base = backendUrl || DEFAULT_BACKEND;
  const res = await fetch(`${base}/api/whatsapp/send-media`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tenantId, telefono, mediaUrl: subido.url, mediaTipo, filename: subido.nombre, leadId, agenteId }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) throw new Error(data.error || "Error al enviar el archivo por WhatsApp");
  return data;
}
