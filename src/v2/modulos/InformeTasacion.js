// ─────────────────────────────────────────────────────────────
// InformeTasacion — informe de tasación con profundidad elegible (etapa E, Fase 13)
//
// Sin React: arma los datos del informe y genera PDF (HTML para imprimir) y Word (.docx, con la librería `docx`).
// La pantalla está en InformeTasacionPanel.jsx.
//
// Bloques (se activan con casillas; los presets son atajos):
//   A Datos de la propiedad · B Resultado · C Comparables del cálculo · D Metodología   → «Tasación» (el PDF de siempre)
//   E Análisis de mercado (publicaciones web)                                          → «Con mercado»
//   F Anexo de publicaciones seleccionadas (datos, origen, «no publicado», link, evidencia) → «Completo»
//   (G, el mapa, queda para cuando se conecte comparablesGeo.js)
//
// Regla madre (la de Comparables): no se inventa ningún dato. Lo que un aviso no publica se muestra «No publicado».
// Las fórmulas NO se tocan: todo lo calculado viene de la tasación (supComp, valM2, factorTotal se reciben por `h`).
//
// `h` (helpers de ModuloTasaciones): { fmtMoney, fmt, supComp, valM2, factorTotal, defQuals, escapeHtml, esWeb, leyendaWeb }
// ─────────────────────────────────────────────────────────────

export const BLOQUES = [
  { id: "A", titulo: "Datos de la propiedad", desc: "Superficies, ambientes y antigüedad de la propiedad a tasar" },
  { id: "B", titulo: "Resultado de la tasación", desc: "Valor de mercado, precio de publicación y márgenes" },
  { id: "H", titulo: "Análisis explicado", desc: "Texto que explica el valor, qué lo sostiene y qué confianza merece (se genera con «Generar análisis»)" },
  { id: "C", titulo: "Comparables utilizados", desc: "Tabla de los comparables que entran en el cálculo" },
  { id: "D", titulo: "Metodología", desc: "Cómo se calculó el valor" },
  { id: "E", titulo: "Análisis de mercado", desc: "Mediana y rango del USD/m² y del precio de las publicaciones web" },
  { id: "F", titulo: "Anexo de publicaciones", desc: "Ficha de cada publicación elegida: datos, origen, link y evidencia" },
];

export const PRESETS = [
  { id: "tasacion", nombre: "Tasación", bloques: ["A", "B", "C", "D"], links: false, desc: "El informe de siempre" },
  { id: "mercado", nombre: "Con mercado", bloques: ["A", "B", "H", "C", "D", "E"], links: true, desc: "Suma el análisis de mercado" },
  { id: "completo", nombre: "Completo", bloques: ["A", "B", "H", "C", "D", "E", "F"], links: true, desc: "Suma el anexo de publicaciones con links" },
];

const BORDO = "7A0C0C";
const METODOS = { simple: "Promedio simple", similitud: "Ponderado por similitud", pesos: "Pesos por variable", combinado: "Combinado" };

// Nombres de los datos del núcleo del backend (comparables.js) → rótulo de la ficha
const ROTULO_FALTANTE = {
  precio: "Precio", m2_cubiertos: "Superficie cubierta", m2_terreno: "Terreno", m2_totales: "Superficie total", dormitorios: "Dormitorios",
  banos: "Baños", estacionamiento: "Cocheras", antiguedad: "Antigüedad", condicion: "Estado",
};

const vacio = (v) => v === "" || v == null;
export const urlSegura = (u) => {
  try { const x = new URL(String(u)); return x.protocol === "http:" || x.protocol === "https:" ? x.href : null; } catch { return null; }
};
const diasDesde = (iso) => { const t = new Date(iso).getTime(); return Number.isNaN(t) ? null : Math.max(0, Math.floor((Date.now() - t) / 86400000)); };
const haceTxt = (d) => (d == null ? "" : d === 0 ? "hoy" : d === 1 ? "hace 1 día" : `hace ${d} días`);
const fechaLarga = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("es-AR", { day: "2-digit", month: "long", year: "numeric" }); };

// ── Datos del informe ─────────────────────────────────────────

// Ficha de un comparable o de una publicación (vocabulario de Tasaciones). Lo que falta del núcleo se marca «No publicado».
function fichaDe(p, h, { enCalculo, sinCalificar }) {
  const web = h.esWeb(p);
  const lote = /terreno|lote/i.test(p.tipologia || "");
  const n = (v) => (vacio(v) ? null : Number(v));
  const m2 = (v) => (n(v) == null ? null : `${h.fmt(n(v), 2).replace(/,00$/, "")} m²`);
  const falt = new Set((p.faltantes || []).map((c) => ROTULO_FALTANTE[c]).filter(Boolean));
  const filas = [];
  const fila = (rotulo, valor, obligatorio) => {
    if (!vacio(valor)) filas.push([rotulo, String(valor)]);
    else if (web && obligatorio && falt.has(rotulo)) filas.push([rotulo, null]); // null = No publicado
  };
  fila("Precio", n(p.precio) != null ? h.fmtMoney(n(p.precio)) : null, true);
  fila(lote ? "Terreno" : "Superficie cubierta", m2(p.supCubierta), true);
  if (!lote) { fila("Semicubierta", m2(p.supSemicubierta)); fila("Descubierta", m2(p.supDescubierta)); fila("Balcón", m2(p.supBalcon)); fila("Terreno", m2(p.terreno), true); }
  if (!lote) {
    fila("Dormitorios", p.dormitorios, true);
    fila("Baños", p.banos, true);
    fila("Cocheras", p.estacionamiento, true);
    fila("Antigüedad", vacio(p.antiguedad) ? null : web && String(p.antiguedad) === "0" ? "A estrenar" : /^\d+$/.test(String(p.antiguedad)) ? `${p.antiguedad} años` : p.antiguedad, true);
    fila("Estado", p.condicion, true);
    fila("Orientación", p.orientacion);
    fila("Disposición", p.disposicion);
  }
  const lat = n(p.lat), lng = n(p.lng);
  return {
    id: p.id, web, enCalculo,
    titulo: p.direccion || p.titulo || "(sin dirección)",
    sub: [p.barrio, p.tipologia].filter(Boolean).join(" · "),
    fuente: p.fuente || "",
    leyenda: web ? h.leyendaWeb(p, sinCalificar) : "",
    filas,
    link: web ? urlSegura(p.link) : null,
    evidencia: (p.evidencia || []).filter((e) => e && e.texto).slice(0, 6),
    advertencias: [...(p.advertencias || []), ...(!enCalculo && Array.isArray(p.motivos_no_elegible) && p.motivos_no_elegible.length ? [`no entra en el cálculo: ${p.motivos_no_elegible.join("; ")}`] : [])],
    aMano: !!p.editado_a_mano, confirmadoAMano: !!p.confirmado_a_mano,
    lat, lng,
  };
}

