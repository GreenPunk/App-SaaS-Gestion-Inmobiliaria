import { useState, useEffect, useMemo } from "react";
import { SB_URL, SB_KEY } from "../shared/supabase.js";
import { C } from "../shared/ui.jsx";

// Ruta: /inquilinos-propietarios — lectura de datos propios + alta de reclamos + informe de pagos con comprobante (solo inquilinos), sin usuarios nuevos.
const P = C?.primary || "#7A0C0C", GOLD = "#C9A84C", CREAM = "#FDFAF6", LINE = "#EDE4D3", INK = "#2B2622", OK = "#1A7A4A";
const $ = n => n == null || isNaN(n) ? "-" : "$\u00a0" + new Intl.NumberFormat("es-AR").format(Math.round(n));
const fd = d => d ? new Date(String(d).slice(0, 10) + "T00:00:00").toLocaleDateString("es-AR") : "-";
const dir = p => p ? [p.direccion, p.piso, p.unidadEdificio && p.unidadEdificio !== p.piso ? `(${p.unidadEdificio})` : ""].filter(Boolean).join(" ") : "—";
const pagado = p => p.estado === "Pagado";
const hoy = () => new Date().toISOString().slice(0, 10);
const hoyL = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10); // fecha local del usuario
const MIMES_OK = ["application/pdf", "image/jpeg", "image/png", "image/webp"];
// Saldo de una cuota: total = alquiler del mes (monto); pagado = parciales aprobados; pendiente = lo que falta
const pagadoParcial = p => Number(p.montoPagadoParcial ?? (p.pagosParciales || []).reduce((s, x) => s + (Number(x.monto) || 0), 0)) || 0;
const pend = p => p.estado === "Saldo pendiente" ? Math.max(0, Number(p.saldoPendiente ?? (p.monto || 0) - pagadoParcial(p)) || 0) : (p.monto || 0);
// Número escrito a la argentina: "150.000", "150000,50", "$ 150.000,50"
const numAR = v => { let t = String(v ?? "").replace(/[\s$]/g, ""); if (!t) return NaN; if (t.includes(",")) t = t.replace(/\./g, "").replace(",", "."); else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, ""); const n = Number(t); return Number.isFinite(n) ? n : NaN; };

async function api(body) {
  const r = await fetch(`${SB_URL}/functions/v1/portal`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` },
    body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.error || "No pudimos conectarnos. Probá de nuevo."); e.status = r.status; throw e; }
  return j;
}

function csv(nombre, filas) {
  if (!filas.length) return;
  const k = Object.keys(filas[0]);
  const t = "\ufeff" + [k, ...filas.map(r => k.map(c => r[c]))]
    .map(l => l.map(v => `"${String(v ?? "").replace(/"/g, '""')}"`).join(";")).join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([t], { type: "text/csv;charset=utf-8" }));
  a.download = nombre + ".csv"; a.click(); URL.revokeObjectURL(a.href);
}

const card = { background: "#fff", border: `1px solid ${LINE}`, borderRadius: 14, padding: "1.25rem" };
const btn = { minHeight: 48, padding: "0 20px", borderRadius: 10, border: "none", background: P, color: "#fff", fontSize: 16, fontWeight: 600, cursor: "pointer" };
const btnO = { ...btn, background: "#fff", color: P, border: `1.5px solid ${P}` };
const input = { width: "100%", minHeight: 52, fontSize: 17, padding: "0 14px", border: `1.5px solid ${LINE}`, borderRadius: 10, boxSizing: "border-box", color: INK };
const Chip = ({ ok, children }) => <span style={{ padding: "3px 10px", borderRadius: 20, fontSize: 14, fontWeight: 600, background: ok ? "#E6F5EE" : "#FCEAEA", color: ok ? OK : "#7A0C0C" }}>{children}</span>;
const Empty = ({ children }) => <div style={{ ...card, textAlign: "center", color: "#6B625A", fontSize: 16 }}>{children}</div>;

const ChipAm = ({ children }) => <span style={{ padding: "3px 10px", borderRadius: 20, fontSize: 14, fontWeight: 600, background: "#FFF3D6", color: "#8A5A00" }}>{children}</span>;

const linkBtn = { background: "none", border: "none", padding: 0, color: P, font: "inherit", fontWeight: 700, textDecoration: "underline", cursor: "pointer", textAlign: "left", minHeight: 44 };
const Kpi = ({ t, v, c }) => <div style={{ ...card, padding: "10px 14px", flex: "1 1 140px" }}><div style={{ fontSize: 14, color: "#5E554D" }}>{t}</div><div style={{ fontSize: 24, fontWeight: 700, color: c || INK }}>{v}</div></div>;
const uniDe = p => { const u = String(p?.unidadEdificio || p?.piso || "").trim(); return u ? (/^\d+$/.test(u) ? `Depto ${u}` : u) : dir(p); };
const estadoItem = it => !it.cs.length ? "Sin contrato" : !it.cs.some(c => c.estado === "Vigente") ? (it.prim?.estado || "Sin contrato") : it.deuda.length ? "Debe" : "Al día";
function useMedia(q) {
  const [m, setM] = useState(() => typeof window !== "undefined" && window.matchMedia(q).matches);
  useEffect(() => { const mq = window.matchMedia(q), f = () => setM(mq.matches); mq.addEventListener("change", f); f(); return () => mq.removeEventListener("change", f); }, [q]);
  return m;
}

