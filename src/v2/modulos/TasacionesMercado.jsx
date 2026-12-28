import { useState, useEffect, useCallback, useRef } from "react";
import { C } from "../shared/ui.jsx";

// ─────────────────────────────────────────────────────────────
// TasacionesMercado — publicaciones web de "Comparables de mercado" dentro de Tasaciones (etapa D, Fase 13)
//
// Qué hace:
//   · Lista las búsquedas guardadas de Comparables (GET /api/comparables/historial) y trae los avisos de la elegida
//     ya en el esquema de Tasaciones (GET /api/comparables/para-tasacion?busqueda_id=).
//   · Panel "Análisis de mercado": fecha de la búsqueda (y hace cuántos días), mediana y rango del USD/m²,
//     valor que daría la mediana frente al que calcula la app. Solo lectura: no cambia ninguna cuenta.
//   · Cada aviso se puede sumar como comparable del cálculo existente (mismos métodos, descuento y factores).
//     Nunca entra solo: lo elige el tasador. Necesita precio en USD, superficie cubierta y datos verificados o
//     confirmados a mano. Los datos faltantes se pueden cargar a mano y quedan marcados «cargado a mano».
//   · calcSimilitudComp: igual que la similitud de siempre, pero un dato que el aviso no publica NO cuenta como 0:
//     se salta esa parte del parecido (antigüedad, dormitorios o tipología) y el aviso queda «dato incompleto».
//
// Regla madre (la de Comparables): no se inventa ningún dato. Lo que el aviso no publica queda vacío.
// ─────────────────────────────────────────────────────────────

export const esWeb = (p) => p?.origen === "publicacion_web";

const vacio = (v) => v === "" || v == null;
const sinTildes = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const fmtN = (n, d = 0) => (n == null || n === "" || Number.isNaN(Number(n)) ? "-" : new Intl.NumberFormat("es-AR", { minimumFractionDigits: d, maximumFractionDigits: d }).format(n));
const fmtUsd = (n) => (n == null || n === "" || Number.isNaN(Number(n)) ? "-" : "USD " + new Intl.NumberFormat("es-AR").format(Math.round(n)));
const fechaCorta = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("es-AR"); };
const haceTxt = (d) => (d == null ? "" : d === 0 ? "hoy" : d === 1 ? "hace 1 día" : `hace ${d} días`);

// Un aviso web «con dato incompleto»: le falta algo del núcleo según su tipo (lo informa el backend en `faltantes`)
export const datoIncompleto = (p) => esWeb(p) && Array.isArray(p.faltantes) && p.faltantes.length > 0;

// Texto corto para marcar un comparable que viene de una publicación web (pantalla, PDF y reimpresión)
export function leyendaWeb(p, sinCalificar) {
  if (!esWeb(p)) return "";
  return [
    "Publicación web" + (p.fuente ? ` (${p.fuente})` : ""),
    sinCalificar ? "sin calificar" : null,
    datoIncompleto(p) ? "dato incompleto" : null,
    p.editado_a_mano ? "cargado a mano" : null,
    p.atipico ? "precio atípico" : null,
  ].filter(Boolean).join(" · ");
}

// Mismo cálculo de siempre. Cambia solo cuando el comparable es una publicación web y no publica un dato:
// ese dato no cuenta como 0 (antigüedad 0 sería «a estrenar»): se omite esa parte del parecido.
export function calcSimilitudComp(subj, comp, supComp) {
  const web = esWeb(comp);
  const supS = supComp(subj) || 1;
  const supC = supComp(comp) || 1;
  const supDiff = Math.abs(supS - supC) / Math.max(supS, supC);
  const antS = parseFloat(subj.antiguedad) || 0;
  const antC = parseFloat(comp.antiguedad) || 0;
  const antDiff = web && vacio(comp.antiguedad) ? 0 : Math.abs(antS - antC) / Math.max(antS, antC, 1);
  const dormS = parseInt(subj.dormitorios) || 0;
  const dormC = parseInt(comp.dormitorios) || 0;
  const dormDiff = web && vacio(comp.dormitorios) ? 0 : Math.abs(dormS - dormC) / Math.max(dormS, dormC, 1);
  const tipoOk = web && !comp.tipologia ? 0 : subj.tipologia === comp.tipologia ? 0 : 0.25;
  const raw = 1 - Math.min(1, supDiff * 0.4 + antDiff * 0.25 + dormDiff * 0.1 + tipoOk * 0.25);
  return Math.max(0.05, raw);
}

