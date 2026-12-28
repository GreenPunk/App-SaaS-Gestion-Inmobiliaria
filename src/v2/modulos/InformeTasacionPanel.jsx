import { useMemo, useState } from "react";
import { C } from "../shared/ui.jsx";
import { chequearTasacion, entradaDesdeInforme } from "./chequeoTasacion.js";
import { BLOQUES, PRESETS, armarInforme, disponibilidad, abrirPdfInforme, generarWordInforme, nombreArchivoInforme, descargarBlob } from "./InformeTasacion.js";

// ─────────────────────────────────────────────────────────────
// InformeTasacionPanel — pantalla del informe con profundidad elegible (etapa E, Fase 13)
//
//   <PanelInforme> elige los bloques (casillas o presets), qué publicaciones van en el anexo y genera PDF o Word.
//   <InformeDesplegable> es un botón «Informe…» que abre el panel (para el historial de tasaciones guardadas).
//
// Los datos salen de la tasación tal cual está (nada se recalcula). En el paso 3 el análisis de mercado viene de la
// búsqueda cargada en el paso 2; en el historial, del resumen que se guardó con la tasación (`tasData.mercado`).
// ─────────────────────────────────────────────────────────────

const btn = { fontSize: 12, padding: "7px 16px", borderRadius: 7, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 7, fontWeight: 500 };
const chipBase = { fontSize: 11, padding: "2px 8px", borderRadius: 5, border: "0.5px solid var(--color-border-tertiary)", background: "var(--color-background-secondary)", color: "var(--color-text-secondary)" };

const SEMAFORO = {
  verde: { color: "#1A7A4A", bg: "#E8F5EE", txt: "Verde · confianza alta", ayuda: "Los comparables sostienen el valor." },
  amarillo: { color: "#8A5A00", bg: "#FFF7E0", txt: "Amarillo · confianza media", ayuda: "Hay advertencias que conviene revisar. Se puede entregar." },
  rojo: { color: "#8A1C1C", bg: "#FCEBEB", txt: "Rojo · confianza baja", ayuda: "Con estos datos no se puede defender un valor único. Para imprimir hay que confirmar la revisión." },
};
const hashDe = (o) => { const t = JSON.stringify(o); let x = 5381; for (let i = 0; i < t.length; i++) x = ((x << 5) + x + t.charCodeAt(i)) | 0; return String(x >>> 0); };


// Número escrito a la argentina («548.000», «548000», «1.250,50») → número. Vacío o inválido → null.
const numAr = (t) => {
  const x = String(t ?? "").replace(/[^\d.,]/g, "");
  if (!x) return null;
  const n = x.includes(",") ? parseFloat(x.replace(/\./g, "").replace(",", ".")) : /^\d{1,3}(\.\d{3})+$/.test(x) ? parseFloat(x.replace(/\./g, "")) : parseFloat(x);
  return Number.isFinite(n) && n > 0 ? n : null;
};

// Títulos de las secciones del análisis (propietario e interno), en el orden en que se muestran
const ROT_PROP = { resumen: "Resumen", que_se_comparo: "Qué se comparó", como_leer_los_numeros: "Cómo leer los números", que_muestra_el_mercado: "Qué muestra el mercado", donde_queda: "Dónde queda el inmueble", a_favor_y_en_contra: "A favor y en contra", confiabilidad: "Confiabilidad", precio_de_publicacion: "Precio de publicación", proximos_pasos: "Próximos pasos" };
const ROT_INT = { donde_estamos: "Dónde estamos", contra_los_avisos: "Contra los avisos", por_tramo_de_superficie: "Por tramo de superficie", escenarios_por_segmento: "Escenarios por segmento", sensibilidad_superficie: "Sensibilidad por superficie", rentabilidad: "Rentabilidad", cierres: "Cierres reales", que_falta_saber_para_decidir_el_segmento: "Qué falta saber para decidir el segmento", datos_a_verificar: "Datos a verificar", revision_tasador: "Revisión automática" };
const rotulosDe = (a) => (a?.modo === "interno" ? ROT_INT : ROT_PROP);
const celda = (v) => (v == null ? "" : String(v));

