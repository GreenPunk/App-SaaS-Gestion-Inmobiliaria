import { useState, useEffect } from "react";
import { C } from "../shared/ui.jsx";

// ─── Pagos informados por inquilinos desde el portal (panel del agente) ───────────────────────────
// Se usa desde ModuloAlquileres: pestaña "📥 Pagos informados" dentro de Cobros + dos modales.
// Las escrituras (aprobar / rechazar / saldo pendiente) las hace ModuloAlquileres; acá solo se muestra y se pide confirmación.

const fmt = n => n == null || isNaN(n) ? "-" : "$\u00a0" + new Intl.NumberFormat("es-AR").format(Math.round(n));
const fdate = d => d ? new Date(String(d).slice(0, 10) + "T00:00:00").toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric" }) : "-";

export const COBRABLES = ["Pendiente", "Moroso", "Saldo pendiente"];

// Total = alquiler del mes (monto de la cuota). Pagado = parciales aprobados. Pendiente = lo que falta.
export const saldoCuota = p => {
  const total = parseFloat(p?.monto) || 0;
  if (p?.estado === "Saldo pendiente") {
    const pagado = parseFloat(p.montoPagadoParcial) || 0;
    const pendiente = p.saldoPendiente != null ? (parseFloat(p.saldoPendiente) || 0) : Math.max(0, total - pagado);
    return { total, pagado, pendiente };
  }
  return { total, pagado: 0, pendiente: total };
};

const BTN = { background: C.primary, color: "white", border: "none", padding: "8px 16px", borderRadius: 7, cursor: "pointer", fontSize: 12, fontWeight: 500 };
const BTN_G = { fontSize: 12, padding: "6px 12px", cursor: "pointer", borderRadius: 6 };
const INP = { width: "100%", boxSizing: "border-box", fontSize: 13, padding: "8px 11px", border: "1.5px solid #C8B8B8", borderRadius: 7, color: "var(--color-text-primary)" };
const CARD = { background: "var(--color-background-primary)", border: "0.5px solid var(--color-border-tertiary)", borderRadius: 12, padding: "0.75rem 1rem" };
const Tag = ({ bg, color, children }) => <span style={{ fontSize: 10, fontWeight: 600, padding: "3px 8px", borderRadius: 20, background: bg, color, whiteSpace: "nowrap" }}>{children}</span>;

function Modal({ title, onClose, children }) {
  useEffect(() => { document.body.style.overflow = "hidden"; return () => { document.body.style.overflow = ""; }; }, []);
  return (
    <div className="alq-modal-overlay" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="alq-modal-box">
        <div className="alq-modal-header"><h3 className="alq-modal-title">{title}</h3><button className="alq-modal-close" onClick={onClose}>×</button></div>
        <div>{children}</div>
      </div>
    </div>
  );
}