// Campos que Tasaciones puede completar a mano en un aviso web (mismos nombres que el esquema de Tasaciones)
const CAMPOS_EDITABLES = [
  { k: "precio", t: "Precio (USD)" },
  { k: "supCubierta", t: "Sup. cubierta m²" },
  { k: "supSemicubierta", t: "Sup. semicubierta m²" },
  { k: "supDescubierta", t: "Sup. descubierta m²" },
  { k: "supBalcon", t: "Balcón m²" },
  { k: "antiguedad", t: "Antigüedad (años; 0 = a estrenar)" },
  { k: "dormitorios", t: "Dormitorios" },
  { k: "banos", t: "Baños" },
  { k: "estacionamiento", t: "Cocheras" },
];
const FALTANTE_DE = { precio: "precio", supCubierta: "m2_cubiertos", antiguedad: "antiguedad", dormitorios: "dormitorios", banos: "banos", estacionamiento: "estacionamiento" };

// «57,5» → «57.5»; «1.250» (miles) → «1250»; vacío si no es un número
export function numeroDeTexto(t) {
  let s = String(t ?? "").trim().replace(/\s/g, "");
  if (!s) return "";
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? String(n) : "";
}

// Elegible para el cálculo: precio en USD, superficie cubierta (en terrenos, la del terreno) y datos verificados o confirmados
export function reevaluar(a) {
  const m = [];
  if (!(parseFloat(a.precio) > 0)) m.push("no tiene precio en USD");
  if (!(parseFloat(a.supCubierta) > 0)) m.push(a.tipologia === "Terreno" ? "no tiene superficie de terreno" : "no tiene superficie cubierta");
  if (!(a.verificado || a.confirmado_a_mano)) m.push("no se pudo verificar el link: falta que confirmes los datos");
  return { ...a, elegible: m.length === 0, motivos_no_elegible: m };
}

// Aplica una carga a mano sobre un aviso: guarda el valor original de la página y marca el origen «manual»
export function aplicarEdicion(a, form, confirmar) {
  const originales = { ...(a.originales || {}) };
  const origen = { ...(a.origen_campos || {}) };
  const nuevo = { ...a };
  let cambios = 0;
  for (const { k } of CAMPOS_EDITABLES) {
    if (!(k in form)) continue;
    const v = numeroDeTexto(form[k]);
    if (String(a[k] ?? "") === v) continue;
    if (!(k in originales)) originales[k] = a[k] ?? null;
    nuevo[k] = v;
    origen[k] = "manual";
    cambios++;
  }
  if (!cambios && !(confirmar && !a.confirmado_a_mano)) return a;
  nuevo.originales = originales;
  nuevo.origen_campos = origen;
  nuevo.editado_a_mano = cambios > 0 || !!a.editado_a_mano;
  nuevo.confirmado_a_mano = !!confirmar || !!a.confirmado_a_mano;
  nuevo.faltantes = (a.faltantes || []).filter((f) => !Object.entries(FALTANTE_DE).some(([campo, nombre]) => nombre === f && !vacio(nuevo[campo])));
  nuevo.advertencias = [...new Set([...(a.advertencias || []).filter((x) => x !== "tiene datos cargados a mano"), ...(nuevo.editado_a_mano ? ["tiene datos cargados a mano"] : [])])];
  // el USD/m² mostrado se recalcula con la superficie homologada de Tasaciones
  const sup = (parseFloat(nuevo.supCubierta) || 0) + (parseFloat(nuevo.supSemicubierta) || 0) * 0.5 + (parseFloat(nuevo.supDescubierta) || 0) * 0.2 + (parseFloat(nuevo.supBalcon) || 0) * 0.33;
  nuevo.usd_m2 = sup > 0 && parseFloat(nuevo.precio) > 0 ? Math.round(parseFloat(nuevo.precio) / sup) : null;
  return reevaluar(nuevo);
}