function textoPlanoAnalisis(a) {
  const rot = rotulosDe(a);
  const out = [];
  for (const k of Object.keys(rot)) {
    const v = a.secciones?.[k];
    if (v == null || v === "") continue;
    out.push(rot[k].toUpperCase());
    if (Array.isArray(v)) {
      v.forEach((x) => {
        if (x && typeof x === "object") out.push("- " + Object.values(x).map(celda).join(" · "));
        else out.push("- " + celda(x));
      });
    } else out.push(celda(v));
    out.push("");
  }
  return out.join("\n").trim();
}

function VistaAnalisis({ analisis }) {
  const rot = rotulosDe(analisis);
  const sec = analisis.secciones || {};
  const th = { textAlign: "left", fontSize: 10.5, padding: "3px 6px", color: "var(--color-text-tertiary)", fontWeight: 500 };
  const td = { fontSize: 11.5, padding: "3px 6px", borderTop: "0.5px solid var(--color-border-tertiary)" };
  return (
    <div style={{ margin: "0 0 10px", padding: "10px 12px", background: "var(--color-background-primary)", border: "0.5px solid var(--color-border-tertiary)", borderRadius: 8 }}>
      {Object.keys(rot).filter((k) => sec[k] != null && sec[k] !== "").map((k) => {
        const v = sec[k];
        return (
          <div key={k} style={{ margin: "0 0 9px" }}>
            <p style={{ fontSize: 11.5, fontWeight: 600, margin: "0 0 2px", color: C.primary }}>{rot[k]}</p>
            {Array.isArray(v) && v.length && typeof v[0] === "object" && "escenario" in v[0] ? (
              <div style={{ overflowX: "auto" }}>
                <table style={{ borderCollapse: "collapse", width: "100%" }}>
                  <thead><tr><th style={th}>Escenario</th><th style={th}>Valor de cierre</th><th style={th}>Publicación equivalente</th><th style={th}>Precio actual contra eso</th></tr></thead>
                  <tbody>{v.map((f, i) => <tr key={i}><td style={td}>{celda(f.escenario)}</td><td style={td}>{celda(f.valor_de_cierre)}</td><td style={td}>{celda(f.publicacion_equivalente)}</td><td style={td}>{celda(f.diferencia_con_precio_actual)}</td></tr>)}</tbody>
                </table>
              </div>
            ) : Array.isArray(v) ? (
              <ul style={{ margin: 0, paddingLeft: 18 }}>
                {v.map((x, i) => <li key={i} style={{ fontSize: 12, margin: "0 0 2px" }}>{x && typeof x === "object" ? <><strong>{celda(x.tema)}</strong>{x.tema ? ": " : ""}{celda(x.texto ?? Object.values(x).join(" · "))}</> : celda(x)}</li>)}
              </ul>
            ) : <p style={{ fontSize: 12, margin: 0, whiteSpace: "pre-wrap" }}>{celda(v)}</p>}
          </div>
        );
      })}
    </div>
  );
}