// tasData: { subj, res, valorManual, mercado? } · mercado: { busqueda, estadisticas } | null
// extras: avisos de la búsqueda cargada (no usados en el cálculo) que el tasador puede sumar al anexo
export function armarInforme({ tasData, agent, contacto, qualFactors, h, mercado, extras = [], analisis = null }) {
  const subj = tasData.subj || {};
  const res = tasData.res || {};
  const pctMD = Math.round((res.marketDiscount || 0) * 100);
  const comps = (res.sel || []).map((p, i) => {
    const sinCal = !res.tq?.[p.id];
    const aq = res.tq?.[p.id] || p.qualifications || h.defQuals();
    const ft = h.factorTotal(aq, qualFactors);
    const m2 = h.valM2(p);
    return {
      p, i, id: p.id, web: h.esWeb(p), sinCal,
      nombre: p.direccion || p.titulo || "(sin dir.)",
      barrio: p.barrio || "", precio: parseFloat(p.precio), sup: h.supComp(p), m2, ft,
      m2c: res.m2s?.[i] || m2 * (1 + ft),
      sim: res.similitudes?.[i] || 0, peso: res.weights?.[i] || 0,
      leyenda: h.esWeb(p) ? h.leyendaWeb(p, sinCal) : "",
      link: h.esWeb(p) ? urlSegura(p.link) : null,
    };
  });

  const m = mercado?.estadisticas && mercado?.busqueda ? mercado : null;
  const supSubj = h.supComp(subj);
  let mk = null;
  if (m && (m.estadisticas.cantidad_usada > 0 || m.estadisticas.precio?.cantidad_usada > 0)) {
    const est = m.estadisticas;
    const vMediana = est.mediana_usd_m2 && supSubj > 0 ? est.mediana_usd_m2 * supSubj : null;
    const desc = res.marketDiscount || 0;
    const vMedianaDesc = vMediana ? vMediana * (1 - desc) : null;
    mk = {
      fecha: m.busqueda.fecha, haceDias: diasDesde(m.busqueda.fecha), zona: m.busqueda.zona || "", tipo: m.busqueda.tipo || "",
      est, supSubj, vMediana, vMedianaDesc, desc,
      difPct: vMedianaDesc && res.vCalc ? ((res.vCalc - vMedianaDesc) / vMedianaDesc) * 100 : null,
    };
  }

  const idsCalculo = new Set(comps.map((c) => String(c.id)));
  const candidatosAnexo = [
    ...comps.map((c) => fichaDe(c.p, h, { enCalculo: true, sinCalificar: c.sinCal })),
    ...extras.filter((a) => !idsCalculo.has(String(a.id))).map((a) => fichaDe(a, h, { enCalculo: false, sinCalificar: true })),
  ];

  return {
    fecha: new Date().toLocaleDateString("es-AR", { day: "2-digit", month: "long", year: "numeric" }),
    subj, res, valorManual: tasData.valorManual, agent: agent || {}, contacto: contacto || {},
    pct1: res.pct1 || 10, pct2: res.pct2 || 20, pctMD, metodo: res.metodo, metodoLabel: METODOS[res.metodo] || "Estándar",
    conSimilitud: res.metodo === "similitud" || res.metodo === "combinado",
    comps, mercado: mk, candidatosAnexo, h, analisis: analisis || tasData.analisis || null,
  };
}

// Qué bloques se pueden armar con los datos que hay (para deshabilitar casillas con su motivo)
export function disponibilidad(inf) {
  return {
    H: inf.analisis?.secciones ? null : "todavía no se generó el análisis: usá «Generar análisis»",
    C: inf.comps.length ? null : "la tasación no tiene comparables",
    E: inf.mercado ? null : "no hay una búsqueda de mercado cargada: abrí «Análisis de mercado · publicaciones web» en el paso 2",
    F: inf.candidatosAnexo.length ? null : "no hay publicaciones ni comparables para el anexo",
  };
}

// Secciones del análisis explicado, en orden. `a` = { secciones: { resumen, que_se_comparo, … } } (lo genera el backend)
const TITULOS_ANALISIS = [
  ["resumen", "Resumen"], ["que_se_comparo", "Qué se comparó"], ["como_leer_los_numeros", "Cómo leer los números"],
  ["que_muestra_el_mercado", "Qué muestra el mercado"], ["donde_queda", "Dónde queda este inmueble"],
  ["a_favor_y_en_contra", "Qué pesa a favor y en contra"], ["confiabilidad", "Confiabilidad"],
  ["precio_de_publicacion", "Precio de publicación"], ["proximos_pasos", "Próximos pasos"],
];
export function seccionesAnalisis(a) {
  const s = a?.secciones || {};
  return TITULOS_ANALISIS.map(([k, titulo]) => {
    const v = s[k];
    if (v == null || v === "" || (Array.isArray(v) && !v.length)) return null;
    if (typeof v === "string") return { titulo, parrafos: [v], lista: [] };
    if (k === "a_favor_y_en_contra") return { titulo, parrafos: [], lista: v.map((x) => (x && x.tema ? `${x.tema}: ${x.texto}` : String(x?.texto ?? x))) };
    return { titulo, parrafos: [], lista: v.map(String) };
  }).filter(Boolean);
}
const TEXTO_PRELIMINAR = (opts) => `Informe preliminar${opts?.confirmadoPor ? ` · revisado por ${opts.confirmadoPor}` : ""}. Los valores deben tomarse como una estimación de trabajo hasta completar las verificaciones indicadas en «Próximos pasos».`;

const bloquesActivos = (opts) => new Set((opts?.bloques || []).map(String));
const anexoElegido = (inf, opts) => {
  const ids = opts?.anexoIds ? new Set(opts.anexoIds.map(String)) : null;
  return inf.candidatosAnexo.filter((f) => (ids ? ids.has(String(f.id)) : f.enCalculo));
};

// ── PDF (HTML para imprimir; mismo estilo que el informe de siempre) ──────────

