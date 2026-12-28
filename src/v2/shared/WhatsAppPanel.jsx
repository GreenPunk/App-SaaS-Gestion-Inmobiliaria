/**
 * shared/WhatsAppPanel.jsx
 * ─────────────────────────────────────────────────────────────
 * Panel flotante de WhatsApp (inbox completo). Mismo patrón que
 * AgentePanel.jsx: se renderiza encima de un módulo, minimizado por
 * defecto (solo un botón flotante con contador de sin leer).
 *
 * Es la ÚNICA parte de este módulo que sabe cómo se ve el chat — si mañana
 * cambia el diseño, se toca solo este archivo. La lógica de datos que usan
 * otros módulos vive aparte, en whatsappApi.js.
 *
 * Props:
 *   tenantId    : string | null
 *   agentId     : string | number | null
 *   agentNombre : string
 *   backendUrl  : string | null
 * ─────────────────────────────────────────────────────────────
 */

import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { sbFetch } from "./supabase.js";
import { enviarWhatsApp, hacecuanto, obtenerPlantillasWhatsApp, enviarPlantillaWhatsApp, ventanaAbierta, ventanaRestanteMs, formatearRestante, guardarComoLead, enviarArchivoWhatsApp, obtenerLimiteMensajeriaWhatsApp, obtenerMensajesGratisWhatsApp } from "./whatsappApi.js";

// WA-MEJ-31: cada cuánto se refresca el contador de mensajes en frío
// disponibles. Meta solo revisa/actualiza el tope cada 6hs de su lado, así
// que no hace falta pedirlo tan seguido como la lista de conversaciones —
// cada 3 minutos alcanza para que el contador no quede desactualizado
// mientras el agente manda plantillas.
const POLL_LIMITE_MS = 3 * 60 * 1000;

// Medidor de mensajes gratis del mes (tope de Meta: 1.000 mensajes de servicio
// por número por mes). Se cuenta en nuestra base, y el estado "entregado"
// llega por webhook unos segundos después de enviar, así que con refrescar
// cada 3 minutos (y una vez más poco después de cada envío) alcanza.
const POLL_GRATIS_MS = 3 * 60 * 1000;

// Cada cuánto se redibuja la cuenta regresiva de la ventana de 24hs. Con
// resolución de minutos, 30s alcanza para que nunca se vea desfasada.
const TICK_VENTANA_MS = 30 * 1000;

const POLL_LISTA_MS = 20000;   // lista de conversaciones, panel cerrado o abierto
const POLL_CHAT_MS  = 8000;    // mensajes de la conversación abierta, más frecuente

// Paleta estilo WhatsApp Business (verde azulado más oscuro que el verde
// plano de la app de WhatsApp normal — es el mismo criterio de color que
// usa la app real: header/acentos en el teal oscuro, y el verde brillante
// solo como detalle puntual en botones de acción/insignias).
const WA = {
  headerDark: "#075E54",   // header del panel — verde azulado oscuro (WhatsApp Business)
  teal:       "#128C7E",   // acento secundario (hover, detalles)
  accent:     "#25D366",   // verde brillante — solo para botones de acción puntuales
  bubbleOut:  "#DCF8C6",   // burbuja de mensaje saliente
  bubbleIn:   "#F0F0F0",   // burbuja de mensaje entrante
  rowActive:  "#E7F3F1",   // fila de conversación seleccionada (tinte teal, no verde plano)
  panelBg:    "#F0FBF8",   // fondo del bloque "nuevo mensaje"
};

// WA-MEJ-26: los nombres de estado en `emp_lead_estados` no vienen con
// mayúscula consistente ("nuevo" vs "Primer contacto por mail") — se
// normaliza solo la primera letra para la etiqueta, sin tocar el resto del
// texto (no hay forma genérica de "acortar" el nombre sin arriesgar
// cambiarle el sentido, así que el recorte visual lo hace el CSS con
// ellipsis + title con el nombre completo al pasar el mouse).
function capitalizarEstado(nombre) {
  if (!nombre) return "";
  return nombre.charAt(0).toUpperCase() + nombre.slice(1);
}

// WA-MEJ-27: check de enviado/entregado/leído. El webhook de `statuses` de
// Meta ya venía actualizando `emp_whatsapp_mensajes.estado` desde antes (se
// trae con el resto de la fila en cada poll de cargarMensajes, no hace
// falta ningún cambio de backend ni de query) — lo único que faltaba era
// pintarlo en la burbuja. Los valores reales en la base están mezclados:
// inglés (los que pone el webhook de Meta tal cual: sent/delivered/read/
// failed) y español de mensajes más viejos (entregado/leído/simulado) — se
// contemplan las dos variantes. `simulado` (mensajes de prueba de antes de
// cargar las credenciales reales de Meta) y cualquier valor no reconocido
// no muestran ningún check, para no pintar algo que no se puede confirmar.
function checkEstadoMensaje(estado) {
  switch (estado) {
    case "sent":
    case "enviado":
      return { texto: "✓", color: "#8696a0", title: "Enviado" };
    case "delivered":
    case "entregado":
      return { texto: "✓✓", color: "#8696a0", title: "Entregado" };
    case "read":
    case "leido":
    case "leído":
    case "leida":
    case "leída":
      return { texto: "✓✓", color: "#53bdeb", title: "Leído" };
    case "failed":
    case "fallido":
      return { texto: "⚠", color: "#dc2626", title: "No se pudo entregar" };
    default:
      return null;
  }
}

// WA-MEJ-29: autocompletado de variables de plantilla. Se guarda un
// historial chico (por tenant + plantilla + posición de variable) en
// localStorage — no hace falta tocar el backend ni Supabase para esto,
// es puramente una ayuda de tipeo del lado del agente que está usando el
// panel en ese navegador. Cada campo de variable ({{1}}, {{2}}, …) junta
// sus propios últimos valores usados, así una plantilla como "turno
// disponible el {{1}} a las {{2}}" va sugiriendo lo último que se tipeó
// en cada campo por separado.
const WA_VARS_HISTORIAL_KEY = "wa_panel_historial_variables";
const WA_VARS_HISTORIAL_MAX = 8;