function Tabla({ cols, rows, ancho }) {
  if (!rows.length) return <Empty>No hay información para mostrar.</Empty>;
  if (!ancho) {
    const ult = cols.length - 1;
    return (
      <div style={{ display: "grid", gap: 8 }}>
        {rows.map((r, i) => (
          <div key={i} style={{ ...card, padding: "12px 14px", display: "grid", gap: 4 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}><strong>{cols[0][1](r)}</strong>{ult > 0 && <span>{cols[ult][1](r)}</span>}</div>
            {cols.slice(1, ult).map(c => <div key={c[0]} style={{ fontSize: 15, color: "#4A423B" }}><span style={{ color: "#6B625A" }}>{c[0]}: </span>{c[1](r)}</div>)}
          </div>
        ))}
      </div>
    );
  }
  return (
    <div style={{ ...card, padding: 0, overflowX: "auto" }}>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 16 }}>
        <thead><tr>{cols.map(c => <th key={c[0]} style={{ textAlign: "left", padding: "12px 14px", background: CREAM, borderBottom: `1px solid ${LINE}`, fontWeight: 600 }}>{c[0]}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}>{cols.map(c => <td key={c[0]} style={{ padding: "10px 14px", borderBottom: `1px solid ${LINE}` }}>{c[1](r)}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

function Login({ onEnter }) {
  const [dni, setDni] = useState(""), [contacto, setContacto] = useState("");
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false), [perfiles, setPerfiles] = useState(null);
  async function enviar(e) {
    e.preventDefault(); setErr(""); setBusy(true);
    try {
      const { perfiles } = await api({ action: "login", dni, contacto });
      perfiles.length === 1 ? onEnter(perfiles[0]) : setPerfiles(perfiles);
    } catch (x) { setErr(x.message); } finally { setBusy(false); }
  }
  return (
    <div style={{ maxWidth: 440, margin: "0 auto", padding: "2rem 1rem" }}>
      <h1 style={{ color: P, fontSize: 28, margin: "0 0 6px" }}>Mi alquiler</h1>
      <p style={{ fontSize: 17, color: "#6B625A", margin: "0 0 1.5rem" }}>Consultá tu contrato, tus cuotas y tus documentos.</p>
      {perfiles ? (
        <div style={{ ...card, display: "grid", gap: 10 }}>
          <strong style={{ fontSize: 18 }}>¿Con qué perfil querés ingresar?</strong>
          {perfiles.map((p, i) => <button key={i} style={btnO} onClick={() => onEnter(p)}>{p.rol === "inquilino" ? "Inquilino" : "Propietario"}{p.inmobiliaria ? ` — ${p.inmobiliaria}` : ""}</button>)}
        </div>
      ) : (
        <form onSubmit={enviar} style={{ ...card, display: "grid", gap: 16 }}>
          <label style={{ display: "grid", gap: 6, fontSize: 16, fontWeight: 600 }}>DNI
            <input style={input} inputMode="numeric" autoComplete="off" placeholder="Solo números" value={dni} onChange={e => setDni(e.target.value)} required />
          </label>
          <label style={{ display: "grid", gap: 6, fontSize: 16, fontWeight: 600 }}>Email o teléfono
            <input style={input} autoComplete="email" placeholder="El que registraste en la inmobiliaria" value={contacto} onChange={e => setContacto(e.target.value)} required />
          </label>
          {err && <div role="alert" style={{ color: "#7A0C0C", background: "#FCEAEA", padding: "10px 12px", borderRadius: 8, fontSize: 16 }}>{err}</div>}
          <button style={{ ...btn, opacity: busy ? .6 : 1 }} disabled={busy}>{busy ? "Verificando…" : "Ingresar"}</button>
        </form>
      )}
    </div>
  );
}

function NuevoReclamo({ opciones, campo, token, onCreado, onSalir, fija, fijaLabel }) {
  const inicial = fija ? String(fija) : opciones.length === 1 ? String(opciones[0].value) : "";
  const [abierto, setAbierto] = useState(false), [texto, setTexto] = useState(""), [sel, setSel] = useState(inicial);
  const [busy, setBusy] = useState(false), [err, setErr] = useState(""), [ok, setOk] = useState(false);
  useEffect(() => { setSel(inicial); }, [inicial]);
  const pedirSel = !fija && opciones.length > 1;
  const faltaSel = pedirSel && !sel;
  const grupos = [...new Set(opciones.map(o => o.group || ""))];
  const opt = o => <option key={o.value} value={o.value}>{o.label}</option>;
  async function enviar(e) {
    e.preventDefault(); setErr(""); setBusy(true);
    try {
      await api({ action: "crear_reclamo", token, descripcion: texto, ...(sel ? { [campo]: sel } : {}) });
      setTexto(""); setAbierto(false); setOk(true);
      await onCreado();
    } catch (x) { x.status === 401 ? onSalir() : setErr(x.message); } finally { setBusy(false); }
  }
  if (!abierto) return (
    <div style={{ display: "grid", gap: 10 }}>
      {ok && <div role="status" style={{ color: OK, background: "#E6F5EE", padding: "12px 14px", borderRadius: 10, fontSize: 16 }}>Recibimos tu reclamo. La inmobiliaria se va a comunicar con vos.</div>}
      <div><button style={btn} onClick={() => { setOk(false); setAbierto(true); }}>Nuevo reclamo</button></div>
    </div>
  );
  return (
    <form onSubmit={enviar} style={{ ...card, display: "grid", gap: 14 }}>
      <strong style={{ fontSize: 18 }}>Nuevo reclamo</strong>
      {fija && fijaLabel && <div style={{ fontSize: 16 }}>Sobre: <strong>{fijaLabel}</strong></div>}
      {pedirSel && (
        <label style={{ display: "grid", gap: 6, fontSize: 16, fontWeight: 600 }}>{campo === "contratoId" ? "¿Sobre qué contrato?" : "¿Sobre qué propiedad?"}
          <select style={input} value={sel} onChange={e => setSel(e.target.value)} required>
            <option value="">Elegí una opción</option>
            {grupos.map(g => g ? <optgroup key={g} label={g}>{opciones.filter(o => o.group === g).map(opt)}</optgroup> : opciones.filter(o => !o.group).map(opt))}
          </select>
        </label>
      )}
      <label style={{ display: "grid", gap: 6, fontSize: 16, fontWeight: 600 }}>Contanos qué querés comunicar
        <textarea style={{ ...input, minHeight: 110, padding: "12px 14px", resize: "vertical", fontFamily: "inherit", lineHeight: 1.5 }} rows={4} maxLength={1000} value={texto} onChange={e => setTexto(e.target.value)} placeholder="Escribí acá tu reclamo o mensaje" required />
        <small style={{ fontWeight: 400, color: "#6B625A" }}>{texto.length}/1000</small>
      </label>
      {err && <div role="alert" style={{ color: "#7A0C0C", background: "#FCEAEA", padding: "10px 12px", borderRadius: 8, fontSize: 16 }}>{err}</div>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button style={{ ...btn, opacity: busy ? .6 : 1 }} disabled={busy || texto.trim().length < 5 || faltaSel}>{busy ? "Enviando…" : "Enviar reclamo"}</button>
        <button type="button" style={btnO} onClick={() => { setAbierto(false); setErr(""); }}>Cancelar</button>
      </div>
    </form>
  );
}

// Estado de una cuota. "Saldo pendiente" muestra total, pagado y pendiente. Si hay un informe de pago en revisión o rechazado, también se ve.
function EstadoCuota({ p, vencida, inf }) {
  const saldo = p.estado === "Saldo pendiente", rev = inf?.estado === "En revisión", rech = inf?.estado === "Rechazado" && !pagado(p);
  return (
    <div style={{ display: "grid", gap: 4, justifyItems: "start" }}>
      {saldo ? <ChipAm>Saldo pendiente</ChipAm> : <Chip ok={pagado(p)}>{pagado(p) ? "Pagada" : vencida ? "Vencida" : "Pendiente"}</Chip>}
      {saldo && <div style={{ fontSize: 14, color: "#4A423B", lineHeight: 1.45 }}>Total {$(p.monto)}<br />Pagado {$(pagadoParcial(p))}<br /><strong>Pendiente {$(pend(p))}</strong></div>}
      {rev && <ChipAm>Pago en revisión</ChipAm>}
      {rech && <div role="note" style={{ fontSize: 14, color: "#7A0C0C" }}>Tu informe de pago fue rechazado{inf.motivoRechazo ? `: ${inf.motivoRechazo}` : "."}</div>}
    </div>
  );
}

// Informar un pago (solo inquilinos): sube el comprobante al bucket privado con una URL firmada y registra el informe "En revisión".
function InformarPago({ cuotas, token, multi, dirDe, onCreado, onSalir }) {
  const [abierto, setAbierto] = useState(false), [ok, setOk] = useState(false);
  const [pid, setPid] = useState(""), [tipo, setTipo] = useState("total"), [monto, setMonto] = useState("");
  const [fecha, setFecha] = useState(hoyL()), [com, setCom] = useState(""), [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const clave = cuotas.map(c => c.id).join(",");
  const cuota = cuotas.find(c => String(c.id) === String(pid));
  useEffect(() => { setPid(cuotas.length === 1 ? String(cuotas[0].id) : prev => cuotas.some(c => String(c.id) === prev) ? prev : ""); }, [clave]);
  useEffect(() => { setMonto(cuota && tipo === "total" ? String(Math.round(pend(cuota))) : ""); }, [pid, tipo]);
  const n = numAR(monto);
  const lbl = { display: "grid", gap: 6, fontSize: 16, fontWeight: 600 };
  async function enviar(e) {
    e.preventDefault(); setErr("");
    if (!cuota) return setErr("Elegí la cuota que pagaste.");
    if (!(n > 0)) return setErr("Indicá el monto que pagaste.");
    if (!fecha || fecha > hoyL()) return setErr("Indicá la fecha en que pagaste (no puede ser futura).");
    if (!file) return setErr("Adjuntá el comprobante de la transferencia.");
    if (!MIMES_OK.includes(file.type)) return setErr("El comprobante tiene que ser PDF, JPG, PNG o WEBP.");
    if (file.size > 5 * 1024 * 1024) return setErr("El archivo es muy pesado (máximo 5 MB).");
    setBusy(true);
    try {
      const r = await api({ action: "pago_upload_url", token, contratoId: cuota.contratoId, tipoArchivo: file.type, tamano: file.size });
      const fd = new FormData(); fd.append("cacheControl", "3600"); fd.append("", file);
      const up = await fetch(r.signedUrl, { method: "PUT", headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "x-upsert": "false" }, body: fd });
      if (!up.ok) throw new Error("No pudimos subir el comprobante. Probá de nuevo.");
      await api({ action: "informar_pago", token, contratoId: cuota.contratoId, pagoId: cuota.id, tipo, monto: n, fechaPago: fecha, comentario: com.trim(), comprobantePath: r.path, comprobanteNombre: file.name });
      setFile(null); setCom(""); setTipo("total"); setAbierto(false); setOk(true);
      await onCreado();
    } catch (x) { x.status === 401 ? onSalir() : setErr(x.message); } finally { setBusy(false); }
  }
  if (!abierto) return (
    <div style={{ display: "grid", gap: 10 }}>
      {ok && <div role="status" style={{ color: OK, background: "#E6F5EE", padding: "12px 14px", borderRadius: 10, fontSize: 16 }}>Recibimos tu informe de pago. La inmobiliaria lo va a revisar y, cuando lo confirme, lo vas a ver reflejado en tus cuotas.</div>}
      <div><button style={btn} onClick={() => { setOk(false); setAbierto(true); }}>Informar un pago</button></div>
    </div>
  );
  return (
    <form onSubmit={enviar} style={{ ...card, display: "grid", gap: 14 }}>
      <strong style={{ fontSize: 18 }}>Informar un pago</strong>
      <label style={lbl}>¿Qué cuota pagaste?
        <select style={input} value={pid} onChange={e => setPid(e.target.value)} required>
          <option value="">Elegí una cuota</option>
          {cuotas.map(c => <option key={c.id} value={c.id}>{c.periodo}{multi ? ` · ${dirDe(c)}` : ""} — falta {$(pend(c))}</option>)}
        </select>
      </label>
      <div style={{ display: "grid", gap: 6 }}>
        <span style={{ fontSize: 16, fontWeight: 600 }}>¿Pagaste la cuota completa o una parte?</span>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button type="button" aria-pressed={tipo === "total"} style={tipo === "total" ? btn : btnO} onClick={() => setTipo("total")}>Pagué la cuota completa</button>
          <button type="button" aria-pressed={tipo === "parcial"} style={tipo === "parcial" ? btn : btnO} onClick={() => setTipo("parcial")}>Pagué una parte</button>
        </div>
      </div>
      <label style={lbl}>Monto que pagaste
        <input style={input} inputMode="decimal" autoComplete="off" placeholder="Por ejemplo: 150.000" value={monto} onChange={e => setMonto(e.target.value)} required />
        {n > 0 && <small style={{ fontWeight: 400, color: "#6B625A" }}>Estás informando {$(n)}</small>}
      </label>
      <label style={lbl}>Fecha en que pagaste
        <input style={input} type="date" max={hoyL()} value={fecha} onChange={e => setFecha(e.target.value)} required />
      </label>
      <label style={lbl}>Comprobante de la transferencia
        <input style={{ ...input, padding: "10px 14px", minHeight: 52 }} type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp" onChange={e => setFile(e.target.files?.[0] || null)} required />
        <small style={{ fontWeight: 400, color: "#6B625A" }}>PDF, JPG, PNG o WEBP · máximo 5 MB</small>
      </label>
      <label style={lbl}>Comentario (opcional)
        <textarea style={{ ...input, minHeight: 80, padding: "12px 14px", resize: "vertical", fontFamily: "inherit", lineHeight: 1.5 }} rows={3} maxLength={300} value={com} onChange={e => setCom(e.target.value)} />
        <small style={{ fontWeight: 400, color: "#6B625A" }}>{com.length}/300</small>
      </label>
      {err && <div role="alert" style={{ color: "#7A0C0C", background: "#FCEAEA", padding: "10px 12px", borderRadius: 8, fontSize: 16 }}>{err}</div>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button style={{ ...btn, opacity: busy ? .6 : 1 }} disabled={busy}>{busy ? "Enviando…" : "Enviar informe"}</button>
        <button type="button" style={btnO} disabled={busy} onClick={() => { setAbierto(false); setErr(""); }}>Cancelar</button>
      </div>
    </form>
  );
}

function Portal({ perfil, onSalir }) {
  const [d, setD] = useState(null), [err, setErr] = useState(""), [tab, setTab] = useState("resumen"), [filtro, setFiltro] = useState("todas");
  const [sel, setSel] = useState("all"), [chip, setChip] = useState("todas"), [q, setQ] = useState("");
  const ancho = useMedia("(min-width: 900px)");
  useEffect(() => { api({ action: "data", token: perfil.token }).then(setD).catch(e => e.status === 401 ? onSalir() : setErr(e.message)); }, []);
  const recargar = () => api({ action: "data", token: perfil.token }).then(setD).catch(() => {});
  const esInq = perfil.rol === "inquilino";
  const M = useMemo(() => {
    if (!d) return null;
    const hoyS = hoy();
    const prop = id => d.propiedades.find(p => String(p.id) === String(id));
    const inq = id => d.inquilinos.find(i => String(i.id) === String(id))?.nombre || "—";
    const vencida = p => !pagado(p) && p.fechaVencimientoCuota && p.fechaVencimientoCuota < hoyS;
    const pagos = [...d.pagos].sort((a, b) => String(b.periodo).localeCompare(String(a.periodo)));
    const items = d.propiedades
      .filter(p => !p.esEdificio || d.contratos.some(c => String(c.propiedadId) === String(p.id)))
      .map(p => {
        const cs = d.contratos.filter(c => String(c.propiedadId) === String(p.id));
        const prim = cs.find(c => c.estado === "Vigente") || [...cs].sort((a, b) => String(b.fechaFin).localeCompare(String(a.fechaFin)))[0] || null;
        const ids = cs.map(c => String(c.id));
        const deuda = pagos.filter(x => ids.includes(String(x.contratoId)) && vencida(x));
        return { key: String(p.id), prop: p, cs, prim, deuda, debe: deuda.reduce((s, x) => s + pend(x) + (x.mora || 0), 0), g: p.edificioId ? "e" + p.edificioId : "s" + p.id, texto: (dir(p) + " " + (!esInq && prim ? inq(prim.inquilinoId) : "")).toLowerCase() };
      })
      .sort((a, b) => dir(a.prop).localeCompare(dir(b.prop), "es", { numeric: true }));
    const grupos = [], mapa = {};
    items.forEach(it => { let g = mapa[it.g]; if (!g) { g = mapa[it.g] = { key: it.g, items: [] }; grupos.push(g); } g.items.push(it); });
    grupos.forEach(g => { const ed = d.propiedades.find(p => p.esEdificio && "e" + p.id === g.key); g.titulo = ed?.direccion || g.items[0].prop.direccion || dir(g.items[0].prop); g.multi = g.items.length > 1; });
    const itemDeContrato = {}; items.forEach(it => it.cs.forEach(c => { itemDeContrato[String(c.id)] = it; }));
    return { prop, inq, vencida, pagos, items, grupos, mapa, itemDeContrato };
  }, [d, esInq]);

  if (err) return <Empty>{err}</Empty>;
  if (!d) return <Empty>Cargando tu información…</Empty>;

  const { items, grupos } = M, hoyS = hoy();
  const visibles = items.filter(it => (chip === "todas" || (chip === "deuda" ? it.deuda.length > 0 : it.cs.some(c => c.estado === "Vigente"))) && (!q.trim() || it.texto.includes(q.trim().toLowerCase())));
  const grupoSel = sel.startsWith("g:") ? grupos.find(g => "g:" + g.key === sel) : null;
  const itemSel = sel.startsWith("i:") ? items.find(it => "i:" + it.key === sel) : null;
  const S = itemSel ? [itemSel] : grupoSel ? grupoSel.items : (items.length > 1 ? visibles : items);
  const unico = S.length === 1 ? S[0] : null;
  const todosSel = !itemSel && !grupoSel && S.length === items.length;
  const etiqueta = esInq ? "contratos" : "propiedades";
  const titulo = itemSel ? dir(itemSel.prop) : grupoSel ? `${grupoSel.titulo} · ${S.length} unidades` : items.length === 1 ? dir(items[0].prop) : `Todos mis ${etiqueta} (${S.length})`;

  const cids = new Set(S.flatMap(it => it.cs.map(c => String(c.id))));
  const pids = new Set(S.map(it => String(it.prop.id)));
  if (grupoSel && grupoSel.key.startsWith("e")) pids.add(grupoSel.key.slice(1));
  const pagosS = M.pagos.filter(p => cids.has(String(p.contratoId)));
  const deudaS = pagosS.filter(M.vencida), debeS = deudaS.reduce((s, p) => s + pend(p) + (p.mora || 0), 0);
  const prox = pagosS.filter(p => !pagado(p) && p.fechaVencimientoCuota && p.fechaVencimientoCuota >= hoyS).map(p => p.fechaVencimientoCuota).sort()[0];
  const vigentesN = S.reduce((n, it) => n + it.cs.filter(c => c.estado === "Vigente").length, 0);
  // Pagos informados por el inquilino (solo inquilinos): en revisión / aprobado / rechazado
  const infS = esInq ? (d.informes || []).filter(i => cids.has(String(i.contratoId))) : [];
  const infDe = p => infS.filter(i => String(i.pagoId) === String(p.id)).sort((a, b) => Number(b.id) - Number(a.id))[0];
  const estCuota = p => <EstadoCuota p={p} vencida={M.vencida(p)} inf={infDe(p)} />;
  const informables = esInq ? pagosS.filter(p => ["Pendiente", "Moroso", "Saldo pendiente"].includes(p.estado) && !infS.some(i => String(i.pagoId) === String(p.id) && i.estado === "En revisión")).sort((a, b) => String(a.periodo).localeCompare(String(b.periodo))) : [];
  const dirDe = pg => dir(M.itemDeContrato[String(pg.contratoId)]?.prop);
  const cuotas = pagosS.filter(p => filtro === "todas" || (filtro === "pagadas" ? pagado(p) : !pagado(p)));
  const aumentos = S.flatMap(it => it.cs.flatMap(c => (c.historialAumentos || []).map(h => ({ ...h, dir: dir(it.prop) })))).sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));
  const liqs = d.liquidaciones.filter(l => todosSel || pids.has(String(l.propiedadId)));
  const reclamosS = d.reclamos.filter(r => todosSel || pids.has(String(r.propiedadId)));

  // Opciones del formulario de reclamo según lo que está seleccionado
  const gkey = p => p.esEdificio ? "e" + p.id : p.edificioId ? "e" + p.edificioId : null;
  const propsRec = grupoSel ? d.propiedades.filter(p => gkey(p) === grupoSel.key) : d.propiedades;
  const opcionesRec = esInq
    ? S.filter(it => it.prim).map(it => ({ value: it.prim.id, label: dir(it.prop) }))
    : propsRec.map(p => { const k = gkey(p); return { value: p.id, label: p.esEdificio ? "Todo el edificio" : k ? uniDe(p) : dir(p), group: k ? (d.propiedades.find(x => x.esEdificio && "e" + x.id === k)?.direccion || p.direccion) : "" }; });
  const fija = unico ? (esInq ? unico.prim?.id : unico.prop.id) : "";

  // ── Contenido de cada sección ──
  const detalle = it => !it.cs.length ? <Empty key={it.key}>Esta propiedad no tiene contratos cargados.</Empty> : [...it.cs].sort((a, b) => (b.estado === "Vigente") - (a.estado === "Vigente")).map(c => {
    const cp = M.pagos.filter(p => String(p.contratoId) === String(c.id));
    return (
      <div key={c.id} style={card}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <div style={{ fontSize: 28, fontWeight: 700, color: P }}>{$(c.montoActual)} <span style={{ fontSize: 15, fontWeight: 400, color: "#6B625A" }}>por mes</span></div>
          <Chip ok={c.estado === "Vigente"}>{c.estado}</Chip>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: ancho ? "1fr 1fr" : "1fr", gap: "4px 24px", fontSize: 16, color: "#4A423B", margin: "10px 0" }}>
          {!esInq && <span>Inquilino: {M.inq(c.inquilinoId)}</span>}
          <span>Vigencia: {fd(c.fechaInicio)} al {fd(c.fechaFin)}</span>
          <span>Vence el día {c.diaVencimiento || "-"} de cada mes</span>
          <span>Ajuste: {c.indice || "-"}{c.periodoActualizacion ? ` cada ${c.periodoActualizacion} meses` : ""}</span>
          <span>Última actualización: {fd(c.ultimaActualizacion)}</span>
        </div>
        {cp.length > 0 && <div style={{ borderTop: `1px solid ${LINE}`, paddingTop: 10, display: "grid", gap: 6 }}>
          <strong style={{ fontSize: 15 }}>Últimas cuotas</strong>
          {cp.slice(0, 4).map(p => <div key={p.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, fontSize: 16 }}><span>{p.periodo} · vence {fd(p.fechaVencimientoCuota)} · {$(p.monto)}</span>{estCuota(p)}</div>)}
          <div><button style={linkBtn} onClick={() => setTab("cuotas")}>Ver todas las cuotas</button></div>
        </div>}
      </div>
    );
  });

  const vResumen = (
    <div style={{ display: "grid", gap: 12 }}>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        <Kpi t={esInq ? "Deuda vencida" : "Cuotas vencidas"} v={deudaS.length ? $(debeS) : "Ninguna"} c={deudaS.length ? P : OK} />
        <Kpi t="Contratos vigentes" v={vigentesN} />
        <Kpi t="Próximo vencimiento" v={prox ? fd(prox) : "-"} />
      </div>
      {unico ? detalle(unico) : <Tabla ancho={ancho} rows={S} cols={[
        [esInq ? "Contrato" : "Propiedad", it => <button style={linkBtn} onClick={() => setSel("i:" + it.key)}>{dir(it.prop)}</button>],
        ...(esInq ? [] : [["Inquilino", it => it.prim ? M.inq(it.prim.inquilinoId) : "—"]]),
        ["Alquiler", it => it.prim ? $(it.prim.montoActual) : "—"],
        ["Vence", it => it.prim ? `día ${it.prim.diaVencimiento || "-"}` : "—"],
        ["Estado", it => { const e = estadoItem(it); return <Chip ok={e === "Al día"}>{e}</Chip>; }],
      ]} />}
    </div>
  );

  const vCuotas = (
    <div style={{ display: "grid", gap: 12 }}>
      {esInq && informables.length > 0 && <InformarPago cuotas={informables} token={perfil.token} multi={!unico} dirDe={dirDe} onCreado={recargar} onSalir={onSalir} />}
      {esInq && infS.length > 0 && (
        <div style={{ ...card, display: "grid", gap: 8 }}>
          <strong style={{ fontSize: 18 }}>Pagos que informaste</strong>
          {[...infS].sort((a, b) => Number(b.id) - Number(a.id)).slice(0, 6).map(i => (
            <div key={i.id} style={{ display: "grid", gap: 2, paddingTop: 8, borderTop: `1px solid ${LINE}` }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <span>{i.periodo} · {$(i.montoInformado)} ({i.tipo === "parcial" ? "pago parcial" : "pago total"}) · {fd(i.fechaPagoInformada)}</span>
                {i.estado === "Aprobado" ? <Chip ok>Aprobado</Chip> : i.estado === "Rechazado" ? <Chip ok={false}>Rechazado</Chip> : <ChipAm>En revisión</ChipAm>}
              </div>
              {i.estado === "Rechazado" && i.motivoRechazo && <small style={{ color: "#7A0C0C", fontSize: 15 }}>Motivo: {i.motivoRechazo}</small>}
            </div>
          ))}
        </div>
      )}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {["todas", "pagadas", "impagas"].map(f => <button key={f} onClick={() => setFiltro(f)} style={filtro === f ? btn : btnO}>{f[0].toUpperCase() + f.slice(1)}</button>)}
        <button style={btnO} onClick={() => csv("cuotas", cuotas.map(p => ({ Periodo: p.periodo, Propiedad: dirDe(p), Vencimiento: p.fechaVencimientoCuota, Monto: p.monto, Pagado: p.estado === "Saldo pendiente" ? pagadoParcial(p) : "", Pendiente: p.estado === "Saldo pendiente" ? pend(p) : "", Mora: p.mora, Estado: p.estado, FechaPago: p.fechaPago })))}>Descargar cuotas</button>
      </div>
      <Tabla ancho={ancho} rows={cuotas} cols={[["Período", p => p.periodo], ...(unico ? [] : [["Propiedad", dirDe]]), ["Vence", p => fd(p.fechaVencimientoCuota)], ["Monto", p => $(p.monto)], ["Pagó el", p => fd(p.fechaPago)], ["Estado", estCuota]]} />
    </div>
  );

  const vAumentos = (
    <div style={{ display: "grid", gap: 12 }}>
      <div><button style={btnO} onClick={() => csv("aumentos", aumentos.map(a => ({ Fecha: a.fecha, Propiedad: a.dir, Periodo: a.periodo, Indice: a.indice, Porcentaje: a.pct, MontoAnterior: a.montoAnterior, MontoNuevo: a.montoNuevo })))}>Descargar aumentos</button></div>
      <Tabla ancho={ancho} rows={aumentos} cols={[["Fecha", a => fd(a.fecha)], ...(unico ? [] : [["Propiedad", a => a.dir]]), ["Índice", a => a.indice || "-"], ["Aumento", a => a.pct != null ? `${Number(a.pct).toFixed(2)}%` : "-"], ["Antes", a => $(a.montoAnterior)], ["Ahora", a => $(a.montoNuevo)]]} />
    </div>
  );

  const vLiq = (
    <div style={{ display: "grid", gap: 12 }}>
      <div><button style={btnO} onClick={() => csv("liquidaciones", liqs.map(l => ({ Periodo: l.periodo, Fecha: l.fecha, Propiedad: dir(M.prop(l.propiedadId)), Cobrado: l.totalCobrado, Honorarios: l.honorarios, Neto: l.neto, Estado: l.estado })))}>Descargar liquidaciones</button></div>
      <Tabla ancho={ancho} rows={liqs} cols={[["Período", l => l.periodo], ...(unico ? [] : [["Propiedad", l => dir(M.prop(l.propiedadId))]]), ["Cobrado", l => $(l.totalCobrado)], ["Honorarios", l => $(l.honorarios)], ["Neto a cobrar", l => <strong>{$(l.neto)}</strong>]]} />
    </div>
  );

  const vReclamos = (
    <div style={{ display: "grid", gap: 12 }}>
      <NuevoReclamo opciones={opcionesRec} campo={esInq ? "contratoId" : "propiedadId"} token={perfil.token} onCreado={recargar} onSalir={onSalir} fija={fija} fijaLabel={unico ? dir(unico.prop) : ""} />
      {reclamosS.length
        ? <div style={{ display: "grid", gap: 10 }}>{reclamosS.map(r => <div key={r.id} style={card}><div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><strong>{r.tipo || "Reclamo"}</strong><Chip ok={["Resuelto", "Cerrado"].includes(r.estado)}>{r.estado === "Nuevo" ? "Recibido" : r.estado}</Chip></div><p style={{ fontSize: 16, margin: "8px 0", whiteSpace: "pre-wrap" }}>{r.descripcion}</p><small style={{ color: "#6B625A" }}>{dir(M.prop(r.propiedadId))} · {fd(r.fechaRegistro)}</small>{r.respuestaAgente && <div style={{ marginTop: 12, padding: "12px 14px", background: "#F2FAF6", borderLeft: `4px solid ${OK}`, borderRadius: 8 }}><strong style={{ fontSize: 15, color: OK }}>Respuesta de la inmobiliaria{["Resuelto", "Cerrado"].includes(r.estado) && r.fechaResolucion ? ` · ${fd(r.fechaResolucion)}` : ""}</strong><p style={{ fontSize: 16, margin: "6px 0 0", whiteSpace: "pre-wrap", color: INK }}>{r.respuestaAgente}</p></div>}</div>)}</div>
        : <Empty>No hay reclamos registrados{unico ? " para esta propiedad" : ""}.</Empty>}
    </div>
  );

  const vDocs = (
    <div style={{ display: "grid", gap: 14 }}>
      {S.map(it => (
        <div key={it.key} style={card}><strong style={{ fontSize: 18 }}>{dir(it.prop)}</strong>
          {!it.cs.length && <div style={{ fontSize: 15, color: "#6B625A", marginTop: 8 }}>Esta propiedad no tiene contratos cargados.</div>}
          {it.cs.map(c => <div key={c.id} style={{ marginTop: 10 }}>
            {!esInq && <div style={{ fontSize: 15, color: "#6B625A", marginBottom: 6 }}>Inquilino: {M.inq(c.inquilinoId)}</div>}
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {[["urlContratoFirmado", "Contrato actual"], ["urlBoleto", "Boleto"], ["urlReglamento", "Reglamento"]].filter(([k]) => c[k]).map(([k, l]) => <a key={k} href={c[k]} target="_blank" rel="noreferrer" style={{ ...btnO, display: "inline-flex", alignItems: "center", textDecoration: "none" }}>{l}</a>)}
              {M.pagos.filter(x => String(x.contratoId) === String(c.id) && x.urlComprobante).map(x => <a key={x.id} href={x.urlComprobante} target="_blank" rel="noreferrer" style={{ ...btnO, display: "inline-flex", alignItems: "center", textDecoration: "none" }}>Comprobante {x.periodo}</a>)}
              {M.pagos.filter(x => String(x.contratoId) === String(c.id)).flatMap(x => (x.pagosParciales || []).filter(pp => pp.urlComprobante).map((pp, i) => <a key={x.id + "-" + i} href={pp.urlComprobante} target="_blank" rel="noreferrer" style={{ ...btnO, display: "inline-flex", alignItems: "center", textDecoration: "none" }}>Comprobante {x.periodo} (parcial)</a>))}
            </div>
            {!c.urlContratoFirmado && !c.urlBoleto && !c.urlReglamento && <div style={{ fontSize: 15, color: "#6B625A" }}>Todavía no hay documentos cargados para este contrato.</div>}
          </div>)}
        </div>
      ))}
      {!S.length && <Empty>No hay información para mostrar.</Empty>}
    </div>
  );

  const extras = [["aumentos", "Aumentos"], ...(esInq ? [] : [["liq", "Liquidaciones"]]), ["docs", "Documentos"]];
  const tabEf = ancho && tab === "mas" ? "resumen" : tab;
  const vistas = { resumen: vResumen, cuotas: vCuotas, aumentos: vAumentos, liq: vLiq, reclamos: vReclamos, docs: vDocs };
  const contenido = tabEf === "mas"
    ? <div style={{ display: "grid", gap: 10 }}>{extras.map(([k, l]) => <button key={k} style={{ ...btnO, justifyContent: "flex-start" }} onClick={() => setTab(k)}>{l}</button>)}</div>
    : <div style={{ display: "grid", gap: 10 }}>
        {!ancho && extras.some(e => e[0] === tabEf) && <div><button style={linkBtn} onClick={() => setTab("mas")}>‹ Volver a Más</button></div>}
        {vistas[tabEf]}
      </div>;

  const itemBtn = (it, label, sangria) => {
    const act = sel === "i:" + it.key, e = estadoItem(it);
    return <button key={it.key} onClick={() => setSel("i:" + it.key)} aria-current={act} style={{ ...(act ? btn : btnO), width: "100%", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, textAlign: "left", padding: "0 14px", marginLeft: sangria ? 0 : 0 }}><span>{label}</span><span style={{ fontSize: 14, fontWeight: 600 }}>{e}</span></button>;
  };
  const chips = (
    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
      {[["todas", "Todas"], ["deuda", "Con deuda"], ["vig", "Vigentes"]].map(([k, l]) => <button key={k} style={{ ...(chip === k ? btn : btnO), minHeight: 40, padding: "0 14px" }} onClick={() => setChip(k)}>{l}</button>)}
    </div>
  );
  const rail = (
    <div style={{ ...card, width: 340, flexShrink: 0, padding: 12, display: "flex", flexDirection: "column", gap: 8, minHeight: 0 }}>
      <input style={{ ...input, minHeight: 44 }} placeholder="Buscar dirección o inquilino" aria-label="Buscar" value={q} onChange={e => setQ(e.target.value)} />
      {chips}
      <div style={{ overflowY: "auto", flex: 1, display: "grid", gap: 6, alignContent: "start", paddingRight: 2 }}>
        <button onClick={() => setSel("all")} aria-current={sel === "all"} style={{ ...(sel === "all" ? btn : btnO), width: "100%", textAlign: "left", padding: "0 14px" }}>Todas ({visibles.length})</button>
        {grupos.map(g => {
          const its = g.items.filter(it => visibles.includes(it));
          if (!its.length) return null;
          if (!g.multi) return itemBtn(its[0], dir(its[0].prop));
          const act = sel === "g:" + g.key;
          return (
            <div key={g.key} style={{ display: "grid", gap: 6 }}>
              <button onClick={() => setSel("g:" + g.key)} aria-current={act} style={{ ...(act ? btn : btnO), border: act ? "none" : `1.5px solid ${LINE}`, background: act ? P : CREAM, color: act ? "#fff" : INK, width: "100%", textAlign: "left", padding: "0 14px" }}>{g.titulo} <span style={{ fontWeight: 400, fontSize: 14 }}>· {its.length} {its.length === 1 ? "unidad" : "unidades"}</span></button>
              <div style={{ display: "grid", gap: 6, paddingLeft: 14 }}>{its.map(it => itemBtn(it, uniDe(it.prop)))}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
  const selector = (
    <div style={{ display: "grid", gap: 8 }}>
      <select aria-label={esInq ? "Contrato" : "Propiedad"} style={{ ...input, minHeight: 48 }} value={itemSel || grupoSel ? sel : "all"} onChange={e => setSel(e.target.value)}>
        <option value="all">Todos mis {etiqueta} ({visibles.length})</option>
        {grupos.map(g => {
          const its = g.items.filter(it => visibles.includes(it));
          if (!its.length) return null;
          return g.multi
            ? <optgroup key={g.key} label={g.titulo}><option value={"g:" + g.key}>Todo el edificio</option>{its.map(it => <option key={it.key} value={"i:" + it.key}>{uniDe(it.prop)}</option>)}</optgroup>
            : <option key={g.key} value={"i:" + its[0].key}>{dir(its[0].prop)}</option>;
        })}
      </select>
      {items.length > 3 && chips}
    </div>
  );

  const tabsWide = [["resumen", "Resumen"], ["cuotas", "Cuotas"], ["aumentos", "Aumentos"], ...(esInq ? [] : [["liq", "Liquidaciones"]]), ["reclamos", "Reclamos"], ["docs", "Documentos"]];
  const cabecera = (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
      <div><div style={{ fontSize: 15, color: "#6B625A" }}>{esInq ? "Inquilino" : "Propietario"}</div><h1 style={{ margin: 0, fontSize: ancho ? 24 : 22, color: P }}>Hola, {perfil.nombre?.split(" ")[0]}</h1></div>
      <button style={btnO} onClick={onSalir}>Salir</button>
    </div>
  );

  return (
    <div className="pp" style={{ maxWidth: 1360, margin: "0 auto", boxSizing: "border-box", padding: ancho ? "12px 24px 16px" : "10px 12px", display: "flex", flexDirection: "column", gap: 10 }}>
      {cabecera}
      {ancho ? (
        <div style={{ display: "flex", gap: 12, flex: 1, minHeight: 0 }}>
          {items.length > 1 && rail}
          <div style={{ ...card, flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 10, minHeight: 0, padding: "14px 18px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <h2 style={{ margin: 0, fontSize: 22 }}>{titulo}</h2>
              {unico && <Chip ok={estadoItem(unico) === "Al día"}>{estadoItem(unico)}</Chip>}
            </div>
            {unico?.prim && <div style={{ fontSize: 16, color: "#4A423B" }}>{!esInq && <>Inquilino: {M.inq(unico.prim.inquilinoId)} · </>}<strong style={{ color: P, fontSize: 20 }}>{$(unico.prim.montoActual)}</strong> por mes · vence el día {unico.prim.diaVencimiento || "-"}</div>}
            <nav aria-label="Secciones" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {tabsWide.map(([k, l]) => <button key={k} onClick={() => setTab(k)} aria-current={tabEf === k} style={{ ...(tabEf === k ? btn : btnO), minHeight: 44 }}>{l}</button>)}
            </nav>
            <div style={{ flex: 1, minHeight: 0, overflowY: "auto", paddingRight: 2 }}>{contenido}</div>
          </div>
        </div>
      ) : (
        <>
          {items.length > 1 && selector}
          <div style={{ flex: 1, minHeight: 0, overflowY: "auto" }}>{contenido}</div>
          <nav aria-label="Secciones" style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 6, borderTop: `1px solid ${LINE}`, paddingTop: 8 }}>
            {[["resumen", "Inicio"], ["cuotas", "Cuotas"], ["reclamos", "Reclamos"], ["mas", "Más"]].map(([k, l]) => { const act = k === "mas" ? (tab === "mas" || extras.some(e => e[0] === tab)) : tab === k; return <button key={k} onClick={() => setTab(k)} aria-current={act} style={{ ...(act ? btn : btnO), padding: 0 }}>{l}</button>; })}
          </nav>
        </>
      )}
    </div>
  );
}

export default function PortalInquilinosPropietarios() {
  const [perfil, setPerfil] = useState(null);
  return (
    <div className="pt" style={{ minHeight: perfil ? undefined : "100vh", background: CREAM, color: INK, fontSize: 16, lineHeight: 1.5, fontFamily: "system-ui, -apple-system, 'Segoe UI', sans-serif" }}>
      <style>{`.pt :focus-visible{outline:3px solid ${GOLD};outline-offset:2px}.pt .pp{height:100vh;height:100dvh}`}</style>
      {perfil ? <Portal perfil={perfil} onSalir={() => setPerfil(null)} /> : <Login onEnter={setPerfil} />}
    </div>
  );
}
