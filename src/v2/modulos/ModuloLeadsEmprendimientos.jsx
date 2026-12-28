import { useState, useEffect, useMemo } from "react";
import { DB, DBLeads, DBUnidades } from "../shared/supabase.js";
import { C, Badge, StatusBadge, PageHeader, MetricCard, injectGlobalStyles } from "../shared/ui.jsx";
import { enviarWhatsApp, useWhatsappResumenPorLead, hacecuanto, obtenerPlantillasWhatsApp, enviarPlantillaMasivaWhatsApp } from "../shared/whatsappApi.js";

// Inyectar estilos globales (idempotente — ya trae .alq-shell, .alq-sidebar-*,
// .alq-main, .alq-topbar-mobile, .alq-modal-overlay/.alq-modal-box desde ui.jsx)
injectGlobalStyles();

const fmtFechaHora = (iso) =>
  iso ? new Date(iso).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "-";

const TIPO_EVENTO_LABEL = {
  llamada: "📞 Llamada", whatsapp: "💬 WhatsApp", mail: "✉️ Mail",
  visita: "🏠 Visita", nota: "📝 Nota", cambio_estado: "🔁 Cambio de estado",
  reasignacion: "🔀 Reasignación de agente",
};

// ─── Códigos de área de Argentina ────────────────────────────────────────────
// Tabla por largo de código (2/3/4 dígitos) según la numeración de ENACOM.
// Se usa para dos cosas: (1) saber dónde cortar un "15" viejo sin asumir que
// el código de área tiene siempre 2 dígitos, y (2) mostrarle al agente de qué
// provincia/ciudad es el lead. No es exhaustiva a nivel localidad (son miles),
// pero cubre capitales de provincia y las cabeceras de área más frecuentes.
// Si aparece un código que no está listado, no se rompe nada: simplemente no
// se muestra la ubicación (la validación del número no depende de esto).
const CODIGOS_AREA = {
  2: { "11": "CABA / GBA" },
  3: {
    "220": "Marcos Paz / Merlo, Buenos Aires", "221": "La Plata, Buenos Aires",
    "223": "Mar del Plata, Buenos Aires", "230": "Pilar, Buenos Aires",
    "236": "Junín, Buenos Aires", "237": "General Rodríguez / Moreno, Buenos Aires",
    "249": "Tandil, Buenos Aires", "260": "San Rafael, Mendoza", "261": "Mendoza",
    "263": "San Martín, Mendoza", "264": "San Juan", "266": "San Luis",
    "280": "Trelew / Puerto Madryn / Rawson, Chubut", "291": "Bahía Blanca, Buenos Aires",
    "294": "San Carlos de Bariloche, Río Negro", "297": "Comodoro Rivadavia, Chubut",
    "298": "General Roca, Río Negro", "299": "Neuquén", "336": "San Nicolás, Buenos Aires",
    "341": "Rosario, Santa Fe", "342": "Santa Fe (capital)", "343": "Paraná, Entre Ríos",
    "345": "Concordia, Entre Ríos", "348": "San Pedro, Buenos Aires",
    "351": "Córdoba (capital)", "353": "Villa María, Córdoba", "358": "Río Cuarto, Córdoba",
    "362": "Resistencia, Chaco", "364": "Presidencia Roque Sáenz Peña, Chaco",
    "370": "Formosa (capital)", "376": "Posadas, Misiones", "379": "Corrientes (capital)",
    "380": "La Rioja (capital)", "381": "San Miguel de Tucumán", "383": "Catamarca (capital)",
    "385": "Santiago del Estero (capital)", "387": "Salta (capital)", "388": "San Salvador de Jujuy",
  },
  4: {
    "2202": "González Catán, Buenos Aires", "2221": "Magdalena, Buenos Aires",
    "2223": "Coronel Brandsen, Buenos Aires", "2224": "Guernica, Buenos Aires",
    "2225": "San Vicente, Buenos Aires", "2226": "Cañuelas, Buenos Aires",
    "2227": "Lobos, Buenos Aires", "2229": "Juan María Gutiérrez, Buenos Aires",
    "2241": "Chascomús, Buenos Aires", "2242": "Lezama, Buenos Aires",
    "2243": "General Belgrano, Buenos Aires", "2244": "Las Flores, Buenos Aires",
    "2245": "Dolores, Buenos Aires", "2246": "Santa Teresita, Buenos Aires",
    "2252": "San Clemente del Tuyú, Buenos Aires", "2254": "Pinamar, Buenos Aires",
    "2255": "Villa Gesell, Buenos Aires", "2257": "San Bernardo, Buenos Aires",
    "2261": "Lobería, Buenos Aires", "2262": "Necochea, Buenos Aires",
    "2264": "Claraz, Buenos Aires", "2265": "Coronel Vidal, Buenos Aires",
    "2266": "Balcarce, Buenos Aires", "2267": "General Madariaga, Buenos Aires",
    "2268": "Maipú, Buenos Aires", "2271": "Monte, Buenos Aires",
    "2272": "Navarro, Buenos Aires", "2273": "Carmen de Areco, Buenos Aires",
    "2274": "Carlos Spegazzini, Buenos Aires", "2281": "Azul, Buenos Aires",
    "2283": "Tapalqué, Buenos Aires", "2284": "Olavarría, Buenos Aires",
    "2285": "Laprida, Buenos Aires", "2286": "General Lamadrid, Buenos Aires",
    "2291": "Miramar, Buenos Aires", "2292": "Benito Juárez, Buenos Aires",
    "2296": "Ayacucho, Buenos Aires", "2297": "Rauch, Buenos Aires",
    "2302": "General Pico, La Pampa", "2314": "Bolívar, Buenos Aires",
    "2316": "Daireaux, Buenos Aires", "2317": "9 de Julio, Buenos Aires",
    "2320": "José C. Paz, Buenos Aires", "2323": "Luján, Buenos Aires",
    "2324": "Mercedes, Buenos Aires", "2325": "San Andrés de Giles, Buenos Aires",
    "2326": "San Antonio de Areco, Buenos Aires", "2331": "Realicó, La Pampa",
    "2333": "Quemú Quemú, La Pampa", "2334": "Eduardo Castex, La Pampa",
    "2335": "Ingeniero Luiggi, La Pampa", "2336": "Huinca Renancó, Córdoba",
    "2337": "América, Buenos Aires", "2338": "Victorica, La Pampa",
    "2342": "Bragado, Buenos Aires", "2343": "Ernestina, Buenos Aires",
    "2344": "Saladillo, Buenos Aires", "2345": "25 de Mayo, Buenos Aires",
    "2346": "Chivilcoy, Buenos Aires", "2352": "Chacabuco, Buenos Aires",
    "2353": "General Arenales, Buenos Aires", "2354": "Vedia, Buenos Aires",
    "2355": "Lincoln, Buenos Aires", "2356": "General Pinto, Buenos Aires",
    "2357": "Carlos Tejedor, Buenos Aires", "2358": "Los Toldos, Buenos Aires",
    "2392": "Trenque Lauquen, Buenos Aires", "2393": "Salazar, Buenos Aires",
    "2394": "Tres Lomas, Buenos Aires", "2395": "Carlos Casares, Buenos Aires",
    "2396": "Pehuajó, Buenos Aires", "2473": "Colón, Buenos Aires",
    "2474": "Salto, Buenos Aires", "2475": "Rojas, Buenos Aires",
    "2477": "Pergamino, Buenos Aires", "2478": "Arrecifes, Buenos Aires",
    "2622": "Tunuyán, Mendoza", "2624": "Uspallata, Mendoza",
    "2625": "General Alvear, Mendoza", "2626": "La Paz, Mendoza",
    "2646": "San Agustín del Valle Fértil, San Juan", "2647": "Jáchal, San Juan",
    "2648": "Calingasta, San Juan", "2651": "San Francisco del Monte de Oro, San Luis",
    "2655": "La Toma, San Luis", "2656": "Tilisarao, San Luis",
    "2657": "Justo Daract, San Luis", "2658": "Buena Esperanza, San Luis",
    "2901": "Ushuaia, Tierra del Fuego", "2902": "El Calafate / Río Turbio, Santa Cruz",
    "2903": "Río Mayo, Chubut", "2920": "Viedma, Río Negro",
    "2921": "Monte Hermoso, Buenos Aires", "2922": "Coronel Pringles, Buenos Aires",
    "2923": "Puán, Buenos Aires", "2924": "Darregueira, Buenos Aires",
    "2925": "Guaminí, Buenos Aires", "2926": "Coronel Suárez, Buenos Aires",
    "2927": "Médanos, Buenos Aires", "2928": "Pedro Luro, Buenos Aires",
    "2929": "Guaminí, Buenos Aires", "2931": "Río Colorado, Río Negro",
    "2932": "Punta Alta, Buenos Aires", "2934": "San Antonio Oeste, Río Negro",
    "2936": "Carhué, Buenos Aires", "2940": "Ingeniero Jacobacci, Río Negro",
    "2942": "Zapala, Neuquén", "2945": "Esquel, Chubut",
    "2946": "Choele Choel, Río Negro", "2948": "Chos Malal, Neuquén",
    "2952": "General Acha, La Pampa", "2953": "Macachín, La Pampa",
    "2954": "Santa Rosa, La Pampa", "2962": "Puerto Santa Cruz, Santa Cruz",
    "2963": "Perito Moreno, Santa Cruz", "2964": "Río Grande, Tierra del Fuego",
    "2966": "Río Gallegos, Santa Cruz", "2972": "San Martín de los Andes, Neuquén",
    "2982": "Claromecó, Buenos Aires", "2983": "Tres Arroyos, Buenos Aires",
    "3327": "Benavídez, Buenos Aires", "3329": "Baradero / San Pedro, Buenos Aires",
    "3382": "Rufino, Santa Fe", "3385": "Laboulaye, Córdoba",
    "3400": "Villa Constitución, Santa Fe", "3401": "El Trébol, Santa Fe",
    "3402": "Arroyo Seco, Santa Fe", "3404": "San Carlos Centro, Santa Fe",
    "3405": "San Javier, Santa Fe", "3406": "San Jorge, Santa Fe",
    "3407": "Ramallo, Buenos Aires", "3408": "San Cristóbal, Santa Fe",
    "3409": "Moisés Ville, Santa Fe",
  },
};

// Busca el código de área más específico posible (primero 4 dígitos, después
// 3, después 2) dentro de los primeros dígitos de un número ya normalizado a
// 10 dígitos (área + abonado, sin 54/9/0/15).
function detectarAreaAR(nacional10) {
  for (const len of [4, 3, 2]) {
    const pref = nacional10.slice(0, len);
    if (CODIGOS_AREA[len][pref]) return { codigo: pref, lugar: CODIGOS_AREA[len][pref] };
  }
  return null;
}

// Normaliza un teléfono argentino a los 10 dígitos nacionales (código de área
// + abonado, sin 54/9/0/15). Contempla que el dato ya pueda venir con código
// de país (54) y/o el 9 de celular puestos, para no duplicarlos.
function normalizarTelefonoAR(raw) {
  if (!raw) return null;
  let d = raw.replace(/\D/g, "");
  if (!d) return null;
  if (d.startsWith("00")) d = d.slice(2);          // discado internacional
  if (d.startsWith("54")) {                         // ya tiene código de país
    d = d.slice(2);
    if (d.startsWith("9")) d = d.slice(1);          // y ya tiene el 9 de celular
  }
  if (d.startsWith("0")) d = d.slice(1);            // 0 de discado nacional
  // "15" viejo de celular: área + 15 + abonado. El área puede tener 2, 3 o 4
  // dígitos — en vez de asumir un largo fijo, probamos contra la tabla real
  // de códigos (de más específico a menos) y cortamos donde matchea.
  if (d.length === 12) {
    let cortado = false;
    for (const len of [4, 3, 2]) {
      if (d.slice(len, len + 2) === "15" && CODIGOS_AREA[len][d.slice(0, len)]) {
        d = d.slice(0, len) + d.slice(len + 2);
        cortado = true;
        break;
      }
    }
    // Si no matcheó contra ningún código conocido, default histórico: área
    // de 2 dígitos (CABA/GBA), el caso más frecuente en esta cartera.
    if (!cortado && d.slice(2, 4) === "15") d = d.slice(0, 2) + d.slice(4);
  }
  return d;
}

// Valida que el número tenga exactamente 10 dígitos nacionales (código de
// área + abonado — así están numerados todos los teléfonos argentinos, sean
// fijos o celulares, sin importar cuántos dígitos tenga el código de área) y
// devuelve el link de wa.me junto con la ubicación detectada, si la hay.
function validarTelefonoAR(raw) {
  if (!raw || raw === "{{phone}}") return { ok: false, motivo: "sin_numero" };
  const d = normalizarTelefonoAR(raw);
  if (!d) return { ok: false, motivo: "sin_numero" };
  if (d.length !== 10) return { ok: false, motivo: "largo_invalido", digitos: d.length };
  return { ok: true, nacional: d, wa: "549" + d, area: detectarAreaAR(d) };
}

// Links de contacto directo. Si se pasa texto, viene pre-cargado en wa.me /
// mailto (lo usa el popup de contacto para mandar la respuesta elegida).
const waLink = (tel, texto = "") => {
  const v = validarTelefonoAR(tel);
  if (!v.ok) return null;
  const base = `https://wa.me/${v.wa}`;
  return texto ? `${base}?text=${encodeURIComponent(texto)}` : base;
};
const mailLink = (email, asunto = "", texto = "") => {
  if (!email) return null;
  const params = [];
  if (asunto) params.push(`subject=${encodeURIComponent(asunto)}`);
  if (texto) params.push(`body=${encodeURIComponent(texto)}`);
  return `mailto:${email}${params.length ? "?" + params.join("&") : ""}`;
};

// ─── Export de fichas de contacto en texto plano (Fase 9.9) ──────────────────
// Para cuando no se puede mandar WhatsApp automatizado y hay que contactar a
// mano. El usuario elige en el momento qué campos exportar: teléfono,
// email, o ambos. Según la combinación cambia el formato de salida:
//   - Solo teléfono: una línea por lead con "Nombre - +54911...", lista
//     para pegar como agenda de contactos.
//   - Solo email: direcciones separadas por coma, sin nombres, listas para
//     pegar directo en el campo "Para" de un mail.
//   - Ambos: ficha completa por lead (nombre + teléfono + email + nota),
//     igual que el formato original de esta pantalla.
function fichaDeContacto(lead, i) {
  const lineas = [`${i + 1}. ${lead.nombre || "(sin nombre)"}`];
  const tel = validarTelefonoAR(lead.telefono);
  if (tel.ok) {
    lineas.push(`   Tel: ${lead.telefono} -> https://wa.me/${tel.wa}`);
  } else if (lead.telefono && lead.telefono !== "{{phone}}") {
    lineas.push(`   Tel: ${lead.telefono} (formato no reconocido, revisar antes de mandar)`);
  }
  if (lead.email) lineas.push(`   Email: ${lead.email}`);
  if (!tel.ok && (!lead.telefono || lead.telefono === "{{phone}}") && !lead.email) {
    lineas.push(`   Sin teléfono ni email cargado`);
  }
  if (lead.ultima_nota) lineas.push(`   Nota: ${lead.ultima_nota}`);
  return lineas.join("\n");
}
function textoExportContactos(leadsSeleccionados) {
  const ordenados = [...leadsSeleccionados].sort((a, b) => (a.nombre || "").localeCompare(b.nombre || "", "es"));
  const encabezado = `Contactos Tortugas Woods — ${ordenados.length} lead${ordenados.length === 1 ? "" : "s"} (${new Date().toLocaleDateString("es-AR")})`;
  return [encabezado, "", ...ordenados.map((l, i) => fichaDeContacto(l, i))].join("\n\n");
}
// Solo teléfonos: "Nombre - +54911XXXXXXXX", uno por línea, ordenado por
// nombre. Se omiten los leads sin teléfono válido (no se listan como error
// acá porque el modal ya muestra el conteo de omitidos aparte).
function textoExportTelefonos(leadsSeleccionados) {
  const ordenados = [...leadsSeleccionados].sort((a, b) => (a.nombre || "").localeCompare(b.nombre || "", "es"));
  return ordenados
    .map(l => ({ l, tel: validarTelefonoAR(l.telefono) }))
    .filter(({ tel }) => tel.ok)
    .map(({ l, tel }) => `${l.nombre || "(sin nombre)"} - +${tel.wa}`)
    .join("\n");
}
// Solo emails: direcciones separadas por coma y espacio, sin nombres ni
// numeración, para copiar y pegar directo en la barra de destinatarios.
function textoExportEmails(leadsSeleccionados) {
  const ordenados = [...leadsSeleccionados].sort((a, b) => (a.nombre || "").localeCompare(b.nombre || "", "es"));
  return ordenados
    .map(l => l.email)
    .filter(Boolean)
    .join(", ");
}

// Modal de exportación: el usuario tilda qué campos quiere (teléfono y/o
// email) y el texto se recalcula al toque. Se muestra en un textarea de
// solo lectura (para poder seleccionar/copiar a mano en cualquier
// navegador, aunque falle el clipboard API) con botones de copiar y
// descargar .txt.
function ExportarContactosModal({ leads, onClose, notify }) {
  const [incluirTelefono, setIncluirTelefono] = useState(true);
  const [incluirEmail, setIncluirEmail] = useState(true);

  const modo = incluirTelefono && incluirEmail ? "ambos" : incluirTelefono ? "telefono" : incluirEmail ? "email" : "ninguno";

  const texto = useMemo(() => {
    if (modo === "telefono") return textoExportTelefonos(leads);
    if (modo === "email") return textoExportEmails(leads);
    if (modo === "ambos") return textoExportContactos(leads);
    return "";
  }, [leads, modo]);

  const omitidos = useMemo(() => {
    if (modo === "telefono") return leads.filter(l => !validarTelefonoAR(l.telefono).ok).length;
    if (modo === "email") return leads.filter(l => !l.email).length;
    return 0;
  }, [leads, modo]);

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(texto);
      notify("Copiado al portapapeles");
    } catch {
      notify("No se pudo copiar automáticamente — seleccioná el texto a mano", "error");
    }
  };
  const descargar = () => {
    const blob = new Blob([texto], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const sufijo = modo === "telefono" ? "telefonos" : modo === "email" ? "emails" : "contactos";
    a.download = `${sufijo}_tortugas_woods_${new Date().toISOString().slice(0, 10)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <LeadsModal title={`Exportar ${leads.length} contacto${leads.length === 1 ? "" : "s"}`} onClose={onClose} wide>
      <div style={{ display: "flex", gap: 16, marginBottom: 10, fontSize: 13 }}>
        <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
          <input type="checkbox" checked={incluirTelefono} onChange={e => setIncluirTelefono(e.target.checked)} />
          Teléfono
        </label>
        <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
          <input type="checkbox" checked={incluirEmail} onChange={e => setIncluirEmail(e.target.checked)} />
          Email
        </label>
      </div>
      {modo === "ninguno" ? (
        <div style={{ fontSize: 12, color: "var(--color-text-secondary)", padding: "20px 0", textAlign: "center" }}>
          Tildá al menos una opción (teléfono o email) para generar el texto.
        </div>
      ) : (
        <>
          {omitidos > 0 && (
            <div style={{ fontSize: 11, color: "#d97706", marginBottom: 6 }}>
              {omitidos} contacto{omitidos === 1 ? "" : "s"} omitido{omitidos === 1 ? "" : "s"} por no tener {modo === "telefono" ? "teléfono válido" : "email cargado"}.
            </div>
          )}
          <textarea
            readOnly
            value={texto}
            onClick={e => e.target.select()}
            style={{
              width: "100%", boxSizing: "border-box", minHeight: 320, fontSize: 12, fontFamily: "monospace",
              padding: 10, border: "0.5px solid var(--color-border-secondary)", borderRadius: 7,
              background: "var(--color-background-secondary)", color: "var(--color-text-primary)", resize: "vertical",
            }}
          />
          <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
            <button
              onClick={copiar}
              style={{ flex: 1, fontSize: 12, padding: "9px 14px", borderRadius: 7, border: "none", background: C.primary, color: "white", cursor: "pointer", fontWeight: 600 }}
            >
              Copiar todo
            </button>
            <button
              onClick={descargar}
              style={{ flex: 1, fontSize: 12, padding: "9px 14px", borderRadius: 7, border: `1.5px solid ${C.primary}`, background: "transparent", color: C.primary, cursor: "pointer", fontWeight: 600 }}
            >
              Descargar .txt
            </button>
          </div>
        </>
      )}
    </LeadsModal>
  );
}

// Convierte un link "de compartir" de Google Drive (.../file/d/ID/view?...
// o .../open?id=ID) en un link de descarga directa (uc?export=download&id=ID).
// Así, al tocarlo desde el celu o la PC, el archivo se descarga directo en
// vez de abrir la vista previa de Drive. Si no reconoce el formato (ej. ya
// es un link de descarga directa, o es de otro servicio), devuelve la URL
// tal cual vino.
function driveDownloadLink(url) {
  if (!url) return url;
  const m = url.match(/\/file\/d\/([^/]+)/) || url.match(/[?&]id=([^&]+)/);
  if (!m) return url;
  return `https://drive.google.com/uc?export=download&id=${m[1]}`;
}

// ─── Despertar el backend (Render) al entrar al módulo ──────────────────────
// El backend que lee la casilla de Gmail y trae leads nuevos corre en el plan
// gratuito de Render, que "duerme" el servicio tras un rato sin tráfico —
// mientras está dormido, el polling de mails está cortado y no llegan leads
// nuevos hasta que algo lo despierta (tarda ~30-50s, a veces más, en volver
// a levantar). El reintento con backoff vive en `LeadsApp` (necesita estado
// de React para mostrar el indicador); acá solo el ping de un intento.
//
// `mode: "no-cors"` porque el backend no tiene por qué tener CORS habilitado
// para esto — no nos interesa leer la respuesta, solo generar el hit y saber
// si el fetch resolvió sin error de red (con no-cors, eso pasa en cuanto el
// server contesta algo, esté dormido o no — por eso igual conviene el
// timeout: si Render está arrancando, mantiene la conexión abierta hasta que
// el proceso levanta, y ahí recién resuelve).
async function pingBackend(url, timeoutMs = 20000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    await fetch(url, { mode: "no-cors", cache: "no-store", signal: ctrl.signal });
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(t);
  }
}

// Indicador visual de estado del backend — chip chico con puntito de color,
// pensado para vivir en el pie del sidebar (desktop y mobile comparten el
// mismo bloque `content`, así que aparece en los dos).
function BackendStatusBadge({ estado, intentos, onReintentar }) {
  const CFG = {
    despertando: { dot: "#f59e0b", text: "rgba(245,158,11,0.9)", label: intentos > 1 ? `Despertando backend… (intento ${intentos})` : "Despertando backend…" },
    activo:      { dot: "#22c55e", text: "rgba(34,197,94,0.9)",  label: "Backend activo" },
    error:       { dot: "#ef4444", text: "rgba(239,68,68,0.9)",  label: "Backend no responde" },
    sin_config:  { dot: "rgba(255,255,255,0.35)", text: "rgba(255,255,255,0.4)", label: "Backend sin configurar" },
  };
  const cfg = CFG[estado] || CFG.despertando;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 7, padding: "6px 10px", fontSize: 11 }}>
      <style>{`@keyframes leadsPulseDot { 0%, 100% { opacity: 1; } 50% { opacity: 0.3; } }`}</style>
      <span style={{
        width: 6, height: 6, borderRadius: "50%", background: cfg.dot, flexShrink: 0,
        animation: estado === "despertando" ? "leadsPulseDot 1.1s ease-in-out infinite" : "none",
      }} />
      <span style={{ color: cfg.text, flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={cfg.label}>
        {cfg.label}
      </span>
      {estado === "error" && (
        <button
          onClick={onReintentar}
          style={{ fontSize: 11, padding: "2px 6px", borderRadius: 4, border: "0.5px solid rgba(239,68,68,0.5)", background: "transparent", color: "rgba(239,68,68,0.9)", cursor: "pointer", flexShrink: 0 }}
        >
          Reintentar
        </button>
      )}
    </div>
  );
}

// Ícono de WhatsApp (SVG inline) — reemplaza el emoji 💬 genérico en los
// botones de contacto para que se identifique de un vistazo que llevan a
// WhatsApp específicamente, sin depender de cargar una imagen externa.
function WhatsAppIcon({ size = 15, style }) {
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} style={{ display: "block", flexShrink: 0, ...style }} aria-label="WhatsApp">
      <path fill="#25D366" d="M16 0C7.163 0 0 7.163 0 16c0 2.82.737 5.468 2.026 7.762L0 32l8.44-2.213A15.93 15.93 0 0 0 16 32c8.837 0 16-7.163 16-16S24.837 0 16 0Z" />
      <path fill="#fff" d="M23.3 19.13c-.39-.196-2.28-1.126-2.634-1.254-.353-.128-.61-.196-.867.196-.256.392-.995 1.254-1.22 1.51-.225.257-.45.29-.84.098-.39-.196-1.645-.606-3.134-1.934-1.159-1.034-1.942-2.31-2.168-2.702-.226-.392-.024-.604.17-.798.174-.174.39-.45.585-.676.194-.225.259-.386.389-.643.13-.257.065-.482-.032-.677-.098-.196-.868-2.093-1.19-2.867-.313-.755-.632-.653-.868-.665l-.74-.013c-.257 0-.673.098-1.025.482-.353.385-1.347 1.317-1.347 3.212 0 1.896 1.379 3.728 1.572 3.985.193.257 2.716 4.15 6.582 5.82.92.398 1.638.635 2.198.812.923.294 1.763.252 2.428.153.74-.111 2.28-.933 2.6-1.834.322-.9.322-1.671.226-1.834-.097-.163-.353-.257-.74-.451Z" />
    </svg>
  );
}

// ─── Unidades / Lista de precios ─────────────────────────────────────────────
// Por ahora un solo emprendimiento cargado. El día que haya más de uno,
// esto pasa a ser un selector (la tabla y DBUnidades ya están preparadas
// para filtrar por `emprendimiento`, ver supabase.js).
const EMPRENDIMIENTO_UNIDADES = "Tortugas Woods";

const ESTADO_UNIDAD_LABEL = { disponible: "Disponible", reservado: "Reservado", vendido: "Vendido" };
// Colores propios (no via Badge) para no depender del set de colores interno
// de ese componente compartido, que no vimos documentado en ningún lado.
const ESTADO_UNIDAD_STYLE = {
  disponible: { bg: "rgba(22,163,74,0.12)", fg: "#15803d" },
  reservado: { bg: "rgba(202,138,4,0.14)", fg: "#a16207" },
  vendido: { bg: "rgba(107,114,128,0.16)", fg: "#4b5563" },
};

// Tramos de precio disponibles para filtrar/exportar unidades — misma clave
// que las columnas de `emp_unidades` (Fase 8) y `emp_extras_precio`.
// FUENTE ÚNICA DE PRECIOS: `precio_lista` es el único dato base (fijo y cierto).
// Todo precio de lanzamiento se CALCULA acá a partir de él — nunca se leen las
// columnas guardadas lanz10/lanz15/lanz20 (ni sus _m2) de `emp_unidades` ni de
// `emp_extras_precio`, porque son valores precalculados que pueden quedar mal
// cargados (ya pasó: estaban desfasados una columna y los exports salían con
// 25% de descuento en lugar de 20%). El label sale del mismo `descuento` que se
// usa para calcular, así etiqueta y cuenta no pueden diferir.
// OJO: la lista de precios 25/2/26 rotula las columnas de departamentos como
// -10% / -15% / -20%, pero los números reales son lista × 0,90 / 0,80 / 0,75
// (descuentos efectivos 10% / 20% / 25%). Cocheras y bauleras sí son 10/15/20.
// `descuento` = departamentos, `descuentoExtra` = cocheras/baulera. El label es
// el del PDF (lo que se promociona).
const TRAMOS_PRECIO = [
  { key: "precio_lista", descuento: 0, descuentoExtra: 0, label: "Precio lista" },
  { key: "lanz10", descuento: 10, descuentoExtra: 10, label: "Lanzamiento -10%" },
  { key: "lanz15", descuento: 20, descuentoExtra: 15, label: "Lanzamiento -15%" },
  { key: "lanz20", descuento: 25, descuentoExtra: 20, label: "Lanzamiento -20%" },
];
const descuentoDeTramo = (tramoKey, esExtra = false) => { const t = TRAMOS_PRECIO.find(x => x.key === tramoKey); return t ? (esExtra ? t.descuentoExtra : t.descuento) : null; };

