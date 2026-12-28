// ─── UI COMPARTIDA — paleta, íconos, Logo, Badge, estilos globales ───────────

// ── Paleta de colores ─────────────────────────────────────────────────────────
export const C = {
  primary:       "#7A0C0C",
  primaryDark:   "#550101",
  primaryBg:     "#F9F0F0",
  primaryBgMid:  "#fdeaea",
  primaryBorder: "rgba(122,12,12,0.2)",
  accent:        "#9B1515",
  gold:          "#C9A84C",
  goldBg:        "#F5EDD5",
  goldBorder:    "#d4a84c",
  sidebarBg:     "#1C0505",
  bg:            "#FFFFFF",
  canvas:        "#FDFAF6", // fondo general de la app (Stone/papel — cálido tipo Notion)
  textPrimary:   "#44403C",
  textSecondary: "#78716C",
  textMuted:     "#A8A29E",
  borderSoft:    "#EDE4D3",
  borderStrong:  "#D6CBB5", // divisores marcados, hover de sidebar
  kpiGreen:  { bg:"#E6F5EE", border:"#1A7A4A", text:"#1A7A4A" },
  kpiBlue:   { bg:"#E8F0FA", border:"#1A4A8A", text:"#1A4A8A" },
  kpiRed:    { bg:"#F9F0F0", border:"#7A0C0C", text:"#7A0C0C" },
};