// generarAnalisis(entrada, { modelo }) → { secciones, modelo, uso }  (lo provee ModuloTasaciones: llama al backend con la sesión del usuario)
// onAnalisis(analisis) → para guardar el análisis con la tasación (opcional)
const SIN_EXTRAS = [];
export function PanelInforme({ tasData, agent, contacto, qualFactors, h, mercado, extras = SIN_EXTRAS, compacto = false, generarAnalisis, onAnalisis }) {
  const [presetId, setPresetId] = useState("tasacion");
  const [bloques, setBloques] = useState(() => new Set(PRESETS[0].bloques));
  const [links, setLinks] = useState(false);
  const [anexoSel, setAnexoSel] = useState(null); // null = los comparables del cálculo; si el tasador toca, lista de ids
  const [ocupado, setOcupado] = useState("");
  const [error, setError] = useState("");
  const [analisis, setAnalisis] = useState(tasData.analisis || null);
  const [modelo, setModelo] = useState("sonnet");
  const [generando, setGenerando] = useState(false);
  const [confirmado, setConfirmado] = useState(false);
  const [verTodas, setVerTodas] = useState(false);
  // Modo interno (Fase 17): datos opcionales que carga el tasador. Nada de esto cambia ningún valor de la tasación.
  const [proposito, setProposito] = useState("propietario");
  const [precioActual, setPrecioActual] = useState("");
  const [contexto, setContexto] = useState({ ubicacion: "", frente: "", estado: "", destino: "", notas: "" });
  const [analisisInt, setAnalisisInt] = useState(null);   // el análisis interno no se guarda con la tasación ni entra al PDF o Word
  const [verAnalisis, setVerAnalisis] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const precioNum = numAr(precioActual);
  const interno = proposito === "interno";

  const mk = mercado || tasData.mercado || null;
  const base = useMemo(
    () => armarInforme({ tasData, agent, contacto, qualFactors, h, mercado: mk, extras }),
    [tasData, agent, contacto, qualFactors, h, mk, extras]
  );
  const inf = useMemo(() => ({ ...base, analisis }), [base, analisis]);

  // Revisión automática: cuentas en el navegador, sin IA y sin gasto de tokens
  const { chequeo, entrada, hash, falloChequeo } = useMemo(() => {
    try { const en = entradaDesdeInforme(base, { proposito, precioActual: precioNum, contexto }); return { entrada: en, chequeo: chequearTasacion(en), hash: hashDe(en), falloChequeo: "" }; }
    catch (e) { return { entrada: null, chequeo: null, hash: "", falloChequeo: String(e?.message || e) }; }
  }, [base, proposito, precioNum, contexto]);
  const actual = interno ? analisisInt : analisis;
  const rojo = chequeo?.semaforo === "rojo";
  const analisisViejo = !!actual && !!actual.hash && actual.hash !== hash;
  const falta = disponibilidad(inf);
  const anexoIds = anexoSel || inf.candidatosAnexo.filter((f) => f.enCalculo).map((f) => String(f.id));
  const bloqueado = rojo && !confirmado;
  const opts = { bloques: [...bloques].filter((b) => !falta[b]), links, anexoIds, preliminar: rojo && confirmado, confirmadoPor: agent?.name || "" };

  const elegirPreset = (p) => {
    setPresetId(p.id);
    setBloques(new Set(p.bloques.filter((b) => !falta[b])));
    setLinks(p.links);
  };
  const tocar = (id) => {
    setPresetId("");
    setBloques((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  };
  const tocarAviso = (id) => {
    const actual = new Set(anexoIds);
    actual.has(String(id)) ? actual.delete(String(id)) : actual.add(String(id));
    setAnexoSel([...actual]);
  };

  const generar = async () => {
    setError(""); setGenerando(true);
    try {
      const r = await generarAnalisis(entrada, { modelo });
      const nuevo = { ...r, hash, generado: new Date().toISOString() };
      if (interno) { setAnalisisInt(nuevo); setVerAnalisis(true); }
      else {
        setAnalisis(nuevo);
        setBloques((s) => new Set([...s, "H"]));
        setPresetId("");
        onAnalisis?.(nuevo);
        setVerAnalisis(true);
      }
    } catch (e) {
      setError("No se pudo generar el análisis: " + (e?.message || e));
    } finally { setGenerando(false); }
  };

  const pdf = () => { if (bloqueado) return; setError(""); abrirPdfInforme(inf, opts); };
  const word = async () => {
    if (bloqueado) return;
    setError(""); setOcupado("word");
    try {
      const blob = await generarWordInforme(inf, opts);
      descargarBlob(blob, nombreArchivoInforme(inf, "docx"));
    } catch (e) {
      setError("No se pudo generar el Word: " + (e?.message || e));
    } finally { setOcupado(""); }
  };

  const hayF = opts.bloques.includes("F");
  const sinNada = opts.bloques.length === 0;

  return (
    <div style={{ background: "var(--color-background-secondary)", borderRadius: 12, padding: compacto ? "10px 12px" : "12px 14px", border: `0.5px solid ${C.primaryBorder}`, marginBottom: compacto ? 0 : "0.75rem", flexBasis: "100%", width: "100%" }}>
      <p style={{ fontSize: 13, fontWeight: 500, color: C.primary, margin: "0 0 2px" }}>Informe con análisis de mercado</p>
      <p style={{ fontSize: 11, color: "var(--color-text-tertiary)", margin: "0 0 10px" }}>
        Elegí cuánto detalle lleva el informe. Se arma con los datos de esta tasación; no cambia ningún valor.
      </p>

      {falloChequeo ? <p style={{ fontSize: 11, color: "#8A5A00", margin: "0 0 8px" }}>No se pudo hacer la revisión automática de esta tasación ({falloChequeo}). El informe se puede generar igual.</p> : null}
      {chequeo ? (() => {
        const sem = SEMAFORO[chequeo.semaforo];
        const delTasador = chequeo.banderas.filter((b) => b.audiencia === "tasador");
        const desarrollo = chequeo.banderas.filter((b) => b.audiencia !== "tasador");
        const vistas = verTodas ? delTasador : delTasador.slice(0, 3);
        return (
          <div style={{ margin: "0 0 10px", padding: "9px 11px", borderRadius: 8, background: sem.bg, border: `0.5px solid ${sem.color}` }}>
            <p style={{ fontSize: 12.5, fontWeight: 600, color: sem.color, margin: "0 0 2px" }}>Revisión de la tasación: {sem.txt}</p>
            <p style={{ fontSize: 11, color: sem.color, margin: "0 0 6px" }}>{sem.ayuda}</p>
            {chequeo.rango_de_trabajo ? <p style={{ fontSize: 11.5, margin: "0 0 6px" }}>Rango de trabajo: <strong>{h.fmtMoney(chequeo.rango_de_trabajo.bajo)}</strong> a <strong>{h.fmtMoney(chequeo.rango_de_trabajo.alto)}</strong> <span style={{ color: "var(--color-text-tertiary)" }}>({chequeo.rango_de_trabajo.criterio})</span></p> : null}
            {vistas.map((b, i) => (
              <div key={b.codigo + i} style={{ fontSize: 11.5, margin: "0 0 5px" }}>
                <strong>{b.severidad === "alta" ? "● " : b.severidad === "media" ? "◐ " : "○ "}{b.titulo}</strong>
                {b.hechos?.slice(0, 2).map((x, j) => <span key={j} style={{ display: "block", color: "var(--color-text-secondary)" }}>{x}</span>)}
                {b.que_hacer ? <span style={{ display: "block", color: sem.color }}>→ {b.que_hacer}</span> : null}
              </div>
            ))}
            {delTasador.length > 3 ? <button type="button" onClick={() => setVerTodas((v) => !v)} style={{ fontSize: 11, background: "none", border: "none", color: C.primary, cursor: "pointer", padding: 0 }}>{verTodas ? "Ver menos" : `Ver las ${delTasador.length} observaciones`}</button> : null}
            {chequeo.preguntas_para_el_tasador?.length ? <p style={{ fontSize: 11, margin: "6px 0 0", color: "var(--color-text-secondary)" }}><strong>Preguntas:</strong> {chequeo.preguntas_para_el_tasador.join(" ")}</p> : null}
            {desarrollo.length ? <p style={{ fontSize: 10.5, margin: "6px 0 0", color: "var(--color-text-tertiary)" }}>Para desarrollo (no van al informe): {desarrollo.map((b) => b.titulo).join(" · ")}</p> : null}
            {rojo ? (
              <label style={{ display: "flex", gap: 7, alignItems: "flex-start", fontSize: 11.5, margin: "8px 0 0", fontWeight: 500 }}>
                <input type="checkbox" checked={confirmado} onChange={(e) => setConfirmado(e.target.checked)} style={{ marginTop: 2 }} />
                <span>Revisé estas observaciones y confirmo que el informe sale como <strong>preliminar</strong>.</span>
              </label>
            ) : null}
          </div>
        );
      })() : null}

      {chequeo ? (
        <details style={{ margin: "0 0 10px", fontSize: 12 }} open={interno || !!precioNum}>
          <summary style={{ cursor: "pointer", fontWeight: 500 }}>Para quién es el análisis y datos del tasador <span style={{ fontWeight: 400, color: "var(--color-text-tertiary)" }}>(opcional)</span></summary>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "6px 12px", marginTop: 8 }}>
            <label style={{ display: "flex", flexDirection: "column", gap: 2, fontSize: 11 }}>Análisis para
              <select value={proposito} onChange={(e) => setProposito(e.target.value)} style={{ fontSize: 12, padding: "4px 6px", borderRadius: 6 }}>
                <option value="propietario">El propietario (texto del informe)</option>
                <option value="interno">Uso interno (dónde queda el precio actual)</option>
              </select>
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: 2, fontSize: 11 }}>Precio actual de publicación (USD)
              <input value={precioActual} onChange={(e) => setPrecioActual(e.target.value)} inputMode="numeric" placeholder="Ej.: 548.000" style={{ fontSize: 12, padding: "4px 6px", borderRadius: 6, border: "0.5px solid var(--color-border-tertiary)" }} />
              <span style={{ fontSize: 10.5, color: "var(--color-text-tertiary)" }}>{precioActual && !precioNum ? "No se entiende el número." : precioNum ? `Se toma como ${h.fmtMoney(precioNum)}. Es el precio hoy publicado, no un valor tasado.` : "Si lo cargás, se compara publicación contra publicación."}</span>
            </label>
            {[["ubicacion", "Ubicación"], ["frente", "Frente"], ["estado", "Estado"], ["destino", "Destino"], ["notas", "Notas"]].map(([k, t]) => (
              <label key={k} style={{ display: "flex", flexDirection: "column", gap: 2, fontSize: 11 }}>{t}
                <input value={contexto[k]} onChange={(e) => setContexto((c) => ({ ...c, [k]: e.target.value }))} style={{ fontSize: 12, padding: "4px 6px", borderRadius: 6, border: "0.5px solid var(--color-border-tertiary)" }} />
              </label>
            ))}
          </div>
          <p style={{ fontSize: 10.5, color: "var(--color-text-tertiary)", margin: "6px 0 0" }}>
            El contexto lo escribís vos: el análisis lo cita tal cual y nunca lo completa. Si un comparable no corresponde a la zona o al tipo de inmueble, destildalo en el paso 2 y recalculá.
          </p>
        </details>
      ) : null}

      {generarAnalisis && entrada ? (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", margin: "0 0 10px" }}>
          <button type="button" onClick={generar} disabled={generando} style={{ ...btn, padding: "5px 12px", background: C.primaryBg, color: C.primary, border: `0.5px solid ${C.primaryBorder}`, opacity: generando ? 0.6 : 1 }}>
            {generando ? "Generando análisis…" : actual ? (interno ? "Volver a generar el análisis interno" : "Volver a generar el análisis") : (interno ? "Generar análisis interno" : "Generar análisis")}
          </button>
          <select value={modelo} onChange={(e) => setModelo(e.target.value)} disabled={generando} style={{ fontSize: 11, padding: "4px 6px", borderRadius: 6 }}>
            <option value="sonnet">Sonnet (recomendado)</option>
            <option value="haiku">Haiku (más económico)</option>
          </select>
          <span style={{ fontSize: 10.5, color: "var(--color-text-tertiary)" }}>
            {actual ? `Análisis ${interno ? "interno " : ""}listo${actual.modelo ? ` · ${actual.modelo}` : ""}${actual.uso ? ` · ${actual.uso.input_tokens + actual.uso.output_tokens} tokens` : ""}. ${interno ? "No se guarda con la tasación ni sale en el PDF o el Word: copialo si lo necesitás." : "Reimprimir no gasta más."}` : "Una llamada corta al modelo; la revisión de arriba ya se hizo sin costo."}
          </span>
          {analisisViejo ? <span style={{ fontSize: 10.5, color: "#8A5A00", flexBasis: "100%" }}>Los datos de la tasación cambiaron desde que se generó el análisis: conviene volver a generarlo.</span> : null}
          {actual?.advertencias?.length ? <span style={{ fontSize: 10.5, color: "#8A5A00", flexBasis: "100%" }}>Revisar antes de entregar: {actual.advertencias.join(" · ")}</span> : null}
          {actual ? <button type="button" onClick={() => setVerAnalisis((v) => !v)} style={{ ...btn, padding: "4px 10px", background: "transparent", color: C.primary, border: `0.5px solid ${C.primaryBorder}` }}>{verAnalisis ? "Ocultar el análisis" : "Ver el análisis"}</button> : null}
          {actual && verAnalisis ? <button type="button" onClick={async () => { try { await navigator.clipboard.writeText(textoPlanoAnalisis(actual)); setCopiado(true); setTimeout(() => setCopiado(false), 1800); } catch { setError("No se pudo copiar el texto."); } }} style={{ ...btn, padding: "4px 10px", background: "transparent", color: C.primary, border: `0.5px solid ${C.primaryBorder}` }}>{copiado ? "Copiado" : "Copiar texto"}</button> : null}
        </div>
      ) : null}
      {actual && verAnalisis ? <VistaAnalisis analisis={actual} /> : null}

      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
        {PRESETS.map((p) => (
          <button key={p.id} type="button" onClick={() => elegirPreset(p)} title={p.desc}
            style={{ ...btn, padding: "5px 12px", background: presetId === p.id ? C.primary : "transparent", color: presetId === p.id ? "white" : C.primary, border: `0.5px solid ${C.primaryBorder}` }}>
            {p.nombre}
          </button>
        ))}
        <span style={{ fontSize: 11, color: "var(--color-text-tertiary)", alignSelf: "center" }}>
          {presetId ? PRESETS.find((p) => p.id === presetId)?.desc : "A medida: elegiste los bloques a mano"}
        </span>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "4px 14px", marginBottom: 8 }}>
        {BLOQUES.map((b) => {
          const motivo = falta[b.id];
          return (
            <label key={b.id} title={motivo ? `No disponible: ${motivo}` : b.desc} style={{ display: "flex", gap: 7, alignItems: "flex-start", fontSize: 12, opacity: motivo ? 0.5 : 1, cursor: motivo ? "not-allowed" : "pointer" }}>
              <input type="checkbox" disabled={!!motivo} checked={!motivo && bloques.has(b.id)} onChange={() => tocar(b.id)} style={{ marginTop: 2 }} />
              <span><strong>{b.id}</strong> · {b.titulo}{motivo ? <span style={{ display: "block", fontSize: 10.5, color: "var(--color-text-tertiary)" }}>No disponible: {motivo}</span> : null}</span>
            </label>
          );
        })}
      </div>

      <label style={{ display: "flex", gap: 7, alignItems: "center", fontSize: 12, margin: "6px 0" }}>
        <input type="checkbox" checked={links} onChange={(e) => setLinks(e.target.checked)} />
        Incluir links a las publicaciones originales
        <span style={{ fontSize: 10.5, color: "var(--color-text-tertiary)" }}>(destildalo si el informe se lo vas a pasar al cliente)</span>
      </label>

      {hayF ? (
        <div style={{ margin: "8px 0", padding: "8px 10px", background: "var(--color-background-primary)", borderRadius: 8, border: "0.5px solid var(--color-border-tertiary)" }}>
          <p style={{ fontSize: 12, fontWeight: 500, margin: "0 0 6px" }}>Publicaciones que van en el anexo ({anexoIds.length} de {inf.candidatosAnexo.length})</p>
          <div style={{ display: "flex", flexDirection: "column", gap: 4, maxHeight: 220, overflowY: "auto" }}>
            {inf.candidatosAnexo.map((f) => (
              <label key={f.id} style={{ display: "flex", gap: 7, alignItems: "flex-start", fontSize: 12 }}>
                <input type="checkbox" checked={anexoIds.includes(String(f.id))} onChange={() => tocarAviso(f.id)} style={{ marginTop: 2 }} />
                <span>
                  {f.titulo} <span style={{ color: "var(--color-text-tertiary)" }}>· {f.sub}{f.fuente ? ` · ${f.fuente}` : ""}</span>{" "}
                  <span style={{ ...chipBase, background: f.enCalculo ? "#E8F5EE" : undefined, color: f.enCalculo ? "#1A7A4A" : undefined }}>{f.enCalculo ? "en el cálculo" : "solo referencia"}</span>
                  {f.advertencias.length ? <span style={{ display: "block", fontSize: 10.5, color: "#8A5A00" }}>{f.advertencias.join(" · ")}</span> : null}
                </span>
              </label>
            ))}
          </div>
          <p style={{ fontSize: 10.5, color: "var(--color-text-tertiary)", margin: "6px 0 0" }}>
            Las que no entran en el cálculo se marcan «solo referencia». Los datos que un aviso no publica salen como «No publicado»; nada se estima.
          </p>
        </div>
      ) : null}

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginTop: 8 }}>
        <button type="button" onClick={pdf} disabled={sinNada || bloqueado} title={bloqueado ? "Semáforo rojo: confirmá la revisión para poder imprimir" : undefined} style={{ ...btn, background: C.primaryBg, color: C.primary, border: `0.5px solid ${C.primaryBorder}`, opacity: sinNada || bloqueado ? 0.5 : 1, cursor: bloqueado ? "not-allowed" : "pointer" }}>Generar PDF</button>
        <button type="button" onClick={word} disabled={sinNada || bloqueado || ocupado === "word"} title={bloqueado ? "Semáforo rojo: confirmá la revisión para poder generar el Word" : undefined} style={{ ...btn, background: "var(--color-background-primary)", color: "var(--color-text-primary)", border: "0.5px solid var(--color-border-tertiary)", opacity: sinNada || bloqueado ? 0.5 : 1, cursor: bloqueado ? "not-allowed" : "pointer" }}>
          {ocupado === "word" ? "Generando Word…" : "Generar Word (editable)"}
        </button>
        <span style={{ fontSize: 10.5, color: "var(--color-text-tertiary)" }}>El Word se arma en tu navegador, sin usar tu plantilla.</span>
      </div>
      {error ? <p role="alert" style={{ fontSize: 12, color: "var(--color-text-danger, #8A1C1C)", margin: "8px 0 0" }}>{error}</p> : null}
    </div>
  );
}

// Botón «Informe…» que abre el panel debajo (para cada tasación guardada del historial)
export function InformeDesplegable({ tasData, agent, contacto, qualFactors, h, generarAnalisis, onAnalisis }) {
  const [abierto, setAbierto] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setAbierto((a) => !a)} style={{ fontSize: 11, padding: "5px 10px", background: abierto ? C.primary : C.primaryBg, color: abierto ? "white" : C.primary, border: `0.5px solid ${C.primaryBorder}`, borderRadius: 6, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 4 }}>
        📑 Informe…
      </button>
      {abierto ? <PanelInforme tasData={tasData} agent={agent} contacto={contacto} qualFactors={qualFactors} h={h} generarAnalisis={generarAnalisis} onAnalisis={onAnalisis} compacto /> : null}
    </>
  );
}