// Precio de un tramo a partir del precio de lista. Aritmética entera
// (base × (100 − desc) / 100) para evitar errores de coma flotante en los
// medios (ej. 4950 × 85% = 4207,5 → 4208). Devuelve null si falta la base o es
// inválida — nunca un número inventado.
function precioConTramo(precioLista, tramoKey, esExtra = false) {
  const d = descuentoDeTramo(tramoKey, esExtra);
  const base = Number(precioLista);
  if (d == null || !Number.isFinite(base) || base <= 0) return null;
  return Math.round(base * (100 - d) / 100);
}
const precioUnidad = (u, tramoKey) => precioConTramo(u?.precio_lista, tramoKey);
function precioM2Unidad(u, tramoKey) {
  const p = precioUnidad(u, tramoKey);
  const m2 = Number(u?.m2_totales);
  return p != null && Number.isFinite(m2) && m2 > 0 ? Math.round(p / m2) : null;
}
// Cochera/baulera: mismo cálculo desde su propio precio de lista (sin anticipo,
// saldo ni cuota — eso aplica solo a los departamentos).
const precioExtraTramo = (extra, tramoKey) => precioConTramo(extra?.precio_lista, tramoKey, true);

// Base inválida = no se puede calcular ningún precio de esta unidad.
const unidadSinBaseValida = (u) => !(Number(u?.precio_lista) > 0) || !(Number(u?.m2_totales) > 0);

// ─── Cuota (Fase 9.7) ────────────────────────────────────────────────────────
// El anticipo es un paso necesario para iniciar la operación y se aplica
// siempre, sin importar qué tramo de precio se haya elegido (incluso
// "Precio lista") — por eso `calcularCuota` no depende del tramo, solo del
// precio total y del % de anticipo. El % default es 35 pero puede variar por
// operación (se aclara y se guarda al vincular un lead a la unidad).
const CUOTAS_FIJAS = 84;
const ANTICIPO_DEFAULT = 35;

// ─── Porcentajes de anticipo seleccionables en el export (Fase 9.9) ─────────
// El export ya no calcula la cuota a un único % fijo: se puede elegir uno o
// varios de estos porcentajes por defecto y el export arma un grupo de
// columnas (Anticipo, Saldo restante, Cuota) por cada uno elegido. Se aplica
// igual a todas las unidades sin importar su condición (disponible,
// reservada o vendida) — no se usa el % real guardado de la operación
// (`anticipo_pct`) para este cálculo, que sigue existiendo aparte para la
// ficha de la unidad y el vínculo con el lead.
const ANTICIPOS_PCT_OPCIONES = [10, 20, 35];
// Color por % de anticipo, para diferenciar cada grupo de columnas cuando se
// eligen 2 o más — mismo criterio de paleta clara/oscura que TW_COLOR más
// abajo (fondo claro + texto oscuro del mismo tono, para que se lea bien).
const ANTICIPO_GRUPO_COLOR = {
  10: { bg: [225, 245, 238], fg: [4, 52, 44] },   // verde azulado (teal)
  20: { bg: [230, 241, 251], fg: [4, 44, 83] },   // azul
  35: { bg: [234, 243, 222], fg: [23, 52, 4] },   // verde
};
function calcularCuota(precioTotal, anticipoPct = ANTICIPO_DEFAULT) {
  if (precioTotal == null || precioTotal === "") return null;
  const pct = Number(anticipoPct);
  if (Number.isNaN(pct)) return null;
  return (precioTotal * (1 - pct / 100)) / CUOTAS_FIJAS;
}

// Cantidad de ambientes de una unidad, parseada del campo `tipo` ("2 Amb.",
// "3 Amb. Plus", etc.) — no es una columna propia, se deriva en el front.
function ambientesDe(tipo) {
  const m = /^(\d+)\s*Amb/i.exec(tipo || "");
  return m ? Number(m[1]) : null;
}

// ─── Info de edificios para el export (Fase 9.5) ─────────────────────────────
// Mismo criterio que el brochure comercial: Edificio AB tiene las tipologías
// más chicas (hasta 67 m² cub. en 3 amb.), Edificio CD tiene las versiones
// "Plus" de mayor superficie (hasta 87,7 m² cub. en 3 amb. Plus). Se usa solo
// para el separador visual del export, no cambia nada del modelo de datos.
const EDIFICIOS_INFO = {
  AB: { orden: 0, tamano: "Chico" },
  CD: { orden: 1, tamano: "Grande" },
};

// PB ordena antes que Piso 1 aunque el valor numérico de piso sea 0.
const ordenPiso = (piso) => (piso === 0 ? -1 : piso);
const fmtPiso = (piso) => (piso === 0 ? "Planta Baja" : `Piso ${piso}`);

// Formato de precio pedido: "USD 100.000" (punto como separador de miles,
// prefijo USD explícito para que no quede ambigüedad de moneda en el export).
const fmtUSDExport = (n) =>
  n == null || n === "" ? "" : `USD ${Math.round(n).toLocaleString("es-AR")}`;

// Ordena por edificio (chico → grande), después piso (PB primero), después UF
// — así el export queda una unidad por fila, agrupada de forma prolija en
// vez de aparecer en el orden crudo en que vino de la consulta/selección.
function ordenarUnidadesParaExport(unidades) {
  return [...unidades].sort((a, b) => {
    const oa = EDIFICIOS_INFO[a.edificio]?.orden ?? 99;
    const ob = EDIFICIOS_INFO[b.edificio]?.orden ?? 99;
    if (oa !== ob) return oa - ob;
    if (a.edificio !== b.edificio) return String(a.edificio).localeCompare(String(b.edificio));
    const pa = ordenPiso(a.piso), pb = ordenPiso(b.piso);
    if (pa !== pb) return pa - pb;
    return String(a.uf).localeCompare(String(b.uf), "es", { numeric: true });
  });
}

// ─── Carga perezosa de librerías externas (solo para exportar Excel/PDF) ────
// No se agregan como dependencia npm — se cargan desde CDN la primera vez que
// hace falta exportar, y quedan cacheadas en window para el resto de la
// sesión. Mismo criterio "sin tocar el build" que el resto del módulo.
const _scriptsCargados = {};
function cargarScript(url, globalCheck) {
  if (globalCheck()) return Promise.resolve();
  if (_scriptsCargados[url]) return _scriptsCargados[url];
  _scriptsCargados[url] = new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = url;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error(`No se pudo cargar ${url}`));
    document.head.appendChild(s);
  });
  return _scriptsCargados[url];
}
const cargarXLSX = () => cargarScript(
  "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js",
  () => !!window.XLSX
);
const cargarJsPDF = () => cargarScript(
  "https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js",
  () => !!window.jspdf
).then(() => cargarScript(
  "https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js",
  () => !!(window.jspdf && window.jspdf.jsPDF && window.jspdf.jsPDF.API && window.jspdf.jsPDF.API.autoTable)
));

// Columnas del export — mismo orden en Excel y PDF. Se ve siempre el precio
// de lista junto al de lanzamiento elegido (con su U$/m² cada uno) y, por
// cada % de anticipo elegido, un grupo de 3 columnas (Anticipo, Saldo
// restante, Cuota) con esa info completa de la operación. Si se eligió más
// de un %, el nombre de cada columna lo incluye para no confundirlas
// (además del color de grupo que se aplica en Excel/PDF). Cochera y Baulera
// no van por unidad — esos valores ya están siempre al final del listado.
function nombreColGrupo(base, pct, multiple) {
  const suf = multiple ? ` ${pct}%` : "";
  return base === "cuota" ? `Cuota${suf} (${CUOTAS_FIJAS} c.)` : base === "anticipo" ? `Anticipo${suf} (USD)` : `Saldo restante${suf}`;
}
const COLUMNAS_EXPORT_UNIDADES = (labelTramo, anticipoPcts = [ANTICIPO_DEFAULT]) => {
  const multiple = anticipoPcts.length > 1;
  const base = ["UF", "Edificio", "Piso", "Tipo", "Vista", "M² propios", "Precio lista", "U$/m² lista", labelTramo, "U$/m²"];
  anticipoPcts.forEach(pct => {
    base.push(nombreColGrupo("anticipo", pct, multiple), nombreColGrupo("saldo", pct, multiple), nombreColGrupo("cuota", pct, multiple));
  });
  base.push("Estado");
  return base;
};

// Monto de anticipo en USD y saldo restante a financiar en las 84 cuotas
// fijas, a partir del precio total y el % de anticipo (35% por defecto,
// mismo criterio que `calcularCuota`: el anticipo se aplica siempre, sin
// importar el tramo elegido).
function calcularAnticipoYSaldo(precioTotal, anticipoPct = ANTICIPO_DEFAULT) {
  if (precioTotal == null || precioTotal === "") return { anticipo: null, saldo: null };
  const pct = Number(anticipoPct);
  if (Number.isNaN(pct)) return { anticipo: null, saldo: null };
  return { anticipo: precioTotal * (pct / 100), saldo: precioTotal * (1 - pct / 100) };
}

// Ítems de cochera/baulera que van, uno por fila, al final del listado
// exportado (Fase 9.8) — mismo orden que el checklist de UnidadDetailModal.
const ITEMS_EXTRAS_EXPORT = [
  { item: "cochera_cubierta", label: "Cochera cubierta" },
  { item: "cochera_semicubierta", label: "Cochera semicubierta" },
  { item: "baulera", label: "Baulera" },
];

// Arma las filas para exportar (Excel/PDF): una unidad por fila (nunca
// agrupadas en bloques de varias columnas por unidad — mismo criterio que la
// tabla "Cochera y baulera — precios de referencia" de PanelExtras), con
// separadores de EDIFICIO (chico/grande) y de PISO intercalados como filas
// propias, y el precio ya formateado "USD 100.000" (punto de miles). Al
// final del listado se agregan los precios de referencia de cochera y
// baulera (Fase 9.8), cotizados al mismo tramo de precio elegido para el
// export — así queda toda la info de la operación en un solo documento.
function filasExportUnidades(unidades, tramoKey, extras = [], anticipoPcts = [ANTICIPO_DEFAULT]) {
  const tramo = TRAMOS_PRECIO.find(t => t.key === tramoKey) || TRAMOS_PRECIO[TRAMOS_PRECIO.length - 1];
  const multiple = anticipoPcts.length > 1;
  const ordenadas = ordenarUnidadesParaExport(unidades);
  const filas = [];
  let edificioActual = null;
  let pisoActual = null;
  for (const u of ordenadas) {
    if (u.edificio !== edificioActual) {
      edificioActual = u.edificio;
      pisoActual = null;
      const info = EDIFICIOS_INFO[u.edificio];
      filas.push({ _tipo: "edificio", _texto: `EDIFICIO ${u.edificio}${info ? ` — ${info.tamano.toUpperCase()}` : ""}` });
    }
    if (u.piso !== pisoActual) {
      pisoActual = u.piso;
      filas.push({ _tipo: "piso", _texto: fmtPiso(u.piso) });
    }
    const fila = {
      _tipo: "unidad",
      _estadoRaw: u.estado,
      UF: u.uf,
      Edificio: u.edificio,
      Piso: u.piso === 0 ? "PB" : u.piso,
      Tipo: u.tipo,
      Vista: u.vista || "",
      "M² propios": u.m2_totales,
      "Precio lista": u.estado === "vendido" ? "" : fmtUSDExport(u.precio_lista),
      "U$/m² lista": u.estado === "vendido" ? "" : fmtUSDExport(precioM2Unidad(u, "precio_lista")),
      [tramo.label]: u.estado === "vendido" ? "" : fmtUSDExport(precioUnidad(u, tramoKey)),
      "U$/m²": u.estado === "vendido" ? "" : fmtUSDExport(precioM2Unidad(u, tramoKey)),
      Estado: ESTADO_UNIDAD_LABEL[u.estado],
    };
    // Un grupo de 3 columnas (Anticipo, Saldo restante, Cuota) por cada % de
    // anticipo elegido para el export — se calcula igual para todas las
    // unidades sin importar su condición (disponible, reservada o vendida),
    // no se usa el % real guardado de la operación.
    anticipoPcts.forEach(pct => {
      const precioT = precioUnidad(u, tramoKey);
      const { anticipo, saldo } = calcularAnticipoYSaldo(precioT, pct);
      const cuota = calcularCuota(precioT, pct);
      fila[nombreColGrupo("anticipo", pct, multiple)] = u.estado === "vendido" ? "" : fmtUSDExport(anticipo);
      fila[nombreColGrupo("saldo", pct, multiple)] = u.estado === "vendido" ? "" : fmtUSDExport(saldo);
      fila[nombreColGrupo("cuota", pct, multiple)] = u.estado === "vendido" ? "" : `${fmtUSDExport(cuota)}${multiple ? "" : ` (${pct}% antic.)`}`;
    });
    filas.push(fila);
  }

  // Precios de referencia de cochera/baulera al final del listado, cotizados
  // al mismo tramo elegido para el export (no dependen de una UF puntual).
  const extrasDisponibles = ITEMS_EXTRAS_EXPORT
    .map(({ item, label }) => ({ label, precio: extras.find(x => x.item === item) }))
    .filter(x => x.precio);
  if (extrasDisponibles.length) {
    filas.push({ _tipo: "extras_header", _texto: "COCHERA Y BAULERA — PRECIOS DE REFERENCIA" });
    extrasDisponibles.forEach(({ label, precio }) => {
      filas.push({
        _tipo: "extra",
        Tipo: label,
        "Precio lista": fmtUSDExport(precio.precio_lista),
        [tramo.label]: fmtUSDExport(precioExtraTramo(precio, tramoKey)),
      });
    });
  }
  return filas;
}

// ─── Paleta Tortugas Woods ────────────────────────────────────────────────
// Tomada del brochure comercial (Woods_Tortugas_-_Completo.pdf): verde
// salvia de portada/encabezados, banda oscura de los títulos de sección,
// beige cálido de fondo de las páginas de tipologías, texto marrón oscuro.
const TW_COLOR = {
  salvia: [111, 138, 130],   // #6F8A82 — verde salvia (portada, header PDF)
  banda: [42, 38, 32],       // #2A2620 — banda oscura ("QUIENES SOMOS?", etc.)
  beige: [237, 224, 200],    // #EDE0C8 — fondo cálido de tipologías
  beigeClaro: [247, 241, 229], // #F7F1E5 — filas alternadas
  texto: [59, 51, 43],       // #3B332B — texto principal marrón oscuro
  textoClaro: [255, 255, 255],
  // Resaltado por estado (mismo criterio de color que ya usa la pantalla:
  // ámbar para reservado, gris/taupe para vendido) — fondo claro para que el
  // texto se siga leyendo, coherente con la paleta cálida del brochure.
  reservadoBg: [252, 231, 176],   // #FCE7B0
  reservadoTexto: [133, 87, 13],  // #85570D
  vendidoBg: [222, 217, 208],     // #DED9D0
  vendidoTexto: [86, 78, 68],     // #564E44
};

// rgb [r,g,b] → "RRGGBB" (para estilos de SheetJS) / número de columna → letra
// de columna de Excel ("A", "B", ..., "K", "AA"...) — helpers chicos que
// comparten Excel y, si hiciera falta más adelante, cualquier otro export.
const rgbHex = (rgb) => rgb.map(n => n.toString(16).padStart(2, "0")).join("");
const colLetter = (i) => {
  let s = "", n = i + 1;
  while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); }
  return s;
};

// Calcula en qué columnas (índice base 0) cae cada grupo de anticipo — 3
// columnas seguidas (Anticipo, Saldo restante, Cuota) por cada % elegido,
// después de las columnas fijas y antes de "Estado". Se usa para poder
// pintar cada grupo de un color distinto cuando se eligió más de un %.
function gruposColumnasAnticipo(columnas, anticipoPcts) {
  const numFijas = columnas.length - anticipoPcts.length * 3 - 1; // -1 = "Estado"
  return anticipoPcts.map((pct, i) => ({ pct, start: numFijas + i * 3, end: numFijas + i * 3 + 2 }));
}

async function exportarUnidadesExcel(unidades, tramoKey, extras = [], anticipoPcts = [ANTICIPO_DEFAULT]) {
  await cargarXLSX();
  const tramo = TRAMOS_PRECIO.find(t => t.key === tramoKey) || TRAMOS_PRECIO[TRAMOS_PRECIO.length - 1];
  const columnas = COLUMNAS_EXPORT_UNIDADES(tramo.label, anticipoPcts);
  const filas = filasExportUnidades(unidades, tramoKey, extras, anticipoPcts);
  const multiple = anticipoPcts.length > 1;
  const grupos = gruposColumnasAnticipo(columnas, anticipoPcts);

  // Se arma como matriz (aoa) en vez de json_to_sheet para poder intercalar
  // las filas separadoras de edificio/piso (una unidad por fila, nunca
  // agrupadas en bloques) y fusionarlas en una sola celda ancha.
  const aoa = [];
  const merges = [];
  const estilos = {}; // { "A3": {...} } — best-effort, no todos los lectores de xlsx lo respetan

  // Si se eligió más de un % de anticipo, se agrega una fila de encabezado
  // extra arriba, con el % fusionado sobre sus 3 columnas y pintado de un
  // color distinto por grupo — así no hay ambigüedad de a qué % corresponde
  // cada columna al leer el archivo.
  if (multiple) {
    const filaGrupos = Array(columnas.length).fill("");
    grupos.forEach(g => {
      filaGrupos[g.start] = `Anticipo ${g.pct}%`;
      merges.push({ s: { r: 0, c: g.start }, e: { r: 0, c: g.end } });
      const color = ANTICIPO_GRUPO_COLOR[g.pct] || ANTICIPO_GRUPO_COLOR[ANTICIPO_DEFAULT];
      for (let c = g.start; c <= g.end; c++) {
        estilos[`${colLetter(c)}1`] = { font: { bold: true, color: { rgb: rgbHex(color.fg) } }, fill: { fgColor: { rgb: rgbHex(color.bg) } } };
      }
    });
    aoa.push(filaGrupos);
  }
  aoa.push(columnas);

  filas.forEach(f => {
    const filaIdx = aoa.length;
    if (f._tipo === "unidad" || f._tipo === "extra") {
      aoa.push(columnas.map(c => f[c] ?? ""));
      // Resaltado por estado: reservado en ámbar, vendido en gris/taupe —
      // mismos colores que ya usa la pantalla para identificarlos de un
      // vistazo (Fase 9.6). Disponible no se resalta (fondo normal, salvo el
      // tinte suave por grupo de anticipo si hay más de uno elegido). Las
      // filas de "extra" (cochera/baulera) no tienen estado, van sin resaltar.
      if (f._estadoRaw === "reservado" || f._estadoRaw === "vendido") {
        const fill = f._estadoRaw === "reservado" ? TW_COLOR.reservadoBg : TW_COLOR.vendidoBg;
        const fg = f._estadoRaw === "reservado" ? TW_COLOR.reservadoTexto : TW_COLOR.vendidoTexto;
        columnas.forEach((_, c) => {
          estilos[`${colLetter(c)}${filaIdx + 1}`] = {
            fill: { fgColor: { rgb: rgbHex(fill) } },
            font: { color: { rgb: rgbHex(fg) } },
          };
        });
      } else if (multiple && f._tipo === "unidad") {
        grupos.forEach(g => {
          const color = ANTICIPO_GRUPO_COLOR[g.pct] || ANTICIPO_GRUPO_COLOR[ANTICIPO_DEFAULT];
          for (let c = g.start; c <= g.end; c++) {
            estilos[`${colLetter(c)}${filaIdx + 1}`] = { fill: { fgColor: { rgb: rgbHex(color.bg) } } };
          }
        });
      }
    } else {
      // Separador de texto completo: EDIFICIO, PISO o el header de "cochera
      // y baulera" al final del listado — mismo estilo de banda que EDIFICIO.
      aoa.push([f._texto, ...Array(columnas.length - 1).fill("")]);
      merges.push({ s: { r: filaIdx, c: 0 }, e: { r: filaIdx, c: columnas.length - 1 } });
      const fill = (f._tipo === "edificio" || f._tipo === "extras_header") ? TW_COLOR.banda : TW_COLOR.beige;
      estilos[`A${filaIdx + 1}`] = {
        font: { bold: true, color: { rgb: (f._tipo === "edificio" || f._tipo === "extras_header") ? "FFFFFF" : rgbHex(TW_COLOR.texto) } },
        fill: { fgColor: { rgb: rgbHex(fill) } },
      };
    }
  });

  const ws = window.XLSX.utils.aoa_to_sheet(aoa);
  ws["!merges"] = merges;
  ws["!cols"] = columnas.map(c => ({ wch: c === "Tipo" ? 18 : 12 }));
  Object.entries(estilos).forEach(([ref, s]) => { if (ws[ref]) ws[ref].s = s; });

  const wb = window.XLSX.utils.book_new();
  window.XLSX.utils.book_append_sheet(wb, ws, "Unidades");
  window.XLSX.writeFile(wb, `${EMPRENDIMIENTO_UNIDADES.replace(/\s+/g, "_")}_unidades.xlsx`, { cellStyles: true });
}

async function exportarUnidadesPDF(unidades, tramoKey, extras = [], anticipoPcts = [ANTICIPO_DEFAULT]) {
  await cargarJsPDF();
  const { jsPDF } = window.jspdf;
  const tramo = TRAMOS_PRECIO.find(t => t.key === tramoKey) || TRAMOS_PRECIO[TRAMOS_PRECIO.length - 1];
  const doc = new jsPDF({ orientation: "landscape" });

  // Encabezado con la paleta Tortugas Woods (verde salvia de portada).
  doc.setFillColor(...TW_COLOR.salvia);
  doc.rect(0, 0, doc.internal.pageSize.getWidth(), 24, "F");
  doc.setTextColor(...TW_COLOR.textoClaro);
  doc.setFontSize(14);
  doc.text(`${EMPRENDIMIENTO_UNIDADES} — Unidades (${tramo.label})`, 14, 14);
  doc.setFontSize(9);
  doc.text(
    `${unidades.length} unidad${unidades.length === 1 ? "" : "es"} · precios en USD · generado ${new Date().toLocaleDateString("es-AR")} · ámbar = reservada, gris = vendida`,
    14, 20
  );

  const columnas = COLUMNAS_EXPORT_UNIDADES(tramo.label, anticipoPcts);
  const filas = filasExportUnidades(unidades, tramoKey, extras, anticipoPcts);
  const multiple = anticipoPcts.length > 1;
  const grupos = gruposColumnasAnticipo(columnas, anticipoPcts);

  // Si se eligió más de un % de anticipo, se agrega una fila de encabezado
  // extra arriba de los nombres de columna, con el % fusionado sobre sus 3
  // columnas y de un color distinto por grupo (mismo criterio que el Excel).
  // Las columnas fijas y "Estado" usan rowSpan para fusionarse verticalmente
  // con la fila de nombres, en vez de dejar una celda vacía arriba.
  let head;
  if (multiple) {
    const filaGrupos = [];
    // Nombres que van en la 2da fila del header — solo los de las columnas
    // que caen dentro de un grupo de anticipo (Anticipo/Saldo restante/
    // Cuota). Las columnas fijas y "Estado" NO tienen que repetirse acá:
    // ya quedan fusionadas verticalmente (rowSpan) desde la fila de arriba,
    // así que meterlas de nuevo en esta fila corría todo lo demás un lugar
    // y desalineaba las bandas de color respecto de los nombres reales.
    const filaNombres = [];
    let i = 0;
    while (i < columnas.length) {
      const grupo = grupos.find(g => g.start === i);
      if (grupo) {
        const color = ANTICIPO_GRUPO_COLOR[grupo.pct] || ANTICIPO_GRUPO_COLOR[ANTICIPO_DEFAULT];
        filaGrupos.push({ content: `Anticipo ${grupo.pct}%`, colSpan: 3, styles: { fillColor: color.bg, textColor: color.fg, halign: "center" } });
        for (let c = grupo.start; c <= grupo.end; c++) filaNombres.push(columnas[c]);
        i += 3;
      } else {
        // Columna fija (o "Estado"): el nombre va acá mismo, fusionado
        // verticalmente con rowSpan — por eso no debe repetirse abajo.
        filaGrupos.push({ content: columnas[i], rowSpan: 2, styles: { fillColor: TW_COLOR.salvia, textColor: TW_COLOR.textoClaro, valign: "middle" } });
        i += 1;
      }
    }
    head = [filaGrupos, filaNombres];
  } else {
    head = [columnas];
  }

  // Paralelo a `body`, por índice de fila: null (disponible/separador) |
  // "reservado" | "vendido" — se usa desde `didParseCell` porque las celdas
  // de las filas de unidad son valores planos, no objetos con estilo propio.
  // `tiposPorFila` distingue "unidad" de "extra" para saber cuándo pintar el
  // tinte suave por grupo de anticipo (solo en filas de unidad disponible).
  const estadosPorFila = [];
  const tiposPorFila = [];
  const body = filas.map(f => {
    if (f._tipo === "edificio" || f._tipo === "extras_header") {
      estadosPorFila.push(null);
      tiposPorFila.push(f._tipo);
      return [{
        content: f._texto, colSpan: columnas.length,
        styles: { fillColor: TW_COLOR.banda, textColor: TW_COLOR.textoClaro, fontStyle: "bold", fontSize: 9, halign: "left", cellPadding: 3 },
      }];
    }
    if (f._tipo === "piso") {
      estadosPorFila.push(null);
      tiposPorFila.push(f._tipo);
      return [{
        content: f._texto, colSpan: columnas.length,
        styles: { fillColor: TW_COLOR.beige, textColor: TW_COLOR.texto, fontStyle: "bold", fontSize: 8, halign: "left", cellPadding: 2 },
      }];
    }
    // Filas de "extra" (cochera/baulera al final del listado) van igual que
    // las de unidad, pero nunca llevan resaltado por estado.
    estadosPorFila.push(f._tipo === "extra" ? null : f._estadoRaw);
    tiposPorFila.push(f._tipo);
    return columnas.map(c => f[c] ?? "");
  });

  doc.autoTable({
    startY: 30,
    head,
    body,
    styles: { fontSize: 7, textColor: TW_COLOR.texto },
    headStyles: { fillColor: TW_COLOR.salvia, textColor: TW_COLOR.textoClaro },
    alternateRowStyles: { fillColor: TW_COLOR.beigeClaro },
    // Una fila nunca se corta entre dos páginas (antes quedaban filas partidas
    // con la mitad de los valores en la hoja siguiente).
    rowPageBreak: "avoid",
    didParseCell: (data) => {
      if (data.section !== "body") return;
      const est = estadosPorFila[data.row.index];
      if (est === "reservado") {
        data.cell.styles.fillColor = TW_COLOR.reservadoBg;
        data.cell.styles.textColor = TW_COLOR.reservadoTexto;
      } else if (est === "vendido") {
        data.cell.styles.fillColor = TW_COLOR.vendidoBg;
        data.cell.styles.textColor = TW_COLOR.vendidoTexto;
      } else if (multiple && tiposPorFila[data.row.index] === "unidad") {
        // Solo disponibles llegan acá (reservado/vendido ya se resolvieron
        // arriba) — tinte suave por grupo de anticipo para reforzar la
        // diferenciación de columnas que ya da el encabezado fusionado.
        const grupo = grupos.find(g => data.column.index >= g.start && data.column.index <= g.end);
        if (grupo) data.cell.styles.fillColor = (ANTICIPO_GRUPO_COLOR[grupo.pct] || ANTICIPO_GRUPO_COLOR[ANTICIPO_DEFAULT]).bg;
      }
    },
  });
  doc.save(`${EMPRENDIMIENTO_UNIDADES.replace(/\s+/g, "_")}_unidades.pdf`);
}