// Lo que se guarda de cada comparable en la operación (reimpresión y futuros informes). Incluye las superficies,
// que antes no se guardaban y hacían que la reimpresión de una tasación mostrara 0 (punto 16 del plan).
export function camposSnapshot(p, sinCalificar) {
  const base = {
    supCubierta: p.supCubierta ?? "", supSemicubierta: p.supSemicubierta ?? "", supDescubierta: p.supDescubierta ?? "", supBalcon: p.supBalcon ?? "",
    antiguedad: p.antiguedad ?? "", dormitorios: p.dormitorios ?? "",
  };
  if (!esWeb(p)) return base;
  return {
    ...base,
    origen: "publicacion_web", titulo: p.titulo || "", link: p.link || null, fuente: p.fuente || "",
    banos: p.banos ?? "", estacionamiento: p.estacionamiento ?? "", condicion: p.condicion || "", orientacion: p.orientacion || "", disposicion: p.disposicion || "",
    sin_calificar: !!sinCalificar, editado_a_mano: !!p.editado_a_mano, confirmado_a_mano: !!p.confirmado_a_mano,
    originales: p.originales || {}, origen_campos: p.origen_campos || {}, faltantes: p.faltantes || [], atipico: !!p.atipico,
    usd_m2: p.usd_m2 ?? null, aviso_id: p.aviso_id ?? null,
    // Etapa E (informe completo de una tasación guardada): lo que hace falta para el anexo
    terreno: p.terreno ?? "", ambientes: p.ambientes ?? "", lat: p.lat ?? null, lng: p.lng ?? null, completitud: p.completitud ?? null,
    verificado: !!p.verificado, advertencias: Array.isArray(p.advertencias) ? p.advertencias.slice(0, 4) : [],
    evidencia: Array.isArray(p.evidencia) ? p.evidencia.slice(0, 6).map((e) => ({ campo: String(e?.campo || "").slice(0, 20), texto: String(e?.texto || "").slice(0, 90) })) : [],
  };
}