function leerHistorialVars() {
  try {
    const raw = window.localStorage.getItem(WA_VARS_HISTORIAL_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function claveHistorialVar(tenantId, plantilla, index) {
  return `${tenantId}__${plantilla.name}__${plantilla.language}__${index}`;
}

function sugerenciasHistorialVar(tenantId, plantilla, index) {
  if (!plantilla) return [];
  const historial = leerHistorialVars();
  return historial[claveHistorialVar(tenantId, plantilla, index)] || [];
}

// Guarda los valores recién usados al mandar una plantilla con éxito —
// más reciente primero, sin duplicados, tope de WA_VARS_HISTORIAL_MAX por
// campo para que esto no crezca sin límite.
function guardarHistorialVars(tenantId, plantilla, valores) {
  try {
    const historial = leerHistorialVars();
    valores.forEach((valor, index) => {
      if (!valor || !valor.trim()) return;
      const clave = claveHistorialVar(tenantId, plantilla, index);
      const previos = (historial[clave] || []).filter(v => v !== valor);
      historial[clave] = [valor, ...previos].slice(0, WA_VARS_HISTORIAL_MAX);
    });
    window.localStorage.setItem(WA_VARS_HISTORIAL_KEY, JSON.stringify(historial));
  } catch {
    // localStorage no disponible o lleno — el autocompletado es solo una
    // ayuda, no pasa nada si no se pudo guardar esta vez.
  }
}

// WA-MEJ-21: respuestas rápidas — mismo patrón de persistencia que el
// historial de variables de arriba (localStorage, por tenant). Arranca con
// una lista chica de ejemplo para que el panel no quede vacío la primera
// vez; el agente la edita libremente desde el gestor (✎) del menú — no son
// obligatorias ni fijas.
const WA_RESPUESTAS_RAPIDAS_KEY = "wa_panel_respuestas_rapidas";
const RESPUESTAS_RAPIDAS_DEFAULT = [
  "¡Hola! Gracias por escribirnos, en breve te contactamos.",
  "¿Me pasás tu nombre y apellido para coordinar?",
  "Sí, la unidad sigue disponible. ¿Querés coordinar una visita?",
  "Te paso el link con toda la info de la propiedad en un momento.",
  "Perfecto, quedamos así. ¡Gracias!",
];

function leerRespuestasRapidas(tenantId) {
  try {
    const raw = window.localStorage.getItem(`${WA_RESPUESTAS_RAPIDAS_KEY}__${tenantId || ""}`);
    if (raw) return JSON.parse(raw);
  } catch {
    // localStorage no disponible — se sigue con la lista por defecto.
  }
  return RESPUESTAS_RAPIDAS_DEFAULT;
}

function guardarRespuestasRapidas(tenantId, lista) {
  try {
    window.localStorage.setItem(`${WA_RESPUESTAS_RAPIDAS_KEY}__${tenantId || ""}`, JSON.stringify(lista));
  } catch {
    // localStorage lleno o no disponible — no rompe el resto del panel,
    // la lista simplemente no queda guardada para la próxima sesión.
  }
}

// WA-MEJ-36: detecta secuencias que parecen número de teléfono dentro del
// texto de un mensaje y las vuelve clickeables — mismo comportamiento que
// la app oficial de WhatsApp al tocar un teléfono dentro de un chat. Acepta
// dígitos con espacios, guiones, paréntesis y un "+" opcional adelante
// (formatos típicos: "341 555-1234", "+54 9 341 5551234", "(0341) 555-1234").
// Se exige un mínimo de 8 dígitos reales (sin contar separadores) para no
// linkificar números de piso, precios o cualquier cosa que no sea un
// teléfono real — por ejemplo "año 2026" o "depto 402" no matchean.
const TELEFONO_EN_TEXTO_REGEX = /(\+?\d[\d\s().-]{6,}\d)/g;

function renderTextoConTelefonos(texto, onClickTelefono) {
  if (!texto) return texto;
  const partes = [];
  let ultimo = 0;
  let key = 0;
  let match;
  TELEFONO_EN_TEXTO_REGEX.lastIndex = 0;
  while ((match = TELEFONO_EN_TEXTO_REGEX.exec(texto)) !== null) {
    const candidato = match[0];
    const digitos = candidato.replace(/\D/g, "");
    if (digitos.length < 8 || digitos.length > 15) continue; // no parece teléfono real, se deja como texto plano
    if (match.index > ultimo) partes.push(texto.slice(ultimo, match.index));
    partes.push(
      <span
        key={`tel-${key++}`}
        onClick={(e) => { e.stopPropagation(); onClickTelefono(digitos); }}
        title="Abrir un chat nuevo a este número"
        style={{ color: "#0b6ec9", textDecoration: "underline", cursor: "pointer", fontWeight: 600 }}
      >
        {candidato}
      </span>
    );
    ultimo = match.index + candidato.length;
  }
  if (ultimo < texto.length) partes.push(texto.slice(ultimo));
  return partes.length ? partes : texto;
}

// WA-MEJ-31: formato y color del contador según cuánto queda disponible.
// Rojo si queda poco (menos del 10% del tope, o 5 o menos en tope chico),
// ámbar si queda menos de un tercio, verde si hay margen. Tier ilimitado o
// no reconocido no se pinta de ningún color de alerta (no hay "poco" que
// avisar, o no sabemos calcularlo con precisión — ver tier_reconocido).
function estiloLimiteMensajeria(data) {
  if (!data || data.disponibles == null) return { texto: data?.tope == null && data ? "Sin tope" : "—", color: "#78716C" };
  const { disponibles, tope } = data;
  const pct = tope > 0 ? disponibles / tope : 1;
  let color = "#2e7d32"; // verde
  if (disponibles <= Math.min(5, tope) || pct < 0.1) color = "#dc2626"; // rojo
  else if (pct < 0.34) color = "#b45309"; // ámbar
  return { texto: `${disponibles}/${tope}`, color };
}

// Medidor de la ventana de 24hs: texto y color según el tiempo que queda.
// Verde con margen (más de 6 hs), ámbar entre 1 y 6 hs, rojo en la última
// hora, gris si ya está cerrada (ahí solo se puede mandar una plantilla).
function estiloVentana(restanteMs) {
  if (restanteMs <= 0) return { texto: "· ventana cerrada", color: "#78716C" };
  const horas = restanteMs / 3600000;
  let color = WA.teal;
  if (horas < 1) color = "#dc2626";
  else if (horas < 6) color = "#b45309";
  return { texto: `· ventana abierta · quedan ${formatearRestante(restanteMs)}`, color };
}

// Medidor de mensajes gratis del mes: rojo si ya no quedan o queda menos del
// 5%, ámbar si queda menos del 20%, verde si hay margen.
function estiloMensajesGratis(data) {
  if (!data || data.gratisTope == null) return { texto: "—", color: "#78716C" };
  const { gratisUsados, gratisTope } = data;
  const restantes = Math.max(0, gratisTope - gratisUsados);
  const pct = gratisTope > 0 ? restantes / gratisTope : 1;
  let color = "#2e7d32";
  if (restantes === 0 || pct < 0.05) color = "#dc2626";
  else if (pct < 0.2) color = "#b45309";
  return { texto: restantes === 0 ? `${gratisUsados}/${gratisTope} · se cobra` : `${gratisUsados}/${gratisTope}`, color };
}

// `modoPagina`: se usa desde la ruta /whatsapp (acceso directo para el celular). El
// panel arranca abierto, siempre a pantalla completa y sin botones de minimizar/cerrar.
export default function WhatsAppPanel({ tenantId, agentId, agentNombre, backendUrl, abrirChat = null, modoPagina = false }) {
  const [abierto,    setAbierto]    = useState(modoPagina);
  const [minimizado, setMinimizado] = useState(false);
  const [conversaciones, setConversaciones] = useState([]);
  const [activaId,   setActivaId]   = useState(null);
  const [mensajes,   setMensajes]   = useState([]);
  const [input,      setInput]      = useState("");
  const [enviando,   setEnviando]   = useState(false);
  const [nuevoAbierto, setNuevoAbierto] = useState(false);
  const [nuevoTel,    setNuevoTel]    = useState("");
  const [error,      setError]      = useState(null);
  // WA-MEJ-06: id del lead de origen cuando "nuevo mensaje" se precargó
  // desde un lead (para que el enviarWhatsApp del primer mensaje quede
  // linkeado a ese lead desde el arranque, no solo por matching de teléfono).
  const [pendingLeadId, setPendingLeadId] = useState(null);
  const lastAbrirTsRef = useRef(null);

  // [WA-BUG-06] Panel responsive: en pantallas chicas (celular) el panel
  // pasa a ocupar toda la pantalla en vez de un tamaño fijo de 640x520 que
  // no entraba. Se detecta con el ancho de la ventana (no solo CSS, porque
  // el layout interno —lista + chat lado a lado— también cambia a mostrar
  // uno por vez en mobile, ver más abajo).
  const [isMobile, setIsMobile] = useState(
    () => typeof window !== "undefined" && window.innerWidth <= 640
  );
  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth <= 640);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // WA-MEJ-01: alta de lead desde una conversación que todavía no tiene uno
  // asociado — formulario chico inline en el header del chat, no un modal
  // aparte (mismo criterio liviano que "nuevo mensaje").
  const [guardarLeadAbierto, setGuardarLeadAbierto] = useState(false);
  const [nombreLeadForm, setNombreLeadForm] = useState("");
  const [guardandoLead, setGuardandoLead] = useState(false);

  // WA-MEJ-02: adjuntar archivo en el chat — solo tiene sentido con la
  // ventana de 24hs abierta (mismo criterio que el input de texto libre).
  const [subiendoArchivo, setSubiendoArchivo] = useState(false);
  const fileInputRef = useRef(null);
  // WA-MEJ-36: archivo elegido (por el selector o pegado con Ctrl+V) que
  // todavía no se mandó — se muestra una previsualización con Enviar/Cancelar
  // antes de tocar el backend, para no mandar el archivo equivocado por error.
  // `previewUrl` solo se genera para imágenes (createObjectURL); para el
  // resto de los tipos se muestra un ícono genérico.
  const [archivoPendiente, setArchivoPendiente] = useState(null); // { file, previewUrl }

  // WA-MEJ-04: plantillas aprobadas por Meta. `null` = todavía no se pidieron
  // (se cargan recién cuando hacen falta: al abrir "nuevo mensaje" o al
  // entrar a una conversación con la ventana de 24hs cerrada), así el panel
  // no le pega a Meta apenas se monta si el agente nunca las usa.
  const [plantillas, setPlantillas] = useState(null);
  const [plantillasSimuladas, setPlantillasSimuladas] = useState(false);
  const [cargandoPlantillas, setCargandoPlantillas] = useState(false);
  const [plantillaSel, setPlantillaSel] = useState(null); // objeto normalizado completo, no solo el nombre
  const [plantillaVars, setPlantillaVars] = useState([]); // un string por cada {{n}} del body
  // [WA-BUG-05] Link público al archivo del header (imagen/video/documento)
  // de la plantilla elegida — el mediaHandle que trae Meta no sirve para
  // mandar el mensaje, hace falta este link. Se precarga solo si el backend
  // ya tiene uno guardado de un envío anterior (mediaUrlGuardada).
  const [plantillaHeaderMediaUrl, setPlantillaHeaderMediaUrl] = useState("");

  // WA-MEJ-18: buscador dentro del inbox (nombre, teléfono o contenido de
  // mensaje). Nombre/teléfono se filtran en el cliente (ya están en
  // `conversaciones`, no vale la pena pegarle a Supabase por eso). El
  // contenido de mensaje sí requiere un pedido aparte a
  // `emp_whatsapp_mensajes` — se debounce para no disparar un fetch por
  // cada tecla, y se acota a las conversaciones ya cargadas en la lista
  // (mismo scope de tenant/oculto que `cargarLista`, no hace falta repetir
  // el filtro acá).
  const [busqueda, setBusqueda] = useState("");
  const [busquedaMensajeIds, setBusquedaMensajeIds] = useState([]);
  const [buscandoMensajes, setBuscandoMensajes] = useState(false);
  const busquedaDebounceRef = useRef(null);

  // WA-MEJ-33: filtro "solo no leídos" en el inbox — se combina con el
  // buscador de WA-MEJ-18 (ambos filtran sobre la misma lista, ver
  // conversacionesFiltradas más abajo). Vive solo en memoria, no hace falta
  // persistirlo: cada vez que se abre el panel arranca mostrando todo.
  const [soloNoLeidos, setSoloNoLeidos] = useState(false);

  // WA-MEJ-21: respuestas rápidas — mensajes de texto libre predefinidos
  // que el agente elige de una lista y caen en el cuadro de texto para
  // poder editarlos antes de mandar (nunca se mandan solos con un click).
  // Es una ayuda puramente de tipeo del lado del agente en ESTE navegador
  // — mismo criterio que el autocompletado de variables de plantilla
  // (WA-MEJ-29, ver leerHistorialVars más arriba): se guarda en
  // localStorage por tenant, no hace falta tocar el backend ni Supabase.
  // Solo tienen sentido con la ventana de 24hs abierta, porque ahí es
  // donde existe el cuadro de texto libre — con la ventana cerrada no se
  // ofrecen (ver el bloque del input más abajo).
  const [respuestasRapidas, setRespuestasRapidas] = useState(() => leerRespuestasRapidas(tenantId));
  const [menuRespuestasAbierto, setMenuRespuestasAbierto] = useState(false);
  const [editandoRespuestas, setEditandoRespuestas] = useState(false);
  const [nuevaRespuestaTexto, setNuevaRespuestaTexto] = useState("");

  // WA-MEJ-31: contador de mensajes "en frío" (business-initiated)
  // disponibles hoy según el límite de mensajería de Meta. `null` mientras
  // no se pudo calcular todavía (o si el backend no tiene la ruta cargada
  // — se falla en silencio para no romper el resto del panel).
  const [limiteMensajeria, setLimiteMensajeria] = useState(null);
  const [errorLimite, setErrorLimite] = useState(false);

  // Medidor de mensajes gratis del mes. `null` hasta que se pudo calcular
  // (si el backend todavía no tiene la ruta `/mensajes-gratis`, falla en
  // silencio y el contador simplemente no se muestra).
  const [mensajesGratis, setMensajesGratis] = useState(null);
  const [errorGratis, setErrorGratis] = useState(false);

  // Reloj para la cuenta regresiva de la ventana de 24hs (ver efecto más abajo).
  const [ahora, setAhora] = useState(() => Date.now());

  // WA-MEJ-34: estados del pipeline de Leads (mismo `emp_lead_estados` que
  // ya se usaba para armar el badge de WA-MEJ-26) — ahora se guarda la
  // lista completa, no solo el mapa por lead, para poder ofrecer un
  // selector y cambiar el estado del lead sin salir del chat.
  const [estadosPipeline, setEstadosPipeline] = useState([]);
  const [cambiandoEstadoLead, setCambiandoEstadoLead] = useState(false);

  // WA-MEJ-35: pantalla completa — a diferencia de isMobile (que se detecta
  // solo, según el ancho de la ventana), esto es un toggle manual del
  // agente en escritorio. No pisa la lógica de isMobile: en mobile el panel
  // ya ocupa toda la pantalla de por sí, así que el botón para esto se
  // oculta ahí (ver el header más abajo).
  const [pantallaCompleta, setPantallaCompleta] = useState(false);
  const panelExpandido = isMobile || pantallaCompleta || modoPagina;

  const bottomRef = useRef(null);

  const totalSinLeer = conversaciones.reduce((a, c) => a + (c.no_leidos || 0), 0);

  // Modo página: el título de la pestaña muestra los mensajes sin leer, y si el
  // navegador lo soporta (app instalada) se marca el ícono con el número.
  useEffect(() => {
    if (!modoPagina) return;
    document.title = totalSinLeer > 0 ? `(${totalSinLeer}) WhatsApp` : "WhatsApp";
    try {
      if (totalSinLeer > 0 && navigator.setAppBadge) navigator.setAppBadge(totalSinLeer);
      else if (navigator.clearAppBadge) navigator.clearAppBadge();
    } catch { /* el badge es un extra: si falla, no pasa nada */ }
  }, [modoPagina, totalSinLeer]);

  // ── Cargar lista de conversaciones ───────────────────────────
  // WA-MEJ-10: no trae los chats ocultos (eliminados de la vista, no de la
  // base — si el contacto vuelve a escribir, el backend resetea `oculto` y
  // el chat reaparece solo acá sin que haga falta ir a buscarlo).
  // WA-MEJ-19: los fijados van primero (order compuesto: fijado desc, y
  // dentro de cada grupo, el más reciente primero).
  const cargarLista = useCallback(async () => {
    if (!tenantId) return;
    try {
      const rows = await sbFetch(
        `emp_whatsapp_conversaciones?tenant_id=eq.${tenantId}&oculto=eq.false&select=*&order=fijado.desc,ultimo_mensaje_fecha.desc.nullslast`
      );
      // WA-MEJ-26: estado del lead sincronizado — para cada conversación
      // que ya tiene lead_id, se busca en qué columna del pipeline de Leads
      // está ese lead AHORA MISMO (misma tabla `emp_lead_estados` que pinta
      // el Kanban de ModuloLeadsEmprendimientos: mismo `nombre` y mismo
      // `color`, nada nuevo que mantener sincronizado a mano). Se repite en
      // cada poll de `cargarLista` (cada 20s, mismo intervalo que ya tenía
      // la lista) — así, si el lead cambia de estado en el Kanban, o se
      // crea un estado nuevo, la próxima vuelta del poll ya lo refleja acá
      // solo, sin tocar nada del lado de Leads.
      // WA-MEJ-34: la lista de estados se pide siempre (no solo cuando hay
      // leadIds) porque además de armar el badge por fila, ahora alimenta
      // el selector para cambiar de estado desde el chat — es una tabla
      // chica, no vale la pena condicionar el pedido.
      const estadosRows = await sbFetch(`emp_lead_estados?tenant_id=eq.${tenantId}&select=id,nombre,color&order=orden.asc`).catch(() => []);
      setEstadosPipeline(estadosRows || []);
      let estadoPorLeadId = {};
      const leadIds = [...new Set((rows || []).map(r => r.lead_id).filter(Boolean))];
      if (leadIds.length) {
        const leadsRows = await sbFetch(`emp_leads?id=in.(${leadIds.join(",")})&select=id,estado_id`).catch(() => []);
        const estadosPorId = {};
        for (const e of estadosRows) estadosPorId[e.id] = e;
        for (const l of leadsRows) {
          const est = estadosPorId[l.estado_id];
          if (est) estadoPorLeadId[l.id] = { id: est.id, nombre: est.nombre, color: est.color };
        }
      }
      setConversaciones((rows || []).map(r => ({
        ...r,
        lead_estado: r.lead_id ? (estadoPorLeadId[r.lead_id] || null) : null,
      })));
    } catch (e) {
      console.warn("[WhatsAppPanel] cargarLista:", e.message);
    }
  }, [tenantId]);


  useEffect(() => {
    cargarLista();
    const id = setInterval(cargarLista, POLL_LISTA_MS);
    return () => clearInterval(id);
  }, [cargarLista]);

  // WA-MEJ-31: carga el contador de mensajes en frío disponibles. Se
  // recalcula siempre en el backend (tope fresco desde Meta + usados de
  // nuestra base) — acá solo se pide y se muestra. Falla en silencio: si
  // el backend todavía no tiene la ruta `/limite-mensajeria` pegada, el
  // contador simplemente no aparece, no genera un error visible al agente.
  const cargarLimiteMensajeria = useCallback(async () => {
    if (!tenantId) return;
    try {
      const data = await obtenerLimiteMensajeriaWhatsApp({ tenantId, backendUrl });
      setLimiteMensajeria(data);
      setErrorLimite(false);
    } catch (e) {
      console.warn("[WhatsAppPanel] cargarLimiteMensajeria:", e.message);
      setErrorLimite(true);
    }
  }, [tenantId, backendUrl]);

  useEffect(() => {
    cargarLimiteMensajeria();
    const id = setInterval(cargarLimiteMensajeria, POLL_LIMITE_MS);
    return () => clearInterval(id);
  }, [cargarLimiteMensajeria]);

  // Medidor de mensajes gratis del mes — mismo patrón que el contador de
  // mensajes en frío: se pide al backend y falla en silencio.
  const cargarMensajesGratis = useCallback(async () => {
    if (!tenantId) return;
    try {
      const data = await obtenerMensajesGratisWhatsApp({ tenantId, backendUrl });
      setMensajesGratis(data);
      setErrorGratis(false);
    } catch (e) {
      console.warn("[WhatsAppPanel] cargarMensajesGratis:", e.message);
      setErrorGratis(true);
    }
  }, [tenantId, backendUrl]);

  useEffect(() => {
    cargarMensajesGratis();
    const id = setInterval(cargarMensajesGratis, POLL_GRATIS_MS);
    return () => clearInterval(id);
  }, [cargarMensajesGratis]);

  // Cuenta regresiva de la ventana de 24hs: solo corre con el panel abierto.
  useEffect(() => {
    if (!abierto) return;
    setAhora(Date.now());
    const id = setInterval(() => setAhora(Date.now()), TICK_VENTANA_MS);
    return () => clearInterval(id);
  }, [abierto]);

  // WA-MEJ-18: búsqueda por contenido de mensaje, debounced 350ms. Solo
  // pega contra Supabase si hay 2+ caracteres — con 1 solo el ilike trae
  // casi toda la tabla y no aporta nada. Filtra por los ids de conversación
  // que ya están en la lista (no re-pide tenant/oculto, ya está resuelto
  // en `conversaciones`).
  useEffect(() => {
    clearTimeout(busquedaDebounceRef.current);
    const texto = busqueda.trim();
    if (texto.length < 2) {
      setBusquedaMensajeIds([]);
      setBuscandoMensajes(false);
      return;
    }
    const ids = conversaciones.map(c => c.id);
    if (ids.length === 0) {
      setBusquedaMensajeIds([]);
      return;
    }
    setBuscandoMensajes(true);
    busquedaDebounceRef.current = setTimeout(async () => {
      try {
        const rows = await sbFetch(
          `emp_whatsapp_mensajes?conversacion_id=in.(${ids.join(",")})&cuerpo=ilike.*${encodeURIComponent(texto)}*&select=conversacion_id&limit=200`
        );
        setBusquedaMensajeIds([...new Set((rows || []).map(r => r.conversacion_id))]);
      } catch (e) {
        console.warn("[WhatsAppPanel] búsqueda por mensaje:", e.message);
        setBusquedaMensajeIds([]);
      } finally {
        setBuscandoMensajes(false);
      }
    }, 350);
    return () => clearTimeout(busquedaDebounceRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busqueda, conversaciones.length]);

  // ── Cargar plantillas (WA-MEJ-04) — lazy, una sola vez por sesión ────
  // No hace falta refrescar esto cada 20s como la lista de conversaciones:
  // una plantilla recién aprobada en Meta Business no es algo que necesite
  // aparecer al instante. Se vuelve a pedir solo si la carga anterior falló
  // (plantillas === null todavía tras un error, ver catch más abajo).
  const cargarPlantillas = useCallback(async () => {
    if (!tenantId || plantillas !== null || cargandoPlantillas) return;
    setCargandoPlantillas(true);
    try {
      const data = await obtenerPlantillasWhatsApp({ tenantId, backendUrl });
      setPlantillas(data.plantillas || []);
      setPlantillasSimuladas(!!data.simulado);
    } catch (e) {
      console.warn("[WhatsAppPanel] cargarPlantillas:", e.message);
      setError(`No se pudieron traer las plantillas de Meta: ${e.message}`);
    } finally {
      setCargandoPlantillas(false);
    }
  }, [tenantId, backendUrl, plantillas, cargandoPlantillas]);

  // ── Cargar mensajes de la conversación activa ────────────────
  // [WA-BUG-07] Antes esta función solo traía `mensajes` (las burbujas del
  // chat) — el estado de "ventana abierta/cerrada" (de dónde sale si se
  // muestra el input de texto libre o el selector de plantilla) vive en
  // `conversacionActiva`, que se saca de `conversaciones`, y esa lista solo
  // se refrescaba con el poll de 20s (`cargarLista`, más lento a propósito
  // porque re-arma el estado del lead de cada fila). Resultado: cuando
  // llegaba la respuesta del contacto, la burbuja aparecía en el chat (poll
  // de 8s) pero el input seguía sin habilitarse hasta que tocara el poll
  // de 20s — Ale lo notaba recién al cambiar de chat y volver, porque para
  // ese momento ya había pasado tiempo de sobra. Ahora, junto con los
  // mensajes, se trae también la fila actualizada de la conversación activa
  // y se mergea en `conversaciones` — así el input se habilita en el mismo
  // poll de 8s en el que aparece el mensaje nuevo, sin esperar al de 20s.
  const cargarMensajes = useCallback(async () => {
    if (!activaId) return;
    try {
      const [rows, convRows] = await Promise.all([
        sbFetch(`emp_whatsapp_mensajes?conversacion_id=eq.${activaId}&select=*&order=created_at.asc`),
        sbFetch(`emp_whatsapp_conversaciones?id=eq.${activaId}&select=*`).catch(() => null),
      ]);
      setMensajes(rows || []);
      if (convRows && convRows[0]) {
        const fresca = convRows[0];
        setConversaciones(prev => prev.map(c => c.id === activaId ? { ...c, ...fresca } : c));
      }
    } catch (e) {
      console.warn("[WhatsAppPanel] cargarMensajes:", e.message);
    }
  }, [activaId]);

  useEffect(() => {
    if (!activaId || !abierto) return;
    cargarMensajes();
    const id = setInterval(cargarMensajes, POLL_CHAT_MS);
    return () => clearInterval(id);
  }, [activaId, abierto, cargarMensajes]);

  // Scroll al fondo al agregar mensajes
  useEffect(() => {
    if (abierto && !minimizado && activaId) {
      bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [mensajes, abierto, minimizado, activaId]);

  // Marcar como leída al abrir una conversación
  const abrirConversacion = async (conv) => {
    setActivaId(conv.id);
    setError(null);
    setPlantillaSel(null);
    setPlantillaVars([]);
    setPlantillaHeaderMediaUrl("");
    setGuardarLeadAbierto(false);
    setMenuRespuestasAbierto(false);
    setEditandoRespuestas(false);
    // WA-MEJ-36: si había un archivo pendiente de confirmar de la
    // conversación anterior, se descarta al cambiar de chat — para que
    // nunca termine mandándose a la conversación equivocada.
    cancelarArchivoPendiente();
    // Si la ventana de 24hs de esta conversación ya está cerrada, va a
    // hacer falta el selector de plantillas apenas se abra el chat — se
    // pide de una en vez de esperar a que el agente intente escribir.
    if (!ventanaAbierta(conv)) cargarPlantillas();
    if (conv.no_leidos > 0) {
      try {
        await sbFetch(`emp_whatsapp_conversaciones?id=eq.${conv.id}`, {
          method: "PATCH",
          body: JSON.stringify({ no_leidos: 0 }),
        });
        setConversaciones(prev => prev.map(c => c.id === conv.id ? { ...c, no_leidos: 0 } : c));
      } catch {}
    }
  };

  // WA-MEJ-19: fijar/desfijar un chat arriba de la lista. Actualiza local
  // (optimista, re-ordenando con el mismo criterio que usa cargarLista:
  // fijados primero, y dentro de cada grupo el más reciente primero) y
  // persiste en la base — si falla, se resincroniza con cargarLista().
  const toggleFijado = async (conv, e) => {
    e.stopPropagation();
    const nuevoValor = !conv.fijado;
    setConversaciones(prev =>
      [...prev.map(c => c.id === conv.id ? { ...c, fijado: nuevoValor } : c)]
        .sort((a, b) => {
          if (!!b.fijado !== !!a.fijado) return (b.fijado ? 1 : 0) - (a.fijado ? 1 : 0);
          return new Date(b.ultimo_mensaje_fecha || 0) - new Date(a.ultimo_mensaje_fecha || 0);
        })
    );
    try {
      await sbFetch(`emp_whatsapp_conversaciones?id=eq.${conv.id}`, {
        method: "PATCH",
        body: JSON.stringify({ fijado: nuevoValor }),
      });
    } catch (e2) {
      console.warn("[WhatsAppPanel] toggleFijado:", e2.message);
      cargarLista(); // resincroniza si el PATCH falló
    }
  };

  // WA-MEJ-10: "eliminar" es un soft-delete (columna `oculto`) — no borra
  // nada de la base ni del WhatsApp real del contacto, solo lo saca de esta
  // lista. Si el contacto vuelve a escribir, reaparece solo (lo resetea el
  // backend al procesar el mensaje entrante).
  const eliminarConversacion = async (conv, e) => {
    e.stopPropagation();
    const nombre = conv.nombre_contacto || conv.telefono;
    if (!window.confirm(`¿Eliminar el chat con ${nombre} de la lista?\n\nNo se borra nada del WhatsApp real — si el contacto vuelve a escribir, el chat reaparece solo acá.`)) return;
    setConversaciones(prev => prev.filter(c => c.id !== conv.id));
    if (activaId === conv.id) setActivaId(null);
    try {
      await sbFetch(`emp_whatsapp_conversaciones?id=eq.${conv.id}`, {
        method: "PATCH",
        body: JSON.stringify({ oculto: true }),
      });
    } catch (e2) {
      console.warn("[WhatsAppPanel] eliminarConversacion:", e2.message);
      cargarLista(); // resincroniza si el PATCH falló (vuelve a aparecer)
    }
  };

  const conversacionActiva = conversaciones.find(c => c.id === activaId) || null;

  // Modo página: el link /whatsapp?conv=<id> (el que va en el aviso de Telegram)
  // abre directo esa conversación apenas carga la lista. Se hace una sola vez.
  const deepLinkHechoRef = useRef(false);
  useEffect(() => {
    if (!modoPagina || deepLinkHechoRef.current || conversaciones.length === 0) return;
    deepLinkHechoRef.current = true;
    const convParam = new URLSearchParams(window.location.search).get("conv");
    if (!convParam) return;
    const conv = conversaciones.find(c => String(c.id) === convParam);
    if (conv) abrirConversacion(conv);
  }, [modoPagina, conversaciones]); // eslint-disable-line react-hooks/exhaustive-deps

  // WA-MEJ-18: lista filtrada por el buscador — nombre/teléfono (cliente,
  // sobre lo ya cargado) + los ids que matchearon por contenido de mensaje
  // (busquedaMensajeIds, resuelto por el efecto de arriba). Sin texto de
  // búsqueda, se muestra la lista completa tal cual.
  // WA-MEJ-33: "solo no leídos" se aplica primero (recorte más grueso),
  // y sobre ese subconjunto se aplica el buscador de texto — así ambos
  // filtros conviven sin pisarse.
  const conversacionesFiltradas = useMemo(() => {
    const base = soloNoLeidos ? conversaciones.filter(c => (c.no_leidos || 0) > 0) : conversaciones;
    const texto = busqueda.trim().toLowerCase();
    if (!texto) return base;
    const digitos = busqueda.replace(/\D/g, "");
    return base.filter(c => {
      const nombre = (c.nombre_contacto || "").toLowerCase();
      if (nombre.includes(texto)) return true;
      if (digitos && (c.telefono || "").replace(/\D/g, "").includes(digitos)) return true;
      return busquedaMensajeIds.includes(c.id);
    });
  }, [conversaciones, busqueda, busquedaMensajeIds, soloNoLeidos]);

  // WA-MEJ-06: cuando ModuloLeadsEmprendimientos pide abrir el chat de un
  // lead (vía AppShell → prop abrirChat), abrimos el panel y buscamos si ya
  // existe una conversación con ese teléfono. Si existe, la enfocamos igual
  // que un click manual en la lista. Si no existe todavía (lead nuevo, sin
  // mensajes previos), precargamos el formulario de "nuevo mensaje" con el
  // teléfono — así el botón de WhatsApp en Leads siempre termina en el
  // chat real, exista o no conversación previa.
  // lastAbrirTsRef evita repetir la búsqueda en cada poll de conversaciones
  // (que trae un array nuevo aunque el contenido no cambie) — solo corre
  // una vez por cada pedido nuevo (ts distinto).
  useEffect(() => {
    if (!abrirChat?.ts || abrirChat.ts === lastAbrirTsRef.current) return;
    lastAbrirTsRef.current = abrirChat.ts;
    setAbierto(true);
    setMinimizado(false);
    setError(null);
    const digitos = (abrirChat.telefono || "").replace(/\D/g, "").slice(-10);
    const match = conversaciones.find(c => (c.telefono || "").replace(/\D/g, "").endsWith(digitos))
      || (abrirChat.leadId ? conversaciones.find(c => c.lead_id === abrirChat.leadId) : null);
    if (match) {
      setNuevoAbierto(false);
      abrirConversacion(match);
    } else {
      setActivaId(null);
      setNuevoAbierto(true);
      setNuevoTel(digitos);
      setPendingLeadId(abrirChat.leadId || null);
      setPlantillaSel(null);
      setPlantillaVars([]);
      setPlantillaHeaderMediaUrl("");
      cargarPlantillas();
    }
  }, [abrirChat, conversaciones]);

  // WA-MEJ-36: click en un número de teléfono detectado dentro del texto de
  // un mensaje (ver renderTextoConTelefonos) — mismo criterio de matching
  // que el efecto de abrirChat de arriba (últimos 10 dígitos, porque los
  // números guardados pueden traer o no el 549 de WhatsApp Argentina). Si
  // ya existe una conversación con ese teléfono, la abre; si no, precarga
  // el formulario de "nuevo mensaje" con el número, igual que hace la app
  // oficial de WhatsApp al tocar un teléfono dentro de un chat.
  const abrirNuevoChatDesdeTelefono = (telefonoCrudo) => {
    const digitos = telefonoCrudo.replace(/\D/g, "").slice(-10);
    setAbierto(true);
    setMinimizado(false);
    setError(null);
    setMenuRespuestasAbierto(false);
    const match = conversaciones.find(c => (c.telefono || "").replace(/\D/g, "").endsWith(digitos));
    if (match) {
      setNuevoAbierto(false);
      abrirConversacion(match);
    } else {
      setActivaId(null);
      setNuevoAbierto(true);
      setNuevoTel(digitos);
      setPendingLeadId(null);
      setPlantillaSel(null);
      setPlantillaVars([]);
      setPlantillaHeaderMediaUrl("");
      cargarPlantillas();
    }
  };

  // ── Enviar respuesta en la conversación abierta ───────────────
  const responder = async () => {
    const texto = input.trim();
    if (!texto || !conversacionActiva || enviando) return;
    setInput("");
    setEnviando(true);
    setError(null);
    try {
      await enviarWhatsApp({
        tenantId,
        telefono: conversacionActiva.telefono,
        mensaje: texto,
        leadId: conversacionActiva.lead_id,
        agenteId: agentId,
        backendUrl,
      });
      await cargarMensajes();
      await cargarLista();
      // El estado "entregado" llega por webhook unos segundos después.
      setTimeout(cargarMensajesGratis, 8000);
    } catch (e) {
      setError(e.message);
      setInput(texto); // devolver el texto al input si falló
    } finally {
      setEnviando(false);
    }
  };

  // ── Mandar plantilla (WA-MEJ-04) — usado tanto para un contacto nuevo
  // (que nunca tiene ventana de 24hs abierta) como para responder en una
  // conversación existente cuya ventana ya se cerró. `contexto` distingue
  // de dónde sale el teléfono/leadId porque ambos selectores pueden estar
  // montados a la vez (el agente puede abrir "nuevo mensaje" con una
  // conversación ya activa de fondo).
  const mandarPlantilla = async (contexto) => {
    if (!plantillaSel || enviando) return;

    let destinoTelefono, destinoLeadId;
    if (contexto === "nuevo") {
      const tel = nuevoTel.replace(/\D/g, "");
      if (tel.length < 10) { setError("Ingresá un teléfono válido (código de área + número)."); return; }
      destinoTelefono = tel.startsWith("549") ? tel : `549${tel.slice(-10)}`;
      destinoLeadId = pendingLeadId || undefined;
    } else {
      if (!conversacionActiva) return;
      destinoTelefono = conversacionActiva.telefono;
      destinoLeadId = conversacionActiva.lead_id;
    }
    if (plantillaSel.body.variables > 0 && plantillaVars.some(v => !v.trim())) {
      setError("Completá todas las variables de la plantilla antes de enviar.");
      return;
    }
    // [WA-BUG-05] Si la plantilla tiene header de media, hace falta el link
    // público (una vez cargado queda guardado y se precarga solo la
    // próxima vez — ver seleccionarPlantilla).
    if (plantillaSel.header?.mediaHandle && !plantillaHeaderMediaUrl.trim()) {
      setError("Esta plantilla tiene un header de imagen/video/documento — pegá el link público del archivo antes de enviar.");
      return;
    }

    setEnviando(true);
    setError(null);
    try {
      await enviarPlantillaWhatsApp({
        tenantId,
        telefono: destinoTelefono,
        templateName: plantillaSel.name,
        language: plantillaSel.language,
        variables: plantillaVars,
        leadId: destinoLeadId,
        agenteId: agentId,
        headerMediaUrl: plantillaHeaderMediaUrl.trim() || null,
        backendUrl,
      });
      // WA-MEJ-29: guarda lo que se tipeó en cada variable para
      // sugerirlo la próxima vez que se use esta misma plantilla.
      guardarHistorialVars(tenantId, plantillaSel, plantillaVars);
      // WA-MEJ-31: este envío pudo haber gastado un lugar del límite de
      // mensajería (si abrió conversación nueva) — se refresca el contador.
      cargarLimiteMensajeria();
      setPlantillaSel(null);
      setPlantillaVars([]);
      setPlantillaHeaderMediaUrl("");
      if (contexto === "nuevo") {
        setNuevoAbierto(false);
        setNuevoTel("");
        setPendingLeadId(null);
      } else {
        await cargarMensajes();
      }
      await cargarLista();
    } catch (e) {
      setError(e.message);
    } finally {
      setEnviando(false);
    }
  };

  const seleccionarPlantilla = (valor) => {
    const [name, language] = valor.split("__");
    const t = (plantillas || []).find(p => p.name === name && p.language === language);
    setPlantillaSel(t || null);
    // [WA-BUG-05] Precarga el link ya guardado para esta plantilla (si
    // hubo un envío anterior); si no hay, arranca vacío y lo pide el
    // agente antes de poder enviar.
    setPlantillaHeaderMediaUrl(t?.header?.mediaUrlGuardada || "");
    if (!t) { setPlantillaVars([]); return; }
    // WA-MEJ-29: la variable {{1}} de la gran mayoría de las plantillas es
    // el nombre del contacto (saludo inicial) — si ya lo tenemos (estamos
    // respondiendo dentro de una conversación existente), se precarga solo.
    // El agente lo puede borrar o cambiar igual, no es obligatorio.
    const nombreContacto = conversacionActiva?.nombre_contacto?.trim();
    const iniciales = Array(t.body.variables).fill("");
    if (nombreContacto && iniciales.length > 0) iniciales[0] = nombreContacto;
    setPlantillaVars(iniciales);
  };

  const onKeyDown = (e) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); responder(); }
  };

  // WA-MEJ-21: elegir una respuesta rápida la CARGA en el cuadro de texto
  // (no la manda sola) — el agente la puede editar o completar antes de
  // tocar enviar, mismo criterio que el resto del panel (nada se manda sin
  // una acción explícita de "enviar").
  const elegirRespuestaRapida = (texto) => {
    setInput(texto);
    setMenuRespuestasAbierto(false);
  };

  const agregarRespuestaRapida = () => {
    const texto = nuevaRespuestaTexto.trim();
    if (!texto) return;
    setRespuestasRapidas(prev => {
      const next = [...prev, texto];
      guardarRespuestasRapidas(tenantId, next);
      return next;
    });
    setNuevaRespuestaTexto("");
  };

  const eliminarRespuestaRapida = (index) => {
    setRespuestasRapidas(prev => {
      const next = prev.filter((_, i) => i !== index);
      guardarRespuestasRapidas(tenantId, next);
      return next;
    });
  };

  // WA-MEJ-34: cambia el estado del lead linkeado a la conversación activa,
  // sin salir del panel de WhatsApp. Mismo criterio de acceso directo a
  // Supabase que guardarComoLead en whatsappApi.js (no importa DBLeads de
  // ModuloLeadsEmprendimientos a propósito, para no acoplar los módulos —
  // ver cabecera del archivo). Deja nota en la bitácora del lead, mismo
  // patrón que ya usa guardarComoLead, para que quede rastro de dónde
  // salió el cambio.
  const cambiarEstadoLead = async (nuevoEstadoId) => {
    if (!conversacionActiva?.lead_id || !nuevoEstadoId || cambiandoEstadoLead) return;
    const estadoAnterior = conversacionActiva.lead_estado?.nombre || null;
    // El <select> siempre entrega el valor como string — se compara con
    // String() de los dos lados para no depender de que `id` en la base sea
    // exactamente string (si viniera numérico, un === estricto fallaba acá
    // en silencio y la función cortaba sin avisar nada, que era el bug).
    const estadoNuevo = estadosPipeline.find(e => String(e.id) === String(nuevoEstadoId));
    if (!estadoNuevo) {
      console.warn("[WhatsAppPanel] cambiarEstadoLead: no se encontró el estado", nuevoEstadoId, estadosPipeline);
      setError("No se pudo identificar el estado elegido — probá de nuevo.");
      return;
    }
    setCambiandoEstadoLead(true);
    setError(null);
    // Optimista: se ve el cambio al toque, se resincroniza con cargarLista
    // si el PATCH termina fallando.
    setConversaciones(prev => prev.map(c => c.id === conversacionActiva.id
      ? { ...c, lead_estado: { id: estadoNuevo.id, nombre: estadoNuevo.nombre, color: estadoNuevo.color } }
      : c));
    try {
      await sbFetch(`emp_leads?id=eq.${conversacionActiva.lead_id}`, {
        method: "PATCH",
        body: JSON.stringify({ estado_id: nuevoEstadoId }),
      });
      await sbFetch("emp_lead_eventos", {
        method: "POST",
        body: JSON.stringify({
          lead_id: conversacionActiva.lead_id,
          agente_id: agentId || null,
          tipo: "nota",
          detalle: `Estado cambiado a "${estadoNuevo.nombre}"${estadoAnterior ? ` (antes: "${estadoAnterior}")` : ""} desde el panel de WhatsApp`,
        }),
      }).catch(() => {});
    } catch (e) {
      setError(e.message);
      cargarLista(); // resincroniza si el PATCH falló
    } finally {
      setCambiandoEstadoLead(false);
    }
  };

  // WA-MEJ-37: cierra el bloque de "nuevo mensaje" — se usa tanto desde el
  // botón ✎ del header como desde el ✕ nuevo de este mismo bloque. Antes,
  // si se abría clickeando un teléfono dentro de un mensaje (WA-MEJ-36) o
  // desde "abrirChat" (WA-MEJ-06), no había forma de cerrarlo sin mandar
  // nada — quedaba fijo en pantalla. Limpia todo lo que se haya precargado
  // (teléfono, plantilla elegida, variables, lead pendiente) para que la
  // próxima vez que se abra arranque limpio.
  const cerrarNuevoMensaje = () => {
    setNuevoAbierto(false);
    setNuevoTel("");
    setPendingLeadId(null);
    setPlantillaSel(null);
    setPlantillaVars([]);
    setPlantillaHeaderMediaUrl("");
    setError(null);
  };

  // WA-MEJ-01: abre/cierra el formulario chico de "guardar como lead" en el
  // header del chat. Precarga el nombre con el nombre de perfil que mandó
  // Meta (si vino), pero el agente lo puede editar antes de confirmar.
  const toggleGuardarLead = () => {
    setGuardarLeadAbierto(v => {
      const next = !v;
      if (next) setNombreLeadForm(conversacionActiva?.nombre_contacto || "");
      return next;
    });
  };

  // WA-MEJ-01: crea el lead a partir de la conversación activa y la deja
  // linkeada de una — desde acá en adelante el badge de WhatsApp en
  // ModuloLeadsEmprendimientos y el resumen por lead lo ven solos, sin
  // tocar nada más en ese módulo.
  const confirmarGuardarLead = async () => {
    if (!conversacionActiva || !nombreLeadForm.trim() || guardandoLead) return;
    setGuardandoLead(true);
    setError(null);
    try {
      const lead = await guardarComoLead({
        tenantId,
        conversacionId: conversacionActiva.id,
        telefono: conversacionActiva.telefono,
        nombre: nombreLeadForm,
        agenteId: agentId,
      });
      setConversaciones(prev => prev.map(c => c.id === conversacionActiva.id ? { ...c, lead_id: lead.id } : c));
      setGuardarLeadAbierto(false);
      setNombreLeadForm("");
    } catch (e) {
      setError(e.message);
    } finally {
      setGuardandoLead(false);
    }
  };

  // WA-MEJ-02/36: elegir un archivo del selector NO lo manda — lo deja
  // "pendiente" a la espera de que el agente confirme (ver
  // renderPrevisualizacionArchivo más abajo). `e.target.value = ""` es a
  // propósito: sin eso, si el agente elige el mismo archivo dos veces
  // seguidas, el input no dispara onChange la segunda vez.
  const onArchivoSeleccionado = (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !conversacionActiva || subiendoArchivo) return;
    stagearArchivo(file);
  };

  // WA-MEJ-36: pone un archivo en espera de confirmación. Si ya había uno
  // pendiente sin confirmar (por ej. el agente pegó una captura y después
  // eligió un archivo del selector sin mandar la primera), se descarta el
  // anterior y su preview — solo se manda uno por vez.
  const stagearArchivo = (file) => {
    setError(null);
    setArchivoPendiente(prev => {
      if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
      const previewUrl = file.type.startsWith("image/") ? URL.createObjectURL(file) : null;
      return { file, previewUrl };
    });
  };

  const cancelarArchivoPendiente = () => {
    setArchivoPendiente(prev => {
      if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
      return null;
    });
  };

  // WA-MEJ-02: sube el archivo confirmado (Supabase Storage) y lo manda por
  // WhatsApp vía link.
  const confirmarEnvioArchivo = async () => {
    const pendiente = archivoPendiente;
    if (!pendiente || !conversacionActiva || subiendoArchivo) return;
    setError(null);
    setSubiendoArchivo(true);
    try {
      await enviarArchivoWhatsApp({
        tenantId,
        conversacionId: conversacionActiva.id,
        telefono: conversacionActiva.telefono,
        file: pendiente.file,
        leadId: conversacionActiva.lead_id,
        agenteId: agentId,
        backendUrl,
      });
      if (pendiente.previewUrl) URL.revokeObjectURL(pendiente.previewUrl);
      setArchivoPendiente(null);
      await cargarMensajes();
      await cargarLista();
      setTimeout(cargarMensajesGratis, 8000);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubiendoArchivo(false);
    }
  };

  // WA-MEJ-37: pegar una captura de pantalla (Ctrl+V) directo en el cuadro
  // de texto — mismo comportamiento que WhatsApp Web. Si el portapapeles
  // trae una imagen se intercepta el paste y se manda al mismo flujo de
  // confirmación que "adjuntar archivo" (nunca se manda sola sin confirmar).
  // Si el portapapeles no trae imagen (es texto normal), no se hace nada y
  // el pegado sigue su curso normal en el textarea.
  const onPasteTextarea = (e) => {
    if (!conversacionActiva || subiendoArchivo) return;
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.type.startsWith("image/")) {
        const blob = item.getAsFile();
        if (!blob) continue;
        e.preventDefault();
        // Las imágenes pegadas no traen nombre de archivo — se lo inventamos
        // con fecha y extensión según el mime type, para que se vea prolijo
        // en el chat y al abrirlo en otra pestaña.
        const ext = item.type.split("/")[1] || "png";
        const file = new File([blob], `captura-${Date.now()}.${ext}`, { type: item.type });
        stagearArchivo(file);
        break;
      }
    }
  };

  // ── Selector de plantillas — mismo bloque para "nuevo mensaje" y para
  // responder cuando la ventana de 24hs ya cerró; `contexto` decide a dónde
  // manda mandarPlantilla() el resultado.
  const renderSelectorPlantilla = (contexto) => (
    <div style={{ background: WA.panelBg, borderRadius: 8, padding: 8 }}>
      <div style={{ fontSize: 11, color: "#44403C", marginBottom: 6 }}>
        {contexto === "nuevo"
          ? "Contacto nuevo: el primer mensaje tiene que ser una plantilla aprobada por Meta."
          : "La ventana de 24hs para texto libre está cerrada — para volver a escribirle hace falta una plantilla aprobada."}
      </div>
      {cargandoPlantillas && <div style={{ fontSize: 11, color: "#A8A29E" }}>Cargando plantillas…</div>}
      {!cargandoPlantillas && plantillas && plantillas.length === 0 && (
        <div style={{ fontSize: 11, color: "#991b1b" }}>No hay plantillas aprobadas todavía.</div>
      )}
      {!cargandoPlantillas && plantillas && plantillas.length > 0 && (
        <>
          {plantillasSimuladas && (
            <div style={{ fontSize: 11, color: "#b45309", marginBottom: 6 }}>
              ⚠️ Modo prueba: plantillas simuladas (falta cargar WHATSAPP_WABA_ID/credenciales en Render).
            </div>
          )}
          <select
            value={plantillaSel ? `${plantillaSel.name}__${plantillaSel.language}` : ""}
            onChange={e => seleccionarPlantilla(e.target.value)}
            style={{ width: "100%", padding: "6px 8px", fontSize: 12, borderRadius: 6, border: "1px solid #EDE4D3", marginBottom: 6, boxSizing: "border-box" }}
          >
            <option value="">Elegí una plantilla…</option>
            {plantillas.map(p => (
              <option key={`${p.name}__${p.language}`} value={`${p.name}__${p.language}`}>
                {p.name} ({p.language})
              </option>
            ))}
          </select>

          {plantillaSel && (
            <>
              {plantillaSel.header?.formato && plantillaSel.header.formato !== "TEXT" && (
                <>
                  <div style={{ fontSize: 11, color: WA.teal, marginBottom: 6 }}>
                    📎 Esta plantilla incluye {plantillaSel.header.formato === "IMAGE" ? "una imagen" : plantillaSel.header.formato === "VIDEO" ? "un video" : "un documento"} aprobado — hace falta el link público del archivo para poder enviarla (se guarda solo, no hace falta pegarlo de nuevo la próxima vez).
                  </div>
                  <input
                    value={plantillaHeaderMediaUrl}
                    onChange={e => setPlantillaHeaderMediaUrl(e.target.value)}
                    placeholder="https://... (link público del archivo del header)"
                    style={{ width: "100%", padding: "6px 8px", fontSize: 12, borderRadius: 6, border: "1px solid #EDE4D3", marginBottom: 6, boxSizing: "border-box" }}
                  />
                </>
              )}
              {Array.from({ length: plantillaSel.body.variables }).map((_, i) => {
                const sugerencias = sugerenciasHistorialVar(tenantId, plantillaSel, i);
                const datalistId = `wa-var-hist-${plantillaSel.name}-${plantillaSel.language}-${i}`;
                return (
                  <div key={i}>
                    <input
                      value={plantillaVars[i] || ""}
                      onChange={e => setPlantillaVars(prev => { const next = [...prev]; next[i] = e.target.value; return next; })}
                      placeholder={`Variable {{${i + 1}}}`}
                      list={sugerencias.length ? datalistId : undefined}
                      style={{ width: "100%", padding: "6px 8px", fontSize: 12, borderRadius: 6, border: "1px solid #EDE4D3", marginBottom: 6, boxSizing: "border-box" }}
                    />
                    {sugerencias.length > 0 && (
                      <datalist id={datalistId}>
                        {sugerencias.map(v => <option key={v} value={v} />)}
                      </datalist>
                    )}
                  </div>
                );
              })}
              <div style={{ fontSize: 11, color: "#78716C", background: "white", border: "1px solid #EDE4D3", borderRadius: 6, padding: 6, marginBottom: 6, whiteSpace: "pre-wrap" }}>
                {plantillaVars.reduce((txt, v, i) => txt.replace(`{{${i + 1}}}`, v || `{{${i + 1}}}`), plantillaSel.body.texto)}
              </div>
              <button
                onClick={() => mandarPlantilla(contexto)}
                disabled={enviando || (plantillaSel.header?.mediaHandle && !plantillaHeaderMediaUrl.trim())}
                style={{ width: "100%", padding: "6px 0", background: WA.accent, color: "white", border: "none", borderRadius: 6, fontSize: 12, fontWeight: 700, cursor: "pointer" }}
              >
                {enviando ? "Enviando…" : "Enviar plantilla"}
              </button>
            </>
          )}
        </>
      )}
    </div>
  );

  if (!tenantId) return null;

  // ── Botón flotante (minimizado) ────────────────────────────────
  if (!abierto) {
    return (
      <button
        onClick={() => setAbierto(true)}
        title="WhatsApp"
        style={{
          position: "fixed", bottom: isMobile ? 16 : 20, right: isMobile ? 16 : 96, zIndex: 999,
          width: 56, height: 56, borderRadius: "50%",
          background: `linear-gradient(135deg, ${WA.teal}, ${WA.headerDark})`,
          border: "none", cursor: "pointer",
          boxShadow: "0 6px 18px rgba(7,94,84,0.45), 0 2px 6px rgba(0,0,0,0.25)",
          display: "flex", alignItems: "center", justifyContent: "center",
        }}
      >
        <svg width="28" height="28" viewBox="0 0 448 512" fill="white">
          <path d="M380.9 97.1C339 55.1 283.2 32 223.9 32c-122.4 0-222 99.6-222 222 0 39.1 10.2 77.3 29.6 111L0 480l117.7-30.9c32.4 17.7 68.9 27 106.1 27h.1c122.3 0 224.1-99.6 224.1-222 0-59.3-25.2-115-67.1-157zm-157 341.6c-33.2 0-65.7-8.9-94-25.7l-6.7-4-69.8 18.3L72 359.2l-4.4-7c-18.5-29.4-28.2-63.3-28.2-98.2 0-101.7 82.8-184.5 184.6-184.5 49.3 0 95.6 19.2 130.4 54.1 34.9 34.9 55.9 81.2 55.8 130.5 0 101.8-84.9 184.6-186.6 184.6zm101.2-138.2c-5.5-2.8-32.8-16.2-37.9-18-5.1-1.9-8.8-2.8-12.5 2.8-3.7 5.6-14.3 18-17.6 21.8-3.2 3.7-6.5 4.2-12 1.4-32.6-16.3-54-29.1-75.5-66-5.7-9.8 5.7-9.1 16.3-30.3 1.8-3.7.9-6.9-.5-9.7-1.4-2.8-12.5-30.1-17.1-41.2-4.5-10.8-9.1-9.3-12.5-9.5-3.2-.2-6.9-.2-10.6-.2-3.7 0-9.7 1.4-14.8 6.9-5.1 5.6-19.4 19-19.4 46.3 0 27.3 19.9 53.7 22.6 57.4 2.8 3.7 39.1 59.7 94.8 83.8 35.2 15.2 49 16.5 66.6 13.9 10.7-1.6 32.8-13.4 37.4-26.4 4.6-13 4.6-24.1 3.2-26.4-1.3-2.5-5-3.9-10.5-6.6z"/>
        </svg>
        {totalSinLeer > 0 && (
          <span style={{
            position: "absolute", top: -4, right: -4,
            background: "#e11d48", color: "white", borderRadius: "50%",
            minWidth: 20, height: 20, fontSize: 11, fontWeight: 700,
            display: "flex", alignItems: "center", justifyContent: "center",
            padding: "0 4px", border: "2px solid white",
          }}>
            {totalSinLeer > 9 ? "9+" : totalSinLeer}
          </span>
        )}
      </button>
    );
  }

  // ── Panel abierto ───────────────────────────────────────────────
  return (
    <div style={
      panelExpandido
        ? {
            // [WA-BUG-06] En mobile el panel ocupa toda la pantalla en vez de
            // un tamaño fijo (640x520) que no entraba en la ventana del
            // celular. Minimizado igual queda como una barra abajo.
            // WA-MEJ-35: en escritorio, "pantalla completa" reutiliza este
            // mismo estilo a pedido del agente (ver botón ⛶ en el header) —
            // la única diferencia es que en escritorio la lista de chats
            // sigue viéndose al lado del chat activo (ver más abajo, esa
            // parte sigue atada solo a isMobile, no a panelExpandido).
            position: "fixed", zIndex: 999,
            left: 0, right: 0,
            top: minimizado ? "auto" : 0,
            bottom: 0,
            width: "100vw",
            height: minimizado ? 52 : "100dvh",
            maxHeight: "100dvh",
            background: "white", borderRadius: minimizado ? "12px 12px 0 0" : 0,
            boxShadow: "0 8px 32px rgba(0,0,0,0.25)",
            display: "flex", flexDirection: "column", overflow: "hidden",
            border: "none", boxSizing: "border-box",
          }
        : {
            position: "fixed", bottom: 20, right: 96, zIndex: 999,
            width: minimizado ? 280 : 640, height: minimizado ? 52 : 520,
            maxHeight: "80vh",
            background: "white", borderRadius: 14,
            boxShadow: "0 8px 32px rgba(0,0,0,0.25)",
            display: "flex", flexDirection: "column", overflow: "hidden",
            border: "1px solid #EDE4D3", transition: "width 0.15s, height 0.15s",
          }
    }>
      {/* Header */}
      <div style={{
        background: WA.headerDark, padding: "10px 14px",
        display: "flex", alignItems: "center", justifyContent: "space-between",
        flexShrink: 0,
      }}>
        <div style={{ color: "white", fontWeight: 700, fontSize: 14, display: "flex", alignItems: "center", gap: 6 }}>
          💬 WhatsApp
          {/* WA-MEJ-31: contador de mensajes en frío disponibles hoy. Solo
              se muestra si ya se pudo calcular (requiere la ruta backend
              /limite-mensajeria pegada) — si falló o no está, no se pinta
              nada acá para no ensuciar el header con un error. */}
          {limiteMensajeria && !errorLimite && (
            <span
              title={
                limiteMensajeria.disponibles == null
                  ? "Tier de mensajería sin tope numérico (o no reconocido — revisar OBS-07)"
                  : `Mensajes en frío disponibles hoy: ${limiteMensajeria.disponibles} de ${limiteMensajeria.tope} (tier ${limiteMensajeria.tier || "?"}). Solo cuenta contra este número mandarle una plantilla a alguien con quien no hay conversación abierta hace menos de 24hs.`
              }
              style={{
                background: "rgba(255,255,255,0.15)", borderRadius: 10, padding: "1px 8px 1px 6px",
                fontSize: 11, fontWeight: 700, color: "white",
                display: "flex", alignItems: "center", gap: 5,
              }}
            >
              {limiteMensajeria.disponibles != null && (
                <span style={{
                  width: 6, height: 6, borderRadius: "50%",
                  background: estiloLimiteMensajeria(limiteMensajeria).color, flexShrink: 0,
                }} />
              )}
              ❄️ {estiloLimiteMensajeria(limiteMensajeria).texto}
            </span>
          )}
          {/* Medidor de mensajes gratis del mes (tope de Meta: 1.000 mensajes
              de servicio por número por mes). Solo se pinta si el backend
              respondió; si falló o falta la ruta /mensajes-gratis, no aparece. */}
          {mensajesGratis && !errorGratis && (
            <span
              title={(() => {
                const reinicio = mensajesGratis.reinicio
                  ? new Date(mensajesGratis.reinicio).toLocaleDateString("es-AR", { day: "numeric", month: "long", timeZone: "America/Argentina/Buenos_Aires" })
                  : "el 1° del mes próximo";
                return `Respuestas libres entregadas este mes: ${mensajesGratis.gratisUsados} de ${mensajesGratis.gratisTope} gratis. Desde la ${mensajesGratis.gratisTope + 1} Meta las cobra. Se reinicia el ${reinicio} a las 0:00 (hora Argentina). Las plantillas no cuentan en este límite: se cobran aparte (este mes se entregaron ${mensajesGratis.plantillasEntregadas}).`;
              })()}
              style={{
                background: "rgba(255,255,255,0.15)", borderRadius: 10, padding: "1px 8px 1px 6px",
                fontSize: 11, fontWeight: 700, color: "white",
                display: "flex", alignItems: "center", gap: 5,
              }}
            >
              <span style={{
                width: 6, height: 6, borderRadius: "50%",
                background: estiloMensajesGratis(mensajesGratis).color, flexShrink: 0,
              }} />
              ✉️ {estiloMensajesGratis(mensajesGratis).texto}
            </span>
          )}
        </div>
        <div style={{ display: "flex", gap: 4 }}>
          <button
            onClick={() => {
              if (nuevoAbierto) {
                cerrarNuevoMensaje();
              } else {
                setNuevoAbierto(true);
                setPendingLeadId(null);
                setPlantillaSel(null);
                setPlantillaVars([]);
                setPlantillaHeaderMediaUrl("");
                cargarPlantillas();
              }
            }}
            title={nuevoAbierto ? "Cerrar nuevo mensaje" : "Nuevo mensaje"}
            style={{ background: "transparent", border: "none", cursor: "pointer", color: "white", fontSize: 16, padding: "2px 6px" }}
          >
            {nuevoAbierto ? "✕" : "✎"}
          </button>
          {/* WA-MEJ-35: pantalla completa — solo tiene sentido en escritorio,
              en mobile el panel ya ocupa toda la pantalla de por sí. */}
          {modoPagina && (
            <a href="/" title="Ir a la app" style={{ color: "white", fontSize: 14, padding: "2px 6px", textDecoration: "none" }}>🏠</a>
          )}
          {!isMobile && !modoPagina && (
            <button
              onClick={() => setPantallaCompleta(v => !v)}
              title={pantallaCompleta ? "Salir de pantalla completa" : "Pantalla completa"}
              style={{ background: "transparent", border: "none", cursor: "pointer", color: "white", fontSize: 14, padding: "2px 6px" }}
            >
              {pantallaCompleta ? "🗗" : "⛶"}
            </button>
          )}
          {!modoPagina && (
            <>
              <button
                onClick={() => setMinimizado(m => !m)}
                title={minimizado ? "Expandir" : "Minimizar"}
                style={{ background: "transparent", border: "none", cursor: "pointer", color: "white", fontSize: 14, padding: "2px 6px" }}
              >
                {minimizado ? "▲" : "▼"}
              </button>
              <button
                onClick={() => { setAbierto(false); setActivaId(null); }}
                title="Cerrar"
                style={{ background: "transparent", border: "none", cursor: "pointer", color: "white", fontSize: 16, padding: "2px 6px" }}
              >
                ×
              </button>
            </>
          )}
        </div>
      </div>

      {!minimizado && (
        <div style={{ flex: 1, display: "flex", overflow: "hidden" }}>

          {/* Lista de conversaciones */}
          {/* [WA-BUG-06] En mobile se muestra la lista O el chat activo, nunca
              los dos lado a lado (no entran) — se oculta la lista cuando hay
              una conversación abierta; el botón "←" del header del chat
              vuelve a la lista (setActivaId(null)). */}
          <div style={{
            width: isMobile ? "100%" : 220, borderRight: "1px solid #EDE4D3",
            overflowY: "auto", flexShrink: 0, background: "#FDFAF6",
            display: isMobile && activaId ? "none" : "block",
          }}>
            {/* WA-MEJ-18: buscador — nombre, teléfono o contenido de mensaje. */}
            <div style={{ padding: 8, borderBottom: "1px solid #EDE4D3", background: "white", position: "sticky", top: 0, zIndex: 1 }}>
              <div style={{ position: "relative" }}>
                <input
                  value={busqueda}
                  onChange={e => setBusqueda(e.target.value)}
                  placeholder="🔍 Buscar chats o mensajes…"
                  style={{ width: "100%", padding: "6px 26px 6px 8px", fontSize: 12, borderRadius: 6, border: "1px solid #EDE4D3", boxSizing: "border-box" }}
                />
                {busqueda && (
                  <button
                    onClick={() => setBusqueda("")}
                    title="Limpiar búsqueda"
                    style={{ position: "absolute", right: 4, top: "50%", transform: "translateY(-50%)", background: "transparent", border: "none", cursor: "pointer", fontSize: 12, color: "#A8A29E", padding: "2px 4px" }}
                  >
                    ✕
                  </button>
                )}
              </div>
              {busqueda.trim() && (
                <div style={{ fontSize: 10, color: "#A8A29E", marginTop: 4 }}>
                  {buscandoMensajes
                    ? "Buscando en mensajes…"
                    : `${conversacionesFiltradas.length} resultado${conversacionesFiltradas.length === 1 ? "" : "s"}`}
                </div>
              )}
              {/* WA-MEJ-33: filtro "solo no leídos" — chip toggle, mismo
                  criterio visual que el badge de no leídos de cada fila. */}
              <button
                onClick={() => setSoloNoLeidos(v => !v)}
                title={soloNoLeidos ? "Mostrar todos los chats" : "Mostrar solo chats con mensajes sin leer"}
                style={{
                  marginTop: 6, display: "inline-flex", alignItems: "center", gap: 5,
                  background: soloNoLeidos ? WA.accent : "transparent",
                  color: soloNoLeidos ? "white" : "#44403C",
                  border: `1px solid ${soloNoLeidos ? WA.accent : "#EDE4D3"}`,
                  borderRadius: 12, padding: "3px 9px", fontSize: 11, fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                ● No leídos{totalSinLeer > 0 ? ` (${totalSinLeer})` : ""}
              </button>
            </div>

            {nuevoAbierto && (
              <div style={{ padding: 10, borderBottom: "1px solid #EDE4D3", background: WA.panelBg }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                  <span style={{ fontSize: 11, fontWeight: 700, color: "#44403C" }}>Nuevo mensaje</span>
                  <button
                    onClick={cerrarNuevoMensaje}
                    title="Cerrar (no se manda nada)"
                    style={{ background: "transparent", border: "1px solid #EDE4D3", borderRadius: 6, padding: "1px 8px", fontSize: 11, cursor: "pointer", color: "#78716C" }}
                  >
                    ✕ Cerrar
                  </button>
                </div>
                <input
                  value={nuevoTel}
                  onChange={e => { setNuevoTel(e.target.value); setPendingLeadId(null); }}
                  placeholder="Teléfono (ej. 341...)"
                  style={{ width: "100%", padding: "6px 8px", fontSize: 12, borderRadius: 6, border: "1px solid #EDE4D3", marginBottom: 6, boxSizing: "border-box" }}
                />
                {renderSelectorPlantilla("nuevo")}
              </div>
            )}

            {conversaciones.length === 0 && !nuevoAbierto && (
              <div style={{ padding: 16, fontSize: 12, color: "#A8A29E", textAlign: "center" }}>
                Sin conversaciones todavía
              </div>
            )}

            {/* WA-MEJ-18: sin resultados de búsqueda — distinto del caso de
                arriba (no hay conversaciones en absoluto). */}
            {conversaciones.length > 0 && conversacionesFiltradas.length === 0 && busqueda.trim() && !buscandoMensajes && (
              <div style={{ padding: 16, fontSize: 12, color: "#A8A29E", textAlign: "center" }}>
                Sin resultados para "{busqueda.trim()}"
              </div>
            )}

            {/* WA-MEJ-33: lista vacía por el filtro de no leídos, sin texto
                de búsqueda de por medio (ese caso ya lo cubre el bloque de
                arriba). */}
            {conversaciones.length > 0 && conversacionesFiltradas.length === 0 && !busqueda.trim() && soloNoLeidos && (
              <div style={{ padding: 16, fontSize: 12, color: "#A8A29E", textAlign: "center" }}>
                No tenés chats sin leer 🎉
              </div>
            )}

            {conversacionesFiltradas.map(c => (
              <div
                key={c.id}
                onClick={() => abrirConversacion(c)}
                style={{
                  position: "relative",
                  padding: "10px 60px 10px 12px", borderBottom: "1px solid #EDE4D3",
                  background: c.id === activaId ? WA.rowActive : (c.fijado ? "#FCFBF0" : "transparent"),
                  cursor: "pointer",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span style={{ fontSize: 12, fontWeight: 700, color: "#44403C" }}>
                    {c.fijado && <span title="Fijado" style={{ marginRight: 4 }}>📌</span>}
                    {c.nombre_contacto || c.telefono}
                  </span>
                  {c.no_leidos > 0 && (
                    <span style={{ background: WA.accent, color: "white", borderRadius: 10, fontSize: 11, padding: "1px 6px", fontWeight: 700 }}>
                      {c.no_leidos}
                    </span>
                  )}
                </div>
                {/* Se pide mostrar siempre el teléfono junto al nombre, para no
                    tener que adivinar a quién corresponde cada número — si no
                    hay nombre cargado, ya se ve como título de arriba y no
                    hace falta repetirlo acá. */}
                {c.nombre_contacto && (
                  <div style={{ fontSize: 10, color: "#A8A29E", marginTop: 1 }}>{c.telefono}</div>
                )}
                {/* WA-MEJ-26: estado del lead sincronizado — solo aparece si esta
                    conversación ya está linkeada a un lead (c.lead_id) y ese lead
                    tiene un estado resuelto en el pipeline (c.lead_estado, armado
                    en cargarLista). Mismo color que la columna del Kanban de
                    Leads; el nombre completo queda de tooltip por si el badge lo
                    corta. */}
                {c.lead_estado && (
                  <div style={{ marginTop: 3 }}>
                    <span
                      title={c.lead_estado.nombre}
                      style={{
                        display: "inline-block", maxWidth: "100%", boxSizing: "border-box",
                        background: c.lead_estado.color, color: "white",
                        borderRadius: 8, fontSize: 9, fontWeight: 700,
                        padding: "1px 6px", lineHeight: "14px",
                        whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis",
                      }}
                    >
                      {capitalizarEstado(c.lead_estado.nombre)}
                    </span>
                  </div>
                )}
                <div style={{ fontSize: 11, color: "#A8A29E", marginTop: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                  {c.ultimo_mensaje_direccion === "saliente" ? "Vos: " : ""}{c.ultimo_mensaje || "—"}
                </div>
                <div style={{ fontSize: 11, color: "#A8A29E", marginTop: 2 }}>
                  {hacecuanto(c.ultimo_mensaje_fecha)}
                </div>
                {/* WA-MEJ-19 / WA-MEJ-10: acciones por fila — stopPropagation para
                    que no disparen el onClick de la fila (abrir el chat). */}
                <div style={{ position: "absolute", top: 8, right: 6, display: "flex", gap: 2 }}>
                  <button
                    onClick={e => toggleFijado(c, e)}
                    title={c.fijado ? "Desfijar chat" : "Fijar chat"}
                    style={{ background: "transparent", border: "none", cursor: "pointer", fontSize: 12, padding: "2px 4px", opacity: c.fijado ? 1 : 0.45 }}
                  >
                    📌
                  </button>
                  <button
                    onClick={e => eliminarConversacion(c, e)}
                    title="Eliminar chat de la lista"
                    style={{ background: "transparent", border: "none", cursor: "pointer", fontSize: 12, padding: "2px 4px", opacity: 0.45 }}
                  >
                    🗑
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Chat de la conversación activa */}
          <div style={{
            flex: 1, display: isMobile && !activaId ? "none" : "flex",
            flexDirection: "column", overflow: "hidden",
          }}>
            {!conversacionActiva ? (
              <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", color: "#A8A29E", fontSize: 12 }}>
                Elegí una conversación
              </div>
            ) : (
              <>
                <div style={{ padding: "8px 12px", borderBottom: "1px solid #EDE4D3", flexShrink: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                    <div style={{ fontSize: 12, fontWeight: 700, color: "#44403C", minWidth: 0, display: "flex", alignItems: "flex-start", gap: 6 }}>
                      {/* [WA-BUG-06] Solo en mobile: vuelve a la lista de chats
                          (en desktop la lista siempre está visible al lado). */}
                      {isMobile && (
                        <button
                          onClick={() => setActivaId(null)}
                          title="Volver a la lista"
                          style={{ background: "transparent", border: "none", cursor: "pointer", fontSize: 16, padding: "0 4px 0 0", color: WA.teal, flexShrink: 0, lineHeight: "16px" }}
                        >
                          ←
                        </button>
                      )}
                      <div>
                        {conversacionActiva.nombre_contacto || conversacionActiva.telefono}
                        <span style={{ fontWeight: 400, color: "#A8A29E", marginLeft: 6 }}>{conversacionActiva.telefono}</span>
                        {/* Medidor de la ventana de 24hs con cuenta regresiva: tiempo que
                            queda para escribir texto libre. Cambia de color al acercarse
                            al cierre (ámbar < 6 hs, rojo < 1 h) y se redibuja con `ahora`. */}
                        {(() => {
                          const est = estiloVentana(ventanaRestanteMs(conversacionActiva, ahora));
                          return (
                            <span
                              title="La ventana de 24hs se renueva cada vez que el contacto te escribe. Con la ventana cerrada solo se puede mandar una plantilla aprobada."
                              style={{ fontWeight: 400, marginLeft: 8, fontSize: 11, color: est.color }}
                            >
                              {est.texto}
                            </span>
                          );
                        })()}
                      </div>
                      {/* WA-MEJ-26/34: estado del lead sincronizado — ahora
                          editable: un <select> estilizado como el badge de
                          antes (mismo color de fondo del estado elegido),
                          para cambiar de estado sin salir del panel de
                          WhatsApp. Solo se ofrece si esta conversación ya
                          está linkeada a un lead y ya se pudo traer la lista
                          de estados del pipeline (estadosPipeline). */}
                      {conversacionActiva.lead_id && estadosPipeline.length > 0 && (
                        <select
                          value={conversacionActiva.lead_estado?.id || ""}
                          onChange={e => cambiarEstadoLead(e.target.value)}
                          disabled={cambiandoEstadoLead}
                          title="Cambiar el estado de este lead"
                          style={{
                            display: "inline-block", maxWidth: 220, boxSizing: "border-box", marginTop: 3,
                            background: "white", color: conversacionActiva.lead_estado?.color || "#44403C",
                            borderRadius: 8, fontSize: 9, fontWeight: 700,
                            padding: "1px 4px", lineHeight: "14px",
                            border: `1px solid ${conversacionActiva.lead_estado?.color || "#EDE4D3"}`,
                            cursor: cambiandoEstadoLead ? "wait" : "pointer",
                          }}
                        >
                          {!conversacionActiva.lead_estado && <option value="">Elegir estado…</option>}
                          {estadosPipeline.map(es => (
                            <option key={es.id} value={es.id} style={{ color: "#44403C", background: "white" }}>
                              {capitalizarEstado(es.nombre)}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                    {/* WA-MEJ-01: solo se ofrece si esta conversación todavía no está
                        linkeada a ningún lead — si ya tiene lead_id (vino de mail/Excel,
                        matcheó por teléfono, o ya se guardó antes), no se repite. */}
                    <div style={{ display: "flex", gap: 4, flexShrink: 0 }}>
                      {/* WA-MEJ-01: solo se ofrece si esta conversación todavía no está
                          linkeada a ningún lead — si ya tiene lead_id (vino de mail/Excel,
                          matcheó por teléfono, o ya se guardó antes), no se repite. */}
                      {!conversacionActiva.lead_id && (
                        <button
                          onClick={toggleGuardarLead}
                          title="Guardar este contacto como lead nuevo"
                          style={{
                            background: guardarLeadAbierto ? WA.teal : "transparent",
                            color: guardarLeadAbierto ? "white" : WA.teal,
                            border: `1px solid ${WA.teal}`, borderRadius: 6,
                            padding: "3px 8px", fontSize: 11, fontWeight: 700,
                            cursor: "pointer", whiteSpace: "nowrap",
                          }}
                        >
                          + Lead
                        </button>
                      )}
                    </div>
                  </div>
                  {guardarLeadAbierto && (
                    <div style={{ marginTop: 8, background: WA.panelBg, borderRadius: 8, padding: 8, display: "flex", gap: 6 }}>
                      <input
                        value={nombreLeadForm}
                        onChange={e => setNombreLeadForm(e.target.value)}
                        placeholder="Nombre y apellido"
                        autoFocus
                        style={{ flex: 1, minWidth: 0, padding: "6px 8px", fontSize: 12, borderRadius: 6, border: "1px solid #EDE4D3", boxSizing: "border-box" }}
                      />
                      <button
                        onClick={confirmarGuardarLead}
                        disabled={guardandoLead || !nombreLeadForm.trim()}
                        style={{ background: WA.accent, color: "white", border: "none", borderRadius: 6, padding: "0 10px", fontSize: 12, fontWeight: 700, cursor: "pointer", flexShrink: 0 }}
                      >
                        {guardandoLead ? "…" : "Crear"}
                      </button>
                      <button
                        onClick={() => setGuardarLeadAbierto(false)}
                        style={{ background: "transparent", border: "1px solid #EDE4D3", borderRadius: 6, padding: "0 10px", fontSize: 12, cursor: "pointer", flexShrink: 0 }}
                      >
                        ✕
                      </button>
                    </div>
                  )}
                </div>
                <div style={{ flex: 1, overflowY: "auto", padding: "10px 12px", display: "flex", flexDirection: "column", gap: 8, background: "#FDFAF6" }}>
                  {mensajes.map(m => {
                    const chk = m.direccion === "saliente" ? checkEstadoMensaje(m.estado) : null;
                    return (
                    <div key={m.id} style={{ display: "flex", justifyContent: m.direccion === "saliente" ? "flex-end" : "flex-start" }}>
                      <div style={{
                        maxWidth: "75%", padding: "7px 10px", borderRadius: m.direccion === "saliente" ? "10px 10px 2px 10px" : "10px 10px 10px 2px",
                        background: m.direccion === "saliente" ? WA.bubbleOut : WA.bubbleIn,
                        fontSize: 12, lineHeight: 1.4, whiteSpace: "pre-wrap", wordBreak: "break-word",
                      }}>
                        {m.tipo === "template" && (
                          <div style={{ fontSize: 11, color: WA.teal, fontWeight: 700, marginBottom: 2 }}>
                            📋 {m.template_name}
                          </div>
                        )}
                        {m.tipo === "media" ? (
                          m.media_tipo === "image" ? (
                            <a href={m.media_url} target="_blank" rel="noreferrer">
                              <img
                                src={m.media_url}
                                alt={m.media_nombre || "imagen"}
                                style={{ maxWidth: 200, maxHeight: 200, borderRadius: 6, display: "block" }}
                              />
                            </a>
                          ) : (
                            <a href={m.media_url} target="_blank" rel="noreferrer" style={{ color: WA.teal, fontWeight: 700, textDecoration: "none" }}>
                              📎 {m.media_nombre || "archivo"}
                            </a>
                          )
                        ) : (
                          renderTextoConTelefonos(m.cuerpo, abrirNuevoChatDesdeTelefono)
                        )}
                        {/* WA-MEJ-27: check de enviado/entregado/leído, solo en
                            mensajes salientes y solo si hay un estado reconocido. */}
                        {chk && (
                          <div style={{ textAlign: "right", marginTop: 2 }}>
                            <span title={chk.title} style={{ fontSize: 11, fontWeight: 700, color: chk.color, letterSpacing: -1 }}>
                              {chk.texto}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                    );
                  })}
                  <div ref={bottomRef} />
                </div>
                {error && (
                  <div style={{ padding: "4px 12px", fontSize: 11, color: "#991b1b", flexShrink: 0 }}>{error}</div>
                )}
                {ventanaAbierta(conversacionActiva) ? (
                  <div style={{ borderTop: "1px solid #EDE4D3", flexShrink: 0, position: "relative" }}>
                    {/* WA-MEJ-21: menú de respuestas rápidas — solo tiene sentido acá
                        (ventana abierta, hay cuadro de texto libre). Elegir una la
                        carga en el textarea de abajo, nunca la manda directo, así el
                        agente siempre puede editarla antes de tocar enviar. Cumple con
                        la política de Meta sin problema: dentro de la ventana de 24hs
                        el negocio puede mandar texto libre sin restricciones — esto no
                        es más que texto libre pretipeado por comodidad, no reemplaza
                        ni necesita plantillas aprobadas. */}
                    {menuRespuestasAbierto && (
                      <div style={{
                        position: "absolute", bottom: "100%", left: 10, right: 10, marginBottom: 4,
                        background: "white", border: "1px solid #EDE4D3", borderRadius: 8,
                        boxShadow: "0 -2px 10px rgba(0,0,0,0.12)", maxHeight: 220, overflowY: "auto",
                        zIndex: 2,
                      }}>
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "6px 10px", borderBottom: "1px solid #EDE4D3", position: "sticky", top: 0, background: "white" }}>
                          <span style={{ fontSize: 11, fontWeight: 700, color: "#44403C" }}>Respuestas rápidas</span>
                          <button
                            onClick={() => setEditandoRespuestas(v => !v)}
                            title={editandoRespuestas ? "Listo" : "Editar la lista"}
                            style={{ background: "transparent", border: "none", cursor: "pointer", fontSize: 11, color: WA.teal, fontWeight: 700 }}
                          >
                            {editandoRespuestas ? "Listo" : "✎ Editar"}
                          </button>
                        </div>
                        {respuestasRapidas.length === 0 && (
                          <div style={{ padding: 10, fontSize: 11, color: "#A8A29E" }}>Todavía no agregaste ninguna.</div>
                        )}
                        {respuestasRapidas.map((r, i) => (
                          <div
                            key={i}
                            onClick={() => !editandoRespuestas && elegirRespuestaRapida(r)}
                            style={{
                              display: "flex", alignItems: "center", gap: 6,
                              padding: "7px 10px", fontSize: 12, borderBottom: "1px solid #EDE4D3",
                              cursor: editandoRespuestas ? "default" : "pointer",
                            }}
                          >
                            <span style={{ flex: 1, whiteSpace: "pre-wrap" }}>{r}</span>
                            {editandoRespuestas && (
                              <button
                                onClick={() => eliminarRespuestaRapida(i)}
                                title="Eliminar"
                                style={{ background: "transparent", border: "none", cursor: "pointer", fontSize: 12, color: "#c00", flexShrink: 0 }}
                              >
                                🗑
                              </button>
                            )}
                          </div>
                        ))}
                        {editandoRespuestas && (
                          <div style={{ display: "flex", gap: 6, padding: 8 }}>
                            <input
                              value={nuevaRespuestaTexto}
                              onChange={e => setNuevaRespuestaTexto(e.target.value)}
                              onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); agregarRespuestaRapida(); } }}
                              placeholder="Nueva respuesta rápida…"
                              style={{ flex: 1, minWidth: 0, padding: "5px 8px", fontSize: 12, borderRadius: 6, border: "1px solid #EDE4D3", boxSizing: "border-box" }}
                            />
                            <button
                              onClick={agregarRespuestaRapida}
                              disabled={!nuevaRespuestaTexto.trim()}
                              style={{ background: WA.teal, color: "white", border: "none", borderRadius: 6, padding: "0 10px", fontSize: 12, fontWeight: 700, cursor: "pointer", flexShrink: 0 }}
                            >
                              + Agregar
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                    {/* WA-MEJ-36: previsualización del archivo elegido o pegado, a la
                        espera de que el agente confirme el envío. */}
                    {archivoPendiente && (
                      <div style={{ padding: "8px 10px", borderBottom: "1px solid #EDE4D3", background: WA.panelBg, display: "flex", alignItems: "center", gap: 10 }}>
                        {archivoPendiente.previewUrl ? (
                          <img
                            src={archivoPendiente.previewUrl}
                            alt="previsualización"
                            style={{ width: 48, height: 48, borderRadius: 6, objectFit: "cover", flexShrink: 0 }}
                          />
                        ) : (
                          <div style={{ fontSize: 22, flexShrink: 0 }}>📎</div>
                        )}
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: 12, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {archivoPendiente.file.name}
                          </div>
                          <div style={{ fontSize: 11, color: "#78716C" }}>
                            {(archivoPendiente.file.size / 1024).toFixed(0)} KB
                          </div>
                        </div>
                        <button
                          onClick={cancelarArchivoPendiente}
                          disabled={subiendoArchivo}
                          title="Cancelar y elegir otro archivo"
                          style={{ background: "transparent", border: "1px solid #EDE4D3", borderRadius: 6, padding: "5px 10px", fontSize: 12, cursor: "pointer", flexShrink: 0 }}
                        >
                          Cancelar
                        </button>
                        <button
                          onClick={confirmarEnvioArchivo}
                          disabled={subiendoArchivo}
                          style={{ background: WA.accent, color: "white", border: "none", borderRadius: 6, padding: "5px 12px", fontSize: 12, fontWeight: 700, cursor: "pointer", flexShrink: 0 }}
                        >
                          {subiendoArchivo ? "Enviando…" : "Enviar"}
                        </button>
                      </div>
                    )}
                    <div style={{ padding: "8px 10px", display: "flex", gap: 6 }}>
                      <input
                        type="file"
                        ref={fileInputRef}
                        onChange={onArchivoSeleccionado}
                        accept="image/jpeg,image/png,video/mp4,audio/mpeg,audio/ogg,application/pdf,.doc,.docx,.xls,.xlsx"
                        style={{ display: "none" }}
                      />
                      <button
                        onClick={() => fileInputRef.current?.click()}
                        disabled={enviando || subiendoArchivo || !!archivoPendiente}
                        title="Adjuntar archivo (imagen, video, audio o documento)"
                        style={{ background: "transparent", border: "1px solid #EDE4D3", borderRadius: 8, padding: "0 10px", cursor: "pointer", fontSize: 14, flexShrink: 0 }}
                      >
                        {subiendoArchivo ? "…" : "📎"}
                      </button>
                      <button
                        onClick={() => setMenuRespuestasAbierto(v => !v)}
                        title="Respuestas rápidas"
                        style={{
                          background: menuRespuestasAbierto ? WA.teal : "transparent",
                          color: menuRespuestasAbierto ? "white" : "inherit",
                          border: "1px solid #EDE4D3", borderRadius: 8, padding: "0 10px", cursor: "pointer", fontSize: 14, flexShrink: 0,
                        }}
                      >
                        ⚡
                      </button>
                      <textarea
                        value={input}
                        onChange={e => setInput(e.target.value)}
                        onKeyDown={onKeyDown}
                        onPaste={onPasteTextarea}
                        placeholder="Escribí una respuesta… (podés pegar una captura con Ctrl+V)"
                        rows={1}
                        style={{ flex: 1, border: "1px solid #EDE4D3", borderRadius: 8, padding: "7px 9px", fontSize: 12, resize: "none", outline: "none", fontFamily: "inherit", maxHeight: 70, overflowY: "auto" }}
                      />
                      <button
                        onClick={responder}
                        disabled={enviando || !input.trim()}
                        style={{ background: WA.accent, color: "white", border: "none", borderRadius: 8, padding: "0 14px", cursor: "pointer", fontWeight: 700, fontSize: 12 }}
                      >
                        {enviando ? "…" : "↑"}
                      </button>
                    </div>
                  </div>
                ) : (
                  // [WA-BUG-05b] Este bloque reemplaza al input cuando la ventana de
                  // 24hs está cerrada. Antes no tenía límite de alto ni scroll propio:
                  // si la plantilla elegida tenía header con archivo + variables +
                  // preview, el contenido superaba el alto disponible y el panel
                  // padre (que tiene overflow:hidden) directamente cortaba el botón
                  // "Enviar plantilla" sin forma de llegar a él. Con maxHeight +
                  // overflowY:auto acá, el bloque scrollea internamente y el botón
                  // siempre queda alcanzable.
                  <div style={{
                    padding: "8px 10px", borderTop: "1px solid #EDE4D3", flexShrink: 1,
                    maxHeight: "min(420px, 55vh)", overflowY: "auto", boxSizing: "border-box",
                  }}>
                    {renderSelectorPlantilla("respuesta")}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