// ─── Tags de las respuestas rápidas ──────────────────────────────────────────
// Único lugar donde se define qué tags existen y de dónde sale cada valor —
// agregar un tag nuevo es sumar una línea acá, nada más. TAGS_DISPONIBLES se
// reusa para mostrar la ayuda en RespuestaModal, así la lista nunca queda
// desactualizada respecto de lo que realmente reemplaza aplicarTagsRespuesta.
const TAGS_DISPONIBLES = [
  { tag: "nombre", hint: "primer nombre del lead" },
  { tag: "nombre_completo", hint: "nombre completo del lead" },
  { tag: "emprendimiento", hint: "emprendimiento del lead" },
  { tag: "agente", hint: "primer nombre del agente asignado al lead" },
  { tag: "agente_completo", hint: "nombre completo del agente asignado al lead" },
];

// agenteAsignado es el registro de `agents` (o su `.data`) del agente que
// TIENE el lead asignado (lead.agente_id) — no necesariamente el agente
// logueado que está mandando el mensaje, para no firmar con el nombre de
// quien contacta al lead en nombre de otro agente.
function aplicarTagsRespuesta(mensaje, lead, agenteAsignado) {
  const nombreAgente = agenteAsignado?.name || agenteAsignado?.data?.name || "";
  const valores = {
    nombre: lead?.nombre?.split(" ")[0] || "",
    nombre_completo: lead?.nombre || "",
    emprendimiento: lead?.emprendimiento || "",
    agente: nombreAgente.split(" ")[0] || "",
    agente_completo: nombreAgente,
  };
  return TAGS_DISPONIBLES.reduce(
    (txt, { tag }) => txt.replace(new RegExp(`\\{\\{\\s*${tag}\\s*\\}\\}`, "gi"), valores[tag]),
    mensaje
  );
}

// ─── Modal genérico (mismo patrón que AlqModal en ModuloAlquileres.jsx) ──────
function LeadsModal({ title, onClose, children, wide }) {
  useEffect(() => {
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = ""; };
  }, []);
  return (
    <div className="alq-modal-overlay" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`alq-modal-box${wide ? " wide" : ""}`}>
        <div className="alq-modal-header">
          <h3 className="alq-modal-title">{title}</h3>
          <button className="alq-modal-close" onClick={onClose}>×</button>
        </div>
        <div>{children}</div>
      </div>
    </div>
  );
}

function LeadsField({ label, children, hint }) {
  return (
    <div style={{ marginBottom: 12 }}>
      <label style={{ fontSize: 12, color: "var(--color-text-secondary)", display: "block", marginBottom: 4, fontWeight: 500 }}>{label}</label>
      {children}
      {hint && <p style={{ fontSize: 11, color: "var(--color-text-tertiary)", margin: "3px 0 0" }}>{hint}</p>}
    </div>
  );
}

// ─── Sidebar (mismo patrón visual que AlqSidebar) ────────────────────────────
function LeadsSidebar({ screen, onNav, onExit, isAdmin, agent, mobileOpen, onClose, backendEstado, backendIntentos, onReintentarBackend }) {
  const items = [
    { id: "leads_tablero", label: "Tablero" },
    { id: "leads_respuestas", label: "Respuestas rápidas" },
    { id: "leads_archivos", label: "Archivos" },
    { id: "leads_unidades", label: "Unidades" },
    ...(isAdmin ? [{ id: "leads_stats", label: "Estadísticas" }] : []),
    ...(isAdmin ? [{ id: "leads_agentes", label: "Agentes de leads" }] : []),
  ];

  const NavItem = ({ id, label }) => {
    const active = screen === id;
    return (
      <button
        onClick={() => { onNav(id); onClose && onClose(); }}
        style={{
          display: "flex", alignItems: "center", width: "100%", textAlign: "left",
          padding: "9px 14px", border: "none", borderRadius: 7,
          fontSize: 12, fontWeight: active ? 600 : 400,
          background: active ? C.primary : "transparent",
          color: active ? "white" : "rgba(255,255,255,0.62)",
          cursor: "pointer", transition: "all 0.12s",
        }}
      >
        {label}
      </button>
    );
  };

  const content = (
    <div style={{ width: 200, minWidth: 200, background: "#1C0505", display: "flex", flexDirection: "column", height: "100%", overflowY: "auto" }}>
      <div style={{ padding: "18px 14px 14px", borderBottom: "1px solid rgba(255,255,255,0.07)" }}>
        <div onClick={() => { onNav("leads_tablero"); onClose && onClose(); }} style={{ cursor: "pointer", display: "flex", alignItems: "center", gap: 9 }}>
          <div style={{ background: C.primary, borderRadius: 8, padding: "8px 10px", flex: 1 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: "white", letterSpacing: "1.5px", textTransform: "uppercase" }}>Leads</div>
            <div style={{ fontSize: 11, color: "rgba(255,255,255,0.4)", letterSpacing: "0.8px", marginTop: 1 }}>Emprendimientos</div>
          </div>
        </div>
      </div>
      <div style={{ flex: 1, padding: "10px 8px" }}>
        {items.map(i => <NavItem key={i.id} {...i} />)}
      </div>
      <div style={{ padding: "12px 8px", borderTop: "1px solid rgba(255,255,255,0.07)" }}>
        <button
          onClick={() => { onExit(); onClose && onClose(); }}
          style={{ display: "block", width: "100%", textAlign: "left", padding: "9px 14px", border: "none", borderRadius: 7, fontSize: 12, background: "transparent", color: "rgba(255,255,255,0.45)", cursor: "pointer", marginBottom: 8 }}
        >
          ← Volver a módulos
        </button>
        <div style={{ display: "flex", alignItems: "center", gap: 9, padding: "8px 10px", background: "rgba(255,255,255,0.06)", borderRadius: 8 }}>
          <div style={{ width: 28, height: 28, background: C.primary, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: "white" }}>
              {agent?.name?.split(" ").map(w => w[0]).slice(0, 2).join("").toUpperCase()}
            </span>
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 12, color: "rgba(255,255,255,0.85)", fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{agent?.name?.split(" ")[0]}</div>
            <div style={{ fontSize: 11, color: "rgba(255,255,255,0.35)", marginTop: 1 }}>{isAdmin ? "Administrador" : "Agente"}</div>
          </div>
        </div>
        <div style={{ marginTop: 8, background: "rgba(255,255,255,0.04)", borderRadius: 8 }}>
          <BackendStatusBadge estado={backendEstado} intentos={backendIntentos} onReintentar={onReintentarBackend} />
        </div>
      </div>
    </div>
  );

  return (
    <>
      <div className="alq-sidebar-desktop">{content}</div>
      {mobileOpen && <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", zIndex: 299 }} />}
      <div className={`alq-sidebar-mobile${mobileOpen ? " open" : ""}`}>{content}</div>
    </>
  );
}

function LeadsTopBar({ onMenuOpen, screen }) {
  const labels = { leads_tablero: "Tablero", leads_respuestas: "Respuestas rápidas", leads_archivos: "Archivos", leads_stats: "Estadísticas", leads_agentes: "Agentes de leads" };
  return (
    <div className="alq-topbar-mobile" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 1rem", height: 52, background: "white", borderBottom: `2px solid ${C.primary}`, position: "sticky", top: 0, zIndex: 100 }}>
      <button onClick={onMenuOpen} style={{ background: "none", border: "none", cursor: "pointer", padding: "6px 8px", display: "flex", flexDirection: "column", gap: 4 }}>
        <span style={{ display: "block", width: 20, height: 2, background: C.primary, borderRadius: 2 }} />
        <span style={{ display: "block", width: 14, height: 2, background: C.primary, borderRadius: 2 }} />
        <span style={{ display: "block", width: 20, height: 2, background: C.primary, borderRadius: 2 }} />
      </button>
      <span style={{ fontSize: 14, fontWeight: 600, color: C.primary }}>{labels[screen] || "Leads"}</span>
      <div style={{ width: 20 }} />
    </div>
  );
}

function LeadsNotif({ notif }) {
  if (!notif) return null;
  return (
    <div style={{ position: "fixed", top: 58, right: 12, background: notif.type === "error" ? "var(--color-background-danger)" : "var(--color-background-success)", border: `0.5px solid ${notif.type === "error" ? "var(--color-border-danger)" : "var(--color-border-success)"}`, borderRadius: 8, padding: "9px 14px", fontSize: 12, color: notif.type === "error" ? "var(--color-text-danger)" : "var(--color-text-success)", zIndex: 500, maxWidth: 300 }}>
      {notif.msg}
    </div>
  );
}

// ─── Tarjeta de lead ──────────────────────────────────────────────────────────
// Barra de tiempo en el estado actual — mismo concepto que "tiempos de
// atención" de Tokko: cada estado puede tener un SLA en horas (configurable
// en el editor de estado); esta barra muestra qué porción de ese tiempo ya
// pasó, con semáforo de color. Si el estado no tiene SLA cargado, se muestra
// solo el tiempo transcurrido en texto, sin barra (no hay límite con qué
// compararlo).
function BarraTiempoEstado({ desde, slaHoras }) {
  const ms = Date.now() - new Date(desde).getTime();
  const horas = ms / 3600000;
  const texto = fmtDuracion(ms);
  const fechaCompleta = fmtFechaHora(desde);

  if (slaHoras == null) {
    return (
      <span title={`En este estado desde ${fechaCompleta}`} style={{ fontSize: 11, color: "var(--color-text-tertiary)", whiteSpace: "nowrap" }}>
        ⏱ {texto}
      </span>
    );
  }

  const ratio = slaHoras > 0 ? Math.min(horas / slaHoras, 1) : 1;
  const vencido = horas >= slaHoras;
  const porVencer = !vencido && ratio >= 0.7;
  const colorBarra = vencido ? "#dc2626" : porVencer ? "#d97706" : "#16a34a";

  return (
    <div
      title={`En este estado desde ${fechaCompleta} — SLA: ${slaHoras} h${vencido ? " (vencido)" : ""}`}
      style={{ display: "flex", alignItems: "center", gap: 6, flex: "0 0 auto" }}
    >
      <div style={{ width: 46, height: 5, borderRadius: 3, background: "var(--color-border-tertiary)", overflow: "hidden" }}>
        <div style={{ width: `${ratio * 100}%`, height: "100%", background: colorBarra, borderRadius: 3 }} />
      </div>
      <span style={{ fontSize: 11, color: vencido ? "#dc2626" : "var(--color-text-tertiary)", fontWeight: vencido ? 700 : 400, whiteSpace: "nowrap" }}>
        {vencido ? `⚠ ${texto}` : texto}
      </span>
    </div>
  );
}

// Grilla de columnas fijas para LeadRow — antes cada columna era un `flex`
// que aparecía o no según el lead tuviera o no ese dato (nota, barra de
// tiempo, etc.), lo que corría todo lo de la derecha fila por fila. Con
// `grid` cada dato cae siempre en la misma columna, tenga contenido o no.
// En mobile se apila en 2 columnas usando `grid-template-areas`.
//
// OJO: este <style> se monta UNA vez en el contenedor del tablero (no
// adentro de cada LeadRow) — si se inyecta desde el primer lead de la
// lista con un flag de "ya se insertó", el día que ESE lead puntual se
// desmonte (cambia un filtro, se reordena, etc.) el <style> se va con él
// y el flag queda en true para siempre, dejando toda la lista sin grilla
// (exactamente lo que pasaba: las columnas se veían todas apiladas).
function LeadsGridCss() {
  return (
    <style>{`
      .emp-lead-row {
        display: grid;
        align-items: center;
        column-gap: 10px;
        row-gap: 4px;
        grid-template-columns: 20px minmax(120px,220px) minmax(110px,190px) 100px 128px 92px 58px 50px minmax(110px,1fr) 62px;
      }
      .elg-nombre { min-width: 0; overflow-wrap: break-word; }
      .elg-contacto { min-width: 0; display: flex; align-items: center; gap: 4px; flex-wrap: wrap; row-gap: 2px; }
      .elg-nota { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .elg-tTotal { justify-self: end; }
      .elg-agente { justify-self: end; }
      @media (max-width: 860px) {
        .emp-lead-row {
          grid-template-columns: 20px 1fr 1fr;
          grid-template-areas:
            "chk    nombre    nombre"
            ".      contacto  contacto"
            ".      fuente    objetivo"
            ".      tEstado   tTotal"
            ".      iconos    agente"
            ".      nota      nota";
        }
        .elg-chk { grid-area: chk; }
        .elg-nombre { grid-area: nombre; }
        .elg-contacto { grid-area: contacto; }
        .elg-fuente { grid-area: fuente; }
        .elg-objetivo { grid-area: objetivo; justify-self: end; }
        .elg-tEstado { grid-area: tEstado; }
        .elg-tTotal { grid-area: tTotal; justify-self: end; }
        .elg-iconos { grid-area: iconos; }
        .elg-agente { grid-area: agente; justify-self: end; }
        .elg-nota { grid-area: nota; white-space: normal; }
      }
    `}</style>
  );
}

// Botón para marcar "ya cumplí el objetivo de este estado" (ej. mensaje
// enviado). Solo se muestra si el estado tiene `requiere_confirmacion`
// activado — si no, esta columna queda vacía pero sigue ocupando su lugar
// en la grilla, así el resto de las columnas no se corre.
function BotonObjetivo({ estado, lead, onToggle }) {
  if (!estado?.requiere_confirmacion) return <div className="elg-objetivo" />;
  const cumplido = !!lead.objetivo_cumplido;
  const label = estado.objetivo_label || "Objetivo cumplido";
  // Si el SLA está vencido y todavía no confirmé el objetivo, es el peor
  // caso: puede que me haya olvidado — se resalta distinto del "vencido
  // pero ya cumplí, el sistema todavía no lo movió".
  const slaVencido = estado.sla_horas != null && lead.estado_actualizado_en
    && (Date.now() - new Date(lead.estado_actualizado_en).getTime()) / 3600000 >= estado.sla_horas;
  const alerta = slaVencido && !cumplido;
  return (
    <button
      className="elg-objetivo"
      onClick={e => { e.stopPropagation(); onToggle(lead); }}
      title={cumplido ? `${label} — tocá para desmarcar` : `Marcar: ${label}`}
      style={{
        fontSize: 11, fontWeight: 700, padding: "4px 8px", borderRadius: 6, cursor: "pointer",
        whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: 128,
        border: cumplido ? "1px solid #16a34a" : alerta ? "1px solid #dc2626" : "1px solid var(--color-border-tertiary)",
        background: cumplido ? "#dcfce7" : alerta ? "#fee2e2" : "transparent",
        color: cumplido ? "#15803d" : alerta ? "#b91c1c" : "var(--color-text-tertiary)",
      }}
    >
      {cumplido ? `✅ ${label}` : alerta ? `⚠ ${label}` : `◻ ${label}`}
    </button>
  );
}

function LeadRow({ lead, estado, agente, onClick, selected, onToggleSeleccion, onContacto, onToggleObjetivo, waResumen }) {
  const color = agente?.data?.color || "#999999";
  const telValido = validarTelefonoAR(lead.telefono);
  const wa = waLink(lead.telefono);
  const mail = mailLink(lead.email);
  const telMalCargado = lead.telefono && lead.telefono !== "{{phone}}" && !telValido.ok;
  const contactBtn = { border: "none", background: "transparent", cursor: "pointer", fontSize: 14, padding: "2px 4px", borderRadius: 5, lineHeight: 1 };
  return (
    <div
      className="emp-lead-row"
      onClick={onClick}
        style={{
          padding: "7px 12px", cursor: "pointer",
          borderLeft: `4px solid ${color}`, borderBottom: "1px solid var(--color-border-tertiary)",
          background: selected ? C.primaryBg : "white", transition: "background 0.12s",
        }}
        onMouseEnter={e => { if (!selected) e.currentTarget.style.background = "var(--color-background-secondary)"; }}
        onMouseLeave={e => { if (!selected) e.currentTarget.style.background = "white"; }}
      >
        <input
          className="elg-chk"
          type="checkbox"
          checked={!!selected}
          onClick={e => e.stopPropagation()}
          onChange={() => onToggleSeleccion(lead.id)}
          style={{ width: 15, height: 15, cursor: "pointer", accentColor: C.primary }}
        />
        <div className="elg-nombre" style={{ fontSize: 12, fontWeight: 600, color: "var(--color-text-primary)" }}>
          {lead.nombre || "(sin nombre)"}
        </div>
        <div className="elg-contacto" style={{ fontSize: 12, color: telMalCargado ? "var(--color-text-danger)" : "var(--color-text-secondary)", display: "flex", alignItems: "center", gap: 5 }}>
          {telMalCargado && <span title="El teléfono no tiene 10 dígitos (código de área + número) — revisar cómo está cargado">⚠️</span>}
          {lead.telefono && lead.telefono !== "{{phone}}" ? lead.telefono : (lead.email || "Sin contacto")}
          {waResumen && (
            <span
              title={waResumen.ultimoMensaje || ""}
              style={{
                fontSize: 11, fontWeight: 700, padding: "1px 6px", borderRadius: 8,
                background: waResumen.sinLeer > 0 ? "#25d366" : "#EDE4D3",
                color: waResumen.sinLeer > 0 ? "white" : "#78716C",
                whiteSpace: "nowrap",
              }}
            >
              {waResumen.ultimaDireccion === "entrante" ? "Respondió" : "Esperando"}
              {" · "}{hacecuanto(waResumen.fecha)}
            </span>
          )}
        </div>
        <div className="elg-fuente">
          <Badge text={lead.fuente || "sin fuente"} color={lead.fuente === "instagram" ? "gold" : "blue"} />
        </div>
        <BotonObjetivo estado={estado} lead={lead} onToggle={onToggleObjetivo} />
        <div className="elg-tEstado">
          {lead.estado_actualizado_en && (
            <BarraTiempoEstado desde={lead.estado_actualizado_en} slaHoras={estado?.sla_horas ?? null} />
          )}
        </div>
        <div className="elg-tTotal">
          {lead.created_at && (
            <span
              title={`En el embudo desde ${fmtFechaHora(lead.created_at)} (tiempo total, sin importar los cambios de estado)`}
              style={{ fontSize: 11, color: "var(--color-text-tertiary)", whiteSpace: "nowrap" }}
            >
              Σ {fmtDuracion(Date.now() - new Date(lead.created_at).getTime())}
            </span>
          )}
        </div>
        <div className="elg-iconos" style={{ display: "flex", gap: 2 }}>
          <button
            disabled={!wa}
            onClick={e => { e.stopPropagation(); onContacto(lead, "whatsapp"); }}
            title={wa ? "Enviar WhatsApp" : "Sin teléfono cargado"}
            style={{ ...contactBtn, opacity: wa ? 1 : 0.3, cursor: wa ? "pointer" : "default" }}
          ><WhatsAppIcon /></button>
          <button
            disabled={!mail}
            onClick={e => { e.stopPropagation(); onContacto(lead, "mail"); }}
            title={mail ? "Enviar mail" : "Sin email cargado"}
            style={{ ...contactBtn, opacity: mail ? 1 : 0.3, cursor: mail ? "pointer" : "default" }}
          >✉️</button>
        </div>
        <div className="elg-nota" style={{ fontSize: 11, color: "var(--color-text-tertiary)", fontStyle: "italic" }}>
          {lead.ultima_nota && (
            <span title={`${lead.ultima_nota} (${fmtFechaHora(lead.ultima_nota_fecha)})`}>📝 {lead.ultima_nota}</span>
          )}
        </div>
        <div className="elg-agente" style={{ fontSize: 11, color: "var(--color-text-tertiary)" }}>
          {agente?.data?.name?.split(" ")[0] || "Sin agente"}
        </div>
      </div>
  );
}


// ─── Modal de detalle + bitácora ─────────────────────────────────────────────
function LeadDetailModal({ lead, estados, agentes, agent, onClose, onCambiarEstado, onCambiarAgente, onContacto, onToggleObjetivo, notify, waResumen }) {
  const agentesById = useMemo(() => {
    const m = {};
    agentes.forEach(a => { m[a.id] = a; });
    return m;
  }, [agentes]);
  const estadoActual = estados.find(es => es.id === lead.estado_id);
  const nombreAgente = (id) => agentesById[id]?.data?.name || (id ? `Agente ${id}` : "Sin agente");
  const telValido = validarTelefonoAR(lead.telefono);
  const wa = waLink(lead.telefono);
  const mail = mailLink(lead.email);
  const [eventos, setEventos] = useState([]);
  const [loadingEv, setLoadingEv] = useState(true);
  const [nuevoTipo, setNuevoTipo] = useState("nota");
  const [nuevoDetalle, setNuevoDetalle] = useState("");
  const [saving, setSaving] = useState(false);

  const cargarEventos = () => {
    setLoadingEv(true);
    DBLeads.listEventos(lead.id)
      .then(setEventos)
      .catch(() => notify("No se pudo cargar la bitácora", "error"))
      .finally(() => setLoadingEv(false));
  };

  useEffect(() => { cargarEventos(); }, [lead.id]);

  const agregarEvento = async () => {
    if (!nuevoDetalle.trim() && nuevoTipo === "nota") { notify("Escribí algo antes de guardar", "error"); return; }
    setSaving(true);
    try {
      await DBLeads.addEvento(lead.id, agent?.id || null, nuevoTipo, nuevoDetalle.trim() || null);
      setNuevoDetalle("");
      cargarEventos();
      notify("Evento agregado a la bitácora");
    } catch (e) {
      notify("Error: " + e.message, "error");
    } finally {
      setSaving(false);
    }
  };

  const inp = { width: "100%", boxSizing: "border-box", fontSize: 12, padding: "7px 10px", border: "0.5px solid var(--color-border-secondary)", borderRadius: 6, background: "var(--color-background-primary)", color: "var(--color-text-primary)" };

  return (
    <LeadsModal title={lead.nombre || "Lead"} onClose={onClose} wide>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 14 }}>
        <LeadsField
          label="Teléfono"
          hint={
            lead.telefono && lead.telefono !== "{{phone}}"
              ? (telValido.ok
                  ? (telValido.area ? `📍 ${telValido.area.lugar}` : null)
                  : "⚠️ No tiene 10 dígitos (código de área + número) — revisar cómo está cargado")
              : null
          }
        >
          <div style={{ fontSize: 12, display: "flex", alignItems: "center", gap: 8 }}>
            {lead.telefono && lead.telefono !== "{{phone}}" ? lead.telefono : "—"}
            {wa && (
              <button onClick={() => onContacto(lead, "whatsapp")} style={{ border: "none", background: "transparent", cursor: "pointer", fontSize: 12, display: "inline-flex", alignItems: "center" }} title="Enviar WhatsApp"><WhatsAppIcon /></button>
            )}
            {waResumen && (
              <span
                title={waResumen.ultimoMensaje || ""}
                style={{
                  fontSize: 11, fontWeight: 700, padding: "1px 6px", borderRadius: 8,
                  background: waResumen.sinLeer > 0 ? "#25d366" : "#EDE4D3",
                  color: waResumen.sinLeer > 0 ? "white" : "#78716C",
                  whiteSpace: "nowrap",
                }}
              >
                {waResumen.ultimaDireccion === "entrante" ? "Respondió" : "Esperando"}
                {" · "}{hacecuanto(waResumen.fecha)}
              </span>
            )}
          </div>
        </LeadsField>
        <LeadsField label="Email">
          <div style={{ fontSize: 12, display: "flex", alignItems: "center", gap: 8 }}>
            {lead.email || "—"}
            {mail && (
              <button onClick={() => onContacto(lead, "mail")} style={{ border: "none", background: "transparent", cursor: "pointer", fontSize: 12 }} title="Enviar mail">✉️</button>
            )}
          </div>
        </LeadsField>
        <LeadsField label="Fuente">
          <div style={{ fontSize: 12 }}>{lead.fuente || "—"}</div>
        </LeadsField>
        <LeadsField label="Emprendimiento">
          <div style={{ fontSize: 12 }}>{lead.emprendimiento || "—"}</div>
        </LeadsField>
        <LeadsField label="Estado">
          <select style={inp} value={lead.estado_id || ""} onChange={e => onCambiarEstado(lead, Number(e.target.value))}>
            {estados.map(es => <option key={es.id} value={es.id}>{es.nombre}</option>)}
          </select>
        </LeadsField>
        {estadoActual?.requiere_confirmacion && (
          <LeadsField label={estadoActual.objetivo_label || "Objetivo cumplido"}>
            <BotonObjetivo estado={estadoActual} lead={lead} onToggle={onToggleObjetivo} />
          </LeadsField>
        )}
        {lead.created_at && (
          <LeadsField label="Tiempo total en el embudo" hint={`Ingresó el ${fmtFechaHora(lead.created_at)}`}>
            <div style={{ fontSize: 12 }}>{fmtDuracion(Date.now() - new Date(lead.created_at).getTime())}</div>
          </LeadsField>
        )}
        <LeadsField label="Agente asignado">
          <select style={inp} value={lead.agente_id || ""} onChange={e => onCambiarAgente(lead, Number(e.target.value))}>
            <option value="">Sin agente</option>
            {agentes.map(a => <option key={a.id} value={a.id}>{a.data?.name || `Agente ${a.id}`}</option>)}
          </select>
        </LeadsField>
      </div>

      <div style={{ fontSize: 12, fontWeight: 700, color: "var(--color-text-secondary)", textTransform: "uppercase", letterSpacing: "0.5px", marginBottom: 8 }}>
        Bitácora
      </div>

      <div style={{ display: "flex", gap: 6, marginBottom: 10 }}>
        <select style={{ ...inp, flex: "0 0 130px" }} value={nuevoTipo} onChange={e => setNuevoTipo(e.target.value)}>
          <option value="nota">Nota</option>
          <option value="llamada">Llamada</option>
          <option value="whatsapp">WhatsApp</option>
          <option value="mail">Mail</option>
          <option value="visita">Visita</option>
        </select>
        <input style={inp} placeholder="Detalle (opcional)" value={nuevoDetalle} onChange={e => setNuevoDetalle(e.target.value)} onKeyDown={e => e.key === "Enter" && agregarEvento()} />
        <button onClick={agregarEvento} disabled={saving} style={{ background: C.primary, color: "white", border: "none", borderRadius: 6, padding: "0 14px", fontSize: 12, cursor: saving ? "default" : "pointer", opacity: saving ? 0.6 : 1 }}>
          {saving ? "..." : "Agregar"}
        </button>
      </div>

      <div style={{ maxHeight: 260, overflowY: "auto", border: "0.5px solid var(--color-border-tertiary)", borderRadius: 8 }}>
        {loadingEv ? (
          <div style={{ padding: 16, fontSize: 12, color: "var(--color-text-tertiary)", textAlign: "center" }}>Cargando…</div>
        ) : eventos.length === 0 ? (
          <div style={{ padding: 16, fontSize: 12, color: "var(--color-text-tertiary)", textAlign: "center" }}>Sin eventos todavía.</div>
        ) : (
          eventos.map(ev => (
            <div key={ev.id} style={{ padding: "8px 12px", borderBottom: "0.5px solid var(--color-border-tertiary)" }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "var(--color-text-tertiary)" }}>
                <span>{TIPO_EVENTO_LABEL[ev.tipo] || ev.tipo}</span>
                <span>{fmtFechaHora(ev.created_at)}</span>
              </div>
              {ev.tipo === "reasignacion" ? (
                <div style={{ fontSize: 12, color: "var(--color-text-primary)", marginTop: 2 }}>
                  {nombreAgente(ev.agente_anterior_id)} → {nombreAgente(ev.agente_nuevo_id)}
                </div>
              ) : (
                ev.detalle && <div style={{ fontSize: 12, color: "var(--color-text-primary)", marginTop: 2 }}>{ev.detalle}</div>
              )}
            </div>
          ))
        )}
      </div>
    </LeadsModal>
  );
}