// ── Hook: búsquedas guardadas y avisos para Tasaciones ───────────────────────
export function useMercadoWeb({ apiUrl, tenantId, activo }) {
  const [estado, setEstado] = useState("inactivo"); // inactivo | cargando | ok | error
  const [error, setError] = useState("");
  const [busquedas, setBusquedas] = useState([]);
  const [busquedaId, setBusquedaId] = useState(null);
  const [datos, setDatos] = useState(null);
  const [ediciones, setEdiciones] = useState({}); // id del aviso → aviso con la carga a mano ya aplicada
  const pidio = useRef(false);
  const tokenAvisos = useRef(0);

  const pedir = useCallback(async (ruta) => {
    // Con el servidor de Render dormido las primeras llamadas pueden fallar: se reintenta unos segundos
    let ultimo = "No se pudo conectar con el servidor.";
    for (let i = 0; i < 4; i++) {
      try {
        const r = await fetch(`${apiUrl}/api/comparables/${ruta}`);
        if (r.ok) return await r.json();
        ultimo = `El servidor respondió ${r.status}.`;
      } catch (e) {
        ultimo = "No se pudo conectar con el servidor.";
      }
      if (i < 3) await new Promise((ok) => setTimeout(ok, 4000 * (i + 1)));
    }
    throw new Error(ultimo);
  }, [apiUrl]);

  const cargarAvisos = useCallback(async (id) => {
    if (!id || !tenantId) return;
    const mi = ++tokenAvisos.current;
    setEstado("cargando");
    setError("");
    try {
      const d = await pedir(`para-tasacion?tenant_id=${tenantId}&busqueda_id=${encodeURIComponent(id)}`);
      if (mi !== tokenAvisos.current) return;
      setDatos(d);
      setEdiciones({});
      setEstado("ok");
    } catch (e) {
      if (mi !== tokenAvisos.current) return;
      setError(e.message);
      setEstado("error");
    }
  }, [pedir, tenantId]);

  const cargarLista = useCallback(async () => {
    if (!tenantId) { setError("No se pudo identificar la inmobiliaria (falta el tenant)."); setEstado("error"); return; }
    setEstado("cargando");
    setError("");
    try {
      const filas = await pedir(`historial?tenant_id=${tenantId}`);
      const lista = (Array.isArray(filas) ? filas : [])
        .filter((f) => Array.isArray(f.data?.resultado?.avisos) && f.data.resultado.avisos.length > 0)
        .map((f) => ({
          id: f.id, fecha: f.created_at,
          hace_dias: Math.max(0, Math.floor((Date.now() - new Date(f.created_at).getTime()) / 86400000)),
          zona: f.data?.parametros?.zona || "", tipo: f.data?.parametros?.tipo || "", avisos: f.data.resultado.avisos.length,
        }));
      setBusquedas(lista);
      if (!lista.length) { setEstado("ok"); setDatos(null); return; }
      setBusquedaId(lista[0].id);
      await cargarAvisos(lista[0].id);
    } catch (e) {
      setError(e.message);
      setEstado("error");
    }
  }, [pedir, tenantId, cargarAvisos]);

  // Se carga una sola vez, cuando el tasador abre el panel (no se pide nada si no lo usa)
  useEffect(() => {
    if (activo && !pidio.current) { pidio.current = true; cargarLista(); }
  }, [activo, cargarLista]);

  const elegirBusqueda = (id) => { setBusquedaId(id); cargarAvisos(id); };
  const recargar = () => { pidio.current = true; cargarLista(); };

  const avisos = (datos?.avisos || []).map((a) => ediciones[a.id] || a);
  const editar = (id, form, confirmar) => {
    const base = avisos.find((a) => a.id === id);
    if (!base) return;
    setEdiciones((e) => ({ ...e, [id]: aplicarEdicion(base, form, confirmar) }));
  };
  const deshacer = (id) => setEdiciones((e) => { const n = { ...e }; delete n[id]; return n; });

  return { estado, error, busquedas, busquedaId, elegirBusqueda, recargar, datos, avisos, editar, deshacer, editados: ediciones };
}

// ── Panel «Análisis de mercado» ───────────────────────────────────────────
const chip = { fontSize: 11, padding: "2px 8px", background: "var(--color-background-secondary)", borderRadius: 5, border: "0.5px solid var(--color-border-tertiary)", color: "var(--color-text-secondary)" };
const chipAviso = { ...chip, background: "#FFF6E0", border: "0.5px solid #E8CF8E", color: "#8A5A00" };

function FormEdicion({ aviso, onGuardar, onCancelar, estilos }) {
  const [form, setForm] = useState(() => Object.fromEntries(CAMPOS_EDITABLES.map(({ k }) => [k, aviso[k] ?? ""])));
  const [confirmar, setConfirmar] = useState(!!aviso.confirmado_a_mano);
  return (
    <div style={{ marginTop: 10, padding: 10, background: "var(--color-background-secondary)", borderRadius: 8, border: "0.5px solid var(--color-border-tertiary)" }}>
      <p style={{ fontSize: 11, color: "var(--color-text-secondary)", margin: "0 0 8px", lineHeight: 1.5 }}>
        Completá solo lo que la publicación no trae o corregí lo que esté mal. Lo que cargues queda marcado «cargado a mano» y se guarda con la tasación; no cambia la búsqueda guardada.
      </p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: 8 }}>
        {CAMPOS_EDITABLES.map(({ k, t }) => (
          <label key={k} style={{ fontSize: 11, color: "var(--color-text-secondary)", display: "flex", flexDirection: "column", gap: 3 }}>
            {t}
            <input value={form[k]} inputMode="decimal" onChange={(e) => setForm((f) => ({ ...f, [k]: e.target.value }))} style={{ padding: "5px 8px", fontSize: 12 }} />
            {aviso.originales && k in aviso.originales ? <span style={{ fontSize: 10, color: "var(--color-text-tertiary)" }}>La página decía: {aviso.originales[k] == null || aviso.originales[k] === "" ? "nada" : aviso.originales[k]}</span> : null}
          </label>
        ))}
      </div>
      <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, marginTop: 10, cursor: "pointer" }}>
        <input type="checkbox" checked={confirmar} onChange={(e) => setConfirmar(e.target.checked)} style={{ accentColor: C.primary }} />
        Confirmo estos datos (necesario si el link no se pudo verificar)
      </label>
      <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
        <button type="button" onClick={() => onGuardar(form, confirmar)} style={{ ...estilos.btn, fontSize: 12, padding: "5px 14px" }}>Guardar datos</button>
        <button type="button" onClick={onCancelar} style={{ ...estilos.btnG, fontSize: 12, padding: "5px 14px" }}>Cancelar</button>
      </div>
    </div>
  );
}