const CSS = `
    @import url('https://fonts.googleapis.com/css2?family=Raleway:wght@300;400;500;600;700&family=DM+Serif+Display&display=swap');
    *{box-sizing:border-box;margin:0;padding:0}
    body{font-family:'Raleway',sans-serif;color:#1A1A1A;background:white;padding:0}
    .page{max-width:800px;margin:0 auto;padding:40px 48px}
    .header{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:36px;padding-bottom:20px;border-bottom:2px solid #7A0C0C}
    .logo-area h1{font-family:'DM Serif Display',serif;font-size:26px;color:#7A0C0C;letter-spacing:-0.5px}
    .logo-area p{font-size:11px;color:#9B9B9B;letter-spacing:2px;text-transform:uppercase;margin-top:3px}
    .doc-info{text-align:right;font-size:12px;color:#6B6B6B}
    .doc-info strong{display:block;font-size:14px;color:#1A1A1A;margin-bottom:2px}
    .section-title{font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#7A0C0C;font-weight:600;margin:28px 0 10px;padding-bottom:6px;border-bottom:1px solid rgba(122,12,12,0.15)}
    .prop-header{background:#F9F0F0;border-radius:10px;padding:18px 20px;margin-bottom:20px;border:1px solid rgba(122,12,12,0.15)}
    .prop-header h2{font-size:18px;font-weight:600;color:#7A0C0C;margin-bottom:4px}
    .prop-header p{font-size:13px;color:#6B6B6B}
    .info-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:16px}
    .info-item{background:#F6F4F1;border-radius:8px;padding:12px;text-align:center}
    .info-label{font-size:10px;color:#9B9B9B;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:4px}
    .info-value{font-size:15px;font-weight:600;color:#1A1A1A}
    .values-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:24px}
    .value-card{border-radius:10px;padding:16px 18px;text-align:center}
    .value-card.main{background:#7A0C0C;color:white;grid-column:1/-1}
    .value-card.pub{background:#F5EDD5;border:1px solid #C9A84C}
    .value-card.alt{background:#F6F4F1}
    .val-label{font-size:11px;opacity:0.75;margin-bottom:6px;font-weight:500}
    .val-amount{font-size:22px;font-weight:700;letter-spacing:-0.5px}
    .value-card.pub .val-label{color:#8A5A00;opacity:1}
    .value-card.pub .val-amount{color:#8A5A00}
    .value-card.alt .val-label{color:#6B6B6B}
    .value-card.alt .val-amount{color:#1A1A1A}
    table{width:100%;border-collapse:collapse;font-size:12px;margin-bottom:20px}
    thead tr{background:#F9F0F0}
    th{padding:9px 12px;text-align:left;font-size:10px;letter-spacing:0.8px;text-transform:uppercase;color:#7A0C0C;font-weight:600;border-bottom:1px solid rgba(122,12,12,0.2)}
    td{padding:9px 12px;border-bottom:1px solid rgba(0,0,0,0.06);color:#1A1A1A}
    .footer{margin-top:36px;padding-top:16px;border-top:1px solid #e8e8e8;display:flex;justify-content:space-between;align-items:flex-end;font-size:11px;color:#9B9B9B}
    .footer .agente{text-align:right}
    .prelim{margin:14px 0 0;padding:10px 14px;background:#FFF7E0;border:1px solid #E8D08A;border-radius:8px;font-size:11.5px;color:#7A5A00;line-height:1.5}
    .an h3{font-size:12.5px;margin:14px 0 4px;color:#7A0C0C}.an p,.an li{font-size:12px;line-height:1.65;color:#2B2B2B;margin:0 0 6px}.an ul,.an ol{margin:0 0 6px 18px;padding:0}
    .disclaimer{margin-top:16px;padding:12px 16px;background:#F6F4F1;border-radius:8px;font-size:10.5px;color:#9B9B9B;line-height:1.6}
    @media print{body{padding:0}.page{padding:24px 28px}}
    .mk-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-bottom:12px}
    .mk-card{background:#F6F4F1;border-radius:8px;padding:11px 12px}
    .mk-card.hl{background:#F9F0F0;border:1px solid rgba(122,12,12,0.15)}
    .mk-l{font-size:10px;color:#6B6B6B;margin-bottom:3px}
    .mk-v{font-size:15px;font-weight:700;color:#1A1A1A}
    .mk-s{font-size:10px;color:#9B9B9B;margin-top:2px}
    .nota{font-size:10.5px;color:#9B9B9B;line-height:1.6;margin-bottom:12px}
    .ficha{border:1px solid rgba(122,12,12,0.15);border-radius:10px;padding:12px 14px;margin-bottom:12px;page-break-inside:avoid}
    .ficha h3{font-size:13px;font-weight:600;color:#7A0C0C}
    .ficha .sub{font-size:11px;color:#6B6B6B;margin:2px 0 6px}
    .tag{display:inline-block;font-size:9.5px;padding:1px 7px;border-radius:5px;margin-right:4px;background:#F5EDD5;color:#8A5A00}
    .tag.ok{background:#E8F5EE;color:#1A7A4A}
    .tag.ref{background:#F6F4F1;color:#6B6B6B}
    .ficha table{margin:6px 0 4px;font-size:11px}
    .ficha td{padding:4px 8px;border-bottom:1px solid rgba(0,0,0,0.05)}
    .ficha td.k{color:#9B9B9B;width:26%}
    .nopub{color:#9B9B9B;font-style:italic}
    .evid{font-size:10px;color:#6B6B6B;margin-top:4px;line-height:1.5}
    .evid em{color:#9B9B9B;font-style:normal}
    .aviso-txt{font-size:10.5px;color:#8A5A00;margin-top:4px}
    a{color:#7A0C0C}
`;

function htmlAnexo(inf, fichas, links) {
  const e = inf.h.escapeHtml;
  return fichas.map((f, i) => {
    const filas = f.filas.map(([k, v], j) => ({ k, v })).reduce((acc, x, j, arr) => {
      if (j % 2 === 0) acc.push(arr.slice(j, j + 2));
      return acc;
    }, []);
    return `
    <div class="ficha">
      <h3>${i + 1}. ${e(f.titulo)}</h3>
      <div class="sub">${e(f.sub)}${f.fuente ? ` · ${e(f.fuente)}` : ""}</div>
      <div>
        <span class="tag ${f.enCalculo ? "ok" : "ref"}">${f.enCalculo ? "En el cálculo" : "Solo referencia: no entra en el cálculo"}</span>
        ${f.leyenda ? `<span class="tag">${e(f.leyenda)}</span>` : ""}
        ${f.confirmadoAMano ? `<span class="tag">Datos confirmados a mano</span>` : ""}
      </div>
      <table><tbody>
        ${filas.map((par) => `<tr>${par.map((c) => `<td class="k">${e(c.k)}</td><td>${c.v == null ? `<span class="nopub">No publicado</span>` : e(c.v)}</td>`).join("")}${par.length === 1 ? "<td></td><td></td>" : ""}</tr>`).join("")}
      </tbody></table>
      ${f.advertencias.length ? `<div class="aviso-txt">Atención: ${f.advertencias.map(e).join(" · ")}</div>` : ""}
      ${!links ? "" : f.link ? `<div style="font-size:11px;margin-top:4px"><a href="${e(f.link)}">Ver la publicación original ↗</a></div>` : f.web ? `<div class="nopub" style="font-size:10.5px;margin-top:4px">Sin link verificado</div>` : ""}
      ${f.evidencia.length ? `<div class="evid"><em>Qué dice la página:</em> ${f.evidencia.map((x) => `${e(x.campo)}: “${e(x.texto)}”`).join(" · ")}</div>` : ""}
    </div>`;
  }).join("");
}