// ─── Modal de contacto — popup al mandar WhatsApp/mail a un lead ────────────
// Muestra nombre + dato de contacto del lead, permite elegir una respuesta
// rápida precargada o escribir el mensaje a mano. Al enviar, abre wa.me o
// mailto con el texto ya cargado y deja el mensaje registrado en la bitácora
// (lo hace onEnviar, en LeadsApp). Responsivo: LeadsModal ya es mobile-first
// (alq-modal-box viene de ui.jsx), acá solo cuidamos que los botones no se
// corten en pantallas angostas (flexWrap).
function ContactoModal({ lead, medio, agentes, respuestas, tenantId, onClose, onEnviar }) {
  const disponibles = useMemo(
    () => respuestas.filter(r => r.canal === "ambos" || r.canal === medio),
    [respuestas, medio]
  );
  const agenteAsignado = useMemo(
    () => agentes.find(a => String(a.id) === String(lead.agente_id))?.data,
    [agentes, lead.agente_id]
  );
  const [respuestaId, setRespuestaId] = useState("");
  const [mensaje, setMensaje] = useState("");
  const [enviando, setEnviando] = useState(false);
  const telValido = medio === "whatsapp" ? validarTelefonoAR(lead.telefono) : null;

  // ── Adjunto (Fase 10): propio (subido acá) o el que trae por defecto la
  // plantilla elegida (`adjunto_url`/`adjunto_nombre`, ver RespuestaModal).
  // Uno propio siempre tiene prioridad sobre el default de la plantilla.
  const [archivoPropio, setArchivoPropio] = useState(null); // { url, nombre } | null
  const [subiendoArchivo, setSubiendoArchivo] = useState(false);
  const [quitarAdjuntoDefault, setQuitarAdjuntoDefault] = useState(false);

  const respuestaSeleccionada = disponibles.find(x => String(x.id) === String(respuestaId));
  const adjuntoDefault = !quitarAdjuntoDefault && !archivoPropio && respuestaSeleccionada?.adjunto_url
    ? { url: respuestaSeleccionada.adjunto_url, nombre: respuestaSeleccionada.adjunto_nombre || "archivo adjunto" }
    : null;
  const adjuntoActivo = archivoPropio || adjuntoDefault;

  const elegirRespuesta = (id) => {
    setRespuestaId(id);
    const r = disponibles.find(x => String(x.id) === String(id));
    if (r) setMensaje(aplicarTagsRespuesta(r.mensaje, lead, agenteAsignado));
    setArchivoPropio(null);
    setQuitarAdjuntoDefault(false);
  };

  const elegirArchivo = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) { alert("El archivo no puede pesar más de 10 MB."); return; }
    if (file.type !== "application/pdf" && !file.type.startsWith("image/")) {
      alert("Solo se pueden adjuntar PDF o imágenes.");
      return;
    }
    setSubiendoArchivo(true);
    try {
      const subido = await DBLeads.subirAdjunto(tenantId, `leads/${lead.id}`, file);
      setArchivoPropio(subido);
      setQuitarAdjuntoDefault(false);
    } catch (err) {
      alert("No se pudo subir el archivo: " + err.message);
    } finally {
      setSubiendoArchivo(false);
    }
  };
  const quitarAdjunto = () => { setArchivoPropio(null); setQuitarAdjuntoDefault(true); };

  const enviar = async () => {
    setEnviando(true);
    try {
      const cuerpo = adjuntoActivo
        ? `${mensaje.trim()}\n\n📎 ${adjuntoActivo.nombre}: ${adjuntoActivo.url}`
        : mensaje.trim();
      // onEnviar devuelve true/false: solo cerramos el popup si el envío
      // salió bien. Si falla (ver WA-BUG-01), se queda abierto con el
      // mensaje intacto para poder reintentar sin volver a escribir todo.
      const ok = await onEnviar(cuerpo);
      if (ok) onClose();
    } finally { setEnviando(false); }
  };

  const inp = { width: "100%", boxSizing: "border-box", fontSize: 12, padding: "7px 10px", border: "0.5px solid var(--color-border-secondary)", borderRadius: 6, background: "var(--color-background-primary)", color: "var(--color-text-primary)" };

  return (
    <LeadsModal title={medio === "whatsapp" ? "Enviar WhatsApp" : "Enviar mail"} onClose={onClose}>
      <div style={{ display: "flex", flexDirection: "column", gap: 2, marginBottom: 12, padding: "9px 12px", background: "var(--color-background-secondary)", borderRadius: 8 }}>
        <span style={{ fontSize: 12, fontWeight: 700, color: "var(--color-text-primary)" }}>{lead.nombre || "(sin nombre)"}</span>
        <span style={{ fontSize: 12, color: "var(--color-text-secondary)" }}>
          {medio === "whatsapp" ? (lead.telefono || "—") : (lead.email || "—")}
        </span>
        {medio === "whatsapp" && (
          telValido?.ok
            ? telValido.area && <span style={{ fontSize: 11, color: "var(--color-text-tertiary)" }}>📍 {telValido.area.lugar}</span>
            : <span style={{ fontSize: 11, color: "var(--color-text-danger)" }}>⚠️ El teléfono no parece estar bien cargado (debería tener 10 dígitos entre código de área y número)</span>
        )}
      </div>

      {disponibles.length > 0 && (
        <LeadsField
          label="Respuesta rápida"
          hint={
            agenteAsignado
              ? "Elegí una plantilla o escribí el mensaje directamente abajo."
              : "Elegí una plantilla o escribí el mensaje directamente abajo. Ojo: este lead no tiene agente asignado, {{agente}} va a quedar vacío."
          }
        >
          <select style={inp} value={respuestaId} onChange={e => elegirRespuesta(e.target.value)}>
            <option value="">— Escribir mensaje —</option>
            {disponibles.map(r => <option key={r.id} value={r.id}>{r.titulo}</option>)}
          </select>
        </LeadsField>
      )}

      <LeadsField label="Mensaje">
        <textarea
          style={{ ...inp, minHeight: 110, resize: "vertical", fontFamily: "inherit" }}
          value={mensaje}
          onChange={e => setMensaje(e.target.value)}
          placeholder="Escribí el mensaje para este lead..."
          autoFocus
        />
      </LeadsField>

      <LeadsField label="Adjuntar archivo (opcional)" hint="PDF o imagen, hasta 10 MB. WhatsApp Web y mailto no permiten adjuntar directamente, así que se sube a Storage y se agrega un link al final del mensaje.">
        {adjuntoDefault && (
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8, fontSize: 12 }}>
            <span style={{ color: "var(--color-text-primary)" }}>📎 {adjuntoDefault.nombre}</span>
            <span style={{ color: "var(--color-text-tertiary)" }}>(adjunto por defecto de la plantilla)</span>
            <button type="button" onClick={quitarAdjunto} style={{ fontSize: 11, padding: "3px 8px", borderRadius: 6, border: "0.5px solid var(--color-border-tertiary)", background: "transparent", cursor: "pointer" }}>Quitar</button>
          </div>
        )}
        {archivoPropio && (
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8, fontSize: 12 }}>
            <span style={{ color: "var(--color-text-primary)" }}>📎 {archivoPropio.nombre}</span>
            <button type="button" onClick={() => setArchivoPropio(null)} style={{ fontSize: 11, padding: "3px 8px", borderRadius: 6, border: "0.5px solid var(--color-border-tertiary)", background: "transparent", cursor: "pointer" }}>Quitar</button>
          </div>
        )}
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <input type="file" accept="application/pdf,image/*" onChange={elegirArchivo} disabled={subiendoArchivo} style={{ fontSize: 12 }} />
          {subiendoArchivo && <span style={{ fontSize: 11, color: "var(--color-text-tertiary)" }}>Subiendo…</span>}
        </div>
      </LeadsField>

      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
        <button onClick={onClose} style={{ fontSize: 12, padding: "7px 14px", borderRadius: 6, border: "0.5px solid var(--color-border-tertiary)", background: "transparent", cursor: "pointer" }}>Cancelar</button>
        <button
          onClick={enviar}
          disabled={enviando || subiendoArchivo || !mensaje.trim()}
          style={{ fontSize: 12, padding: "7px 14px", borderRadius: 6, border: "none", background: C.primary, color: "white", cursor: (enviando || subiendoArchivo || !mensaje.trim()) ? "default" : "pointer", opacity: (enviando || subiendoArchivo || !mensaje.trim()) ? 0.6 : 1 }}
        >
          {enviando ? "Abriendo…" : (medio === "whatsapp" ? "Abrir WhatsApp" : "Abrir mail")}
        </button>
      </div>
    </LeadsModal>
  );
}

// ─── Modal "nueva/editar respuesta rápida" ───────────────────────────────────
function RespuestaModal({ respuesta, tenantId, onClose, onGuardar }) {
  const [titulo, setTitulo] = useState(respuesta?.titulo || "");
  const [mensaje, setMensaje] = useState(respuesta?.mensaje || "");
  const [canal, setCanal] = useState(respuesta?.canal || "ambos");
  const [saving, setSaving] = useState(false);
  // Adjunto por defecto de la plantilla (Fase 10) — ej. lista de precios en
  // PDF, plano o brochure, para no tener que subirlo a mano cada vez que se
  // usa esta respuesta rápida. Se puede reemplazar o quitar en cualquier
  // momento; queda guardado en `adjunto_url`/`adjunto_nombre`.
  const [adjunto, setAdjunto] = useState(
    respuesta?.adjunto_url ? { url: respuesta.adjunto_url, nombre: respuesta.adjunto_nombre || "archivo adjunto" } : null
  );
  const [subiendoArchivo, setSubiendoArchivo] = useState(false);
  const inp = { width: "100%", boxSizing: "border-box", fontSize: 12, padding: "7px 10px", border: "0.5px solid var(--color-border-secondary)", borderRadius: 6, background: "var(--color-background-primary)", color: "var(--color-text-primary)" };

  const elegirArchivo = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) { alert("El archivo no puede pesar más de 10 MB."); return; }
    if (file.type !== "application/pdf" && !file.type.startsWith("image/")) {
      alert("Solo se pueden adjuntar PDF o imágenes.");
      return;
    }
    setSubiendoArchivo(true);
    try {
      const subido = await DBLeads.subirAdjunto(tenantId, "respuestas", file);
      setAdjunto(subido);
    } catch (err) {
      alert("No se pudo subir el archivo: " + err.message);
    } finally {
      setSubiendoArchivo(false);
    }
  };

  const guardar = async () => {
    if (!titulo.trim() || !mensaje.trim()) return;
    setSaving(true);
    try {
      await onGuardar({
        titulo: titulo.trim(), mensaje: mensaje.trim(), canal,
        adjunto_url: adjunto?.url || null,
        adjunto_nombre: adjunto?.nombre || null,
      });
      onClose();
    } finally { setSaving(false); }
  };

  return (
    <LeadsModal title={respuesta ? "Editar respuesta rápida" : "Nueva respuesta rápida"} onClose={onClose}>
      <LeadsField label="Título" hint="Para identificarla en la lista — no se envía al lead.">
        <input style={inp} value={titulo} onChange={e => setTitulo(e.target.value)} placeholder="Ej: Primer contacto" autoFocus />
      </LeadsField>
      <LeadsField
        label="Mensaje"
        hint={`Tags disponibles, se reemplazan al elegir la plantilla: ${TAGS_DISPONIBLES.map(t => `{{${t.tag}}} (${t.hint})`).join(" · ")}.`}
      >
        <textarea
          style={{ ...inp, minHeight: 100, resize: "vertical", fontFamily: "inherit" }}
          value={mensaje}
          onChange={e => setMensaje(e.target.value)}
          placeholder="Hola {{nombre}}, te escribo de parte de {{agente}}..."
        />
      </LeadsField>
      <LeadsField label="Canal">
        <select style={inp} value={canal} onChange={e => setCanal(e.target.value)}>
          <option value="ambos">WhatsApp y mail</option>
          <option value="whatsapp">Solo WhatsApp</option>
          <option value="mail">Solo mail</option>
        </select>
      </LeadsField>
      <LeadsField label="Archivo adjunto por defecto (opcional)" hint="PDF o imagen, hasta 10 MB — ej. lista de precios, plano o brochure. Se agrega automáticamente al elegir esta plantilla al contactar un lead (se puede quitar o reemplazar en ese momento).">
        {adjunto && (
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8, fontSize: 12 }}>
            <span style={{ color: "var(--color-text-primary)" }}>📎 {adjunto.nombre}</span>
            <button type="button" onClick={() => setAdjunto(null)} style={{ fontSize: 11, padding: "3px 8px", borderRadius: 6, border: "0.5px solid var(--color-border-tertiary)", background: "transparent", cursor: "pointer" }}>Quitar</button>
          </div>
        )}
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <input type="file" accept="application/pdf,image/*" onChange={elegirArchivo} disabled={subiendoArchivo} style={{ fontSize: 12 }} />
          {subiendoArchivo && <span style={{ fontSize: 11, color: "var(--color-text-tertiary)" }}>Subiendo…</span>}
        </div>
      </LeadsField>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 8 }}>
        <button onClick={onClose} style={{ fontSize: 12, padding: "7px 14px", borderRadius: 6, border: "0.5px solid var(--color-border-tertiary)", background: "transparent", cursor: "pointer" }}>Cancelar</button>
        <button onClick={guardar} disabled={saving || subiendoArchivo || !titulo.trim() || !mensaje.trim()} style={{ fontSize: 12, padding: "7px 14px", borderRadius: 6, border: "none", background: C.primary, color: "white", cursor: "pointer", opacity: saving ? 0.6 : 1 }}>
          {saving ? "Guardando…" : "Guardar"}
        </button>
      </div>
    </LeadsModal>
  );
}

// ─── Modal de vista previa — mensaje completo de una respuesta rápida ───────
function VerRespuestaModal({ respuesta, onClose, onEditar }) {
  const CANAL_LABEL = { whatsapp: "💬 Solo WhatsApp", mail: "✉️ Solo mail", ambos: "💬✉️ WhatsApp y mail" };
  const [copiado, setCopiado] = useState(false);
  const copiarMensaje = async () => {
    try {
      await navigator.clipboard.writeText(respuesta.mensaje);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 1500);
    } catch {
      alert("No se pudo copiar el mensaje.");
    }
  };
  return (
    <LeadsModal title={respuesta.titulo} onClose={onClose}>
      <div style={{ marginBottom: 10 }}>
        <Badge text={CANAL_LABEL[respuesta.canal] || respuesta.canal} color="blue" />
      </div>
      <div style={{ position: "relative" }}>
        <button
          onClick={copiarMensaje}
          title="Copiar mensaje completo"
          style={{
            position: "absolute", top: 4, right: 4, fontSize: 11, padding: "4px 9px", borderRadius: 6,
            border: "0.5px solid var(--color-border-tertiary)",
            background: copiado ? "rgba(22,163,74,0.12)" : "var(--color-background-primary)",
            color: copiado ? "#15803d" : "var(--color-text-secondary)",
            cursor: "pointer", display: "flex", alignItems: "center", gap: 4, fontWeight: 500,
          }}
        >
          {copiado ? "✓ Copiado" : "📋 Copiar"}
        </button>
        <div style={{ fontSize: 12, color: "var(--color-text-primary)", whiteSpace: "pre-wrap", lineHeight: 1.5, maxHeight: "50vh", overflowY: "auto", padding: "28px 90px 4px 4px" }}>
          {respuesta.mensaje}
        </div>
      </div>
      {respuesta.adjunto_url && (
        <div style={{ fontSize: 12, color: "var(--color-text-secondary)", marginTop: 10 }}>
          📎 Adjunto por defecto: {respuesta.adjunto_nombre || "archivo"}
        </div>
      )}
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 14 }}>
        <button onClick={onClose} style={{ fontSize: 12, padding: "7px 14px", borderRadius: 6, border: "0.5px solid var(--color-border-tertiary)", background: "transparent", cursor: "pointer" }}>Cerrar</button>
        <button onClick={onEditar} style={{ fontSize: 12, padding: "7px 14px", borderRadius: 6, border: "none", background: C.primary, color: "white", cursor: "pointer" }}>Editar</button>
      </div>
    </LeadsModal>
  );
}

// ─── Modal "nuevo/editar archivo" ────────────────────────────────────────────
// Los archivos en sí (listas de precios, planos, brochures, fotos, etc.) se
// guardan en una carpeta pública de Google Drive por fuera de la app; acá
// solo se registra el título con el que se va a ver en la lista y el link
// "de compartir" que Drive genera para ese archivo.
function ArchivoModal({ archivo, onClose, onGuardar }) {
  const [titulo, setTitulo] = useState(archivo?.titulo || "");
  const [url, setUrl] = useState(archivo?.url || "");
  const [saving, setSaving] = useState(false);
  const inp = { width: "100%", boxSizing: "border-box", fontSize: 12, padding: "7px 10px", border: "0.5px solid var(--color-border-secondary)", borderRadius: 6, background: "var(--color-background-primary)", color: "var(--color-text-primary)" };

  const guardar = async () => {
    if (!titulo.trim() || !url.trim()) return;
    setSaving(true);
    try {
      await onGuardar({ titulo: titulo.trim(), url: url.trim() });
      onClose();
    } finally { setSaving(false); }
  };

  return (
    <LeadsModal title={archivo ? "Editar archivo" : "Nuevo archivo"} onClose={onClose}>
      <LeadsField label="Título" hint="Cómo se va a ver en la lista — ej: Lista de precios, Plano unidad 302, Brochure.">
        <input style={inp} value={titulo} onChange={e => setTitulo(e.target.value)} placeholder="Ej: Lista de precios" autoFocus />
      </LeadsField>
      <LeadsField
        label="Link de Google Drive"
        hint='Copiá el link "Compartir" del archivo en la carpeta pública de Drive (Cualquier persona con el enlace). Al tocarlo en la lista, se descarga directo.'
      >
        <input style={inp} value={url} onChange={e => setUrl(e.target.value)} placeholder="https://drive.google.com/file/d/..." />
      </LeadsField>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 8 }}>
        <button onClick={onClose} style={{ fontSize: 12, padding: "7px 14px", borderRadius: 6, border: "0.5px solid var(--color-border-tertiary)", background: "transparent", cursor: "pointer" }}>Cancelar</button>
        <button onClick={guardar} disabled={saving || !titulo.trim() || !url.trim()} style={{ fontSize: 12, padding: "7px 14px", borderRadius: 6, border: "none", background: C.primary, color: "white", cursor: "pointer", opacity: saving ? 0.6 : 1 }}>
          {saving ? "Guardando…" : "Guardar"}
        </button>
      </div>
    </LeadsModal>
  );
}

// ─── Pantalla: Archivos ──────────────────────────────────────────────────────
// Repositorio de links a archivos guardados en Drive (listas de precios,
// planos, brochures, fotos) para adjuntar rápido al mandar un WhatsApp o
// mail. Tocar el título descarga el archivo directo, tanto desde PC como
// desde el celu.
function PantallaArchivos({ archivos, onCrear, onEditar, onEliminar }) {
  const [modalArchivo, setModalArchivo] = useState(null); // null=cerrado, {}=nuevo, {...}=editar

  return (
    <div>
      <PageHeader
        titulo="Archivos"
        bajada="Links a archivos guardados en Drive (listas de precios, planos, brochures) para enviar por WhatsApp o mail. Tocá el título para descargar."
        acciones={
          <button
            onClick={() => setModalArchivo({})}
            style={{ background: C.primary, border: "none", color: "white", borderRadius: 7, padding: "7px 14px", fontSize: 12, fontWeight: 600, cursor: "pointer" }}
          >
            + Nuevo archivo
          </button>
        }
      />
      <div style={{ padding: "1.25rem 1.25rem 2rem" }}>
      {archivos.length === 0 ? (
        <div style={{ fontSize: 12, color: "var(--color-text-tertiary)", padding: "20px 0" }}>Todavía no hay archivos cargados.</div>
      ) : (
        <div className="rc" style={{ width: "100%", maxWidth: "100%", overflow: "hidden", boxSizing: "border-box" }}>
          {archivos.map((a, i) => (
            <div
              key={a.id}
              style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 14px", borderTop: i === 0 ? "none" : "1px solid var(--color-border-tertiary)", flexWrap: "wrap", minWidth: 0, boxSizing: "border-box" }}
            >
              <a
                href={driveDownloadLink(a.url)}
                target="_blank"
                rel="noopener noreferrer"
                style={{ flex: "1 1 240px", minWidth: 0, maxWidth: "100%", display: "flex", alignItems: "center", gap: 8, fontSize: 12, fontWeight: 600, color: "var(--color-text-primary)", textDecoration: "none", boxSizing: "border-box", overflow: "hidden" }}
                title="Descargar archivo"
              >
                <span style={{ fontSize: 14 }}>📎</span>
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0, flex: "1 1 auto" }}>{a.titulo}</span>
              </a>
              <div style={{ display: "flex", gap: 6, flex: "0 0 auto" }}>
                <button onClick={() => setModalArchivo(a)} style={{ fontSize: 11, padding: "5px 10px", borderRadius: 6, border: "0.5px solid var(--color-border-tertiary)", background: "transparent", cursor: "pointer" }}>Editar</button>
                <button onClick={() => onEliminar(a)} style={{ fontSize: 11, padding: "5px 10px", borderRadius: 6, border: "0.5px solid var(--color-border-danger)", color: "var(--color-text-danger)", background: "transparent", cursor: "pointer" }}>Eliminar</button>
              </div>
            </div>
          ))}
        </div>
      )}

      {modalArchivo && (
        <ArchivoModal
          archivo={modalArchivo.id ? modalArchivo : null}
          onClose={() => setModalArchivo(null)}
          onGuardar={(datos) => modalArchivo.id ? onEditar(modalArchivo, datos) : onCrear(datos)}
        />
      )}
      </div>
    </div>
  );
}

// ─── Pantalla: Respuestas rápidas ────────────────────────────────────────────
// Accesible para cualquier agente (no solo admin) — son plantillas de equipo.
function PantallaRespuestas({ respuestas, onCrear, onEditar, onEliminar, tenantId }) {
  const [modalRespuesta, setModalRespuesta] = useState(null); // null=cerrado, {}=nueva, {...}=editar
  const [verRespuesta, setVerRespuesta] = useState(null); // respuesta completa en vista previa, o null
  const CANAL_LABEL = { whatsapp: "💬 Solo WhatsApp", mail: "✉️ Solo mail", ambos: "💬✉️ WhatsApp y mail" };

  return (
    <div>
      <PageHeader
        titulo="Respuestas rápidas"
        bajada="Plantillas de mensaje que cualquier agente puede usar al contactar un lead por WhatsApp o mail."
        acciones={
          <button
            onClick={() => setModalRespuesta({})}
            style={{ background: C.primary, border: "none", color: "white", borderRadius: 7, padding: "7px 14px", fontSize: 12, fontWeight: 600, cursor: "pointer" }}
          >
            + Nueva respuesta
          </button>
        }
      />
      <div style={{ padding: "1.25rem 1.25rem 2rem" }}>
      {respuestas.length === 0 ? (
        <div style={{ fontSize: 12, color: "var(--color-text-tertiary)", padding: "20px 0" }}>Todavía no hay respuestas rápidas cargadas.</div>
      ) : (
        <div className="rc" style={{ width: "100%", maxWidth: "100%", overflow: "hidden", boxSizing: "border-box" }}>
          {respuestas.map((r, i) => (
            <div
              key={r.id}
              onClick={() => setVerRespuesta(r)}
              style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 14px", borderTop: i === 0 ? "none" : "1px solid var(--color-border-tertiary)", flexWrap: "wrap", cursor: "pointer", minWidth: 0, boxSizing: "border-box" }}
            >
              <div style={{ flex: "1 1 240px", minWidth: 0, maxWidth: "100%", overflow: "hidden", boxSizing: "border-box" }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: "var(--color-text-primary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.titulo}</div>
                <div style={{ fontSize: 12, color: "var(--color-text-tertiary)", marginTop: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {r.mensaje.replace(/\s+/g, " ")}
                </div>
              </div>
              {r.adjunto_url && <div style={{ flex: "0 0 auto", fontSize: 14 }} title={`Adjunto por defecto: ${r.adjunto_nombre || "archivo"}`}>📎</div>}
              <div style={{ flex: "0 0 auto" }}><Badge text={CANAL_LABEL[r.canal] || r.canal} color="blue" /></div>
              <div style={{ display: "flex", gap: 6, flex: "0 0 auto" }}>
                <button onClick={e => { e.stopPropagation(); setModalRespuesta(r); }} style={{ fontSize: 11, padding: "5px 10px", borderRadius: 6, border: "0.5px solid var(--color-border-tertiary)", background: "transparent", cursor: "pointer" }}>Editar</button>
                <button onClick={e => { e.stopPropagation(); onEliminar(r); }} style={{ fontSize: 11, padding: "5px 10px", borderRadius: 6, border: "0.5px solid var(--color-border-danger)", color: "var(--color-text-danger)", background: "transparent", cursor: "pointer" }}>Eliminar</button>
              </div>
            </div>
          ))}
        </div>
      )}

      {verRespuesta && (
        <VerRespuestaModal
          respuesta={verRespuesta}
          onClose={() => setVerRespuesta(null)}
          onEditar={() => { setModalRespuesta(verRespuesta); setVerRespuesta(null); }}
        />
      )}

      {modalRespuesta && (
        <RespuestaModal
          respuesta={modalRespuesta.id ? modalRespuesta : null}
          tenantId={tenantId}
          onClose={() => setModalRespuesta(null)}
          onGuardar={(datos) => modalRespuesta.id ? onEditar(modalRespuesta, datos) : onCrear(datos)}
        />
      )}
      </div>
    </div>
  );
}

// ─── Modal "nuevo estado" ─────────────────────────────────────────────────────
// Sirve tanto para crear un estado nuevo como para editar uno existente
// (nombre, color, SLA). Si `estado` viene con id, es edición.
function EstadoModal({ estado, estados, onClose, onGuardar, onEliminar, tieneLeads }) {
  const [nombre, setNombre] = useState(estado?.nombre || "");
  const [color, setColor] = useState(estado?.color || "#888888");
  const [slaHoras, setSlaHoras] = useState(estado?.sla_horas != null ? String(estado.sla_horas) : "");
  const [destinoVencidoId, setDestinoVencidoId] = useState(estado?.estado_destino_vencido_id ?? "");
  const [requiereConfirmacion, setRequiereConfirmacion] = useState(!!estado?.requiere_confirmacion);
  const [objetivoLabel, setObjetivoLabel] = useState(estado?.objetivo_label || "");
  const [saving, setSaving] = useState(false);
  const [eliminando, setEliminando] = useState(false);
  const esEdicion = !!estado?.id;
  const inp = { width: "100%", boxSizing: "border-box", fontSize: 12, padding: "7px 10px", border: "0.5px solid var(--color-border-secondary)", borderRadius: 6, background: "var(--color-background-primary)", color: "var(--color-text-primary)" };
  // Otros estados disponibles como destino — no puede moverse a sí mismo.
  const opcionesDestino = (estados || []).filter(es => es.id !== estado?.id);

  const guardar = async () => {
    if (!nombre.trim()) return;
    setSaving(true);
    try {
      const slaNum = slaHoras.trim() === "" ? null : Math.max(0, Number(slaHoras));
      await onGuardar({
        nombre: nombre.trim(),
        color,
        sla_horas: slaNum,
        // El destino solo tiene sentido si hay un SLA cargado — si se borra
        // el SLA, se borra también el destino para no dejar configuración huérfana.
        estado_destino_vencido_id: slaNum != null && destinoVencidoId !== "" ? Number(destinoVencidoId) : null,
        requiere_confirmacion: requiereConfirmacion,
        // El label solo tiene sentido si el estado pide confirmar algo — si
        // se destilda, se borra también para no dejar texto huérfano.
        objetivo_label: requiereConfirmacion ? (objetivoLabel.trim() || "Objetivo cumplido") : null,
      });
      onClose();
    } finally { setSaving(false); }
  };

  const eliminar = async () => {
    if (!window.confirm(`¿Eliminar el estado "${estado.nombre}"? Esta acción no se puede deshacer.`)) return;
    setEliminando(true);
    try { await onEliminar(estado.id); onClose(); }
    finally { setEliminando(false); }
  };

  return (
    <LeadsModal title={esEdicion ? "Editar estado del pipeline" : "Nuevo estado del pipeline"} onClose={onClose}>
      <LeadsField label="Nombre">
        <input style={inp} value={nombre} onChange={e => setNombre(e.target.value)} placeholder="Ej: en_seguimiento" autoFocus />
      </LeadsField>
      <LeadsField label="Color">
        <input type="color" value={color} onChange={e => setColor(e.target.value)} style={{ width: 60, height: 34, padding: 2, border: "0.5px solid var(--color-border-secondary)", borderRadius: 6 }} />
      </LeadsField>
      <LeadsField
        label="Tiempo de atención esperado (SLA)"
        hint="Horas que un lead puede estar en este estado antes de considerarse atrasado. Cada lead tiene su propio reloj, contado desde que entró a este estado. Dejalo vacío si este estado no tiene un tiempo límite (ej. ganado, perdido)."
      >
        <input
          type="number" min="0" step="1" style={inp} value={slaHoras}
          onChange={e => setSlaHoras(e.target.value)}
          placeholder="Ej: 24 (sin límite si se deja vacío)"
        />
      </LeadsField>
      {slaHoras.trim() !== "" && (
        <LeadsField
          label="Al vencerse, mover automáticamente a"
          hint="Cuando un lead lleva más horas que el SLA de arriba en este estado, se mueve solo al estado que elijas acá. Si dejás esto vacío, el lead se queda acá marcado en rojo, pero nadie lo mueve por vos."
        >
          <select style={inp} value={destinoVencidoId} onChange={e => setDestinoVencidoId(e.target.value)}>
            <option value="">No mover automáticamente (solo avisar)</option>
            {opcionesDestino.map(es => <option key={es.id} value={es.id}>{es.nombre}</option>)}
          </select>
        </LeadsField>
      )}
      <LeadsField
        label="Tipo de estado"
        hint="Estado de acción: necesito confirmar que hice algo en cada lead (ej. enviar un mensaje) antes de que avance. Estado agrupador: solo junta leads sin objetivo pendiente (ej. Perdido, Ganado) — no muestra botón de confirmación."
      >
        <div style={{ display: "flex", gap: 14 }}>
          <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, cursor: "pointer" }}>
            <input type="radio" checked={requiereConfirmacion} onChange={() => setRequiereConfirmacion(true)} />
            Estado de acción (requiere confirmar)
          </label>
          <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, cursor: "pointer" }}>
            <input type="radio" checked={!requiereConfirmacion} onChange={() => setRequiereConfirmacion(false)} />
            Estado agrupador (sin objetivo)
          </label>
        </div>
      </LeadsField>
      {requiereConfirmacion && (
        <LeadsField
          label="Texto del botón de confirmación"
          hint="Se muestra en cada lead de este estado como botón para marcar que ya cumpliste el objetivo (ej. 'Mensaje enviado', 'Llamada realizada')."
        >
          <input
            style={inp} value={objetivoLabel} onChange={e => setObjetivoLabel(e.target.value)}
            placeholder="Ej: Mensaje enviado"
          />
        </LeadsField>
      )}
      {esEdicion && (
        <div style={{ marginTop: 4 }}>
          {tieneLeads ? (
            <p style={{ fontSize: 11, color: "var(--color-text-tertiary)", margin: 0 }}>
              Este estado tiene leads cargados — para poder eliminarlo, primero movelos a otro estado.
            </p>
          ) : (
            <button
              onClick={eliminar}
              disabled={eliminando}
              style={{ fontSize: 11, padding: "6px 10px", borderRadius: 6, border: "0.5px solid var(--color-border-danger)", color: "var(--color-text-danger)", background: "transparent", cursor: "pointer", opacity: eliminando ? 0.6 : 1 }}
            >
              {eliminando ? "Eliminando…" : "Eliminar este estado"}
            </button>
          )}
        </div>
      )}
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 14 }}>
        <button onClick={onClose} style={{ fontSize: 12, padding: "7px 14px", borderRadius: 6, border: "0.5px solid var(--color-border-tertiary)", background: "transparent", cursor: "pointer" }}>Cancelar</button>
        <button onClick={guardar} disabled={saving || !nombre.trim()} style={{ fontSize: 12, padding: "7px 14px", borderRadius: 6, border: "none", background: C.primary, color: "white", cursor: "pointer", opacity: saving ? 0.6 : 1 }}>
          {saving ? "Guardando…" : esEdicion ? "Guardar cambios" : "Crear estado"}
        </button>
      </div>
    </LeadsModal>
  );
}