export function PanelPagosInformados({ informes, pagos, contratos, getInquilinoNombre, getPropiedadDir, onAprobar, onRechazar, onVerComprobante, onActualizar }) {
  const pend = informes.filter(i => i.estado === "En revisión").sort((a, b) => String(a.creadoEn || "").localeCompare(String(b.creadoEn || "")));
  const hist = informes.filter(i => i.estado !== "En revisión").sort((a, b) => String(b.fechaRevision || "").localeCompare(String(a.fechaRevision || ""))).slice(0, 30);

  const Datos = ({ inf }) => {
    const ct = contratos.find(c => String(c.id) === String(inf.contratoId));
    return (
      <>
        <div style={{ fontSize: 13, fontWeight: 600 }}>{getInquilinoNombre(inf.inquilinoId)} <span style={{ fontWeight: 400, color: "var(--color-text-secondary)" }}>· {getPropiedadDir(ct?.propiedadId)}</span></div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", margin: "6px 0" }}>
          <Tag bg="#EDE4D3" color="#44403C">Cuota {inf.periodo || "-"}</Tag>
          <Tag bg={inf.tipo === "parcial" ? "#fff3d6" : "#e6f5ee"} color={inf.tipo === "parcial" ? "#8a5a00" : "#1a7a4a"}>{inf.tipo === "parcial" ? "Pago parcial" : "Pago total"}</Tag>
          <strong style={{ fontSize: 14 }}>{fmt(inf.montoInformado)}</strong>
          <span style={{ fontSize: 11, color: "var(--color-text-secondary)" }}>pagó el {fdate(inf.fechaPagoInformada)} · informado el {fdate(inf.fechaInforme)}</span>
        </div>
        {inf.comentario && <div style={{ fontSize: 12, color: "var(--color-text-secondary)", fontStyle: "italic", marginBottom: 6 }}>“{inf.comentario}”</div>}
      </>
    );
  };

  const Pendiente = ({ inf }) => {
    const cuota = pagos.find(p => String(p.id) === String(inf.pagoId));
    const cobrable = !!cuota && COBRABLES.includes(cuota.estado);
    const s = cuota ? saldoCuota(cuota) : null;
    const monto = parseFloat(inf.montoInformado) || 0;
    const completa = !!s && monto >= s.pendiente - 1;
    return (
      <div style={{ ...CARD, display: "grid", gap: 4 }}>
        <Datos inf={inf} />
        {!cuota && <div role="alert" style={{ fontSize: 12, color: "#7A0C0C", background: "#FCEAEA", padding: "6px 10px", borderRadius: 6 }}>No se encontró la cuota de este informe.</div>}
        {cuota && !cobrable && <div role="alert" style={{ fontSize: 12, color: "#7A0C0C", background: "#FCEAEA", padding: "6px 10px", borderRadius: 6 }}>La cuota {cuota.periodo} ya figura como “{cuota.estado}”. Rechazá el informe o resolvelo manualmente.</div>}
        {cuota && cobrable && (
          <div style={{ fontSize: 12, color: "var(--color-text-secondary)" }}>
            Cuota {cuota.periodo}: total {fmt(s.total)}{s.pagado > 0 && <> · pagado {fmt(s.pagado)}</>} · <strong>pendiente {fmt(s.pendiente)}</strong>
            {" — "}{completa ? <span style={{ color: "#1a7a4a", fontWeight: 600 }}>este pago completa la cuota</span> : <span style={{ color: "#8a5a00", fontWeight: 600 }}>quedaría un saldo pendiente de {fmt(s.pendiente - monto)}</span>}
          </div>
        )}
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 6 }}>
          {inf.comprobantePath && <button style={{ ...BTN_G, background: "#e8f0fa", color: "#1a4a8a", border: "0.5px solid #a3c0e8" }} onClick={() => onVerComprobante(inf.comprobantePath)}>🧾 Ver comprobante</button>}
          <button style={{ ...BTN, background: "#1a7a4a", opacity: cobrable ? 1 : 0.5 }} disabled={!cobrable} onClick={() => onAprobar(inf)}>✔ Aprobar</button>
          <button style={{ ...BTN_G, background: "#fceaea", color: "#7a0c0c", border: "0.5px solid #e8a0a0" }} onClick={() => onRechazar(inf)}>✖ Rechazar</button>
        </div>
      </div>
    );
  };

  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <div style={{ fontSize: 13, color: "var(--color-text-secondary)" }}>
          {pend.length ? <strong style={{ color: "#8a5a00" }}>{pend.length} {pend.length === 1 ? "pago informado para revisar" : "pagos informados para revisar"}</strong> : "No hay pagos informados para revisar."}
        </div>
        <button style={BTN_G} onClick={onActualizar}>↻ Actualizar</button>
      </div>
      {pend.map(inf => <Pendiente key={inf._sbId ?? inf.id} inf={inf} />)}
      {hist.length > 0 && (
        <details style={CARD}>
          <summary style={{ cursor: "pointer", fontSize: 13, fontWeight: 600 }}>Historial ({hist.length})</summary>
          <div style={{ display: "grid", gap: 8, marginTop: 10 }}>
            {hist.map(inf => (
              <div key={inf._sbId ?? inf.id} style={{ borderTop: "0.5px solid var(--color-border-tertiary)", paddingTop: 8 }}>
                <Datos inf={inf} />
                <div style={{ fontSize: 12, display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                  {inf.estado === "Aprobado" ? <Tag bg="#e6f5ee" color="#1a7a4a">Aprobado{inf.montoAprobado != null ? ` · ${fmt(inf.montoAprobado)}` : ""}</Tag> : <Tag bg="#fceaea" color="#7a0c0c">Rechazado</Tag>}
                  <span style={{ color: "var(--color-text-secondary)" }}>{inf.revisadoPor || "—"} · {fdate(inf.fechaRevision)}</span>
                  {inf.estado === "Rechazado" && inf.motivoRechazo && <span style={{ color: "#7A0C0C" }}>Motivo: {inf.motivoRechazo}</span>}
                  {inf.comprobantePath && <button style={{ ...BTN_G, padding: "2px 8px", fontSize: 11 }} onClick={() => onVerComprobante(inf.comprobantePath)}>🧾 Comprobante</button>}
                </div>
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}

// Aprobar un pago PARCIAL: la cuota queda en "Saldo pendiente" (total / pagado / pendiente). La mora y los impuestos se cargan al completar la cuota.
export function ModalAprobarParcial({ informe, cuota, inquilino, direccion, onClose, onConfirm, onVerComprobante }) {
  const s = saldoCuota(cuota);
  const [monto, setMonto] = useState(String(informe.montoInformado ?? ""));
  const [fecha, setFecha] = useState(informe.fechaPagoInformada || "");
  const [busy, setBusy] = useState(false);
  const m = parseFloat(monto) || 0;
  const completa = m >= s.pendiente - 1;
  const nuevoPend = Math.max(0, s.pendiente - m);
  const ok = m > 0 && !completa && !!fecha && !busy;
  const fila = (a, b, strong) => <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}><span>{a}</span><span style={{ fontWeight: strong ? 700 : 500 }}>{b}</span></div>;
  return (
    <Modal title="Aprobar pago parcial" onClose={onClose}>
      <div style={{ fontSize: 13, fontWeight: 600 }}>{inquilino} <span style={{ fontWeight: 400, color: "var(--color-text-secondary)" }}>· {direccion}</span></div>
      <div style={{ fontSize: 12, color: "var(--color-text-secondary)", margin: "2px 0 10px" }}>Cuota {cuota.periodo}</div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: 12 }}>
        <label style={{ fontSize: 12, fontWeight: 500 }}>Monto recibido ($)
          <input type="number" min="0" value={monto} onChange={e => setMonto(e.target.value)} style={{ ...INP, marginTop: 4 }} />
        </label>
        <label style={{ fontSize: 12, fontWeight: 500 }}>Fecha de pago
          <input type="date" value={fecha} onChange={e => setFecha(e.target.value)} style={{ ...INP, marginTop: 4 }} />
        </label>
      </div>
      <div style={{ background: "#f0f7ff", border: "1px solid #a3c0e8", borderRadius: 8, padding: "10px 14px", margin: "12px 0", display: "grid", gap: 4 }}>
        {fila("Total de la cuota", fmt(s.total))}
        {fila("Ya pagado antes", fmt(s.pagado))}
        {fila("Este pago", fmt(m))}
        <div style={{ borderTop: "1px solid #c0d4f0", paddingTop: 6, marginTop: 2 }}>{fila("Saldo pendiente después", fmt(nuevoPend), true)}</div>
      </div>
      {completa && m > 0 && <div role="alert" style={{ fontSize: 12, color: "#8a5a00", background: "#fff3d6", padding: "8px 10px", borderRadius: 6, marginBottom: 10 }}>Este monto completa la cuota. Cerrá el modal y usá “Aprobar” para cargarlo como cobro (con mora e impuestos).</div>}
      <div style={{ fontSize: 11, color: "var(--color-text-tertiary)", marginBottom: 10 }}>La mora y los impuestos se cargan una sola vez, en el pago que completa la cuota.</div>
      <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", flexWrap: "wrap" }}>
        {informe.comprobantePath && <button style={{ ...BTN_G, background: "#e8f0fa", color: "#1a4a8a", border: "0.5px solid #a3c0e8" }} onClick={() => onVerComprobante(informe.comprobantePath)}>🧾 Ver comprobante</button>}
        <button style={BTN_G} onClick={onClose} disabled={busy}>Cancelar</button>
        <button style={{ ...BTN, opacity: ok ? 1 : 0.5 }} disabled={!ok} onClick={async () => { setBusy(true); try { await onConfirm(m, fecha); } finally { setBusy(false); } }}>{busy ? "Guardando…" : "Aprobar pago parcial"}</button>
      </div>
    </Modal>
  );
}

export function ModalRechazarInforme({ informe, onClose, onConfirm }) {
  const [motivo, setMotivo] = useState("");
  const [busy, setBusy] = useState(false);
  const ok = motivo.trim().length >= 3 && !busy;
  return (
    <Modal title="Rechazar pago informado" onClose={onClose}>
      <div style={{ fontSize: 12, color: "var(--color-text-secondary)", marginBottom: 10 }}>Cuota {informe.periodo} · {fmt(informe.montoInformado)}. El inquilino va a ver este motivo en el portal.</div>
      <label style={{ fontSize: 12, fontWeight: 500 }}>Motivo del rechazo
        <textarea rows={3} maxLength={200} value={motivo} onChange={e => setMotivo(e.target.value)} placeholder="Ej: el comprobante no se lee, el monto no coincide…" style={{ ...INP, marginTop: 4, resize: "vertical", fontFamily: "inherit" }} />
        <span style={{ fontSize: 10, color: "var(--color-text-tertiary)" }}>{motivo.length}/200</span>
      </label>
      <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 12 }}>
        <button style={BTN_G} onClick={onClose} disabled={busy}>Cancelar</button>
        <button style={{ ...BTN, background: "#7a0c0c", opacity: ok ? 1 : 0.5 }} disabled={!ok} onClick={async () => { setBusy(true); try { await onConfirm(motivo.trim()); } finally { setBusy(false); } }}>{busy ? "Guardando…" : "Rechazar informe"}</button>
      </div>
    </Modal>
  );
}