export function htmlInforme(inf, opts) {
  const { h, subj, res, agent, contacto } = inf;
  const e = h.escapeHtml, fmt = h.fmt, fmtMoney = h.fmtMoney;
  const on = bloquesActivos(opts);
  const links = !!opts?.links;
  const { pct1, pct2, pctMD, metodoLabel } = inf;
  const conMercado = on.has("E") || on.has("F");
  const usd = (n) => (n == null || Number.isNaN(Number(n)) ? "—" : "USD " + new Intl.NumberFormat("es-AR").format(Math.round(n)));
  const ent = (n) => (n == null ? "—" : new Intl.NumberFormat("es-AR").format(Math.round(n)));

  const bloqueA = `
    <div class="section-title">Datos de la propiedad</div>
    <div class="info-grid">
      <div class="info-item"><div class="info-label">Sup. cubierta</div><div class="info-value">${e(subj.supCubierta)||"—"} m²</div></div>
      <div class="info-item"><div class="info-label">Sup. semicubierta</div><div class="info-value">${e(subj.supSemicubierta)||"—"} m²</div></div>
      <div class="info-item"><div class="info-label">Sup. descubierta</div><div class="info-value">${e(subj.supDescubierta)||"—"} m²</div></div>
      <div class="info-item"><div class="info-label">Balcón</div><div class="info-value">${e(subj.supBalcon)||"—"} m²</div></div>
      <div class="info-item"><div class="info-label">Dormitorios</div><div class="info-value">${e(subj.dormitorios)||"—"}</div></div>
      <div class="info-item"><div class="info-label">Baños</div><div class="info-value">${e(subj.banos)||"—"}</div></div>
      <div class="info-item"><div class="info-label">Cocheras</div><div class="info-value">${e(subj.estacionamiento)||"—"}</div></div>
      <div class="info-item"><div class="info-label">Antigüedad</div><div class="info-value">${subj.antiguedad ? e(subj.antiguedad) + " años" : "—"}</div></div>
    </div>
`;

  const bloqueB = `
    <div class="section-title">Resultado de la tasación</div>
    <div class="values-grid">
      <div class="value-card main">
        <div class="val-label">Valor de mercado real — precio estimado de cierre</div>
        <div class="val-amount">${fmtMoney(res.vCalc)}</div>
        <div style="font-size:10px;opacity:0.65;margin-top:6px">Descuento aplicado: ${pctMD}% · Método: ${metodoLabel} · m² prom: USD ${fmt(res.avg||0,0)}/m²</div>
      </div>
      ${res.vPublicacion ? `
      <div class="value-card pub">
        <div class="val-label">Precio de publicación sugerido</div>
        <div class="val-amount">${fmtMoney(res.vPublicacion)}</div>
        <div style="font-size:10px;color:#8A5A00;opacity:0.7;margin-top:4px">Sin descuento de mercado</div>
      </div>` : ""}
      <div class="value-card alt">
        <div class="val-label">+${pct1}% (margen negociación)</div>
        <div class="val-amount">${fmtMoney(res.v110)}</div>
      </div>
      <div class="value-card alt">
        <div class="val-label">+${pct2}% (margen amplio)</div>
        <div class="val-amount">${fmtMoney(res.v120)}</div>
      </div>
    </div>
    ${inf.valorManual ? `<div style="background:#F5EDD5;border-radius:8px;padding:12px 16px;margin-bottom:20px;"><span style="font-size:11px;color:#8A5A00;letter-spacing:1px;text-transform:uppercase;">Valor sugerido por agente — </span><strong style="font-size:16px;color:#8A5A00">${fmtMoney(parseFloat(e(String(inf.valorManual))))}</strong></div>` : ""}
`;

  const secAn = on.has("H") ? seccionesAnalisis(inf.analisis) : [];
  const bloqueH = secAn.length ? `
    <div class="section-title">Análisis del valor</div>
    <div class="an">${secAn.map((x) => `<h3>${e(x.titulo)}</h3>${x.parrafos.map((t) => `<p>${e(t)}</p>`).join("")}${x.lista.length ? (x.titulo === "Próximos pasos" ? "<ol>" : "<ul>") + x.lista.map((t) => `<li>${e(t)}</li>`).join("") + (x.titulo === "Próximos pasos" ? "</ol>" : "</ul>") : ""}`).join("")}</div>
` : "";

  const bloqueC = inf.comps.length ? `
    <div class="section-title">Comparables utilizados (${inf.comps.length})</div>
    <table>
      <thead><tr>
        <th>Propiedad</th><th>Barrio</th><th>Precio</th><th>Sup. comp.</th><th>Val m²</th><th>Factor</th><th>m² ajustado</th>
        ${inf.conSimilitud ? "<th>Similitud</th><th>Peso</th>" : ""}
      </tr></thead>
      <tbody>
        ${inf.comps.map((c) => `<tr>
            <td style="font-weight:500">${e(c.nombre)}${c.web ? `<div style="font-size:9px;font-weight:400;color:#6B6B6B">${e(c.leyenda)}</div>` : ""}${links && c.link ? `<div style="font-size:9px;font-weight:400"><a href="${e(c.link)}">Ver aviso ↗</a></div>` : ""}</td>
            <td>${e(c.barrio)}</td>
            <td style="color:#7A0C0C;font-weight:600">${fmtMoney(c.precio)}</td>
            <td>${fmt(c.sup,1)} m²</td>
            <td>USD ${fmt(c.m2,0)}/m²</td>
            <td style="color:${c.ft>0?"#1A7A4A":c.ft<0?"#7A0C0C":"#6B6B6B"}">${c.ft>=0?"+":""}${(c.ft*100).toFixed(1)}%</td>
            <td style="font-weight:600">USD ${fmt(c.m2c,0)}/m²</td>
            ${inf.conSimilitud ? `<td>${(c.sim*100).toFixed(0)}%</td><td style="font-weight:600">${(c.peso*100).toFixed(0)}%</td>` : ""}
          </tr>`).join("")}
      </tbody>
    </table>` : "";

  const bloqueD = `
    <div style="background:#F6F4F1;border-radius:8px;padding:12px 16px;margin-bottom:16px;font-size:10.5px;color:#9B9B9B;line-height:1.6">
      <strong style="color:#7A0C0C">Metodología aplicada:</strong> ${metodoLabel}.
      ${pctMD > 0 ? `Factor de ajuste de mercado: ${pctMD}% de descuento sobre precios publicados de comparables para estimar precio de cierre real.` : "Sin descuento de mercado aplicado."}
      ${res.vPublicacion ? `Precio de publicación sugerido (${fmtMoney(res.vPublicacion)}) corresponde al valor sin descuento de mercado, apto para publicación en portales.` : ""}
    </div>
`;

  let bloqueE = "";
  if (inf.mercado) {
    const k = inf.mercado, est = k.est, pr = est.precio || {};
    const dif = k.difPct;
    bloqueE = `
    <div class="section-title">Análisis de mercado · publicaciones web</div>
    <p class="nota">Búsqueda del <strong>${e(fechaLarga(k.fecha))}</strong> (${haceTxt(k.haceDias)}) · zona ${e(k.zona || "—")}${k.tipo ? " · " + e(k.tipo) : ""}.
      Son precios de oferta (publicados), no de cierre, tomados de avisos de la web.</p>
    <div class="mk-grid">
      <div class="mk-card hl"><div class="mk-l">Mediana USD/m² (${est.cantidad_usada || 0} avisos)</div><div class="mk-v">${est.mediana_usd_m2 != null ? "USD " + ent(est.mediana_usd_m2) : "—"}</div></div>
      <div class="mk-card"><div class="mk-l">Rango central USD/m²</div><div class="mk-v">${est.p25_usd_m2 != null ? ent(est.p25_usd_m2) + " a " + ent(est.p75_usd_m2) : "—"}</div><div class="mk-s">Mín. ${ent(est.min_usd_m2)} · máx. ${ent(est.max_usd_m2)}</div></div>
      <div class="mk-card"><div class="mk-l">Precio publicado: mediana${pr.cantidad_usada ? ` (${pr.cantidad_usada} avisos)` : ""}</div><div class="mk-v">${usd(pr.mediana)}</div><div class="mk-s">${pr.p25 != null ? "Rango central " + ent(pr.p25) + " a " + ent(pr.p75) : ""}</div></div>
      ${k.vMediana ? `<div class="mk-card"><div class="mk-l">Valor por mediana (${fmt(k.supSubj,1)} m² comp.)</div><div class="mk-v">${usd(k.vMediana)}</div><div class="mk-s">${k.desc > 0 ? `con el ${Math.round(k.desc*100)}% de descuento de mercado: ${usd(k.vMedianaDesc)}` : "sin descuento de mercado"}</div></div>` : ""}
      <div class="mk-card hl"><div class="mk-l">Valor de esta tasación</div><div class="mk-v">${fmtMoney(res.vCalc)}</div>${dif != null ? `<div class="mk-s">${Math.abs(dif).toFixed(1).replace(".", ",")}% ${dif >= 0 ? "por encima" : "por debajo"} del valor por mediana${k.desc > 0 ? " con descuento" : ""}</div>` : ""}</div>
    </div>
    <p class="nota">La mediana y el valor por mediana son solo de referencia: se calculan con todos los avisos de la búsqueda y no cambian el valor de la tasación, que se calcula con los comparables elegidos.</p>
`;
  }

  let bloqueF = "";
  if (on.has("F")) {
    const fichas = anexoElegido(inf, opts);
    if (fichas.length) bloqueF = `
    <div class="section-title">Anexo · publicaciones seleccionadas (${fichas.length})</div>
    <p class="nota">«No publicado» significa que el aviso no informa ese dato: no se completa ni se estima. Los datos cargados a mano por el tasador están señalados.</p>
    ${htmlAnexo(inf, fichas, links)}`;
  }

  return `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"/>
  <style>${CSS}</style></head><body>
  <div class="page">
    <div class="header">
      <div class="logo-area">
        <h1>${e(contacto?.inmobiliaria) || "Álvarez Inmobiliaria"}</h1>
        <p>Tasación inmobiliaria</p>
      </div>
      <div class="doc-info">
        <strong>INFORME DE TASACIÓN${conMercado ? " Y MERCADO" : ""}</strong>
        Fecha: ${inf.fecha}<br/>
        Agente: ${e(agent?.name) || "—"}<br/>
        ${contacto?.telefono ? "Tel: " + e(contacto.telefono) : ""}
      </div>
    </div>

    <div class="prop-header">
      <h2>${e(subj.direccion) || "Propiedad a tasar"}</h2>
      <p>${[subj.barrio, subj.localidad, subj.partido].filter(Boolean).map(e).join(" · ")}${subj.tipologia ? " · " + e(subj.tipologia) : ""}</p>
    </div>
${opts?.preliminar ? `<div class="prelim">${e(TEXTO_PRELIMINAR(opts))}</div>` : ""}${on.has("A") ? bloqueA : ""}${on.has("B") ? bloqueB : ""}${bloqueH}${on.has("C") ? bloqueC : ""}${on.has("D") ? bloqueD : ""}${on.has("E") ? bloqueE : ""}${bloqueF}
    <div class="footer">
      <div>
        <div>${e(contacto?.inmobiliaria) || ""}</div>
        <div>${e(contacto?.email) || ""}</div>
        <div>${e(contacto?.web) || ""}</div>
      </div>
      <div class="agente">
        <div style="font-weight:600;color:#1A1A1A">${e(agent?.name) || ""}</div>
        <div>${e(agent?.telefono) || ""}</div>
        <div>Generado: ${inf.fecha}</div>
      </div>
    </div>
    <div class="disclaimer">
      Este informe es meramente orientativo y fue elaborado utilizando el método comparativo de mercado. El valor expresado no constituye una garantía de precio de venta ni de compra. 
      Los valores de mercado pueden variar según condiciones económicas, estado del inmueble y negociación entre partes.
    </div>
  </div>
  <script>window.onload=()=>window.print();</script>
  </body></html>`;
}