// ─── Modal "nuevo lead" (alta manual — consultas que entran por otro canal) ──
function NuevoLeadModal({ agent, agentes, fuentesDisponibles, onClose, onCrear }) {
  const [nombre, setNombre] = useState("");
  const [telefono, setTelefono] = useState("");
  const [email, setEmail] = useState("");
  const [fuente, setFuente] = useState("manual");
  const [emprendimiento, setEmprendimiento] = useState("");
  const [agenteId, setAgenteId] = useState(agent?.id || "");
  const [saving, setSaving] = useState(false);
  const inp = { width: "100%", boxSizing: "border-box", fontSize: 12, padding: "7px 10px", border: "0.5px solid var(--color-border-secondary)", borderRadius: 6, background: "var(--color-background-primary)", color: "var(--color-text-primary)" };

  const crear = async () => {
    if (!nombre.trim()) return;
    setSaving(true);
    try {
      await onCrear({
        nombre: nombre.trim(),
        telefono: telefono.trim() || null,
        email: email.trim() || null,
        fuente: fuente.trim() || "manual",
        emprendimiento: emprendimiento.trim() || null,
        agente_id: agenteId ? Number(agenteId) : null,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <LeadsModal title="Nuevo lead" onClose={onClose}>
      <LeadsField label="Nombre">
        <input style={inp} value={nombre} onChange={e => setNombre(e.target.value)} placeholder="Nombre y apellido" autoFocus />
      </LeadsField>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        <LeadsField label="Teléfono">
          <input style={inp} value={telefono} onChange={e => setTelefono(e.target.value)} placeholder="Ej: 1122334455" />
        </LeadsField>
        <LeadsField label="Email">
          <input style={inp} value={email} onChange={e => setEmail(e.target.value)} placeholder="opcional" />
        </LeadsField>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        <LeadsField label="Fuente" hint="Ej: llamada, whatsapp, referido, oficina...">
          <input style={inp} list="fuentes-existentes" value={fuente} onChange={e => setFuente(e.target.value)} />
          <datalist id="fuentes-existentes">
            {fuentesDisponibles.map(f => <option key={f} value={f} />)}
          </datalist>
        </LeadsField>
        <LeadsField label="Emprendimiento">
          <input style={inp} value={emprendimiento} onChange={e => setEmprendimiento(e.target.value)} placeholder="opcional" />
        </LeadsField>
      </div>
      <LeadsField label="Agente asignado" hint="Por defecto, quien está cargando el lead.">
        <select style={inp} value={agenteId} onChange={e => setAgenteId(e.target.value)}>
          <option value="">Sin agente</option>
          {agentes.map(a => <option key={a.id} value={a.id}>{a.data?.name || `Agente ${a.id}`}</option>)}
        </select>
      </LeadsField>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 8 }}>
        <button onClick={onClose} style={{ fontSize: 12, padding: "7px 14px", borderRadius: 6, border: "0.5px solid var(--color-border-tertiary)", background: "transparent", cursor: "pointer" }}>Cancelar</button>
        <button onClick={crear} disabled={saving || !nombre.trim()} style={{ fontSize: 12, padding: "7px 14px", borderRadius: 6, border: "none", background: C.primary, color: "white", cursor: "pointer", opacity: saving ? 0.6 : 1 }}>
          {saving ? "Creando…" : "Crear lead"}
        </button>
      </div>
    </LeadsModal>
  );
}

function NotaMasivaModal({ cantidad, guardando, onClose, onConfirmar }) {
  const [texto, setTexto] = useState("");
  return (
    <LeadsModal title={`Agregar nota a ${cantidad} lead${cantidad > 1 ? "s" : ""}`} onClose={onClose}>
      <LeadsField label="Nota" hint="Se agrega a la bitácora de cada lead seleccionado, igual que una nota individual.">
        <textarea
          autoFocus
          value={texto}
          onChange={e => setTexto(e.target.value)}
          rows={4}
          style={{ width: "100%", boxSizing: "border-box", fontSize: 12, padding: "8px 10px", border: "0.5px solid var(--color-border-secondary)", borderRadius: 6, background: "var(--color-background-primary)", color: "var(--color-text-primary)", resize: "vertical" }}
          placeholder="Ej: No atendió, reintentar la semana que viene"
        />
      </LeadsField>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 14 }}>
        <button onClick={onClose} style={{ fontSize: 12, padding: "7px 14px", borderRadius: 6, border: "0.5px solid var(--color-border-tertiary)", background: "transparent", cursor: "pointer" }}>Cancelar</button>
        <button
          onClick={() => onConfirmar(texto)}
          disabled={guardando || !texto.trim()}
          style={{ fontSize: 12, padding: "7px 14px", borderRadius: 6, border: "none", background: C.primary, color: "white", cursor: "pointer", opacity: (guardando || !texto.trim()) ? 0.6 : 1 }}
        >
          {guardando ? "Guardando…" : "Agregar nota"}
        </button>
      </div>
    </LeadsModal>
  );
}

// WA-MEJ-12: envío masivo de una plantilla de WhatsApp aprobada a todos los
// leads seleccionados (que tengan teléfono cargado). Mismo endpoint backend
// que la multi-selección de chats en WhatsAppPanel (WA-MEJ-11,
// `/api/whatsapp/send-template-masivo`) — acá solo cambia el origen de los
// destinatarios (leads en vez de conversaciones ya existentes).
function EnviarWhatsAppMasivoModal({ leads, tenantId, backendUrl, estados, enviando, resultado, onClose, onEnviar }) {
  const [plantillas, setPlantillas] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [plantillasSimuladas, setPlantillasSimuladas] = useState(false);
  const [errorCarga, setErrorCarga] = useState(null);
  const [plantillaSel, setPlantillaSel] = useState(null);
  const [vars, setVars] = useState([]);
  // [WA-BUG-05] Link público al archivo del header — mismo criterio que
  // WhatsAppPanel.jsx, se precarga con el que ya esté guardado.
  const [headerMediaUrl, setHeaderMediaUrl] = useState("");
  // [WA-MEJ-32] Estado del pipeline al que mover, después del envío, solo
  // a los leads a los que la plantilla salió bien — opcional, "" = no
  // mover a ninguno (comportamiento de antes).
  const [estadoDestinoId, setEstadoDestinoId] = useState("");

  const conTelefono = leads.filter(l => (l.telefono || "").replace(/\D/g, "").length >= 8);
  const sinTelefono = leads.length - conTelefono.length;

  useEffect(() => {
    let activo = true;
    (async () => {
      try {
        const data = await obtenerPlantillasWhatsApp({ tenantId, backendUrl });
        if (!activo) return;
        setPlantillas(data.plantillas || []);
        setPlantillasSimuladas(!!data.simulado);
      } catch (e) {
        if (activo) setErrorCarga(e.message);
      } finally {
        if (activo) setCargando(false);
      }
    })();
    return () => { activo = false; };
  }, [tenantId, backendUrl]);

  const seleccionar = (valor) => {
    const [name, language] = valor.split("__");
    const t = (plantillas || []).find(p => p.name === name && p.language === language);
    setPlantillaSel(t || null);
    setVars(t ? Array(t.body.variables).fill("") : []);
    setHeaderMediaUrl(t?.header?.mediaUrlGuardada || "");
  };

  const inp = { width: "100%", boxSizing: "border-box", fontSize: 12, padding: "7px 10px", border: "0.5px solid var(--color-border-secondary)", borderRadius: 6, background: "var(--color-background-primary)", color: "var(--color-text-primary)", marginBottom: 8 };

  return (
    <LeadsModal title={`Enviar WhatsApp a ${leads.length} lead${leads.length > 1 ? "s" : ""}`} onClose={onClose}>
      {sinTelefono > 0 && (
        <div style={{ fontSize: 11, color: "#b45309", marginBottom: 8 }}>
          ⚠️ {sinTelefono} de los seleccionados no tiene teléfono cargado y va a quedar afuera del envío.
        </div>
      )}
      {resultado ? (
        <div style={{ fontSize: 12, color: "var(--color-text-primary)" }}>
          Enviado a {resultado.enviados} de {resultado.total} contacto{resultado.total > 1 ? "s" : ""}
          {resultado.fallidos > 0 ? ` — ${resultado.fallidos} fallidos` : ""}.
          {/* [WA-MEJ-32] Solo se informan acá los que efectivamente se
              movieron — puede ser menor a `enviados` si algún lead ya
              estaba en ese estado, o si falló puntualmente el cambio. */}
          {resultado.movidos > 0 && (
            <div style={{ marginTop: 4 }}>
              {resultado.movidos} lead{resultado.movidos > 1 ? "s" : ""} movido{resultado.movidos > 1 ? "s" : ""} a "{resultado.estadoDestinoNombre}".
            </div>
          )}
        </div>
      ) : (
        <>
          {cargando && <div style={{ fontSize: 12, color: "var(--color-text-tertiary)" }}>Cargando plantillas…</div>}
          {errorCarga && <div style={{ fontSize: 12, color: "#991b1b" }}>No se pudieron traer las plantillas: {errorCarga}</div>}
          {!cargando && plantillas && plantillas.length === 0 && (
            <div style={{ fontSize: 12, color: "#991b1b" }}>No hay plantillas aprobadas todavía.</div>
          )}
          {!cargando && plantillas && plantillas.length > 0 && (
            <>
              {plantillasSimuladas && (
                <div style={{ fontSize: 11, color: "#b45309", marginBottom: 8 }}>
                  ⚠️ Modo prueba: plantillas simuladas (falta cargar credenciales de Meta en Render).
                </div>
              )}
              <LeadsField label="Plantilla" hint="Se le manda la misma plantilla, con las mismas variables, a todos los seleccionados.">
                <select style={inp} value={plantillaSel ? `${plantillaSel.name}__${plantillaSel.language}` : ""} onChange={e => seleccionar(e.target.value)} autoFocus>
                  <option value="">Elegir plantilla…</option>
                  {plantillas.map(p => (
                    <option key={`${p.name}__${p.language}`} value={`${p.name}__${p.language}`}>{p.name} ({p.language})</option>
                  ))}
                </select>
              </LeadsField>
              {plantillaSel && Array.from({ length: plantillaSel.body.variables }).map((_, i) => (
                <LeadsField key={i} label={`Variable {{${i + 1}}}`}>
                  <input
                    style={inp}
                    value={vars[i] || ""}
                    onChange={e => setVars(prev => { const next = [...prev]; next[i] = e.target.value; return next; })}
                    placeholder="Igual para todos los destinatarios"
                  />
                </LeadsField>
              ))}
              {plantillaSel?.header?.mediaHandle && (
                <LeadsField label={`Link público del header (${plantillaSel.header.formato.toLowerCase()})`} hint="Se guarda solo — la próxima vez que uses esta plantilla se precarga.">
                  <input
                    style={inp}
                    value={headerMediaUrl}
                    onChange={e => setHeaderMediaUrl(e.target.value)}
                    placeholder="https://..."
                  />
                </LeadsField>
              )}
              {plantillaSel && (
                <div style={{ fontSize: 11, color: "var(--color-text-tertiary)", background: "var(--color-background-secondary)", borderRadius: 6, padding: 8, marginBottom: 8, whiteSpace: "pre-wrap" }}>
                  {vars.reduce((txt, v, i) => txt.replace(`{{${i + 1}}}`, v || `{{${i + 1}}}`), plantillaSel.body.texto)}
                </div>
              )}
              {/* [WA-MEJ-32] Opcional — solo mueve a los que la plantilla
                  salió bien (confirmado por el backend en `detalle`, no por
                  la selección original). "No cambiar estado" es el default,
                  mismo comportamiento que había antes de este cambio. */}
              <LeadsField label="Al terminar, mover a estado (opcional)" hint="Solo se mueven los leads a los que la plantilla se mandó bien — no los que fallaron.">
                <select style={inp} value={estadoDestinoId} onChange={e => setEstadoDestinoId(e.target.value)}>
                  <option value="">No cambiar estado</option>
                  {estados.map(es => <option key={es.id} value={es.id}>{es.nombre}</option>)}
                </select>
              </LeadsField>
            </>
          )}
        </>
      )}
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 8 }}>
        <button onClick={onClose} style={{ fontSize: 12, padding: "7px 14px", borderRadius: 6, border: "0.5px solid var(--color-border-tertiary)", background: "transparent", cursor: "pointer" }}>
          {resultado ? "Cerrar" : "Cancelar"}
        </button>
        {!resultado && (
          <button
            onClick={() => onEnviar(plantillaSel, vars, conTelefono, headerMediaUrl, estadoDestinoId ? Number(estadoDestinoId) : null)}
            disabled={enviando || !plantillaSel || (plantillaSel.body.variables > 0 && vars.some(v => !v.trim())) || (plantillaSel?.header?.mediaHandle && !headerMediaUrl.trim()) || conTelefono.length === 0}
            style={{ fontSize: 12, padding: "7px 14px", borderRadius: 6, border: "none", background: C.primary, color: "white", cursor: "pointer", opacity: (enviando || !plantillaSel) ? 0.6 : 1 }}
          >
            {enviando ? "Enviando…" : `Enviar a ${conTelefono.length}`}
          </button>
        )}
      </div>
    </LeadsModal>
  );
}

function CambioEstadoMasivoModal({ cantidad, estados, guardando, onClose, onConfirmar }) {
  const [estadoId, setEstadoId] = useState("");
  const inp = { width: "100%", boxSizing: "border-box", fontSize: 12, padding: "7px 10px", border: "0.5px solid var(--color-border-secondary)", borderRadius: 6, background: "var(--color-background-primary)", color: "var(--color-text-primary)" };

  return (
    <LeadsModal title={`Cambiar estado de ${cantidad} lead${cantidad > 1 ? "s" : ""}`} onClose={onClose}>
      <LeadsField label="Nuevo estado" hint="Se va a aplicar a todos los leads seleccionados y queda registrado en la bitácora de cada uno.">
        <select style={inp} value={estadoId} onChange={e => setEstadoId(e.target.value)} autoFocus>
          <option value="">Elegir estado…</option>
          {estados.map(es => <option key={es.id} value={es.id}>{es.nombre}</option>)}
        </select>
      </LeadsField>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 8 }}>
        <button onClick={onClose} style={{ fontSize: 12, padding: "7px 14px", borderRadius: 6, border: "0.5px solid var(--color-border-tertiary)", background: "transparent", cursor: "pointer" }}>Cancelar</button>
        <button
          onClick={() => onConfirmar(Number(estadoId))}
          disabled={guardando || !estadoId}
          style={{ fontSize: 12, padding: "7px 14px", borderRadius: 6, border: "none", background: C.primary, color: "white", cursor: "pointer", opacity: (guardando || !estadoId) ? 0.6 : 1 }}
        >
          {guardando ? "Aplicando…" : "Aplicar a todos"}
        </button>
      </div>
    </LeadsModal>
  );
}


// ─── Modal de detalle de una unidad — ver los 4 tramos de precio y cambiar estado
function UnidadDetailModal({ unidad, leads = [], extras = [], onClose, onGuardar }) {
  const [estado, setEstado] = useState(unidad.estado);
  const [nota, setNota] = useState(unidad.nota || "");
  const [leadId, setLeadId] = useState(unidad.lead_id || "");
  const [cocheraCubierta, setCocheraCubierta] = useState(!!unidad.cochera_cubierta);
  const [cocheraSemicubierta, setCocheraSemicubierta] = useState(!!unidad.cochera_semicubierta);
  const [baulera, setBaulera] = useState(!!unidad.baulera);
  // `extrasTramo` (nombre de columna en Supabase, sin cambios) ahora es el
  // tramo de precio elegido para TODA la operación — precio de la unidad
  // (cuota) y cotización de cochera/baulera, unificados en un solo selector
  // (Fase 9.7). `anticipoPct` es el % de anticipo usado para calcular la
  // cuota — default 35%, pero editable porque puede variar por operación.
  const [tramoElegido, setTramoElegido] = useState(unidad.extras_tramo || "lanz20");
  const [anticipoPct, setAnticipoPct] = useState(unidad.anticipo_pct ?? ANTICIPO_DEFAULT);
  const [guardando, setGuardando] = useState(false);

  const fmtUsd = (n) => n == null ? "—" : `U$ ${Math.round(n).toLocaleString("es-AR")}`;
  const anticipoNum = Number(anticipoPct) || 0;
  const tramos = TRAMOS_PRECIO.map(t => ({
    key: t.key, label: t.label, total: precioUnidad(unidad, t.key), m2: precioM2Unidad(unidad, t.key),
  }));

  // Precio de referencia de cada extra según el tramo elegido (antes quedaba
  // fijo en -20%; ahora es el mismo tramo que se usa para la cuota de la
  // unidad, y se guarda en `extras_tramo` para que quede registrado con qué
  // precio se cotizó todo — unidad + cochera/baulera).
  const tramoExtraLabel = TRAMOS_PRECIO.find(t => t.key === tramoElegido)?.label || "";
  const precioExtra = (item) => {
    const e = extras.find(x => x.item === item);
    return e ? fmtUsd(precioExtraTramo(e, tramoElegido)) : null;
  };
  const cuotaElegida = calcularCuota(precioUnidad(unidad, tramoElegido), anticipoNum);

  const puedeAsociarLead = estado === "reservado" || estado === "vendido";

  const guardar = async () => {
    setGuardando(true);
    try {
      await onGuardar({
        estado,
        nota: nota.trim() || null,
        leadId: puedeAsociarLead && leadId ? Number(leadId) : null,
        cocheraCubierta: puedeAsociarLead && cocheraCubierta,
        cocheraSemicubierta: puedeAsociarLead && cocheraSemicubierta,
        baulera: puedeAsociarLead && baulera,
        extrasTramo: puedeAsociarLead ? tramoElegido : null,
        anticipoPct: puedeAsociarLead ? anticipoNum : null,
      });
      onClose();
    } finally { setGuardando(false); }
  };

  return (
    <LeadsModal title={`${unidad.uf} — ${unidad.tipo}`} onClose={onClose}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 12, fontSize: 12, color: "var(--color-text-secondary)" }}>
        <span>{unidad.edificio}</span>·
        <span>{unidad.piso === 0 ? "Planta baja" : `Piso ${unidad.piso}`}</span>·
        <span>{unidad.vista}</span>·
        <span>{unidad.m2_totales} m² propios ({unidad.m2_cub} cub. + {unidad.m2_balcon} balcón{unidad.m2_jardin ? ` + ${unidad.m2_jardin} jardín` : ""})</span>
      </div>

      <div style={{ overflowX: "auto", marginBottom: 14 }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
          <thead>
            <tr style={{ borderBottom: "1px solid var(--color-border-tertiary)" }}>
              <th style={{ textAlign: "left", padding: "5px 6px", fontWeight: 600, color: "var(--color-text-tertiary)" }}>Tramo</th>
              <th style={{ textAlign: "right", padding: "5px 6px", fontWeight: 600, color: "var(--color-text-tertiary)" }}>Total</th>
              <th style={{ textAlign: "right", padding: "5px 6px", fontWeight: 600, color: "var(--color-text-tertiary)" }}>U$/m²</th>
              <th style={{ textAlign: "right", padding: "5px 6px", fontWeight: 600, color: "var(--color-text-tertiary)" }}>Cuota</th>
            </tr>
          </thead>
          <tbody>
            {tramos.map(t => (
              <tr key={t.label} style={{ borderBottom: "1px solid var(--color-border-tertiary)", background: t.key === tramoElegido ? "var(--color-background-secondary)" : "transparent" }}>
                <td style={{ padding: "5px 6px", color: "var(--color-text-primary)", fontWeight: t.key === tramoElegido ? 700 : 400 }}>{t.label}</td>
                <td style={{ padding: "5px 6px", textAlign: "right", fontWeight: 600 }}>{fmtUsd(t.total)}</td>
                <td style={{ padding: "5px 6px", textAlign: "right", color: "var(--color-text-tertiary)" }}>{fmtUsd(t.m2)}</td>
                <td style={{ padding: "5px 6px", textAlign: "right", color: "var(--color-text-tertiary)" }}>{fmtUsd(calcularCuota(t.total, anticipoNum))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div style={{ fontSize: 11, color: "var(--color-text-tertiary)", marginBottom: 14 }}>
        {CUOTAS_FIJAS} cuotas fijas en USD, anticipo del {anticipoNum}% (por defecto {ANTICIPO_DEFAULT}%, ajustable abajo al reservar/vender) — lista 25/2/26. "Lanzamiento -20%" es el valor que se usa como "valor de pozo" en las respuestas rápidas.
      </div>

      <LeadsField label="Estado">
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {Object.keys(ESTADO_UNIDAD_LABEL).map(e => (
            <button
              key={e}
              onClick={() => setEstado(e)}
              style={{
                fontSize: 12, padding: "7px 12px", borderRadius: 7, cursor: "pointer",
                border: estado === e ? `1.5px solid ${ESTADO_UNIDAD_STYLE[e].fg}` : "0.5px solid var(--color-border-tertiary)",
                background: estado === e ? ESTADO_UNIDAD_STYLE[e].bg : "transparent",
                color: estado === e ? ESTADO_UNIDAD_STYLE[e].fg : "var(--color-text-secondary)",
                fontWeight: estado === e ? 700 : 400,
              }}
            >
              {ESTADO_UNIDAD_LABEL[e]}
            </button>
          ))}
        </div>
      </LeadsField>

      {puedeAsociarLead && (
        <>
          <LeadsField label="Lead (opcional)" hint="A quién se le reservó o vendió — para cruzar después qué unidad le corresponde a cada lead.">
            <select
              style={{ width: "100%", boxSizing: "border-box", fontSize: 12, padding: "7px 10px", border: "0.5px solid var(--color-border-secondary)", borderRadius: 6, background: "var(--color-background-primary)", color: "var(--color-text-primary)" }}
              value={leadId}
              onChange={e => setLeadId(e.target.value)}
            >
              <option value="">Sin lead asociado</option>
              {leads.map(l => <option key={l.id} value={l.id}>{l.nombre || `Lead #${l.id}`}</option>)}
            </select>
          </LeadsField>

          <LeadsField label="Precio y anticipo de la operación" hint="El anticipo es un paso necesario para iniciar la operación y se aplica siempre (incluso si elegís 'Precio lista'). Por defecto 35%, pero puede variar — se guarda junto al tramo elegido para que quede registrado con qué condiciones se cotizó.">
            <div style={{ display: "flex", flexWrap: "wrap", gap: 14, marginBottom: 8 }}>
              <div>
                <span style={{ fontSize: 11, color: "var(--color-text-tertiary)", display: "block", marginBottom: 3 }}>Precio de lanzamiento elegido</span>
                <select
                  value={tramoElegido}
                  onChange={e => setTramoElegido(e.target.value)}
                  style={{ fontSize: 12, padding: "5px 8px", border: "0.5px solid var(--color-border-secondary)", borderRadius: 6, background: "var(--color-background-primary)", color: "var(--color-text-primary)" }}
                >
                  {TRAMOS_PRECIO.map(t => <option key={t.key} value={t.key}>{t.label}</option>)}
                </select>
              </div>
              <div>
                <span style={{ fontSize: 11, color: "var(--color-text-tertiary)", display: "block", marginBottom: 3 }}>Anticipo %</span>
                <input
                  type="number" min="0" max="100" step="1"
                  value={anticipoPct}
                  onChange={e => setAnticipoPct(e.target.value)}
                  style={{ fontSize: 12, padding: "5px 8px", width: 70, boxSizing: "border-box", border: "0.5px solid var(--color-border-secondary)", borderRadius: 6, background: "var(--color-background-primary)", color: "var(--color-text-primary)" }}
                />
              </div>
            </div>
            <div style={{ fontSize: 12, color: "var(--color-text-secondary)" }}>
              Cuota estimada: <strong>{fmtUsd(cuotaElegida)}</strong> por mes ({CUOTAS_FIJAS} cuotas fijas en USD, sobre {tramoExtraLabel.toLowerCase()}).
            </div>
          </LeadsField>

          <LeadsField label="Cochera / baulera" hint="No están ligadas a una UF — el interesado puede pagarlas aparte de la unidad, cotizadas al mismo tramo elegido arriba.">
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {[
                { checked: cocheraCubierta, set: setCocheraCubierta, label: "Cochera cubierta", precio: precioExtra("cochera_cubierta") },
                { checked: cocheraSemicubierta, set: setCocheraSemicubierta, label: "Cochera semicubierta", precio: precioExtra("cochera_semicubierta") },
                { checked: baulera, set: setBaulera, label: "Baulera", precio: precioExtra("baulera") },
              ].map(op => (
                <label key={op.label} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, cursor: "pointer" }}>
                  <input type="checkbox" checked={op.checked} onChange={e => op.set(e.target.checked)} style={{ width: 15, height: 15, cursor: "pointer" }} />
                  <span style={{ color: "var(--color-text-primary)" }}>{op.label}</span>
                  {op.precio && <span style={{ fontSize: 11, color: "var(--color-text-tertiary)" }}>{op.precio} ({tramoExtraLabel})</span>}
                </label>
              ))}
            </div>
          </LeadsField>
        </>
      )}

      <LeadsField label="Nota (opcional)" hint="Por ejemplo a nombre de quién quedó reservada, o hasta cuándo.">
        <textarea
          style={{ width: "100%", boxSizing: "border-box", fontSize: 12, padding: "7px 10px", border: "0.5px solid var(--color-border-secondary)", borderRadius: 6, background: "var(--color-background-primary)", color: "var(--color-text-primary)", minHeight: 60, resize: "vertical", fontFamily: "inherit" }}
          value={nota}
          onChange={e => setNota(e.target.value)}
        />
      </LeadsField>

      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 14 }}>
        <button onClick={onClose} style={{ fontSize: 12, padding: "7px 14px", borderRadius: 6, border: "0.5px solid var(--color-border-tertiary)", background: "transparent", cursor: "pointer" }}>Cancelar</button>
        <button
          onClick={guardar}
          disabled={guardando}
          style={{ fontSize: 12, padding: "7px 14px", borderRadius: 6, border: "none", background: C.primary, color: "white", cursor: "pointer", opacity: guardando ? 0.6 : 1 }}
        >
          {guardando ? "Guardando…" : "Guardar"}
        </button>
      </div>
    </LeadsModal>
  );
}