export function PanelMercadoWeb({ mercado, abierto, setAbierto, selIds, onToggle, subj, supSubj, marketDiscount, valorCalculado, estilos }) {
  const { estado, error, busquedas, busquedaId, elegirBusqueda, recargar, datos, avisos, editar, deshacer, editados } = mercado;
  const [editando, setEditando] = useState(null);
  const est = datos?.estadisticas;
  const b = datos?.busqueda;
  const nSel = avisos.filter((a) => selIds.includes(a.id)).length;
  const zonaOk = !b?.zona || [subj.barrio, subj.localidad, subj.partido].filter(Boolean).some((x) => sinTildes(b.zona).includes(sinTildes(x)) || sinTildes(x).includes(sinTildes(b.zona)));
  const mediana = est?.mediana_usd_m2;
  const vMediana = mediana && supSubj > 0 ? mediana * supSubj : null;
  const desc = marketDiscount || 0;

  return (
    <div style={{ ...estilos.card, marginBottom: 14 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <div>
          <p style={{ fontSize: 13, fontWeight: 500, color: C.primary, margin: 0 }}>Análisis de mercado · publicaciones web</p>
          <p style={{ fontSize: 11, color: "var(--color-text-tertiary)", margin: "2px 0 0" }}>
            Avisos de una búsqueda guardada en «Comparables de mercado». Podés sumarlos como comparables del cálculo.
            {nSel > 0 ? <strong style={{ color: C.primary }}> · {nSel} en el cálculo</strong> : null}
          </p>
        </div>
        <button type="button" onClick={() => setAbierto(!abierto)} style={{ ...estilos.btnG, fontSize: 12, padding: "5px 14px" }}>{abierto ? "Ocultar" : "Ver publicaciones web"}</button>
      </div>

      {abierto ? (
        <div style={{ marginTop: 12 }}>
          {estado === "cargando" ? <p style={{ fontSize: 12, color: "var(--color-text-secondary)", margin: 0 }}>Cargando búsquedas… si el servidor estaba dormido puede tardar un minuto.</p> : null}
          {estado === "error" ? (
            <div role="alert" style={{ fontSize: 12, color: "var(--color-text-danger, #8A1C1C)" }}>
              No se pudieron cargar las publicaciones web. {error} <button type="button" onClick={recargar} style={{ ...estilos.btnG, fontSize: 11, padding: "3px 10px", marginLeft: 6 }}>Reintentar</button>
            </div>
          ) : null}
          {estado === "ok" && !busquedas.length ? <p style={{ fontSize: 12, color: "var(--color-text-secondary)", margin: 0 }}>Todavía no hay búsquedas guardadas en Comparables de mercado. Hacé una y guardala para usarla acá.</p> : null}

          {estado !== "inactivo" && busquedas.length > 0 ? (
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 10 }}>
              <span style={{ fontSize: 12, color: "var(--color-text-secondary)" }}>Búsqueda:</span>
              <select value={busquedaId ?? ""} onChange={(e) => elegirBusqueda(e.target.value)} style={{ maxWidth: 440 }}>
                {busquedas.map((x) => <option key={x.id} value={x.id}>{fechaCorta(x.fecha)} ({haceTxt(x.hace_dias)}) · {x.zona}{x.tipo ? " · " + x.tipo : ""} · {x.avisos} avisos</option>)}
              </select>
              <button type="button" onClick={recargar} style={{ ...estilos.btnG, fontSize: 11, padding: "3px 10px" }}>Actualizar lista</button>
            </div>
          ) : null}

          {b ? (
            <p style={{ fontSize: 12, margin: "0 0 8px", color: "var(--color-text-secondary)" }}>
              Búsqueda del <strong>{fechaCorta(b.fecha)}</strong> ({haceTxt(b.hace_dias)}) · zona {b.zona || "—"}{b.tipo ? " · " + b.tipo : ""}. Los precios son de oferta (publicados), no de cierre.
            </p>
          ) : null}
          {b && !zonaOk ? <p role="alert" style={{ fontSize: 12, margin: "0 0 8px", color: "#8A5A00" }}>La zona de esta búsqueda ({b.zona}) no coincide con el barrio de la propiedad a tasar. Verificá que sea la búsqueda correcta.</p> : null}

          {est && est.cantidad_usada > 0 ? (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 8, marginBottom: 12 }}>
              <div style={{ ...chip, padding: "8px 10px" }}><div style={{ fontSize: 10.5 }}>Mediana USD/m² ({est.cantidad_usada} avisos)</div><strong style={{ fontSize: 15, color: C.primary }}>USD {fmtN(mediana)}</strong></div>
              <div style={{ ...chip, padding: "8px 10px" }}><div style={{ fontSize: 10.5 }}>Rango central USD/m²</div><strong style={{ fontSize: 14, color: "var(--color-text-primary)" }}>{fmtN(est.p25_usd_m2)} a {fmtN(est.p75_usd_m2)}</strong></div>
              <div style={{ ...chip, padding: "8px 10px" }}><div style={{ fontSize: 10.5 }}>Precio publicado: mediana</div><strong style={{ fontSize: 14, color: "var(--color-text-primary)" }}>{fmtUsd(est.precio?.mediana)}</strong></div>
              {vMediana ? (
                <div style={{ ...chip, padding: "8px 10px" }}>
                  <div style={{ fontSize: 10.5 }}>Valor por mediana ({fmtN(supSubj, 1)} m² comp.)</div>
                  <strong style={{ fontSize: 14, color: "var(--color-text-primary)" }}>{fmtUsd(vMediana)}</strong>
                  <div style={{ fontSize: 10.5 }}>{desc > 0 ? `con el ${Math.round(desc * 100)}% de descuento de mercado: ${fmtUsd(vMediana * (1 - desc))}` : "sin descuento de mercado"}</div>
                </div>
              ) : null}
              {valorCalculado ? <div style={{ ...chip, padding: "8px 10px", background: C.primaryBg, border: `0.5px solid ${C.primaryBorder}` }}><div style={{ fontSize: 10.5 }}>Valor calculado por la app</div><strong style={{ fontSize: 14, color: C.primary }}>{fmtUsd(valorCalculado)}</strong></div> : null}
            </div>
          ) : null}
          {est && est.cantidad_usada > 0 ? <p style={{ fontSize: 10.5, color: "var(--color-text-tertiary)", margin: "-4px 0 10px" }}>La mediana y el valor por mediana son solo de referencia: se calculan con todos los avisos de la búsqueda y no cambian la tasación.</p> : null}

          <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
            {avisos.map((a) => {
              const marcado = selIds.includes(a.id);
              const falta = a.faltantes || [];
              return (
                <div key={a.id} style={{ border: `1.5px solid ${marcado ? C.primaryBorder : "#EDE4D3"}`, borderLeft: `4px solid ${marcado ? C.primary : "#9AA7B8"}`, background: marcado ? C.primaryBg : "white", borderRadius: 8, padding: "10px 14px", opacity: a.elegible || marcado ? 1 : 0.92 }}>
                  <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
                    <input type="checkbox" checked={marcado} disabled={!a.elegible && !marcado} onChange={() => onToggle(a.id)} aria-label={"Usar en el cálculo: " + (a.titulo || a.id)} style={{ marginTop: 3, accentColor: C.primary, width: 16, height: 16, flexShrink: 0, cursor: a.elegible ? "pointer" : "not-allowed" }} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 600, fontSize: 13, color: "var(--color-text-primary)" }}>{a.direccion || a.titulo || "Sin título"}</div>
                          <div style={{ fontSize: 11, color: "var(--color-text-secondary)" }}>📍 {a.barrio || "—"} · {a.tipologia || "—"}{a.fuente ? " · " + a.fuente : ""}</div>
                        </div>
                        <div style={{ textAlign: "right" }}>
                          <div style={{ fontSize: 14, fontWeight: 700, color: C.primary }}>{a.precio ? fmtUsd(parseFloat(a.precio)) : "Sin precio en USD"}</div>
                          {a.usd_m2 ? <div style={{ fontSize: 11, color: "var(--color-text-tertiary)" }}>USD {fmtN(a.usd_m2)}/m²</div> : null}
                        </div>
                      </div>
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6 }}>
                        <span style={chip}>Cubierta: {a.supCubierta ? fmtN(parseFloat(a.supCubierta), 1) + " m²" : "—"}</span>
                        {a.supTotal ? <span style={chip}>Total: {fmtN(parseFloat(a.supTotal), 1)} m²</span> : null}
                        <span style={chip}>Dorm.: {a.dormitorios || "—"}</span>
                        <span style={chip}>Baños: {a.banos || "—"}</span>
                        <span style={chip}>Coch.: {a.estacionamiento || "—"}</span>
                        <span style={chip}>Antig.: {a.antiguedad === "" ? "—" : a.antiguedad === "0" ? "a estrenar" : a.antiguedad + " años"}</span>
                        {a.condicion ? <span style={chip}>{a.condicion}</span> : null}
                        <span style={{ ...chip, background: "#E8F0FA", border: "0.5px solid #B0C4E8", color: "#1A4A8A" }}>Publicación web</span>
                        {marcado ? <span style={chipAviso}>sin calificar hasta que la califiques</span> : null}
                        {datoIncompleto(a) ? <span style={chipAviso}>Faltan: {falta.join(", ")}</span> : <span style={{ ...chip, background: "#EAF6EE", border: "0.5px solid #A3D9B8", color: "#2A7D50" }}>Ficha completa</span>}
                        {a.editado_a_mano ? <span style={chipAviso}>Cargado a mano</span> : a.confirmado_a_mano ? <span style={chipAviso}>Datos confirmados a mano</span> : null}
                        {a.atipico ? <span style={chipAviso}>⚠ precio por m² muy fuera de lo habitual</span> : null}
                        {a.link ? <a href={a.link} target="_blank" rel="noopener noreferrer" style={{ ...chip, textDecoration: "none", background: "#E8F0FA", border: "0.5px solid #B0C4E8", color: "#1A4A8A" }}>Ver aviso</a> : null}
                      </div>
                      {!a.elegible ? <p style={{ fontSize: 11, color: "#8A5A00", margin: "6px 0 0" }}>No se puede usar todavía: {a.motivos_no_elegible.join("; ")}.</p> : null}
                      {(a.advertencias || []).filter((x) => x !== "tiene datos cargados a mano").length > 0 ? <p style={{ fontSize: 11, color: "var(--color-text-tertiary)", margin: "4px 0 0" }}>Ojo: {(a.advertencias || []).filter((x) => x !== "tiene datos cargados a mano").join("; ")}.</p> : null}
                      <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                        <button type="button" onClick={() => setEditando(editando === a.id ? null : a.id)} style={{ ...estilos.btnG, fontSize: 11, padding: "3px 10px" }}>{editando === a.id ? "Cerrar" : "Editar datos"}</button>
                        {editados[a.id] ? <button type="button" onClick={() => { deshacer(a.id); setEditando(null); }} style={{ ...estilos.btnG, fontSize: 11, padding: "3px 10px" }}>Volver a los datos de la página</button> : null}
                      </div>
                      {editando === a.id ? <FormEdicion key={a.id + (a.editado_a_mano ? "e" : "")} aviso={a} estilos={estilos} onCancelar={() => setEditando(null)} onGuardar={(form, conf) => { editar(a.id, form, conf); setEditando(null); }} /> : null}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}