// ── SVG Icons ─────────────────────────────────────────────────────────────────
export const HouseIcon = ({ size = 16, stroke = "white", strokeWidth = 2 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth={strokeWidth}>
    <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>
    <polyline points="9 22 9 12 15 12 15 22"/>
  </svg>
);

export const HouseIconSimple = ({ size = 16, stroke = "white", strokeWidth = 2 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth={strokeWidth}>
    <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>
  </svg>
);

export const ShareIcon = ({ size = 13, stroke = "currentColor" }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth="2">
    <circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/>
    <line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/>
  </svg>
);

// ── Logo ──────────────────────────────────────────────────────────────────────
export function Logo({ logoUrl, size = 34, radius = 8 }) {
  if (logoUrl) {
    return (
      <img
        src={logoUrl}
        alt="logo"
        style={{ height: size, width: size, borderRadius: radius, objectFit: "cover", border: `1.5px solid ${C.primaryBorder}`, flexShrink: 0 }}
      />
    );
  }
  return (
    <div style={{ width: size, height: size, background: C.primary, borderRadius: radius, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
      <HouseIconSimple size={Math.round(size * 0.47)} />
    </div>
  );
}

// ── Badge ─────────────────────────────────────────────────────────────────────
export function Badge({ text, color = "" }) {
  const s = {
    display: "inline-block", fontSize: 11, fontWeight: 600,
    padding: "2px 8px", borderRadius: 4, letterSpacing: "0.3px",
  };
  if (color === "green")  { s.background = "#E6F5EE"; s.color = "#1A7A4A"; }
  else if (color === "red")    { s.background = "#FCEAEA"; s.color = "#7A0C0C"; }
  else if (color === "blue")   { s.background = "#E8F0FA"; s.color = "#1A4A8A"; }
  else if (color === "gold")   { s.background = "#F5EDD5"; s.color = "#8A5A00"; }
  else                         { s.background = "#EDE4D3"; s.color = "#44403C"; }
  return <span style={s}>{text}</span>;
}

// ── StatusBadge — como Badge, pero con puntito de color adelante ──────────────
// Patrón tomado del diseño de referencia de Magic Patterns (EstadoBadge),
// adaptado a la paleta de la app. Uso: <StatusBadge text="Al día" tone="green" />
const STATUS_TONES = {
  green: { bg: "#E6F5EE", color: "#1A7A4A", dot: "#1A7A4A" },
  gold:  { bg: "#F5EDD5", color: "#8A5A00", dot: "#C9A84C" },
  red:   { bg: "#FCEAEA", color: "#7A0C0C", dot: "#B91C1C" },
  blue:  { bg: "#E8F0FA", color: "#1A4A8A", dot: "#1A4A8A" },
  neutral: { bg: "#F5EFE4", color: "#78716C", dot: "#A8A29E" },
};
export function StatusBadge({ text, tone = "neutral", sufijo }) {
  const t = STATUS_TONES[tone] || STATUS_TONES.neutral;
  return (
    <span style={{
      display: "inline-flex", alignItems: "center", gap: 6,
      padding: "3px 10px", borderRadius: 20, fontSize: 11, fontWeight: 500,
      background: t.bg, color: t.color,
    }}>
      <span style={{ width: 6, height: 6, borderRadius: "50%", background: t.dot, flexShrink: 0 }} />
      {text}
      {sufijo ? <span style={{ opacity: 0.7 }}>· {sufijo}</span> : null}
    </span>
  );
}

// ── PageHeader — título + bajada + buscador + acciones ────────────────────────
// Patrón tomado del diseño de referencia de Magic Patterns (PageHeader),
// adaptado a la paleta cálida de la app. `acciones` recibe botones ya armados
// por el módulo que lo use (no impone estilos de botón, para no romper nada
// de lo que cada módulo ya tiene).
export function PageHeader({ titulo, bajada, onBuscar, buscarPlaceholder = "Buscar…", acciones }) {
  return (
    <div style={{
      display: "flex", flexWrap: "wrap", alignItems: "flex-end", justifyContent: "space-between",
      gap: 16, borderBottom: "1.5px solid var(--border)", background: "var(--bg)", padding: "18px 24px",
    }}>
      <div style={{ minWidth: 0 }}>
        <h1 style={{ fontSize: 19, fontWeight: 700, letterSpacing: "-0.3px", color: "var(--text-primary)", margin: 0 }}>{titulo}</h1>
        {bajada && <p style={{ marginTop: 4, fontSize: 13, color: "var(--text-secondary)" }}>{bajada}</p>}
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexShrink: 0 }}>
        {onBuscar && (
          <input
            type="search"
            placeholder={buscarPlaceholder}
            onChange={e => onBuscar(e.target.value)}
            style={{
              height: 36, width: 240, borderRadius: 8, border: "1.5px solid var(--border)",
              background: "#fff", padding: "0 12px", fontSize: 12.5, color: "var(--text-primary)",
            }}
          />
        )}
        {acciones}
      </div>
    </div>
  );
}

// ── MetricCard — tarjeta de KPI (etiqueta, valor grande, variación, detalle) ──
// Patrón tomado del diseño de referencia de Magic Patterns (MetricCard).
// `variacion` es opcional: { texto, positivo: bool, sentido: "sube" | "baja" }.
export function MetricCard({ etiqueta, valor, detalle, variacion }) {
  return (
    <div style={{ borderRadius: 12, border: "1.5px solid var(--border)", background: "#fff", padding: 20 }}>
      <div style={{ fontSize: 12, fontWeight: 500, color: "var(--text-secondary)" }}>{etiqueta}</div>
      <div style={{ marginTop: 10, display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
        <span style={{ fontSize: 28, fontWeight: 700, letterSpacing: "-0.4px", color: "var(--text-primary)" }}>{valor}</span>
        {variacion && (
          <span style={{ fontSize: 12, fontWeight: 600, color: variacion.positivo ? "#1A7A4A" : "#8A5A00" }}>
            {variacion.sentido === "baja" ? "▼" : "▲"} {variacion.texto}
          </span>
        )}
      </div>
      {detalle && <div style={{ marginTop: 8, fontSize: 12, color: "var(--text-muted)", lineHeight: 1.5 }}>{detalle}</div>}
    </div>
  );
}

// ── Inyección de estilos globales (una sola vez) ──────────────────────────────
const GLOBAL_CSS = `
  @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=DM+Serif+Display&display=swap');
  :root {
    --bordo: #7A0C0C; --bordo-light: #9B1515; --bordo-bg: #FFF0F0; --bordo-border: rgba(122,12,12,0.15);
    --gold: #C9A84C; --gold-light: #F5EDD5; --white: #FFFFFF; --bg: #FDFAF6;
    --sidebar-bg: #1C0505; --sidebar-text: rgba(255,255,255,0.65); --sidebar-active: #FFFFFF;
    --text-primary: #44403C; --text-secondary: #78716C; --text-muted: #A8A29E;
    --border: #EDE4D3; --border-strong: #D6CBB5; --card: #FFFFFF;
    --success: #1A7A4A; --success-bg: #E6F5EE; --warning: #8A5A00; --warning-bg: #FFF3D6;
    --danger: #7A0C0C; --danger-bg: #FCEAEA; --blue: #1A4A8A; --blue-bg: #E8F0FA;
    --color-background-primary:   #FFFFFF;
    --color-background-secondary: #F5EFE4;
    --color-background-tertiary:  #FFFFFF;
    --color-background-danger:    #FCEAEA;
    --color-background-success:   #E6F5EE;
    --color-text-primary:         #44403C;
    --color-text-secondary:       #78716C;
    --color-text-tertiary:        #A8A29E;
    --color-text-danger:          #7A0C0C;
    --color-text-success:         #1A7A4A;
    --color-border-tertiary:      #EDE4D3;
    --color-border-danger:        rgba(122,12,12,0.3);
    --color-border-success:       rgba(26,122,74,0.3);
  }
  *, *::before, *::after { box-sizing: border-box; }
  body { font-family: 'Inter', sans-serif !important; font-weight: 400; background: var(--bg); color: var(--text-primary); -webkit-font-smoothing: antialiased; }
  input, select, textarea, button { font-family: 'Inter', sans-serif; }
  h1, h2, h3, h4 { font-family: 'Inter', sans-serif; }
  input, select, textarea {
    font-size: 15px !important; padding: 9px 12px; border: 1.5px solid var(--border-strong);
    border-radius: 8px; background: #FFFFFF; color: var(--text-primary);
    width: 100%; transition: border-color 0.15s;
  }
  input:focus, select:focus, textarea:focus { outline: none; border-color: var(--bordo); }
  @keyframes spin { to { transform: rotate(360deg); } }
  @keyframes fadeIn { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: translateY(0); } }
  .prop-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px; }
  @media (max-width: 768px) { .prop-grid { grid-template-columns: 1fr; } }
  .alq-modal-overlay {
    position: fixed; inset: 0; background: rgba(0,0,0,0.45); z-index: 400;
    display: flex; align-items: center; justify-content: center; padding: 1rem; overflow-y: auto;
  }
  .alq-modal-box {
    background: #fff; border-radius: 16px; padding: 1.75rem;
    width: 100%; max-width: 580px; box-sizing: border-box;
    border: 1px solid var(--bordo-border); box-shadow: 0 8px 40px rgba(0,0,0,0.15);
    animation: fadeIn 0.18s ease; position: relative; max-height: 90vh; overflow-y: auto;
  }
  .alq-modal-box.wide { max-width: 760px; }
  .alq-modal-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 1.25rem; padding-bottom: 0.75rem; border-bottom: 1px solid var(--border); }
  .alq-modal-title { font-size: 16px; font-weight: 600; color: var(--bordo); margin: 0; }
  .alq-modal-close { width: 32px; height: 32px; border-radius: 50%; border: none; background: #EDE4D3; color: #44403C; font-size: 16px; cursor: pointer; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
  .alq-modal-close:hover { background: var(--bordo-bg); color: var(--bordo); }
  .app-shell { display: flex; min-height: 100vh; }
  .sidebar { width: 220px; min-width: 220px; background: var(--sidebar-bg); display: flex; flex-direction: column; position: fixed; top: 0; left: 0; bottom: 0; z-index: 20; overflow-y: auto; transition: transform 0.25s ease; }
  .sidebar-logo { padding: 18px 16px 14px; border-bottom: 1px solid rgba(255,255,255,0.08); }
  .logo-box { background: var(--bordo); border-radius: 8px; padding: 10px 12px; display: flex; align-items: center; gap: 10px; }
  .logo-initial { width: 30px; height: 30px; background: rgba(255,255,255,0.15); border-radius: 8px; display: flex; align-items: center; justify-content: center; font-family: 'DM Serif Display', serif; font-size: 16px; color: white; }
  .logo-name { font-size: 11px; letter-spacing: 2.5px; color: white; text-transform: uppercase; font-weight: 400; }
  .logo-sub { font-size: 9px; color: rgba(255,255,255,0.4); letter-spacing: 1px; margin-top: 1px; }
  .sidebar-section { padding: 14px 10px 4px; }
  .sidebar-label { font-size: 10px; letter-spacing: 1.5px; text-transform: uppercase; color: rgba(255,255,255,0.3); padding: 0 8px; margin-bottom: 4px; }
  .nav-item { display: flex; align-items: center; gap: 9px; padding: 10px 10px; border-radius: 7px; cursor: pointer; transition: all 0.15s; margin-bottom: 2px; font-size: 13px; font-weight: 400; color: var(--sidebar-text); border: none; background: none; width: 100%; text-align: left; }
  .nav-item:hover { background: rgba(255,255,255,0.08); color: rgba(255,255,255,0.9); }
  .nav-item.active { background: var(--bordo); color: white; font-weight: 600; }
  .nav-icon { width: 16px; height: 16px; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
  .nav-badge { margin-left: auto; font-size: 10.5px; font-weight: 700; min-width: 16px; height: 16px; padding: 0 5px; border-radius: 8px; background: rgba(255,255,255,0.14); color: rgba(255,255,255,0.85); display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
  .nav-item.active .nav-badge { background: rgba(255,255,255,0.28); color: white; }
  .sidebar-footer { margin-top: auto; padding: 12px; border-top: 1px solid rgba(255,255,255,0.08); }
  .user-card { display: flex; align-items: center; gap: 9px; padding: 8px 10px; border-radius: 8px; background: rgba(255,255,255,0.06); }
  .user-avatar { width: 30px; height: 30px; border-radius: 50%; background: var(--bordo); display: flex; align-items: center; justify-content: center; font-size: 12px; font-weight: 600; color: white; flex-shrink: 0; }
  .user-name { font-size: 12px; color: rgba(255,255,255,0.85); font-weight: 500; }
  .user-role { font-size: 10px; color: rgba(255,255,255,0.4); margin-top: 1px; }
  .sidebar-overlay { display: none; position: fixed; inset: 0; background: rgba(0,0,0,0.5); z-index: 19; }
  .main-content { margin-left: 220px; min-height: 100vh; background: var(--bg); }
  .topbar { background: #FFFFFF; border-bottom: 1.5px solid var(--border); padding: 0 24px; height: 56px; display: flex; align-items: center; gap: 14px; position: sticky; top: 0; z-index: 100; box-shadow: 0 2px 8px rgba(255,255,255,1); }
  .topbar-title { font-size: 15px; font-weight: 700; color: var(--text-primary); letter-spacing: -0.3px; }
  .topbar-subtitle { font-size: 11px; color: var(--text-muted); margin-top: 1px; }
  .page-content { padding: 20px 24px; }
  .rc { background: white; border-radius: 12px; border: 1.5px solid var(--border); overflow: hidden; }
  .rc-pad { padding: 1rem 1.25rem; }
  .rc-header { padding: 12px 16px; border-bottom: 1.5px solid var(--border); display: flex; align-items: center; gap: 10px; }
  .rc-title { font-size: 14px; font-weight: 700; color: var(--text-primary); }
  table { border-collapse: collapse; width: 100%; }
  th { font-size: 11px; font-weight: 700; color: var(--text-secondary); letter-spacing: 0.5px; text-transform: uppercase; padding: 10px 12px; background: #F5EFE4; border-bottom: 1.5px solid var(--border); white-space: nowrap; }
  td { font-size: 13.5px; padding: 11px 12px; border-bottom: 1px solid var(--border); color: var(--text-primary); vertical-align: middle; }
  tr:last-child td { border-bottom: none; }
  tr:hover td { background: #FAF6EE; }
  .prop-search-bar { background: white; border: 1.5px solid var(--border-strong); border-radius: 8px; padding: 9px 12px; display: flex; align-items: center; gap: 8px; margin-bottom: 10px; }
  .prop-search-bar input { border: none !important; outline: none; flex: 1; font-size: 14px; font-family: 'Inter', sans-serif; color: var(--text-primary); background: transparent; padding: 0 !important; }
  .prop-search-bar input::placeholder { color: var(--text-muted); }
  @media (max-width: 768px) {
    .sidebar { transform: translateX(-100%); }
    .sidebar.mobile-open { transform: translateX(0); }
    .sidebar-overlay.mobile-open { display: block; }
    .main-content { margin-left: 0; }
    .topbar { padding: 0 14px; gap: 10px; }
    .page-content { padding: 14px; }
    .alq-modal-box { padding: 1.25rem; border-radius: 12px; }
    .alq-modal-box.wide { max-width: 100%; }
    th, td { font-size: 12px; padding: 9px 8px; }
    .rc-header { padding: 10px 12px; }
  }
  .alq-shell { display: flex; min-height: 100vh; }
  .alq-sidebar-desktop { width: 200px; min-width: 200px; position: fixed; top: 0; left: 0; bottom: 0; z-index: 20; overflow-y: auto; }
  .alq-sidebar-mobile { position: fixed; top: 0; left: 0; bottom: 0; width: 200px; z-index: 300; transform: translateX(-100%); transition: transform 0.22s ease; overflow-y: auto; }
  .alq-sidebar-mobile.open { transform: translateX(0); }
  .alq-main { margin-left: 200px; min-height: 100vh; flex: 1; }
  .alq-topbar-mobile { display: none; align-items: center; justify-content: space-between; padding: 0 14px; height: 50px; background: #FFFFFF; border-bottom: 1.5px solid var(--border); position: sticky; top: 0; z-index: 100; box-shadow: 0 2px 8px rgba(255,255,255,1); }
  @media (max-width: 768px) {
    .alq-sidebar-desktop { display: none; }
    .alq-main { margin-left: 0; }
    .alq-topbar-mobile { display: flex; }
  }
  /* Hamburguesa del hub de módulos (AppShell) — solo visible en mobile */
  .appshell-hamburger { display: none; width: 34px; height: 34px; border-radius: 8px; border: 1.5px solid var(--border); background: #fff; cursor: pointer; align-items: center; justify-content: center; flex-shrink: 0; }
  @media (max-width: 768px) {
    .appshell-hamburger { display: flex; }
  }
`;

export function injectGlobalStyles() {
  if (!document.getElementById("gis-global-css")) {
    const s = document.createElement("style");
    s.id = "gis-global-css";
    s.textContent = GLOBAL_CSS;
    document.head.appendChild(s);
  }
}