// ─── Fila de una unidad dentro de la tabla de un grupo (edificio · piso) ────
// Reemplaza a la vieja UnidadCard en grilla (Fase 9.6): ahora cada unidad es
// una <tr>, mismo criterio visual que la tabla "Cochera y baulera — precios
// de referencia" de PanelExtras — encabezado de columnas arriba, una fila
// por ítem, sin agrupar varias unidades en un bloque/tarjeta.
function UnidadFila({ unidad, onClick, seleccionable, seleccionada, onToggleSeleccion, tramoKey = "lanz20" }) {
  const st = ESTADO_UNIDAD_STYLE[unidad.estado];
  const extras = [unidad.cochera_cubierta && "🚗 cub.", unidad.cochera_semicubierta && "🚗 semicub.", unidad.baulera && "📦 baulera"].filter(Boolean);
  const td = { padding: "7px 8px", verticalAlign: "middle" };
  const fmt = (n) => n == null ? "—" : `U$ ${Math.round(n).toLocaleString("es-AR")}`;
  const anticipoPct = unidad.anticipo_pct ?? ANTICIPO_DEFAULT;
  const precioTramo = precioUnidad(unidad, tramoKey);
  const cuota = calcularCuota(precioTramo, anticipoPct);
  return (
    <tr
      onClick={() => (seleccionable ? onToggleSeleccion(unidad) : onClick())}
      style={{
        borderBottom: "1px solid var(--color-border-tertiary)",
        borderLeft: `3px solid ${st.fg}`,
        cursor: "pointer",
        background: seleccionada ? "var(--color-background-secondary)" : "transparent",
      }}
    >
      {seleccionable && (
        <td style={{ ...td, width: 24 }}>
          <input
            type="checkbox"
            checked={!!seleccionada}
            onChange={e => { e.stopPropagation(); onToggleSeleccion(unidad); }}
            onClick={e => e.stopPropagation()}
            style={{ width: 15, height: 15, cursor: "pointer" }}
          />
        </td>
      )}
      <td style={{ ...td, fontWeight: 700, color: "var(--color-text-primary)", whiteSpace: "nowrap" }}>{unidad.uf}</td>
      <td style={{ ...td, color: "var(--color-text-secondary)", whiteSpace: "nowrap" }}>{unidad.tipo}</td>
      <td style={{ ...td, color: "var(--color-text-tertiary)", whiteSpace: "nowrap" }}>{unidad.vista}</td>
      <td style={{ ...td, color: "var(--color-text-tertiary)", textAlign: "right", whiteSpace: "nowrap" }}>{unidad.m2_totales} m²</td>
      <td style={{ ...td, color: "var(--color-text-secondary)", textAlign: "right", whiteSpace: "nowrap" }}>{fmt(precioUnidad(unidad, "precio_lista"))}</td>
      <td style={{ ...td, color: "var(--color-text-tertiary)", textAlign: "right", whiteSpace: "nowrap", fontSize: 11 }}>{fmt(precioM2Unidad(unidad, "precio_lista"))}</td>
      <td style={{ ...td, fontWeight: 600, color: "var(--color-text-primary)", textAlign: "right", whiteSpace: "nowrap" }}>{fmt(precioTramo)}</td>
      <td style={{ ...td, color: "var(--color-text-tertiary)", textAlign: "right", whiteSpace: "nowrap", fontSize: 11 }}>{fmt(precioM2Unidad(unidad, tramoKey))}</td>
      <td style={{ ...td, fontWeight: 600, color: C.primary, textAlign: "right", whiteSpace: "nowrap" }}>{fmt(cuota)}</td>
      <td style={{ ...td, textAlign: "center" }}>
        <StatusBadge
          text={ESTADO_UNIDAD_LABEL[unidad.estado]}
          tone={unidad.estado === "disponible" ? "green" : unidad.estado === "reservado" ? "gold" : "neutral"}
        />
      </td>
      <td style={{ ...td, color: "var(--color-text-tertiary)", fontSize: 11, whiteSpace: "nowrap" }}>{extras.join(" · ")}</td>
    </tr>
  );
}

// ─── Pantalla: Unidades / Lista de precios ───────────────────────────────────
// Modal para elegir formato de exportación (Excel/PDF) y tramo de precio.
function ExportUnidadesModal({ cantidad, onClose, onExportar }) {
  const [tramo, setTramo] = useState("lanz20");
  // % de anticipo a calcular en el export — uno o varios de los 10/20/35%
  // por defecto. Empieza con el 35% tildado (mismo comportamiento que antes
  // del cambio), pero se puede sumar o sacar cualquiera de los tres.
  const [pcts, setPcts] = useState(() => new Set([ANTICIPO_DEFAULT]));
  const [exportando, setExportando] = useState(null); // "excel" | "pdf" | null

  const togglePct = (pct) => {
    setPcts(prev => {
      const next = new Set(prev);
      next.has(pct) ? next.delete(pct) : next.add(pct);
      return next;
    });
  };

  const pctsOrdenados = [...pcts].sort((a, b) => a - b);
  const sinPcts = pctsOrdenados.length === 0;

  const ir = async (formato) => {
    if (sinPcts) return;
    setExportando(formato);
    try { await onExportar(formato, tramo, pctsOrdenados); onClose(); }
    catch (e) { alert("Error al exportar: " + e.message); }
    finally { setExportando(null); }
  };

  const chipPct = (pct) => {
    const activo = pcts.has(pct);
    const color = ANTICIPO_GRUPO_COLOR[pct];
    return {
      fontSize: 12, fontWeight: 600, padding: "6px 12px", borderRadius: 20, cursor: "pointer",
      border: activo ? `1.5px solid rgb(${color.fg.join(",")})` : "0.5px solid var(--color-border-tertiary)",
      background: activo ? `rgb(${color.bg.join(",")})` : "transparent",
      color: activo ? `rgb(${color.fg.join(",")})` : "var(--color-text-secondary)",
    };
  };

  return (
    <LeadsModal title={`Exportar ${cantidad} unidad${cantidad === 1 ? "" : "es"}`} onClose={onClose}>
      <LeadsField label="Tramo de precio a incluir">
        <select
          style={{ width: "100%", boxSizing: "border-box", fontSize: 12, padding: "7px 10px", border: "0.5px solid var(--color-border-secondary)", borderRadius: 6, background: "var(--color-background-primary)", color: "var(--color-text-primary)" }}
          value={tramo}
          onChange={e => setTramo(e.target.value)}
        >
          {TRAMOS_PRECIO.map(t => <option key={t.key} value={t.key}>{t.label}</option>)}
        </select>
      </LeadsField>
      <LeadsField label="% de anticipo a calcular" hint="Se aplica igual a todas las unidades, sin importar su estado. Elegí uno o varios — si elegís más de uno, cada uno arma su propio grupo de columnas (Anticipo, Saldo restante, Cuota) bien diferenciado por color.">
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {ANTICIPOS_PCT_OPCIONES.map(pct => (
            <span key={pct} onClick={() => togglePct(pct)} style={chipPct(pct)}>{pct}%</span>
          ))}
        </div>
        {sinPcts && (
          <p style={{ fontSize: 11, color: "#dc2626", margin: "6px 0 0" }}>Elegí al menos un % de anticipo.</p>
        )}
      </LeadsField>
      <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
        <button
          onClick={() => ir("excel")}
          disabled={!!exportando || sinPcts}
          style={{ flex: 1, fontSize: 12, padding: "9px 14px", borderRadius: 7, border: "none", background: "#16a34a", color: "white", cursor: "pointer", opacity: (exportando || sinPcts) ? 0.6 : 1 }}
        >
          {exportando === "excel" ? "Generando…" : "📊 Excel"}
        </button>
        <button
          onClick={() => ir("pdf")}
          disabled={!!exportando || sinPcts}
          style={{ flex: 1, fontSize: 12, padding: "9px 14px", borderRadius: 7, border: "none", background: "#dc2626", color: "white", cursor: "pointer", opacity: (exportando || sinPcts) ? 0.6 : 1 }}
        >
          {exportando === "pdf" ? "Generando…" : "📄 PDF"}
        </button>
      </div>
    </LeadsModal>
  );
}