// Abre el informe en una pestaña nueva e imprime (guardar como PDF), igual que el informe de siempre
export function abrirPdfInforme(inf, opts) {
  const html = htmlInforme(inf, opts);
  const win = window.open("", "_blank");
  if (win) { win.document.write(html); win.document.close(); return true; }
  alert("Bloqueaste las ventanas emergentes. Permitilas para generar el PDF.");
  return false;
}

// ── Word (.docx) ─────────────────────────────────────────────

export function nombreArchivoInforme(inf, extension) {
  const base = (inf.subj.direccion || inf.subj.barrio || "propiedad").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 50) || "propiedad";
  return `Informe_Tasacion_${base}.${extension}`;
}

export async function generarWordInforme(inf, opts) {
  const D = await import("docx");
  const { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, ShadingType, BorderStyle, AlignmentType, ExternalHyperlink, Footer, PageNumber, TableLayoutType } = D;
  const { h, subj, res, agent, contacto } = inf;
  const on = bloquesActivos(opts);
  const links = !!opts?.links;
  const conMercado = on.has("E") || on.has("F");
  const { pct1, pct2, pctMD, metodoLabel } = inf;
  const usd = (n) => (n == null || Number.isNaN(Number(n)) ? "—" : "USD " + new Intl.NumberFormat("es-AR").format(Math.round(n)));
  const ent = (n) => (n == null ? "—" : new Intl.NumberFormat("es-AR").format(Math.round(n)));
  const W = 9906; // ancho útil A4 con márgenes de 1000

  const run = (text, o = {}) => new TextRun({ text: String(text ?? ""), font: o.font || "Calibri", size: o.size || 20, bold: o.bold, italics: o.italics, color: o.color || "1A1A1A", allCaps: o.caps });
  const par = (children, o = {}) => new Paragraph({ children: Array.isArray(children) ? children : [children], spacing: { before: o.before ?? 0, after: o.after ?? 80 }, alignment: o.align, keepNext: o.keepNext, shading: o.fill ? { type: ShadingType.CLEAR, fill: o.fill, color: "auto" } : undefined });
  const titulo = (t) => new Paragraph({
    children: [run(t, { size: 18, bold: true, color: BORDO, caps: true })], keepNext: true, spacing: { before: 320, after: 120 },
    border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: "E3C9C9", space: 4 } },
  });
  const sinBorde = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
  const bordes = { top: sinBorde, bottom: sinBorde, left: sinBorde, right: sinBorde };
  const lineaFina = { style: BorderStyle.SINGLE, size: 4, color: "E5E5E5" };
  const celda = (children, ancho, o = {}) => new TableCell({
    children: Array.isArray(children) ? children : [children], width: { size: ancho, type: WidthType.DXA },
    shading: o.fill ? { type: ShadingType.CLEAR, fill: o.fill, color: "auto" } : undefined, columnSpan: o.span,
    margins: { top: o.mt ?? 70, bottom: o.mb ?? 70, left: 100, right: 100 }, verticalAlign: o.v,
    borders: o.linea ? { ...bordes, bottom: lineaFina } : o.bordes || bordes,
  });
  const tabla = (filas, anchos) => new Table({ rows: filas, width: { size: anchos.reduce((a, b) => a + b, 0), type: WidthType.DXA }, columnWidths: anchos, layout: TableLayoutType.FIXED });
  const link = (url, texto, size = 18) => new ExternalHyperlink({ link: url, children: [new TextRun({ text: texto, font: "Calibri", size, color: BORDO, underline: {} })] });

  const hijos = [];

  // Encabezado
  hijos.push(tabla([new TableRow({ children: [
    celda([par(run(contacto?.inmobiliaria || "Álvarez Inmobiliaria", { font: "Georgia", size: 40, color: BORDO }), { after: 0 }), par(run("Tasación inmobiliaria", { size: 16, color: "9B9B9B", caps: true }), { after: 0 })], 5400),
    celda([
      par(run(`INFORME DE TASACIÓN${conMercado ? " Y MERCADO" : ""}`, { bold: true, size: 24 }), { align: AlignmentType.RIGHT, after: 20 }),
      par(run(`Fecha: ${inf.fecha}`, { size: 18, color: "6B6B6B" }), { align: AlignmentType.RIGHT, after: 0 }),
      par(run(`Agente: ${agent?.name || "—"}`, { size: 18, color: "6B6B6B" }), { align: AlignmentType.RIGHT, after: 0 }),
      ...(contacto?.telefono ? [par(run(`Tel: ${contacto.telefono}`, { size: 18, color: "6B6B6B" }), { align: AlignmentType.RIGHT, after: 0 })] : []),
    ], 4506),
  ] })], [5400, 4506]));
  hijos.push(new Paragraph({ children: [], border: { bottom: { style: BorderStyle.SINGLE, size: 12, color: BORDO, space: 1 } }, spacing: { after: 200 } }));

  if (opts?.preliminar) hijos.push(par(run(TEXTO_PRELIMINAR(opts), { size: 19, color: "7A5A00" }), { before: 40, after: 160, fill: "FFF7E0" }));

  // Propiedad
  hijos.push(tabla([new TableRow({ children: [celda([
    par(run(subj.direccion || "Propiedad a tasar", { bold: true, size: 32, color: BORDO }), { after: 40 }),
    par(run([subj.barrio, subj.localidad, subj.partido].filter(Boolean).join(" · ") + (subj.tipologia ? " · " + subj.tipologia : ""), { size: 20, color: "6B6B6B" }), { after: 0 }),
  ], W, { fill: "F9F0F0", mt: 160, mb: 160 })] })], [W]));

  if (on.has("A")) {
    hijos.push(titulo("Datos de la propiedad"));
    const it = (l, v) => celda([par(run(l, { size: 14, color: "9B9B9B", caps: true }), { align: AlignmentType.CENTER, after: 20 }), par(run(v, { bold: true, size: 26 }), { align: AlignmentType.CENTER, after: 0 })], 2476, { fill: "F6F4F1", bordes: { top: { style: BorderStyle.SINGLE, size: 12, color: "FFFFFF" }, bottom: { style: BorderStyle.SINGLE, size: 12, color: "FFFFFF" }, left: { style: BorderStyle.SINGLE, size: 12, color: "FFFFFF" }, right: { style: BorderStyle.SINGLE, size: 12, color: "FFFFFF" } }, mt: 110, mb: 110 });
    const m2v = (v) => `${v || "—"} m²`;
    hijos.push(tabla([
      new TableRow({ children: [it("Sup. cubierta", m2v(subj.supCubierta)), it("Sup. semicubierta", m2v(subj.supSemicubierta)), it("Sup. descubierta", m2v(subj.supDescubierta)), it("Balcón", m2v(subj.supBalcon))] }),
      new TableRow({ children: [it("Dormitorios", subj.dormitorios || "—"), it("Baños", subj.banos || "—"), it("Cocheras", subj.estacionamiento || "—"), it("Antigüedad", subj.antiguedad ? `${subj.antiguedad} años` : "—")] }),
    ], [2476, 2476, 2476, 2478]));
  }

  if (on.has("B")) {
    hijos.push(titulo("Resultado de la tasación"));
    const borde4 = (c) => ({ top: { style: BorderStyle.SINGLE, size: 12, color: "FFFFFF" }, bottom: { style: BorderStyle.SINGLE, size: 12, color: "FFFFFF" }, left: { style: BorderStyle.SINGLE, size: 12, color: "FFFFFF" }, right: { style: BorderStyle.SINGLE, size: 12, color: "FFFFFF" } });
    const tarjeta = (label, monto, o) => celda([
      par(run(label, { size: 18, color: o.lc, bold: false }), { align: AlignmentType.CENTER, after: 40 }),
      par(run(monto, { size: 40, bold: true, color: o.vc }), { align: AlignmentType.CENTER, after: 0 }),
      ...(o.nota ? [par(run(o.nota, { size: 16, color: o.nc || o.lc }), { align: AlignmentType.CENTER, before: 40, after: 0 })] : []),
    ], o.ancho, { fill: o.fill, span: o.span, mt: 200, mb: 200, bordes: borde4() });
    const filas = [new TableRow({ children: [tarjeta("Valor de mercado real — precio estimado de cierre", h.fmtMoney(res.vCalc), { fill: BORDO, lc: "F3DADA", vc: "FFFFFF", ancho: W, span: 2, nota: `Descuento aplicado: ${pctMD}% · Método: ${metodoLabel} · m² prom: USD ${h.fmt(res.avg || 0, 0)}/m²`, nc: "E6BDBD" })] })];
    if (res.vPublicacion) filas.push(new TableRow({ children: [tarjeta("Precio de publicación sugerido", h.fmtMoney(res.vPublicacion), { fill: "F5EDD5", lc: "8A5A00", vc: "8A5A00", ancho: W, span: 2, nota: "Sin descuento de mercado" })] }));
    filas.push(new TableRow({ children: [
      tarjeta(`+${pct1}% (margen negociación)`, h.fmtMoney(res.v110), { fill: "F6F4F1", lc: "6B6B6B", vc: "1A1A1A", ancho: 4953 }),
      tarjeta(`+${pct2}% (margen amplio)`, h.fmtMoney(res.v120), { fill: "F6F4F1", lc: "6B6B6B", vc: "1A1A1A", ancho: 4953 }),
    ] }));
    hijos.push(tabla(filas, [4953, 4953]));
    if (inf.valorManual) hijos.push(par([run("VALOR SUGERIDO POR AGENTE — ", { size: 16, color: "8A5A00", bold: true }), run(h.fmtMoney(parseFloat(inf.valorManual)), { size: 28, bold: true, color: "8A5A00" })], { before: 140, after: 80, fill: "F5EDD5" }));
  }

  if (on.has("H")) {
    const secs = seccionesAnalisis(inf.analisis);
    if (secs.length) {
      hijos.push(titulo("Análisis del valor"));
      for (const x of secs) {
        hijos.push(par(run(x.titulo, { size: 21, bold: true, color: BORDO }), { before: 160, after: 40, keepNext: true }));
        x.parrafos.forEach((t) => hijos.push(par(run(t, { size: 20 }), { after: 80 })));
        x.lista.forEach((t, i) => hijos.push(par(run(`${x.titulo === "Próximos pasos" ? i + 1 + "." : "•"} ${t}`, { size: 20 }), { after: 50 })));
      }
    }
  }

  if (on.has("C") && inf.comps.length) {
    hijos.push(titulo(`Comparables utilizados (${inf.comps.length})`));
    const anchos = inf.conSimilitud ? [2100, 1000, 1050, 900, 1150, 800, 1156, 900, 850] : [2900, 1300, 1300, 1100, 1250, 900, 1156];
    const cab = ["Propiedad", "Barrio", "Precio", "Sup. comp.", "Val m²", "Factor", "m² ajustado", ...(inf.conSimilitud ? ["Similitud", "Peso"] : [])];
    const th = (t, i) => celda(par(run(t, { size: 14, bold: true, color: BORDO, caps: true }), { after: 0 }), anchos[i], { fill: "F9F0F0", mt: 80, mb: 80 });
    const td = (t, i, o = {}) => celda(par(run(t, { size: 16, bold: o.bold, color: o.color }), { after: 0 }), anchos[i], { linea: true, mt: 70, mb: 70 });
    const filas = [new TableRow({ tableHeader: true, children: cab.map(th) })];
    for (const c of inf.comps) {
      const nombre = [par(run(c.nombre, { size: 16, bold: true }), { after: 0 })];
      if (c.web) nombre.push(par(run(c.leyenda, { size: 13, color: "6B6B6B" }), { after: 0 }));
      if (links && c.link) nombre.push(par(link(c.link, "Ver aviso ↗", 14), { after: 0 }));
      filas.push(new TableRow({ cantSplit: true, children: [
        celda(nombre, anchos[0], { linea: true, mt: 70, mb: 70 }),
        td(c.barrio, 1), td(h.fmtMoney(c.precio), 2, { bold: true, color: BORDO }), td(`${h.fmt(c.sup, 1)} m²`, 3), td(`USD ${h.fmt(c.m2, 0)}/m²`, 4),
        td(`${c.ft >= 0 ? "+" : ""}${(c.ft * 100).toFixed(1)}%`, 5, { color: c.ft > 0 ? "1A7A4A" : c.ft < 0 ? BORDO : "6B6B6B" }),
        td(`USD ${h.fmt(c.m2c, 0)}/m²`, 6, { bold: true }),
        ...(inf.conSimilitud ? [td(`${(c.sim * 100).toFixed(0)}%`, 7), td(`${(c.peso * 100).toFixed(0)}%`, 8, { bold: true })] : []),
      ] }));
    }
    hijos.push(tabla(filas, anchos));
  }

  if (on.has("D")) {
    hijos.push(par([
      run("Metodología aplicada: ", { size: 17, bold: true, color: BORDO }),
      run(`${metodoLabel}. ${pctMD > 0 ? `Factor de ajuste de mercado: ${pctMD}% de descuento sobre precios publicados de comparables para estimar precio de cierre real.` : "Sin descuento de mercado aplicado."} ${res.vPublicacion ? `Precio de publicación sugerido (${h.fmtMoney(res.vPublicacion)}) corresponde al valor sin descuento de mercado, apto para publicación en portales.` : ""}`, { size: 17, color: "7A6F69" }),
    ], { before: 200, after: 120, fill: "F6F4F1" }));
  }

  if (on.has("E") && inf.mercado) {
    const k = inf.mercado, est = k.est, pr = est.precio || {};
    hijos.push(titulo("Análisis de mercado · publicaciones web"));
    hijos.push(par([
      run("Búsqueda del ", { size: 18, color: "7A6F69" }), run(fechaLarga(k.fecha), { size: 18, bold: true }),
      run(` (${haceTxt(k.haceDias)}) · zona ${k.zona || "—"}${k.tipo ? " · " + k.tipo : ""}. Son precios de oferta (publicados), no de cierre, tomados de avisos de la web.`, { size: 18, color: "7A6F69" }),
    ], { keepNext: true }));
    const dif = k.difPct;
    const cards = [
      ["Mediana USD/m²" + ` (${est.cantidad_usada || 0} avisos)`, est.mediana_usd_m2 != null ? "USD " + ent(est.mediana_usd_m2) : "—", "", true],
      ["Rango central USD/m²", est.p25_usd_m2 != null ? `${ent(est.p25_usd_m2)} a ${ent(est.p75_usd_m2)}` : "—", `Mín. ${ent(est.min_usd_m2)} · máx. ${ent(est.max_usd_m2)}`],
      ["Precio publicado: mediana" + (pr.cantidad_usada ? ` (${pr.cantidad_usada} avisos)` : ""), usd(pr.mediana), pr.p25 != null ? `Rango central ${ent(pr.p25)} a ${ent(pr.p75)}` : ""],
      ...(k.vMediana ? [[`Valor por mediana (${h.fmt(k.supSubj, 1)} m² comp.)`, usd(k.vMediana), k.desc > 0 ? `con el ${Math.round(k.desc * 100)}% de descuento de mercado: ${usd(k.vMedianaDesc)}` : "sin descuento de mercado"]] : []),
      ["Valor de esta tasación", h.fmtMoney(res.vCalc), dif != null ? `${Math.abs(dif).toFixed(1).replace(".", ",")}% ${dif >= 0 ? "por encima" : "por debajo"} del valor por mediana${k.desc > 0 ? " con descuento" : ""}` : "", true],
    ];
    const bw = { top: { style: BorderStyle.SINGLE, size: 12, color: "FFFFFF" }, bottom: { style: BorderStyle.SINGLE, size: 12, color: "FFFFFF" }, left: { style: BorderStyle.SINGLE, size: 12, color: "FFFFFF" }, right: { style: BorderStyle.SINGLE, size: 12, color: "FFFFFF" } };
    const cel = (c) => celda([
      par(run(c[0], { size: 15, color: "6B6B6B" }), { after: 20 }), par(run(c[1], { size: 28, bold: true }), { after: 10 }),
      ...(c[2] ? [par(run(c[2], { size: 14, color: "9B9B9B" }), { after: 0 })] : []),
    ], 3302, { fill: c[3] ? "F9F0F0" : "F6F4F1", bordes: bw, mt: 100, mb: 100 });
    const vacioCel = () => celda(par(run(""), { after: 0 }), 3302, { bordes: bw });
    const rows = [];
    for (let i = 0; i < cards.length; i += 3) {
      const grupo = cards.slice(i, i + 3).map(cel);
      while (grupo.length < 3) grupo.push(vacioCel());
      rows.push(new TableRow({ cantSplit: true, children: grupo }));
    }
    hijos.push(tabla(rows, [3302, 3302, 3302]));
    hijos.push(par(run("La mediana y el valor por mediana son solo de referencia: se calculan con todos los avisos de la búsqueda y no cambian el valor de la tasación, que se calcula con los comparables elegidos.", { size: 16, color: "9B9B9B" }), { before: 100 }));
  }

  if (on.has("F")) {
    const fichas = anexoElegido(inf, opts);
    if (fichas.length) {
      hijos.push(titulo(`Anexo · publicaciones seleccionadas (${fichas.length})`));
      hijos.push(par(run("«No publicado» significa que el aviso no informa ese dato: no se completa ni se estima. Los datos cargados a mano por el tasador están señalados.", { size: 16, color: "9B9B9B" })));
      fichas.forEach((f, i) => {
        const etiquetas = [f.enCalculo ? "En el cálculo" : "Solo referencia: no entra en el cálculo", f.leyenda, f.confirmadoAMano ? "Datos confirmados a mano" : ""].filter(Boolean).join("  ·  ");
        const parFilas = [];
        for (let j = 0; j < f.filas.length; j += 2) parFilas.push(f.filas.slice(j, j + 2));
        const k = (t) => celda(par(run(t, { size: 16, color: "9B9B9B" }), { after: 0 }), 1500, { linea: true, mt: 40, mb: 40 });
        const v = (t) => celda(par(t == null ? run("No publicado", { size: 17, italics: true, color: "9B9B9B" }) : run(t, { size: 17 }), { after: 0 }), 3300, { linea: true, mt: 40, mb: 40 });
        const hay = parFilas.length ? [tabla(parFilas.map((pf) => new TableRow({ cantSplit: true, children: [k(pf[0][0]), v(pf[0][1]), ...(pf[1] ? [k(pf[1][0]), v(pf[1][1])] : [celda(par(run(""), { after: 0 }), 1500), celda(par(run(""), { after: 0 }), 3300)])] })), [1500, 3300, 1500, 3300])] : [];
        const cuerpo = [
          par([run(`${i + 1}. ${f.titulo}`, { bold: true, size: 22, color: BORDO })], { before: 160, after: 20, keepNext: true }),
          par(run(`${f.sub}${f.fuente ? " · " + f.fuente : ""}`, { size: 17, color: "6B6B6B" }), { after: 40, keepNext: true }),
          par(run(etiquetas, { size: 15, color: f.enCalculo ? "1A7A4A" : "8A5A00" }), { after: 60, keepNext: true }),
          ...hay,
        ];
        if (f.advertencias.length) cuerpo.push(par(run(`Atención: ${f.advertencias.join(" · ")}`, { size: 16, color: "8A5A00" }), { before: 60, after: 30 }));
        if (links) cuerpo.push(par(f.link ? link(f.link, "Ver la publicación original ↗", 18) : f.web ? run("Sin link verificado", { size: 16, italics: true, color: "9B9B9B" }) : run(""), { before: 50, after: 30 }));
        if (f.evidencia.length) cuerpo.push(par([run("Qué dice la página: ", { size: 15, italics: true, color: "9B9B9B" }), run(f.evidencia.map((x) => `${x.campo}: “${x.texto}”`).join(" · "), { size: 15, color: "6B6B6B" })], { after: 100 }));
        hijos.push(...cuerpo);
      });
    }
  }

  // Pie de contacto y aviso legal
  hijos.push(new Paragraph({ children: [], border: { top: { style: BorderStyle.SINGLE, size: 4, color: "E8E8E8", space: 1 } }, spacing: { before: 280, after: 80 } }));
  hijos.push(tabla([new TableRow({ children: [
    celda([par(run(contacto?.inmobiliaria || "", { size: 17, color: "9B9B9B" }), { after: 0 }), par(run(contacto?.email || "", { size: 17, color: "9B9B9B" }), { after: 0 }), par(run(contacto?.web || "", { size: 17, color: "9B9B9B" }), { after: 0 })], 5400),
    celda([par(run(agent?.name || "", { size: 17, bold: true }), { align: AlignmentType.RIGHT, after: 0 }), par(run(agent?.telefono || "", { size: 17, color: "9B9B9B" }), { align: AlignmentType.RIGHT, after: 0 }), par(run(`Generado: ${inf.fecha}`, { size: 17, color: "9B9B9B" }), { align: AlignmentType.RIGHT, after: 0 })], 4506),
  ] })], [5400, 4506]));
  hijos.push(par(run("Este informe es meramente orientativo y fue elaborado utilizando el método comparativo de mercado. El valor expresado no constituye una garantía de precio de venta ni de compra. Los valores de mercado pueden variar según condiciones económicas, estado del inmueble y negociación entre partes.", { size: 15, color: "9B9B9B" }), { before: 160, fill: "F6F4F1" }));

  const doc = new Document({
    creator: agent?.name || "App Gestión Inmobiliaria", title: `Informe de tasación — ${subj.direccion || subj.barrio || ""}`,
    styles: { default: { document: { run: { font: "Calibri", size: 20 } } } },
    sections: [{
      properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1000, bottom: 1000, left: 1000, right: 1000 } } },
      footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: "Página ", font: "Calibri", size: 15, color: "9B9B9B" }), new TextRun({ children: [PageNumber.CURRENT], font: "Calibri", size: 15, color: "9B9B9B" })] })] }) },
      children: hijos,
    }],
  });
  return Packer.toBlob(doc);
}

