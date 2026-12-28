// ─── UTILIDADES COMPARTIDAS ───────────────────────────────────────────────────

// ── Formateo numérico ─────────────────────────────────────────────────────────
export const fmt = (n, d = 0) =>
  (n == null || n === "")
    ? "-"
    : new Intl.NumberFormat("es-AR", { minimumFractionDigits: d, maximumFractionDigits: d }).format(n);

export const fmtMoney = n =>
  (n == null || n === "" || isNaN(n))
    ? "-"
    : "USD " + new Intl.NumberFormat("es-AR").format(Math.round(n));

export const fmtPesos = n =>
  n == null || isNaN(n)
    ? "-"
    : "$\u00a0" + new Intl.NumberFormat("es-AR").format(Math.round(n));

export const fmtDate = d =>
  d ? new Date(d + "T00:00:00").toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric" }) : "-";

// ── Generador de IDs ──────────────────────────────────────────────────────────
export const genId = (prefix, seq) =>
  `ALV-${prefix}-${new Date().getFullYear()}-${String(seq).padStart(4, "0")}-${Math.random().toString(36).substr(2, 4).toUpperCase()}`;

// ── Compartir / Share ─────────────────────────────────────────────────────────
export const share = async text => {
  if (navigator.share) {
    try { await navigator.share({ text }); return; } catch {}
  }
  try { await navigator.clipboard.writeText(text); } catch {}
};

export const shareViaWhatsApp = (texto, telefono) => {
  const num = (telefono || "").replace(/\D/g, "");
  const url = num
    ? `https://wa.me/${num}?text=${encodeURIComponent(texto)}`
    : `https://wa.me/?text=${encodeURIComponent(texto)}`;
  window.open(url, "_blank");
};

export const shareViaMail = (asunto, cuerpo, email) => {
  const to = email ? encodeURIComponent(email) : "";
  window.open(`mailto:${to}?subject=${encodeURIComponent(asunto)}&body=${encodeURIComponent(cuerpo)}`, "_blank");
};

// ── Normalización de texto ────────────────────────────────────────────────────
export function toTitleCase(str) {
  if (!str) return str;
  const lowers = ["de","del","la","las","los","y","en","a","el"];
  return str.toLowerCase().split(" ").map((w, i) =>
    i === 0 || !lowers.includes(w) ? w.charAt(0).toUpperCase() + w.slice(1) : w
  ).join(" ");
}

// ── Datos demo — Agentes iniciales ───────────────────────────────────────────
// Estos se usan como fallback si Supabase no tiene agentes cargados
export const INIT_AGENTS = [
  { id: 1, email: "admin@tasaapp.com",  password: "admin123", name: "Administrador",  role: "admin", activo: true, telefono: "" },
  { id: 2, email: "jperez@inmob.com",   password: "1234",     name: "Juan Pérez",     role: "agent", activo: true, telefono: "" },
  { id: 3, email: "mgarcia@inmob.com",  password: "1234",     name: "María García",   role: "agent", activo: true, telefono: "" },
];

// ── Backend Render (microservicio Word) ───────────────────────────────────────
export const BACKEND_URL_GLOBAL = "https://app-gestion-backend-zhsr.onrender.com";

// Estado global compartido entre módulos (fuera de React, singleton)
export const RenderBackend = {
  status: "unknown",      // "unknown" | "online" | "offline"
  lastCallTs: 0,
  _listeners: new Set(),

  notify() { this._listeners.forEach(fn => fn({ status: this.status, lastCallTs: this.lastCallTs })); },
  subscribe(fn) { this._listeners.add(fn); return () => this._listeners.delete(fn); },
  setOnline()  { this.status = "online";  this.lastCallTs = Date.now(); this.notify(); },
  setOffline() { this.status = "offline"; this.notify(); },
  isCold() { return this.lastCallTs === 0 || (Date.now() - this.lastCallTs) > 30000; },

  async warmup(agentName, logFn) {
    try {
      const r = await fetch(BACKEND_URL_GLOBAL + "/health", { signal: AbortSignal.timeout(60000) });
      this.setOnline();
      if (logFn) logFn({ nivel: "info", categoria: "backend", mensaje: "Warm-up Render exitoso al login", detalle: `HTTP ${r.status}`, agente: agentName });
    } catch(e) {
      this.setOffline();
      if (logFn) logFn({ nivel: "error", categoria: "backend", mensaje: "Warm-up Render falló al login", detalle: e.message, agente: agentName });
    }
  },
};