// ─── Panel informativo (no editable): precios de referencia de cochera y
// baulera — se pagan aparte de la unidad, no tienen código individual.
function PanelExtras({ extras }) {
  const [abierto, setAbierto] = useState(false);
  if (!extras || !extras.length) return null;
  const fmtUsd = (n) => n == null ? "—" : `U$ ${Math.round(n).toLocaleString("es-AR")}`;
  return (
    <div style={{ border: "0.5px solid var(--color-border-tertiary)", borderRadius: 12, overflow: "hidden", marginBottom: 16 }}>
      <button
        onClick={() => setAbierto(v => !v)}
        style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between", padding: "10px 14px", border: "none", background: "var(--color-background-secondary)", cursor: "pointer", textAlign: "left" }}
      >
        <span style={{ fontSize: 12, fontWeight: 700, color: "var(--color-text-primary)" }}>🚗 Cochera y baulera — precios de referencia</span>
        <span style={{ fontSize: 14, transform: abierto ? "rotate(90deg)" : "none", transition: "transform 0.12s" }}>›</span>
      </button>
      {abierto && (
        <div style={{ padding: 10, overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
            <thead>
              <tr style={{ borderBottom: "1px solid var(--color-border-tertiary)" }}>
                <th style={{ textAlign: "left", padding: "5px 6px", color: "var(--color-text-tertiary)" }}>Ítem</th>
                <th style={{ textAlign: "right", padding: "5px 6px", color: "var(--color-text-tertiary)" }}>Lista</th>
                <th style={{ textAlign: "right", padding: "5px 6px", color: "var(--color-text-tertiary)" }}>-10%</th>
                <th style={{ textAlign: "right", padding: "5px 6px", color: "var(--color-text-tertiary)" }}>-15%</th>
                <th style={{ textAlign: "right", padding: "5px 6px", color: "var(--color-text-tertiary)" }}>-20%</th>
              </tr>
            </thead>
            <tbody>
              {extras.map(x => (
                <tr key={x.id} style={{ borderBottom: "1px solid var(--color-border-tertiary)" }}>
                  <td style={{ padding: "5px 6px" }}>{x.label}</td>
                  <td style={{ padding: "5px 6px", textAlign: "right" }}>{fmtUsd(precioExtraTramo(x, "precio_lista"))}</td>
                  <td style={{ padding: "5px 6px", textAlign: "right" }}>{fmtUsd(precioExtraTramo(x, "lanz10"))}</td>
                  <td style={{ padding: "5px 6px", textAlign: "right" }}>{fmtUsd(precioExtraTramo(x, "lanz15"))}</td>
                  <td style={{ padding: "5px 6px", textAlign: "right", fontWeight: 600 }}>{fmtUsd(precioExtraTramo(x, "lanz20"))}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div style={{ fontSize: 11, color: "var(--color-text-tertiary)", marginTop: 6 }}>
            No están ligadas a una UF — el interesado puede pagarlas aparte de la unidad. La preferencia por lead se carga desde el detalle de cada unidad reservada/vendida.
          </div>
        </div>
      )}
    </div>
  );
}

function PantallaUnidades({ unidades, leads, extras, onCambiarEstado, notify }) {
  const [filtEdificio, setFiltEdificio] = useState("");
  const [filtPiso, setFiltPiso] = useState("");
  const [filtTipo, setFiltTipo] = useState("");
  const [filtVista, setFiltVista] = useState("");
  const [filtEstados, setFiltEstados] = useState(() => new Set()); // vacío = todos
  const [filtAmbientes, setFiltAmbientes] = useState("");
  const [tramoPrecio, setTramoPrecio] = useState("lanz20");
  const [precioMin, setPrecioMin] = useState("");
  const [precioMax, setPrecioMax] = useState("");
  const [busqueda, setBusqueda] = useState("");
  const [colapsados, setColapsados] = useState(() => new Set());
  const [unidadActiva, setUnidadActiva] = useState(null);
  const [modoSeleccion, setModoSeleccion] = useState(false);
  const [seleccionadas, setSeleccionadas] = useState(() => new Set());
  const [modalExport, setModalExport] = useState(false);

  const edificios = useMemo(() => [...new Set(unidades.map(u => u.edificio))].sort(), [unidades]);
  const pisos = useMemo(() => [...new Set(unidades.map(u => u.piso))].sort((a, b) => a - b), [unidades]);
  const tipos = useMemo(() => [...new Set(unidades.map(u => u.tipo))].sort(), [unidades]);
  const vistas = useMemo(() => [...new Set(unidades.map(u => u.vista))].sort(), [unidades]);
  const ambientesDisponibles = useMemo(() => [...new Set(unidades.map(u => ambientesDe(u.tipo)).filter(a => a != null))].sort((a, b) => a - b), [unidades]);

  const toggleFiltEstado = (e) => {
    setFiltEstados(prev => {
      const next = new Set(prev);
      next.has(e) ? next.delete(e) : next.add(e);
      return next;
    });
  };

  const filtradas = useMemo(() => unidades.filter(u => {
    if (filtEdificio && u.edificio !== filtEdificio) return false;
    if (filtPiso !== "" && String(u.piso) !== filtPiso) return false;
    if (filtTipo && u.tipo !== filtTipo) return false;
    if (filtVista && u.vista !== filtVista) return false;
    if (filtEstados.size > 0 && !filtEstados.has(u.estado)) return false;
    if (filtAmbientes !== "" && ambientesDe(u.tipo) !== Number(filtAmbientes)) return false;
    if (busqueda && !u.uf.toLowerCase().includes(busqueda.toLowerCase())) return false;
    const precio = precioUnidad(u, tramoPrecio);
    if (precioMin !== "" && (precio == null || precio < Number(precioMin))) return false;
    if (precioMax !== "" && (precio == null || precio > Number(precioMax))) return false;
    return true;
  }), [unidades, filtEdificio, filtPiso, filtTipo, filtVista, filtEstados, filtAmbientes, busqueda, tramoPrecio, precioMin, precioMax]);

  const grupos = useMemo(() => {
    const m = new Map();
    filtradas.forEach(u => {
      const key = `${u.edificio}|${u.piso}`;
      if (!m.has(key)) m.set(key, { edificio: u.edificio, piso: u.piso, unidades: [] });
      m.get(key).unidades.push(u);
    });
    return [...m.values()].sort((a, b) => a.edificio.localeCompare(b.edificio) || a.piso - b.piso);
  }, [filtradas]);

  const toggleGrupo = (key) => {
    setColapsados(prev => {
      const next = new Set(prev);
      next.has(key) ? next.delete(key) : next.add(key);
      return next;
    });
  };

  const contador = (lista) => {
    const c = { disponible: 0, reservado: 0, vendido: 0 };
    lista.forEach(u => { c[u.estado]++; });
    return c;
  };

  const toggleSeleccion = (unidad) => {
    setSeleccionadas(prev => {
      const next = new Set(prev);
      next.has(unidad.id) ? next.delete(unidad.id) : next.add(unidad.id);
      return next;
    });
  };
  const seleccionarVisibles = () => setSeleccionadas(prev => { const next = new Set(prev); filtradas.forEach(u => next.add(u.id)); return next; });
  const limpiarSeleccion = () => setSeleccionadas(new Set());
  const salirModoSeleccion = () => { setModoSeleccion(false); limpiarSeleccion(); };

  // Ids de lo que los filtros activos dejan ver ahora mismo. `seleccionadas`
  // es un Set que solo crece con el tiempo (podés tildar cosas, cambiar de
  // filtro, y lo tildado sigue tildado aunque ya no se vea) — por eso, para
  // exportar, hay que cruzarlo con `filtradas`: si hay filtros activos
  // (edificio, piso, tipo, vista, estado, ambientes, búsqueda o rango de
  // precio), solo se exporta lo tildado que TAMBIÉN matchea esos filtros.
  // Si no hay ningún filtro activo, `filtradas` = todas las unidades, así
  // que el comportamiento no cambia.
  const filtradasIds = useMemo(() => new Set(filtradas.map(u => u.id)), [filtradas]);
  const unidadesSeleccionadas = useMemo(
    () => unidades.filter(u => seleccionadas.has(u.id) && filtradasIds.has(u.id)),
    [unidades, seleccionadas, filtradasIds]
  );
  // Cuántas de las tildadas quedan afuera del export por no matchear el
  // filtro actual — para poder avisarlo en la UI y que no sea sorpresa.
  const seleccionadasFueraDeFiltro = seleccionadas.size - unidadesSeleccionadas.length;

  const exportar = async (formato, tramoKey, anticipoPcts) => {
    // Nunca exportar en silencio datos que no se pueden calcular: si alguna
    // unidad no vendida no tiene precio de lista o superficie válidos, sus
    // precios saldrían vacíos — se avisa y se deja elegir.
    const invalidas = unidadesSeleccionadas.filter(u => u.estado !== "vendido" && unidadSinBaseValida(u));
    if (invalidas.length > 0) {
      const ufs = invalidas.slice(0, 15).map(u => u.uf).join(", ") + (invalidas.length > 15 ? `… (+${invalidas.length - 15})` : "");
      const seguir = window.confirm(`${invalidas.length} unidad${invalidas.length === 1 ? "" : "es"} sin precio de lista o superficie válidos (${ufs}). Sus precios, anticipo, saldo y cuota van a salir vacíos en el export.\n\n¿Exportar igual?`);
      if (!seguir) return;
    }
    if (formato === "excel") await exportarUnidadesExcel(unidadesSeleccionadas, tramoKey, extras, anticipoPcts);
    else await exportarUnidadesPDF(unidadesSeleccionadas, tramoKey, extras, anticipoPcts);
    notify(`Exportadas ${unidadesSeleccionadas.length} unidades a ${formato === "excel" ? "Excel" : "PDF"}`);
  };

  const tramoLabelActual = TRAMOS_PRECIO.find(t => t.key === tramoPrecio)?.label || "Lanzamiento";

  const filtroSelect = { fontSize: 12, padding: "6px 9px", border: "0.5px solid var(--color-border-secondary)", borderRadius: 6, background: "var(--color-background-primary)", color: "var(--color-text-primary)", width: "auto", minWidth: 110 };
  const chipEstado = (e, activo) => ({
    fontSize: 11, fontWeight: 600, padding: "6px 10px", borderRadius: 20, cursor: "pointer",
    border: activo ? `1.5px solid ${ESTADO_UNIDAD_STYLE[e].fg}` : "0.5px solid var(--color-border-tertiary)",
    background: activo ? ESTADO_UNIDAD_STYLE[e].bg : "transparent",
    color: activo ? ESTADO_UNIDAD_STYLE[e].fg : "var(--color-text-secondary)",
  });

  return (
    <div>
      <PageHeader
        titulo={`Unidades — ${EMPRENDIMIENTO_UNIDADES}`}
        bajada={`Lista de precios 25/2/26. ${contador(unidades).disponible} disponibles · ${contador(unidades).reservado} reservadas · ${contador(unidades).vendido} vendidas de ${unidades.length}.`}
        acciones={
          !modoSeleccion ? (
            <button
              onClick={() => setModoSeleccion(true)}
              style={{ fontSize: 12, padding: "8px 14px", borderRadius: 7, border: "none", background: C.primary, color: "white", cursor: "pointer", whiteSpace: "nowrap" }}
            >
              Seleccionar para exportar
            </button>
          ) : (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
              <span style={{ fontSize: 12, color: "var(--color-text-tertiary)" }}>
                {unidadesSeleccionadas.length} seleccionada{unidadesSeleccionadas.length === 1 ? "" : "s"}
                {seleccionadasFueraDeFiltro > 0 && (
                  <span title="Están tildadas pero no coinciden con el filtro actual, así que no se van a exportar." style={{ color: "#d97706", marginLeft: 4 }}>
                    (+{seleccionadasFueraDeFiltro} fuera del filtro actual, no se exportan)
                  </span>
                )}
              </span>
              <button onClick={seleccionarVisibles} style={{ fontSize: 11, padding: "6px 10px", borderRadius: 6, border: "0.5px solid var(--color-border-tertiary)", background: "transparent", cursor: "pointer" }}>Seleccionar visibles</button>
              <button onClick={limpiarSeleccion} style={{ fontSize: 11, padding: "6px 10px", borderRadius: 6, border: "0.5px solid var(--color-border-tertiary)", background: "transparent", cursor: "pointer" }}>Limpiar</button>
              <button
                onClick={() => setModalExport(true)}
                disabled={unidadesSeleccionadas.length === 0}
                style={{ fontSize: 11, fontWeight: 600, padding: "6px 12px", borderRadius: 6, border: "none", background: C.primary, color: "white", cursor: "pointer", opacity: unidadesSeleccionadas.length === 0 ? 0.5 : 1 }}
              >
                Exportar…
              </button>
              <button onClick={salirModoSeleccion} style={{ fontSize: 11, padding: "6px 10px", borderRadius: 6, border: "0.5px solid var(--color-border-tertiary)", background: "transparent", cursor: "pointer" }}>Cancelar</button>
            </div>
          )
        }
      />
      <div style={{ padding: "1.25rem 1.25rem 2rem" }}>

      <PanelExtras extras={extras} />

      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
        <input
          placeholder="Buscar UF…"
          value={busqueda}
          onChange={e => setBusqueda(e.target.value)}
          style={{ ...filtroSelect, minWidth: 100 }}
        />
        <select style={filtroSelect} value={filtEdificio} onChange={e => setFiltEdificio(e.target.value)}>
          <option value="">Todos los edificios</option>
          {edificios.map(e => <option key={e} value={e}>{e}</option>)}
        </select>
        <select style={filtroSelect} value={filtPiso} onChange={e => setFiltPiso(e.target.value)}>
          <option value="">Todos los pisos</option>
          {pisos.map(p => <option key={p} value={p}>{p === 0 ? "Planta baja" : `Piso ${p}`}</option>)}
        </select>
        <select style={filtroSelect} value={filtTipo} onChange={e => setFiltTipo(e.target.value)}>
          <option value="">Todos los tipos</option>
          {tipos.map(t => <option key={t} value={t}>{t}</option>)}
        </select>
        <select style={filtroSelect} value={filtVista} onChange={e => setFiltVista(e.target.value)}>
          <option value="">Todas las vistas</option>
          {vistas.map(v => <option key={v} value={v}>{v}</option>)}
        </select>
        <select style={filtroSelect} value={filtAmbientes} onChange={e => setFiltAmbientes(e.target.value)}>
          <option value="">Ambientes: todos</option>
          {ambientesDisponibles.map(a => <option key={a} value={a}>{a} ambientes</option>)}
        </select>
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
        {Object.keys(ESTADO_UNIDAD_LABEL).map(e => (
          <span key={e} onClick={() => toggleFiltEstado(e)} style={chipEstado(e, filtEstados.has(e))}>
            {ESTADO_UNIDAD_LABEL[e]}
          </span>
        ))}
        {filtEstados.size > 0 && (
          <span onClick={() => setFiltEstados(new Set())} style={{ fontSize: 11, color: "var(--color-text-tertiary)", cursor: "pointer", padding: "6px 4px" }}>
            limpiar estados
          </span>
        )}
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 16, alignItems: "center" }}>
        <select style={filtroSelect} value={tramoPrecio} onChange={e => setTramoPrecio(e.target.value)}>
          {TRAMOS_PRECIO.map(t => <option key={t.key} value={t.key}>{t.label}</option>)}
        </select>
        <input
          type="number" placeholder="Precio mín. U$"
          value={precioMin} onChange={e => setPrecioMin(e.target.value)}
          style={{ ...filtroSelect, minWidth: 120 }}
        />
        <input
          type="number" placeholder="Precio máx. U$"
          value={precioMax} onChange={e => setPrecioMax(e.target.value)}
          style={{ ...filtroSelect, minWidth: 120 }}
        />
      </div>

      {grupos.length === 0 ? (
        <div style={{ fontSize: 12, color: "var(--color-text-tertiary)", padding: "20px 0" }}>Ninguna unidad coincide con estos filtros.</div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {grupos.map(g => {
            const key = `${g.edificio}|${g.piso}`;
            const abierto = !colapsados.has(key);
            const c = contador(g.unidades);
            return (
              <div key={key} style={{ border: "0.5px solid var(--color-border-tertiary)", borderRadius: 12, overflow: "hidden" }}>
                <button
                  onClick={() => toggleGrupo(key)}
                  style={{
                    width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10,
                    padding: "10px 14px", border: "none", background: "var(--color-background-secondary)", cursor: "pointer", textAlign: "left",
                  }}
                >
                  <span style={{ fontSize: 12, fontWeight: 700, color: "var(--color-text-primary)" }}>
                    {g.edificio} · {g.piso === 0 ? "Planta baja" : `Piso ${g.piso}`}
                  </span>
                  <span style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 11, color: "var(--color-text-tertiary)" }}>
                    <span>{g.unidades.length} unid. · {c.disponible} disp. · {c.reservado} res. · {c.vendido} vend.</span>
                    <span style={{ fontSize: 14, transform: abierto ? "rotate(90deg)" : "none", transition: "transform 0.12s" }}>›</span>
                  </span>
                </button>
                {abierto && (
                  <div style={{ overflowX: "auto" }}>
                    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                      <thead>
                        <tr style={{ borderBottom: "1px solid var(--color-border-tertiary)" }}>
                          {modoSeleccion && <th style={{ width: 24 }} />}
                          <th style={{ textAlign: "left", padding: "6px 8px", color: "var(--color-text-tertiary)" }}>UF</th>
                          <th style={{ textAlign: "left", padding: "6px 8px", color: "var(--color-text-tertiary)" }}>Tipo</th>
                          <th style={{ textAlign: "left", padding: "6px 8px", color: "var(--color-text-tertiary)" }}>Vista</th>
                          <th style={{ textAlign: "right", padding: "6px 8px", color: "var(--color-text-tertiary)" }}>M²</th>
                          <th style={{ textAlign: "right", padding: "6px 8px", color: "var(--color-text-tertiary)" }}>Precio lista</th>
                          <th style={{ textAlign: "right", padding: "6px 8px", color: "var(--color-text-tertiary)" }}>U$/m²</th>
                          <th style={{ textAlign: "right", padding: "6px 8px", color: "var(--color-text-tertiary)" }}>{tramoLabelActual}</th>
                          <th style={{ textAlign: "right", padding: "6px 8px", color: "var(--color-text-tertiary)" }}>U$/m²</th>
                          <th style={{ textAlign: "right", padding: "6px 8px", color: "var(--color-text-tertiary)" }}>Cuota ({CUOTAS_FIJAS} c.)</th>
                          <th style={{ textAlign: "center", padding: "6px 8px", color: "var(--color-text-tertiary)" }}>Estado</th>
                          <th style={{ textAlign: "left", padding: "6px 8px", color: "var(--color-text-tertiary)" }}>Extras</th>
                        </tr>
                      </thead>
                      <tbody>
                        {g.unidades.map(u => (
                          <UnidadFila
                            key={u.id}
                            unidad={u}
                            tramoKey={tramoPrecio}
                            onClick={() => (modoSeleccion ? toggleSeleccion(u) : setUnidadActiva(u))}
                            seleccionable={modoSeleccion}
                            seleccionada={seleccionadas.has(u.id)}
                            onToggleSeleccion={toggleSeleccion}
                          />
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {unidadActiva && (
        <UnidadDetailModal
          unidad={unidadActiva}
          leads={leads}
          extras={extras}
          onClose={() => setUnidadActiva(null)}
          onGuardar={(cambios) => onCambiarEstado(unidadActiva, cambios)}
        />
      )}

      {modalExport && (
        <ExportUnidadesModal
          cantidad={unidadesSeleccionadas.length}
          onClose={() => setModalExport(false)}
          onExportar={exportar}
        />
      )}
      </div>
    </div>
  );
}


function PantallaAgentes({ agentes, onGuardarAgente, notify }) {
  const card = { background: "var(--color-background-primary)", border: "0.5px solid var(--color-border-tertiary)", borderRadius: 12, padding: "1rem 1.25rem" };
  return (
    <div>
      <PageHeader
        titulo="Agentes de leads"
        bajada="Elegí el color de cada agente y si participa del reparto automático de leads nuevos."
      />
      <div style={{ padding: "1.25rem 1.25rem 2rem" }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 12 }}>
        {agentes.map(a => {
          const d = a.data || {};
          return (
            <div key={a.id} style={card}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <input
                    type="color"
                    value={d.color || "#888888"}
                    onChange={e => onGuardarAgente(a, { color: e.target.value })}
                    title="Cambiar color"
                    style={{ width: 30, height: 30, padding: 0, border: "0.5px solid var(--color-border-tertiary)", borderRadius: 6, cursor: "pointer" }}
                  />
                  <span style={{ fontSize: 12, fontWeight: 600, color: "var(--color-text-primary)" }}>{d.name || `Agente ${a.id}`}</span>
                </div>
                <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
                  <span style={{ fontSize: 11, color: "var(--color-text-tertiary)" }}>{d.activo_leads ? "Activo" : "Inactivo"}</span>
                  <input
                    type="checkbox"
                    checked={!!d.activo_leads}
                    onChange={e => onGuardarAgente(a, { activo_leads: e.target.checked })}
                    style={{ width: 16, height: 16, cursor: "pointer" }}
                  />
                </label>
              </div>
              <div style={{ fontSize: 11, color: "var(--color-text-tertiary)" }}>{d.role === "admin" ? "Administrador" : "Agente"}</div>
            </div>
          );
        })}
      </div>
      </div>
    </div>
  );
}

// ─── Pantalla: Estadísticas (Fase 5) ──────────────────────────────────────────
function BarraStat({ label, count, total, color = C.primary }) {
  const pct = total > 0 ? Math.round((count / total) * 100) : 0;
  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 3 }}>
        <span style={{ color: "var(--color-text-primary)", fontWeight: 500 }}>{label}</span>
        <span style={{ color: "var(--color-text-tertiary)" }}>{count} · {pct}%</span>
      </div>
      <div style={{ background: "var(--color-background-secondary)", borderRadius: 5, height: 8, overflow: "hidden" }}>
        <div style={{ width: `${pct}%`, height: "100%", background: color, borderRadius: 5, transition: "width 0.3s" }} />
      </div>
    </div>
  );
}

function fmtDuracion(ms) {
  if (ms == null || !isFinite(ms) || ms < 0) return "—";
  const horas = ms / 3600000;
  if (horas < 1) return `${Math.round(ms / 60000)} min`;
  if (horas < 48) return `${horas.toFixed(1)} h`;
  return `${(horas / 24).toFixed(1)} días`;
}

function PantallaEstadisticas({ leads, estados, agentes, notify }) {
  const [eventosCambio, setEventosCambio] = useState([]);
  const [loadingEventos, setLoadingEventos] = useState(true);
  const leadIds = useMemo(() => leads.map(l => l.id), [leads]);

  useEffect(() => {
    let activo = true;
    setLoadingEventos(true);
    DBLeads.listEventosPorLeads(leadIds, "cambio_estado")
      .then(r => { if (activo) setEventosCambio(r); })
      .catch(() => { if (activo) { setEventosCambio([]); notify("No se pudo calcular el tiempo promedio de respuesta", "error"); } })
      .finally(() => { if (activo) setLoadingEventos(false); });
    return () => { activo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leadIds.join(",")]);

  const total = leads.length;

  const porFuente = useMemo(() => {
    const m = {};
    leads.forEach(l => { const k = l.fuente || "sin fuente"; m[k] = (m[k] || 0) + 1; });
    return Object.entries(m).sort((a, b) => b[1] - a[1]);
  }, [leads]);

  const agentesById = useMemo(() => {
    const m = {};
    agentes.forEach(a => { m[a.id] = a; });
    return m;
  }, [agentes]);

  const porAgente = useMemo(() => {
    const m = {};
    leads.forEach(l => {
      const nombre = agentesById[l.agente_id]?.data?.name || "Sin agente";
      m[nombre] = (m[nombre] || 0) + 1;
    });
    return Object.entries(m).sort((a, b) => b[1] - a[1]);
  }, [leads, agentesById]);

  const porEstado = useMemo(() => {
    return estados.map(es => ({
      nombre: es.nombre, color: es.color || "#888",
      count: leads.filter(l => l.estado_id === es.id).length,
    }));
  }, [leads, estados]);

  const { ganados, perdidos } = useMemo(() => {
    const g = estados.filter(e => e.es_final && /ganad/i.test(e.nombre)).map(e => e.id);
    const p = estados.filter(e => e.es_final && !/ganad/i.test(e.nombre)).map(e => e.id);
    return {
      ganados: leads.filter(l => g.includes(l.estado_id)).length,
      perdidos: leads.filter(l => p.includes(l.estado_id)).length,
    };
  }, [leads, estados]);

  const finalizados = ganados + perdidos;
  const tasaConversion = finalizados > 0 ? Math.round((ganados / finalizados) * 100) : null;

  const leadsPorId = useMemo(() => { const m = {}; leads.forEach(l => { m[l.id] = l; }); return m; }, [leads]);
  const estadoContactadoId = useMemo(() => estados.find(e => /contactad/i.test(e.nombre))?.id, [estados]);

  const tiempoPromedioContacto = useMemo(() => {
    if (!estadoContactadoId) return null;
    const vistos = new Set();
    const diffs = [];
    for (const ev of eventosCambio) {
      if (ev.estado_nuevo_id !== estadoContactadoId) continue;
      if (vistos.has(ev.lead_id)) continue; // solo el primer pase a "contactado"
      vistos.add(ev.lead_id);
      const lead = leadsPorId[ev.lead_id];
      if (!lead?.created_at) continue;
      const diff = new Date(ev.created_at) - new Date(lead.created_at);
      if (diff >= 0) diffs.push(diff);
    }
    if (!diffs.length) return null;
    return diffs.reduce((a, b) => a + b, 0) / diffs.length;
  }, [eventosCambio, estadoContactadoId, leadsPorId]);

  const nuevoId = useMemo(() => estados.find(e => /^nuevo$/i.test(e.nombre))?.id, [estados]);
  const sinGestionar = nuevoId != null ? leads.filter(l => l.estado_id === nuevoId).length : 0;

  return (
    <div>
      <PageHeader titulo="Estadísticas" bajada="Sobre el total de leads cargados hasta ahora." />
      <div style={{ padding: "1.25rem 1.25rem 2rem" }}>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 12, marginBottom: 18 }}>
        <MetricCard etiqueta="Total de leads" valor={total} />
        <MetricCard etiqueta="Sin gestionar" valor={sinGestionar} detalle="en estado “nuevo”" />
        <MetricCard
          etiqueta="Tasa de conversión"
          valor={tasaConversion != null ? `${tasaConversion}%` : "—"}
          detalle={finalizados > 0 ? `${ganados} ganados de ${finalizados} cerrados` : "todavía no hay leads cerrados"}
        />
        <MetricCard
          etiqueta="Tiempo prom. a contactado"
          valor={loadingEventos ? "…" : fmtDuracion(tiempoPromedioContacto)}
          detalle="desde que entra hasta el primer contacto"
        />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 14 }}>
        <div className="rc">
          <div className="rc-header"><span className="rc-title">Leads por fuente</span></div>
          <div className="rc-pad">
            {porFuente.length === 0
              ? <div style={{ fontSize: 12, color: "var(--color-text-tertiary)" }}>Todavía no hay datos.</div>
              : porFuente.map(([fuente, count]) => (
                  <BarraStat key={fuente} label={fuente} count={count} total={total} color={fuente === "instagram" ? C.gold : C.primary} />
                ))}
          </div>
        </div>

        <div className="rc">
          <div className="rc-header"><span className="rc-title">Leads por agente</span></div>
          <div className="rc-pad">
            {porAgente.length === 0
              ? <div style={{ fontSize: 12, color: "var(--color-text-tertiary)" }}>Todavía no hay datos.</div>
              : porAgente.map(([nombre, count]) => (
                  <BarraStat key={nombre} label={nombre} count={count} total={total} color={C.accent} />
                ))}
          </div>
        </div>

        <div className="rc">
          <div className="rc-header"><span className="rc-title">Leads por estado</span></div>
          <div className="rc-pad">
            {porEstado.map(e => (
              <BarraStat key={e.nombre} label={e.nombre} count={e.count} total={total} color={e.color} />
            ))}
          </div>
        </div>
      </div>
      </div>
    </div>
  );
}

// ─── Componente principal ─────────────────────────────────────────────────────
function LeadsApp({ agent, onExit, isAdmin, tenantId, backendUrl, onEvent = () => {} }) {
  const [screen, setScreen] = useState("leads_tablero");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [notif, setNotif] = useState(null);
  const [leads, setLeads] = useState([]);
  // Resumen de WhatsApp por lead (último mensaje, dirección, sin leer) para
  // mostrar el estado de la conversación sin abrir el panel de WhatsApp.
  const whatsappResumen = useWhatsappResumenPorLead(tenantId, true);
  const [estados, setEstados] = useState([]);
  const [agentes, setAgentes] = useState([]);
  const [respuestas, setRespuestas] = useState([]);
  const [archivos, setArchivos] = useState([]);
  const [unidades, setUnidades] = useState([]);
  const [extras, setExtras] = useState([]); // precios de referencia cochera/baulera (emp_extras_precio)
  const [modalNuevoEstado, setModalNuevoEstado] = useState(false);
  const [modalEstadoEdicion, setModalEstadoEdicion] = useState(null); // estado a editar, o null
  const [modalNuevoLead, setModalNuevoLead] = useState(false);
  const [leadSeleccionado, setLeadSeleccionado] = useState(null);
  // Popup de contacto (WhatsApp/mail): { lead, medio } o null si está cerrado.
  const [contactoActivo, setContactoActivo] = useState(null);

  const [filtAgente, setFiltAgente] = useState("");
  const [filtFuente, setFiltFuente] = useState("");
  const [soloNuevos, setSoloNuevos] = useState(false);
  const [colapsados, setColapsados] = useState(() => new Set());
  const toggleColapsado = (estadoId) => {
    setColapsados(prev => {
      const next = new Set(prev);
      next.has(estadoId) ? next.delete(estadoId) : next.add(estadoId);
      return next;
    });
  };
  const [seleccionados, setSeleccionados] = useState(() => new Set());
  const [modalExportarContactos, setModalExportarContactos] = useState(false);
  const [modalCambioMasivo, setModalCambioMasivo] = useState(false);
  const [guardandoMasivo, setGuardandoMasivo] = useState(false);
  const [modalNotaMasiva, setModalNotaMasiva] = useState(false);
  const [guardandoNota, setGuardandoNota] = useState(false);
  // WA-MEJ-12: envío masivo de WhatsApp a los leads seleccionados.
  const [modalWhatsAppMasivo, setModalWhatsAppMasivo] = useState(false);
  const [enviandoWhatsAppMasivo, setEnviandoWhatsAppMasivo] = useState(false);
  const [resultadoWhatsAppMasivo, setResultadoWhatsAppMasivo] = useState(null);

  // Reordenar estados del tablero por drag & drop (mantener click en la
  // barra de color y soltar sobre otro estado).
  const [estadoArrastrado, setEstadoArrastrado] = useState(null); // id del estado que se está arrastrando
  const [estadoSobrevolado, setEstadoSobrevolado] = useState(null); // id del estado bajo el puntero (feedback visual)

  // Estado del backend (Render) — ver bloque de despertar más abajo.
  const [backendEstado, setBackendEstado] = useState("despertando"); // despertando | activo | error | sin_config
  const [backendIntentos, setBackendIntentos] = useState(0);
  const [backendReintentoManual, setBackendReintentoManual] = useState(0);

  const notify = (msg, type = "success") => { setNotif({ msg, type }); setTimeout(() => setNotif(null), 3200); };

  const cargarTodo = async () => {
    setLoading(true);
    try {
      const [es, ld, ag, rr, af, un, ex] = await Promise.all([
        DBLeads.listEstados(tenantId),
        DBLeads.listLeads(tenantId),
        DB.listAgents(tenantId),
        DBLeads.listRespuestasRapidas(tenantId),
        DBLeads.listArchivos(tenantId),
        DBUnidades.listUnidades(tenantId, EMPRENDIMIENTO_UNIDADES),
        DBUnidades.listExtras(tenantId, EMPRENDIMIENTO_UNIDADES),
      ]);
      setEstados(es);
      setLeads(ld);
      setAgentes(ag);
      setRespuestas(rr);
      setArchivos(af);
      setUnidades(un);
      setExtras(ex);
    } catch (e) {
      notify("Error cargando datos: " + e.message, "error");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!tenantId) return;
    // Antes de traer los leads, disparamos la revisión de SLA vencidos en
    // el servidor (ver DBLeads.revisarLeadsVencidos) — así, si algún lead
    // venció mientras nadie tenía esta pantalla abierta, se mueve antes de
    // que carguemos la lista, sin depender del próximo ciclo del cron
    // (que igual corre cada 20 min por las dudas).
    DBLeads.revisarLeadsVencidos().finally(cargarTodo);
  }, [tenantId]);

  // ── Despertar el backend, con reintentos hasta confirmarlo ─────────────────
  // Un solo ping no alcanza si Render tarda en levantar: reintenta con
  // backoff (rápido al principio, más espaciado después) hasta ~15 intentos
  // — de sobra para cualquier cold start normal — y actualiza el indicador
  // visible en el sidebar en cada paso. `backendReintentoManual` solo existe
  // para poder disparar este mismo efecto de nuevo desde el botón
  // "Reintentar" sin duplicar lógica.
  useEffect(() => {
    if (!tenantId) { setBackendEstado("sin_config"); return; }
    let cancelado = false;
    setBackendEstado("despertando");
    setBackendIntentos(0);

    (async () => {
      const tenant = await DB.getTenant(tenantId);
      const renderUrl = tenant?.render_url;
      if (!renderUrl) { if (!cancelado) setBackendEstado("sin_config"); return; }

      const ESPERAS = [0, 2000, 3000, 5000, 5000, 8000, 8000, 10000];
      const MAX_INTENTOS = 15;
      for (let i = 0; i < MAX_INTENTOS && !cancelado; i++) {
        setBackendIntentos(i + 1);
        const ok = await pingBackend(renderUrl);
        if (cancelado) return;
        if (ok) { setBackendEstado("activo"); return; }
        const espera = ESPERAS[Math.min(i, ESPERAS.length - 1)];
        if (espera) await new Promise(r => setTimeout(r, espera));
      }
      if (!cancelado) setBackendEstado("error");
    })();

    return () => { cancelado = true; };
  }, [tenantId, backendReintentoManual]);

  // ── Pase automático por SLA vencido ─────────────────────────────────────
  // Corre en el navegador de quien tenga el módulo abierto (no depende del
  // backend de Render, que puede estar dormido) — revisa cada minuto si
  // algún lead superó el SLA configurado en su estado actual y, si ese
  // estado tiene un "estado destino al vencerse" configurado, lo mueve solo.
  // Cada lead tiene su propio reloj (estado_actualizado_en), así que da
  // igual que estén mezclados tiempos de entrada distintos dentro del mismo
  // estado. Si nadie tiene la app abierta, el chequeo simplemente no corre
  // hasta que alguien la vuelva a abrir — la barra roja en el tablero sigue
  // avisando igual mientras tanto.
  // El movimiento de leads por SLA vencido ahora lo hace el servidor
  // (Edge Function "revisar-leads-vencidos" + cron cada 20 min, más el
  // disparo al abrir esta pantalla — ver el useEffect de cargarTodo, más
  // arriba). Antes había acá un setInterval de 60s que hacía todo esto
  // desde el navegador: dependía de tener la pestaña abierta en el momento
  // exacto en que un lead vencía, así que un lead podía quedar colgado
  // horas o días sin que nadie lo notara si nadie estaba mirando el
  // Tablero justo en ese momento.

  const agentesById = useMemo(() => {
    const m = {};
    agentes.forEach(a => { m[a.id] = a; });
    return m;
  }, [agentes]);

  const fuentesDisponibles = useMemo(
    () => [...new Set(leads.map(l => l.fuente).filter(Boolean))],
    [leads]
  );

  const estadoNuevoId = useMemo(() => estados.find(e => e.nombre === "nuevo")?.id, [estados]);

  const leadsFiltrados = useMemo(() => {
    return leads.filter(l => {
      if (filtAgente && String(l.agente_id) !== String(filtAgente)) return false;
      if (filtFuente && l.fuente !== filtFuente) return false;
      if (soloNuevos && l.estado_id !== estadoNuevoId) return false;
      return true;
    });
  }, [leads, filtAgente, filtFuente, soloNuevos, estadoNuevoId]);

  const cambiarEstado = async (lead, nuevoEstadoId) => {
    if (nuevoEstadoId === lead.estado_id) return;
    try {
      // El 4º parámetro es el autor de la acción (agente logueado), no el
      // agente asignado al lead — así la bitácora refleja quién hizo el cambio.
      await DBLeads.updateLeadEstado(lead.id, lead.estado_id, nuevoEstadoId, agent?.id || null);
      // El backend ya reinicia `estado_actualizado_en` a `now()` al cambiar de
      // estado (así arranca el contador de SLA de cero) — hay que reflejarlo
      // también acá, en el estado local, o la barra de tiempo de LeadRow sigue
      // mostrando el timestamp viejo hasta el próximo refetch completo.
      const ahora = new Date().toISOString();
      // Igual que con el pase automático por SLA: el objetivo es del paso
      // anterior, así que arranca en falso en el estado nuevo.
      setLeads(prev => prev.map(l => l.id === lead.id ? { ...l, estado_id: nuevoEstadoId, estado_actualizado_en: ahora, objetivo_cumplido: false, objetivo_cumplido_en: null } : l));
      setLeadSeleccionado(prev => prev && prev.id === lead.id ? { ...prev, estado_id: nuevoEstadoId, estado_actualizado_en: ahora, objetivo_cumplido: false, objetivo_cumplido_en: null } : prev);
      notify("Estado actualizado");
    } catch (e) {
      notify("Error: " + e.message, "error");
    }
  };

  // Marca/desmarca si ya cumplí el objetivo del estado actual del lead
  // (ej. "ya mandé el segundo mensaje"). Es por-paso: vive en el lead pero
  // se resetea cada vez que cambia de estado (ver cambiarEstado, arriba, y
  // el pase automático por SLA vencido, más arriba).
  const toggleObjetivoLead = async (lead) => {
    const nuevoValor = !lead.objetivo_cumplido;
    const ahora = nuevoValor ? new Date().toISOString() : null;
    setLeads(prev => prev.map(l => l.id === lead.id ? { ...l, objetivo_cumplido: nuevoValor, objetivo_cumplido_en: ahora } : l));
    setLeadSeleccionado(prev => prev && prev.id === lead.id ? { ...prev, objetivo_cumplido: nuevoValor, objetivo_cumplido_en: ahora } : prev);
    try {
      await DBLeads.updateLeadObjetivo(lead.id, nuevoValor);
    } catch (e) {
      // Revertir si falló el guardado, para no mostrar un estado que no quedó persistido.
      setLeads(prev => prev.map(l => l.id === lead.id ? { ...l, objetivo_cumplido: !nuevoValor, objetivo_cumplido_en: lead.objetivo_cumplido_en } : l));
      setLeadSeleccionado(prev => prev && prev.id === lead.id ? { ...prev, objetivo_cumplido: !nuevoValor, objetivo_cumplido_en: lead.objetivo_cumplido_en } : prev);
      notify("Error al guardar: " + e.message, "error");
    }
  };

  const cambiarAgente = async (lead, nuevoAgenteId) => {
    if (nuevoAgenteId === lead.agente_id) return;
    try {
      // Mismo criterio: el autor del cambio es quien reasigna (agente
      // logueado), no el agente saliente ni el entrante. Ahora queda
      // registrado en la bitácora (antes se perdía el historial).
      await DBLeads.updateLeadAgente(lead.id, lead.agente_id || null, nuevoAgenteId || null, agent?.id || null);
      setLeads(prev => prev.map(l => l.id === lead.id ? { ...l, agente_id: nuevoAgenteId || null } : l));
      setLeadSeleccionado(prev => prev && prev.id === lead.id ? { ...prev, agente_id: nuevoAgenteId || null } : prev);
      notify("Agente reasignado");
    } catch (e) {
      notify("Error: " + e.message, "error");
    }
  };

  // Abre el popup de contacto (nombre + dato + mensaje/respuesta rápida) —
  // WA-MEJ-06: esto ahora es solo para mail. Para WhatsApp, en vez de un
  // popup de "mensaje suelto" que no mostraba historial, se abre/enfoca
  // directo la conversación real en WhatsAppPanel (vive en AppShell). Como
  // este módulo nunca importa WhatsAppPanel.jsx directamente (desacoplado
  // a propósito), la comunicación va por el event bus (onEvent) que ya
  // existía para "agentes.cambiados"/"config.actualizada": AppShell lo
  // escucha, lo guarda en sharedState y se lo pasa a WhatsAppPanel como
  // prop. El "ts" en el payload es para que dos clicks seguidos sobre el
  // mismo lead disparen el efecto igual (mismo teléfono = mismo objeto no
  // alcanzaría para detectar el segundo click).
  const abrirContacto = (lead, medio) => {
    if (medio === "whatsapp") {
      const tel = validarTelefonoAR(lead.telefono);
      if (!tel.ok) { notify("El lead no tiene un teléfono válido cargado", "error"); return; }
      onEvent("whatsapp.abrirChat", { telefono: tel.wa, leadId: lead.id, nombre: lead.nombre, ts: Date.now() });
      return;
    }
    const disponible = mailLink(lead.email);
    if (!disponible) { notify("El lead no tiene email cargado", "error"); return; }
    setContactoActivo({ lead, medio });
  };

  // Confirma el envío: abre wa.me/mailto con el mensaje ya cargado y deja
  // registro en la bitácora (autor = agente logueado, igual que el resto).
  // Nota 1: para "mailto:" no usamos window.open(url, "_self") — en varios
  // navegadores (sobre todo Chrome reciente) esa combinación falla en
  // silencio y no dispara el cliente de mail. window.location.href es la
  // forma confiable de navegar a un link mailto: (wa.me sigue abriendo en
  // pestaña nueva con window.open normal).
  // Nota 2: los mailto: tienen un límite práctico de largo total (Outlook
  // de escritorio y varios navegadores no abren nada, sin error, arriba de
  // ~2000 caracteres) — un problema real con las plantillas de venta largas
  // (precios, financiación, ejemplos). Si la URL con el mensaje adentro
  // supera ese límite, copiamos el mensaje al portapapeles y abrimos el
  // mail solo con destinatario+asunto (sin body), para que se pegue con
  // Ctrl+V — así funciona sin importar cuán largo sea el mensaje.
  const MAILTO_URL_LIMIT = 1800;
  // Devuelve true/false: el popup (ContactoModal) usa el valor para decidir
  // si se cierra o si se queda abierto con el mensaje ya escrito (así, si
  // falla el envío, no se pierde lo que el agente tipeó — antes el popup se
  // cerraba solo, éxito o error, y había que volver a escribir todo).
  const enviarContacto = async (mensaje) => {
    const { lead, medio } = contactoActivo;
    const asunto = `${lead.emprendimiento || "Consulta"} — ${agent?.name || ""}`.trim();

    if (medio === "whatsapp") {
      // WA-BUG-01: antes, si tenantId venía vacío por algún problema de
      // props/contexto, el error que se mostraba era el genérico del
      // backend ("Faltan tenantId, telefono o mensaje"), que no decía cuál
      // de los tres faltaba ni por qué. Ahora se valida acá mismo, con un
      // mensaje que apunta al problema real, y sin siquiera pegarle al
      // backend si falta el tenant (ahorra una llamada que iba a fallar sí o sí).
      if (!tenantId) {
        notify("No se pudo enviar: falta el ID de la inmobiliaria (tenantId). Probá recargar la página; si sigue pasando, avisale a Ale para revisar por qué no está llegando.", "error");
        return false;
      }
      const tel = validarTelefonoAR(lead.telefono);
      if (!tel.ok) { notify("El lead no tiene un teléfono válido cargado", "error"); return false; }
      if (!mensaje || !mensaje.trim()) { notify("Escribí un mensaje antes de enviar", "error"); return false; }
      try {
        const resultado = await enviarWhatsApp({
          tenantId,
          telefono: tel.wa,
          mensaje,
          leadId: lead.id,
          agenteId: agent?.id || null,
          backendUrl,
        });
        await DBLeads.addEvento(lead.id, agent?.id || null, medio, mensaje || null);
        notify(resultado?.simulado
          ? "Modo prueba: el mensaje se guardó y quedó registrado en la bitácora, pero todavía no se manda por WhatsApp de verdad (falta cargar el token de Meta en el backend)."
          : "WhatsApp enviado y registrado en la bitácora");
        return true;
      } catch (e) {
        notify("No se pudo enviar el WhatsApp: " + e.message, "error");
        return false;
      }
    }

    // Mail: sin cambios respecto al código actual.
    const url = mailLink(lead.email, asunto, mensaje);
    if (!url) { notify("El lead no tiene email cargado", "error"); return false; }
    let copiadoAlPortapapeles = false;
    if (url.length > MAILTO_URL_LIMIT) {
      try { await navigator.clipboard.writeText(mensaje); copiadoAlPortapapeles = true; } catch {}
      window.location.href = mailLink(lead.email, asunto);
    } else {
      window.location.href = url;
    }
    try {
      await DBLeads.addEvento(lead.id, agent?.id || null, medio, mensaje || null);
      notify(copiadoAlPortapapeles
        ? "Mensaje registrado. Era largo, así que se copió al portapapeles — pegalo (Ctrl+V) en el mail que se abrió."
        : "Mensaje registrado en la bitácora");
    } catch (e) {
      notify((copiadoAlPortapapeles
        ? "El mensaje se copió al portapapeles (pegalo con Ctrl+V), pero no se pudo registrar en la bitácora: "
        : "Se abrió el mensaje pero no se pudo registrar en la bitácora: ") + e.message, "error");
    }
    return true;
  };

  // ── Respuestas rápidas ─────────────────────────────────────────────────────
  const crearRespuesta = async (datos) => {
    try {
      const rows = await DBLeads.createRespuestaRapida(datos, tenantId);
      setRespuestas(prev => [...prev, rows[0]]);
      notify("Respuesta rápida creada");
    } catch (e) {
      notify("Error: " + e.message, "error");
    }
  };
  const editarRespuesta = async (respuesta, datos) => {
    try {
      await DBLeads.updateRespuestaRapida(respuesta.id, datos);
      setRespuestas(prev => prev.map(r => r.id === respuesta.id ? { ...r, ...datos } : r));
      notify("Respuesta rápida actualizada");
    } catch (e) {
      notify("Error: " + e.message, "error");
    }
  };
  const eliminarRespuesta = async (respuesta) => {
    if (!window.confirm(`¿Eliminar la respuesta "${respuesta.titulo}"?`)) return;
    try {
      await DBLeads.deleteRespuestaRapida(respuesta.id);
      setRespuestas(prev => prev.filter(r => r.id !== respuesta.id));
      notify("Respuesta rápida eliminada");
    } catch (e) {
      notify("Error: " + e.message, "error");
    }
  };

  // ── Archivos (links a Drive) ───────────────────────────────────────────────
  const crearArchivo = async (datos) => {
    try {
      const rows = await DBLeads.createArchivo(datos, tenantId);
      setArchivos(prev => [...prev, rows[0]]);
      notify("Archivo agregado");
    } catch (e) {
      notify("Error: " + e.message, "error");
    }
  };
  const editarArchivo = async (archivo, datos) => {
    try {
      await DBLeads.updateArchivo(archivo.id, datos);
      setArchivos(prev => prev.map(a => a.id === archivo.id ? { ...a, ...datos } : a));
      notify("Archivo actualizado");
    } catch (e) {
      notify("Error: " + e.message, "error");
    }
  };
  const eliminarArchivo = async (archivo) => {
    if (!window.confirm(`¿Eliminar el archivo "${archivo.titulo}"?`)) return;
    try {
      await DBLeads.deleteArchivo(archivo.id);
      setArchivos(prev => prev.filter(a => a.id !== archivo.id));
      notify("Archivo eliminado");
    } catch (e) {
      notify("Error: " + e.message, "error");
    }
  };

  // Alta manual — consultas que entran por otro canal (llamada, WhatsApp
  // directo, alguien que se acerca a la oficina).
  const crearLeadManual = async (datos) => {
    try {
      const rows = await DBLeads.createLead(
        { ...datos, estado_id: estadoNuevoId, agente_id: datos.agente_id ?? agent?.id ?? null },
        tenantId
      );
      setLeads(prev => [rows[0], ...prev]);
      await DBLeads.addEvento(rows[0].id, agent?.id || null, "nota",
        "Lead creado manualmente" + (datos.fuente ? ` (fuente: ${datos.fuente})` : ""));
      notify("Lead creado");
    } catch (e) {
      notify("Error: " + e.message, "error");
    }
  };

  // ── Selección múltiple para cambio de estado en lote ──────────────────────
  const toggleSeleccion = (leadId) => {
    setSeleccionados(prev => {
      const next = new Set(prev);
      next.has(leadId) ? next.delete(leadId) : next.add(leadId);
      return next;
    });
  };
  const toggleSeleccionEstado = (idsDelEstado) => {
    setSeleccionados(prev => {
      const next = new Set(prev);
      const todosMarcados = idsDelEstado.length > 0 && idsDelEstado.every(id => next.has(id));
      idsDelEstado.forEach(id => todosMarcados ? next.delete(id) : next.add(id));
      return next;
    });
  };
  const limpiarSeleccion = () => setSeleccionados(new Set());

  const cambiarEstadoMasivo = async (nuevoEstadoId) => {
    const ids = Array.from(seleccionados);
    if (!ids.length) return;
    setGuardandoMasivo(true);
    try {
      // Secuencial: cada lead necesita su propio estado_anterior_id correcto
      // para que la bitácora quede bien registrada (no se puede paralelizar
      // sin perder ese dato por lead).
      for (const id of ids) {
        const lead = leads.find(l => l.id === id);
        if (!lead || lead.estado_id === nuevoEstadoId) continue;
        await DBLeads.updateLeadEstado(id, lead.estado_id, nuevoEstadoId, agent?.id || null);
      }
      setLeads(prev => {
        const ahora = new Date().toISOString();
        return prev.map(l => ids.includes(l.id) ? { ...l, estado_id: nuevoEstadoId, estado_actualizado_en: ahora, objetivo_cumplido: false, objetivo_cumplido_en: null } : l);
      });
      notify(`${ids.length} lead${ids.length > 1 ? "s" : ""} actualizado${ids.length > 1 ? "s" : ""}`);
      limpiarSeleccion();
      setModalCambioMasivo(false);
    } catch (e) {
      notify("Error al actualizar en lote: " + e.message, "error");
    } finally {
      setGuardandoMasivo(false);
    }
  };

  // Deja la misma nota en la bitácora de todos los leads seleccionados —
  // útil para anotaciones masivas (ej. "no atendió, reintentar la semana
  // que viene") sin tener que entrar lead por lead.
  const agregarNotaMasiva = async (texto) => {
    const detalle = texto.trim();
    if (!detalle) return;
    const ids = Array.from(seleccionados);
    if (!ids.length) return;
    setGuardandoNota(true);
    try {
      await Promise.all(ids.map(id => DBLeads.addEvento(id, agent?.id || null, "nota", detalle)));
      const ahora = new Date().toISOString();
      setLeads(prev => prev.map(l => ids.includes(l.id) ? { ...l, ultima_nota: detalle, ultima_nota_fecha: ahora } : l));
      notify(`Nota agregada a ${ids.length} lead${ids.length > 1 ? "s" : ""}`);
      limpiarSeleccion();
      setModalNotaMasiva(false);
    } catch (e) {
      notify("Error al agregar la nota en lote: " + e.message, "error");
    } finally {
      setGuardandoNota(false);
    }
  };

  // WA-MEJ-12: manda la plantilla elegida a todos los leads con teléfono de
  // la selección actual, vía el mismo endpoint backend que usa WhatsAppPanel
  // para su propia multi-selección (WA-MEJ-11).
  // [WA-MEJ-32] `estadoDestinoId` es opcional — si viene, al terminar el
  // envío se mueven a ese estado SOLO los leads cuyo `detalle` del backend
  // marca `ok: true` (nunca los que fallaron, aunque hayan estado en la
  // selección original). Reutiliza `DBLeads.updateLeadEstado` secuencial,
  // mismo mecanismo que `cambiarEstadoMasivo` — cada lead necesita su
  // propio `estado_anterior_id` correcto para que la bitácora quede bien.
  const enviarWhatsAppMasivo = async (plantilla, vars, leadsConTelefono, headerMediaUrl, estadoDestinoId) => {
    if (!plantilla || !leadsConTelefono.length) return;
    setEnviandoWhatsAppMasivo(true);
    try {
      const destinatarios = leadsConTelefono.map(l => ({ telefono: l.telefono, leadId: l.id }));
      const data = await enviarPlantillaMasivaWhatsApp({
        tenantId,
        destinatarios,
        templateName: plantilla.name,
        language: plantilla.language,
        variables: vars,
        agenteId: agent?.id || null,
        headerMediaUrl: headerMediaUrl?.trim() || null,
        backendUrl,
      });

      let movidos = 0;
      let estadoDestinoNombre = null;
      if (estadoDestinoId) {
        const leadIdsExitosos = (data.detalle || [])
          .filter(d => d.ok && d.leadId)
          .map(d => d.leadId);
        for (const leadId of leadIdsExitosos) {
          const lead = leads.find(l => l.id === leadId);
          if (!lead || lead.estado_id === estadoDestinoId) continue;
          try {
            await DBLeads.updateLeadEstado(leadId, lead.estado_id, estadoDestinoId, agent?.id || null);
            movidos++;
          } catch (e) {
            // Best-effort por lead: si falla el cambio de estado de uno,
            // no aborta el resto — el envío de WhatsApp ya se hizo y no
            // tiene sentido perder el resultado de los demás por esto.
            console.warn("[WhatsApp masivo] no se pudo mover el lead", leadId, e.message);
          }
        }
        if (movidos > 0) {
          const ahora = new Date().toISOString();
          const idsMovidosSet = new Set(leadIdsExitosos);
          setLeads(prev => prev.map(l => idsMovidosSet.has(l.id) ? { ...l, estado_id: estadoDestinoId, estado_actualizado_en: ahora, objetivo_cumplido: false, objetivo_cumplido_en: null } : l));
        }
        estadoDestinoNombre = estados.find(es => es.id === estadoDestinoId)?.nombre || null;
      }

      setResultadoWhatsAppMasivo({ enviados: data.enviados, fallidos: data.fallidos, total: data.total, movidos, estadoDestinoNombre });
      notify(`WhatsApp enviado a ${data.enviados} de ${data.total}` + (movidos > 0 ? ` — ${movidos} movido${movidos > 1 ? "s" : ""} de estado` : ""));
    } catch (e) {
      notify("Error en el envío masivo: " + e.message, "error");
    } finally {
      setEnviandoWhatsAppMasivo(false);
    }
  };

  const crearEstado = async ({ nombre, color, sla_horas, estado_destino_vencido_id, requiere_confirmacion, objetivo_label }) => {
    try {
      const orden = estados.length ? Math.max(...estados.map(e => e.orden || 0)) + 1 : 1;
      const rows = await DBLeads.createEstado({ nombre, color, orden, sla_horas, estado_destino_vencido_id, requiere_confirmacion, objetivo_label }, tenantId);
      setEstados(prev => [...prev, rows[0]]);
      notify("Estado creado");
    } catch (e) {
      notify("Error: " + e.message, "error");
    }
  };

  const editarEstado = async (id, cambios) => {
    try {
      const rows = await DBLeads.updateEstado(id, cambios);
      setEstados(prev => prev.map(es => es.id === id ? { ...es, ...rows[0] } : es));
      notify("Estado actualizado");
    } catch (e) {
      notify("Error: " + e.message, "error");
    }
  };

  // Se dispara al soltar un estado arrastrado sobre otro: reordena localmente
  // (optimista, se ve al instante) y persiste el nuevo `orden` de todos los
  // estados afectados. Si falla el guardado, revierte al orden anterior.
  const reordenarEstados = async (idArrastrado, idDestino) => {
    if (!idArrastrado || idArrastrado === idDestino) return;
    const anterior = estados;
    const copia = [...estados];
    const fromIdx = copia.findIndex(es => es.id === idArrastrado);
    const toIdx = copia.findIndex(es => es.id === idDestino);
    if (fromIdx === -1 || toIdx === -1) return;
    const [movido] = copia.splice(fromIdx, 1);
    copia.splice(toIdx, 0, movido);
    const reordenado = copia.map((es, i) => ({ ...es, orden: i + 1 }));
    setEstados(reordenado);

    try {
      // Solo hace falta persistir los que cambiaron de `orden` realmente.
      const cambiados = reordenado.filter(es => {
        const original = anterior.find(e => e.id === es.id);
        return !original || original.orden !== es.orden;
      });
      await Promise.all(cambiados.map(es => DBLeads.updateEstado(es.id, { orden: es.orden })));
    } catch (e) {
      setEstados(anterior);
      notify("Error al reordenar estados: " + e.message, "error");
    }
  };

  const eliminarEstadoHandler = async (id) => {
    try {
      await DBLeads.eliminarEstado(id);
      setEstados(prev => prev.filter(es => es.id !== id));
      notify("Estado eliminado");
    } catch (e) {
      notify("Error: " + e.message, "error");
    }
  };

  const guardarAgente = async (agenteRow, cambios) => {
    try {
      const dataCompleta = { ...(agenteRow.data || {}), ...cambios };
      await DBLeads.updateAgenteLeadsConfig(agenteRow.id, dataCompleta);
      setAgentes(prev => prev.map(a => a.id === agenteRow.id ? { ...a, data: dataCompleta } : a));
      notify("Agente actualizado");
    } catch (e) {
      notify("Error: " + e.message, "error");
    }
  };

  const cambiarEstadoUnidad = async (unidad, { estado, leadId, nota, cocheraCubierta, cocheraSemicubierta, baulera, extrasTramo, anticipoPct }) => {
    try {
      const [row] = await DBUnidades.updateEstado(unidad, {
        estado, leadId, nota, cocheraCubierta, cocheraSemicubierta, baulera, extrasTramo, anticipoPct, agenteId: agent?.id || null,
      });
      setUnidades(prev => prev.map(u => u.id === unidad.id ? row : u));
      notify(`${unidad.uf} → ${ESTADO_UNIDAD_LABEL[estado]}`);
    } catch (e) {
      notify("Error: " + e.message, "error");
    }
  };

  const inp = { width: "100%", boxSizing: "border-box", fontSize: 12, padding: "7px 10px", border: "0.5px solid var(--color-border-secondary)", borderRadius: 6, background: "var(--color-background-primary)", color: "var(--color-text-primary)" };

  if (loading) return (
    <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", flexDirection: "column", gap: 14, background: C.primaryBg }}>
      <div style={{ width: 40, height: 40, border: `3px solid ${C.primaryBorder}`, borderTopColor: C.primary, borderRadius: "50%", animation: "spin 0.9s linear infinite" }} />
      <span style={{ fontSize: 12, color: C.primary }}>Cargando leads…</span>
    </div>
  );

  return (
    <>
      <div className="alq-shell">
        <LeadsSidebar
          screen={screen} onNav={setScreen} onExit={onExit} isAdmin={isAdmin} agent={agent}
          mobileOpen={mobileMenuOpen} onClose={() => setMobileMenuOpen(false)}
          backendEstado={backendEstado} backendIntentos={backendIntentos}
          onReintentarBackend={() => setBackendReintentoManual(n => n + 1)}
        />
        <div className="alq-main" style={{ minWidth: 0, overflowX: "hidden" }}>
          <LeadsTopBar onMenuOpen={() => setMobileMenuOpen(true)} screen={screen} />
          <LeadsNotif notif={notif} />

          {screen === "leads_agentes" && isAdmin && (
            <PantallaAgentes agentes={agentes} onGuardarAgente={guardarAgente} notify={notify} />
          )}

          {screen === "leads_stats" && isAdmin && (
            <PantallaEstadisticas leads={leads} estados={estados} agentes={agentes} notify={notify} />
          )}

          {screen === "leads_respuestas" && (
            <PantallaRespuestas
              respuestas={respuestas}
              onCrear={crearRespuesta}
              onEditar={editarRespuesta}
              onEliminar={eliminarRespuesta}
              tenantId={tenantId}
            />
          )}

          {screen === "leads_archivos" && (
            <PantallaArchivos
              archivos={archivos}
              onCrear={crearArchivo}
              onEditar={editarArchivo}
              onEliminar={eliminarArchivo}
            />
          )}

          {screen === "leads_unidades" && (
            <PantallaUnidades unidades={unidades} leads={leads} extras={extras} onCambiarEstado={cambiarEstadoUnidad} notify={notify} />
          )}

          {screen === "leads_tablero" && (
            <div style={{ padding: "1.25rem 1.25rem 2rem" }}>
              {/* Filtros */}
              <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginBottom: 16, alignItems: "center" }}>
                <select style={{ ...inp, width: "auto", minWidth: 160 }} value={filtAgente} onChange={e => setFiltAgente(e.target.value)}>
                  <option value="">Todos los agentes</option>
                  {agentes.map(a => <option key={a.id} value={a.id}>{a.data?.name || `Agente ${a.id}`}</option>)}
                </select>
                <select style={{ ...inp, width: "auto", minWidth: 160 }} value={filtFuente} onChange={e => setFiltFuente(e.target.value)}>
                  <option value="">Todas las fuentes</option>
                  {fuentesDisponibles.map(f => <option key={f} value={f}>{f}</option>)}
                </select>
                <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: "var(--color-text-secondary)", cursor: "pointer" }}>
                  <input type="checkbox" checked={soloNuevos} onChange={e => setSoloNuevos(e.target.checked)} />
                  Solo nuevos
                </label>
                <div style={{ flex: 1 }} />
                <button
                  onClick={() => setModalNuevoLead(true)}
                  style={{ background: C.primary, border: "none", color: "white", borderRadius: 7, padding: "7px 14px", fontSize: 12, fontWeight: 600, cursor: "pointer" }}
                >
                  + Nuevo lead
                </button>
                {isAdmin && (
                  <button
                    onClick={() => setModalNuevoEstado(true)}
                    style={{ background: "transparent", border: `1.5px solid ${C.primary}`, color: C.primary, borderRadius: 7, padding: "7px 14px", fontSize: 12, fontWeight: 600, cursor: "pointer" }}
                  >
                    + Estado
                  </button>
                )}
              </div>

              {/* Tablero — un estado por franja de color (colapsable, con contador,
                  igual patrón visual que el listado de Oportunidades de Tokko) y
                  cada lead como UNA fila completa debajo, no como tarjeta en grilla.
                  Así no hay que desplazarse en horizontal ni en mobile ni en PC. */}
              <div className="rc" style={{ width: "100%", maxWidth: "100%", overflow: "hidden", marginBottom: seleccionados.size > 0 ? 64 : 0 }}>
                <LeadsGridCss />
                {estados.map((estado, i) => {
                  const leadsCol = leadsFiltrados.filter(l => l.estado_id === estado.id);
                  const isCollapsed = colapsados.has(estado.id);
                  const idsDelEstado = leadsCol.map(l => l.id);
                  const todosMarcados = idsDelEstado.length > 0 && idsDelEstado.every(id => seleccionados.has(id));
                  return (
                    <div key={estado.id} style={{ borderTop: i === 0 ? "none" : "1px solid var(--color-border-tertiary)" }}>
                      <div
                        onClick={() => toggleColapsado(estado.id)}
                        draggable
                        onDragStart={e => {
                          // No iniciar el drag si el mousedown salió del checkbox
                          // o del botón de editar (para no pisar sus clicks).
                          if (e.target.closest("input, button")) { e.preventDefault(); return; }
                          e.dataTransfer.effectAllowed = "move";
                          setEstadoArrastrado(estado.id);
                        }}
                        onDragEnd={() => { setEstadoArrastrado(null); setEstadoSobrevolado(null); }}
                        onDragOver={e => {
                          e.preventDefault();
                          if (estadoArrastrado && estadoArrastrado !== estado.id) setEstadoSobrevolado(estado.id);
                        }}
                        onDragLeave={() => setEstadoSobrevolado(prev => (prev === estado.id ? null : prev))}
                        onDrop={e => {
                          e.preventDefault();
                          reordenarEstados(estadoArrastrado, estado.id);
                          setEstadoArrastrado(null);
                          setEstadoSobrevolado(null);
                        }}
                        title="Mantené click y arrastrá para reordenar este estado"
                        style={{
                          display: "flex", alignItems: "center", gap: 10, justifyContent: "space-between",
                          padding: "9px 14px", background: estado.color || "#888",
                          cursor: estadoArrastrado === estado.id ? "grabbing" : "grab", userSelect: "none",
                          opacity: estadoArrastrado === estado.id ? 0.4 : 1,
                          outline: estadoSobrevolado === estado.id && estadoArrastrado !== estado.id ? "2px dashed white" : "none",
                          outlineOffset: -2,
                          transition: "opacity 0.15s",
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                          <span style={{ color: "rgba(255,255,255,0.55)", fontSize: 12, letterSpacing: "-1px", cursor: "grab" }}>⠿</span>
                          {leadsCol.length > 0 && (
                            <input
                              type="checkbox"
                              checked={todosMarcados}
                              onClick={e => e.stopPropagation()}
                              onChange={() => toggleSeleccionEstado(idsDelEstado)}
                              title="Seleccionar todos los leads de este estado"
                              style={{ width: 15, height: 15, cursor: "pointer" }}
                            />
                          )}
                          <span style={{ fontSize: 12, fontWeight: 700, color: "white", textTransform: "uppercase", letterSpacing: "0.4px" }}>
                            {estado.nombre} <span style={{ fontWeight: 500, opacity: 0.85 }}>({leadsCol.length})</span>
                          </span>
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                          <button
                            onClick={e => { e.stopPropagation(); setModalEstadoEdicion(estado); }}
                            title="Editar nombre, color o SLA de este estado"
                            style={{ background: "rgba(255,255,255,0.18)", border: "none", color: "white", borderRadius: 5, width: 22, height: 22, fontSize: 11, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}
                          >✎</button>
                          <span style={{ color: "white", fontSize: 11, display: "inline-block", transition: "transform 0.15s", transform: isCollapsed ? "rotate(-90deg)" : "none" }}>▾</span>
                        </div>
                      </div>
                      {!isCollapsed && (
                        leadsCol.length === 0 ? (
                          <div style={{ fontSize: 11, color: "var(--color-text-tertiary)", padding: "12px 14px" }}>Sin leads</div>
                        ) : (
                          leadsCol.map(lead => (
                            <LeadRow
                              key={lead.id}
                              lead={lead}
                              estado={estado}
                              agente={agentesById[lead.agente_id]}
                              onClick={() => setLeadSeleccionado(lead)}
                              selected={seleccionados.has(lead.id)}
                              onToggleSeleccion={toggleSeleccion}
                              onContacto={abrirContacto}
                              onToggleObjetivo={toggleObjetivoLead}
                              waResumen={whatsappResumen[lead.id]}
                            />
                          ))
                        )
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Barra flotante de acción en lote — aparece al seleccionar 1+ leads */}
      {seleccionados.size > 0 && (
        <div style={{
          position: "fixed", left: 0, right: 0, bottom: 0, zIndex: 250,
          background: C.sidebarBg, borderTop: `2px solid ${C.primary}`,
          padding: "10px 20px", display: "flex", alignItems: "center", gap: 14,
          flexWrap: "wrap", boxShadow: "0 -4px 20px rgba(0,0,0,0.25)",
        }}>
          <span style={{ color: "white", fontSize: 12, fontWeight: 600 }}>
            {seleccionados.size} seleccionado{seleccionados.size > 1 ? "s" : ""}
          </span>
          <button
            onClick={() => setModalCambioMasivo(true)}
            style={{ background: C.primary, color: "white", border: "none", borderRadius: 7, padding: "7px 16px", fontSize: 12, fontWeight: 600, cursor: "pointer" }}
          >
            Cambiar estado
          </button>
          <button
            onClick={() => setModalNotaMasiva(true)}
            style={{ background: "transparent", color: "white", border: "1.5px solid white", borderRadius: 7, padding: "7px 16px", fontSize: 12, fontWeight: 600, cursor: "pointer" }}
          >
            📝 Agregar nota
          </button>
          <button
            onClick={() => { setResultadoWhatsAppMasivo(null); setModalWhatsAppMasivo(true); }}
            style={{ background: "transparent", color: "white", border: "1.5px solid white", borderRadius: 7, padding: "7px 16px", fontSize: 12, fontWeight: 600, cursor: "pointer" }}
          >
            💬 Enviar WhatsApp
          </button>
          <button
            onClick={() => setModalExportarContactos(true)}
            style={{ background: "transparent", color: "white", border: "1.5px solid white", borderRadius: 7, padding: "7px 16px", fontSize: 12, fontWeight: 600, cursor: "pointer" }}
          >
            📋 Exportar contactos
          </button>
          <button
            onClick={limpiarSeleccion}
            style={{ background: "transparent", color: "rgba(255,255,255,0.7)", border: "1px solid rgba(255,255,255,0.3)", borderRadius: 7, padding: "7px 16px", fontSize: 12, fontWeight: 600, cursor: "pointer" }}
          >
            Cancelar selección
          </button>
        </div>
      )}

      {modalCambioMasivo && (
        <CambioEstadoMasivoModal
          cantidad={seleccionados.size}
          estados={estados}
          guardando={guardandoMasivo}
          onClose={() => setModalCambioMasivo(false)}
          onConfirmar={cambiarEstadoMasivo}
        />
      )}

      {modalNotaMasiva && (
        <NotaMasivaModal
          cantidad={seleccionados.size}
          guardando={guardandoNota}
          onClose={() => setModalNotaMasiva(false)}
          onConfirmar={agregarNotaMasiva}
        />
      )}

      {modalExportarContactos && (
        <ExportarContactosModal
          leads={leads.filter(l => seleccionados.has(l.id))}
          onClose={() => setModalExportarContactos(false)}
          notify={notify}
        />
      )}

      {modalWhatsAppMasivo && (
        <EnviarWhatsAppMasivoModal
          leads={leads.filter(l => seleccionados.has(l.id))}
          tenantId={tenantId}
          backendUrl={backendUrl}
          estados={estados}
          enviando={enviandoWhatsAppMasivo}
          resultado={resultadoWhatsAppMasivo}
          onClose={() => { setModalWhatsAppMasivo(false); if (resultadoWhatsAppMasivo) limpiarSeleccion(); }}
          onEnviar={enviarWhatsAppMasivo}
        />
      )}

      {leadSeleccionado && (
        <LeadDetailModal
          lead={leadSeleccionado}
          estados={estados}
          agentes={agentes}
          agent={agent}
          onClose={() => setLeadSeleccionado(null)}
          onCambiarEstado={cambiarEstado}
          onCambiarAgente={cambiarAgente}
          onContacto={abrirContacto}
          onToggleObjetivo={toggleObjetivoLead}
          notify={notify}
          waResumen={whatsappResumen[leadSeleccionado.id]}
        />
      )}
      {modalNuevoEstado && (
        <EstadoModal estados={estados} onClose={() => setModalNuevoEstado(false)} onGuardar={crearEstado} />
      )}
      {modalEstadoEdicion && (
        <EstadoModal
          estado={modalEstadoEdicion}
          estados={estados}
          tieneLeads={leads.some(l => l.estado_id === modalEstadoEdicion.id)}
          onClose={() => setModalEstadoEdicion(null)}
          onGuardar={(cambios) => editarEstado(modalEstadoEdicion.id, cambios)}
          onEliminar={eliminarEstadoHandler}
        />
      )}
      {modalNuevoLead && (
        <NuevoLeadModal
          agent={agent}
          agentes={agentes}
          fuentesDisponibles={fuentesDisponibles}
          onClose={() => setModalNuevoLead(false)}
          onCrear={crearLeadManual}
        />
      )}
      {contactoActivo && (
        <ContactoModal
          lead={contactoActivo.lead}
          medio={contactoActivo.medio}
          agentes={agentes}
          respuestas={respuestas}
          tenantId={tenantId}
          onClose={() => setContactoActivo(null)}
          onEnviar={enviarContacto}
        />
      )}
    </>
  );
}

// ─── Exportación del módulo ────────────────────────────────────────────────────
// Firma idéntica al resto de los módulos para que AppShell lo despache igual.
export default function ModuloLeadsEmprendimientos({ agent, onExit, config = {}, sharedState = {}, onEvent = () => {} }) {
  const {
    tenantId = null,
    logoUrl = null,
    backendUrl = null,
    isAdmin = agent?.role === "admin" || agent?.role === "superadmin",
  } = config;

  return (
    <LeadsApp
      agent={agent}
      onExit={onExit}
      isAdmin={isAdmin}
      tenantId={tenantId}
      backendUrl={backendUrl}
      onEvent={onEvent}
    />
  );
}