export function descargarBlob(blob, nombre) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = nombre;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// ── Reimpresión desde el historial ────────────────────────────

// Arma el `tasData` de una tasación guardada (operación) con TODO lo que se guardó: método, descuento, precio de
// publicación y calificaciones. Antes la reimpresión los perdía (el PDF mostraba método «Estándar», descuento 0% y
// m² promedio 0, y la reimpresión desde Operaciones ni siquiera pasaba las calificaciones).
// Nada se inventa: lo que una tasación vieja no guardó queda vacío (o se deduce con aritmética sobre lo guardado: ver `avg`).
export function tasDataDesdeOp(op, subj, h) {
  const comps = Array.isArray(op.comparables) ? op.comparables : [];
  const m2s = comps.map((c) => (c.m2Ajustado != null ? Number(c.m2Ajustado) : undefined));
  const completo = m2s.length > 0 && m2s.every((x) => x != null && !Number.isNaN(x));
  const sup = subj ? h.supComp(subj) : 0;
  const avg = op.avg != null ? op.avg : op.valorCalc && sup > 0 ? op.valorCalc / sup : 0; // vCalc = promedio ajustado × superficie
  return {
    subj: subj || {},
    res: {
      vCalc: op.valorCalc, v110: op.v110, v120: op.v120, vPublicacion: op.valorPublicacion || null,
      pct1: op.pct1 || 10, pct2: op.pct2 || 20, sel: comps, tq: op.tq || {},
      metodo: op.metodo, marketDiscount: op.marketDiscount || 0,
      m2s: completo ? m2s : undefined,
      avg, similitudes: op.similitudes, weights: op.weights,
    },
    valorManual: op.valorManual,
    mercado: op.mercado || null,
    analisis: op.analisis || null,
  };
}
