// ─────────────────────────────────────────────────────────────
// comparablesExport — exporta una búsqueda de comparables a PDF o Excel.
// Las librerías (jspdf, jspdf-autotable, exceljs) se cargan recién al exportar,
// así no pesan en el resto de la app.
//
// `datos` lo arma ModuloComparables:
//   {
//     generado, propiedad, parametros: { zona, tipo, m2, ambientes, precioPublicado },
//     estadisticas (con estadisticas.precio = precio publicado; las del USD/m² pueden ser null), propio: { usdM2, dif } | null, notas,
//     filas: [{ n, titulo, ubicacion, fuente, link, precio, moneda, m2_totales, m2_cubiertos,
//               usd_m2, ambientes, antiguedad, enCalculo, vsMediana, distanciaKm,
//               lat, lng, precision, observaciones,
//               dormitorios, banos, estacionamiento, condicion, orientacion, disposicion,
//               expensas: { monto, moneda } | null, completitud }],
//     (los datos de la ficha son opcionales: lo que el aviso no publica queda vacío y se muestra "—")
//     mapa: { dataUrl, ancho, alto } | null,
//     logo: { dataUrl, ancho, alto, formato: "PNG" | "JPEG" } | null
//   }
// ─────────────────────────────────────────────────────────────

const BORDO = [121, 3, 3];
const MARRON = [65, 53, 41];
const ROSA = [243, 230, 229];
const GRIS = [122, 111, 105];

const AVISO_LEGAL =
  "Datos tomados de avisos publicados en la web. Los precios son de oferta, no de cierre, y pueden estar desactualizados. " +
  "Verificá los avisos clave antes de usarlos en un informe. Es una referencia de mercado, no una tasación.";

const PRECISION_TXT = { exacta: "Exacta", calle: "Calle (sin altura)", zona: "Zona (aproximada)" };

const num = (n) => (n == null ? "—" : Math.round(n).toLocaleString("es-AR"));
const usd = (n) => (n == null ? "—" : "USD " + Math.round(n).toLocaleString("es-AR"));
const precioTxt = (n, moneda) => (n == null ? "Sin precio" : (moneda === "ARS" ? "$ " : "USD ") + Math.round(n).toLocaleString("es-AR"));
const m2Txt = (n) => (n == null ? "—" : Math.round(n).toLocaleString("es-AR") + " m²");
const distTxt = (km) => (km == null ? "—" : km < 1 ? Math.round(km * 1000) + " m" : km.toFixed(1).replace(".", ",") + " km");
const vacio = (v) => v == null || v === "";
const entero = (v) => (vacio(v) ? "—" : String(v));
const expensasTxt = (e) => (e && e.monto != null ? (e.moneda === "ARS" ? "$ " : "USD ") + Math.round(e.monto).toLocaleString("es-AR") : null);
// Datos opcionales de la ficha que no tienen columna propia en el PDF: van debajo del título
const extrasFicha = (f) =>
  [
    f.orientacion ? `Orientación ${f.orientacion}` : null,
    f.disposicion ? `Disposición ${f.disposicion}` : null,
    expensasTxt(f.expensas) ? `Expensas ${expensasTxt(f.expensas)}` : null,
  ].filter(Boolean).join(" · ");
const fechaTxt = (iso) => new Date(iso || Date.now()).toLocaleDateString("es-AR", { day: "2-digit", month: "long", year: "numeric" });

const slug = (s) =>
  String(s || "zona")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "zona";

export function nombreArchivo(datos, extension) {
  const dia = new Date(datos.generado || Date.now()).toISOString().slice(0, 10);
  return `comparables-${slug(datos.parametros?.zona)}-${dia}.${extension}`;
}

export function descargar(blob, nombre) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

const textoVsMediana = (propio) =>
  propio
    ? `Tu propiedad está publicada a ${usd(propio.usdM2)}/m², un ${Math.abs(Math.round(propio.dif * 100))}% ` +
      `${propio.dif >= 0 ? "por encima" : "por debajo"} de la mediana de la zona.`
    : "";

function metaLinea(d) {
  const p = d.parametros || {};
  return [
    p.zona ? `Zona: ${p.zona}` : null,
    p.tipo ? `Tipo: ${p.tipo}` : null,
    p.m2 ? `Superficie: ${num(Number(p.m2))} m²` : null,
    p.ambientes ? `Ambientes: ${p.ambientes}` : null,
    p.precioPublicado ? `Precio publicado: ${usd(Number(p.precioPublicado))}` : null,
  ].filter(Boolean).join("  ·  ");
}

// ── PDF ──────────────────────────────────────────────────────

export async function exportarPdf(datos) {
  const { jsPDF } = await import("jspdf");
  const atMod = await import("jspdf-autotable");
  const autoTable = atMod.default || atMod.autoTable;

  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const W = 210;
  const H = 297;
  const M = 14;
  const AN = W - M * 2;
  const est = datos.estadisticas;

  // Encabezado
  doc.setFillColor(...BORDO);
  doc.rect(0, 0, W, 24, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("times", "bold");
  doc.setFontSize(19);
  doc.text("Comparables de mercado", M, 15);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  let yFecha = 15;
  if (datos.logo?.dataUrl) {
    try {
      const h = 13;
      const w = Math.min((datos.logo.ancho * h) / datos.logo.alto, 40);
      doc.addImage(datos.logo.dataUrl, datos.logo.formato || "PNG", W - M - w, 3.5, w, h);
      yFecha = 21;
    } catch {
      // Sin logo, el PDF sale igual
    }
  }
  doc.text(fechaTxt(datos.generado), W - M, yFecha, { align: "right" });

  // Propiedad y parámetros
  let y = 33;
  doc.setTextColor(...BORDO);
  doc.setFont("times", "bold");
  doc.setFontSize(13);
  doc.text(datos.propiedad || "Búsqueda por zona", M, y);
  y += 5.5;
  doc.setTextColor(...GRIS);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  const meta = doc.splitTextToSize(metaLinea(datos), AN);
  doc.text(meta, M, y);
  y += meta.length * 4.2 + 3;

  // Estadísticas: una fila para el valor por m² y otra para el precio publicado
  if (est) {
    const gap = 3;
    const bw = (AN - gap * 3) / 4;
    const fila = (titulo, cajas) => {
      doc.setTextColor(...GRIS);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(7.5);
      doc.text(titulo.toUpperCase(), M, y + 2.5);
      y += 4.5;
      cajas.forEach(([v, l], i) => {
        const x = M + i * (bw + gap);
        doc.setFillColor(...ROSA);
        doc.roundedRect(x, y, bw, 17, 1.5, 1.5, "F");
        doc.setTextColor(...(i === 0 ? BORDO : MARRON));
        doc.setFont("times", "bold");
        doc.setFontSize(i === 0 ? 14 : v.length > 16 ? 9.5 : 12);
        doc.text(v, x + 3, y + 8);
        doc.setTextColor(...GRIS);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(7.5);
        doc.text(l, x + 3, y + 13.5, { maxWidth: bw - 5 });
      });
      y += 17 + 4;
    };

    if (est.mediana_usd_m2 != null) {
      fila("Valor por m² (avisos que publican la superficie cubierta)", [
        [usd(est.mediana_usd_m2), `Mediana por m² (${est.cantidad_usada} avisos)`],
        [usd(est.promedio_usd_m2), "Promedio por m²"],
        [`${num(est.p25_usd_m2)} a ${num(est.p75_usd_m2)}`, "Rango central (25% a 75%)"],
        [`${num(est.min_usd_m2)} a ${num(est.max_usd_m2)}`, "Mínimo y máximo"],
      ]);
    }
    const ep = est.precio;
    if (ep) {
      fila("Precio publicado (todos los avisos en USD)", [
        [usd(ep.mediana), `Mediana del precio (${ep.cantidad_usada} avisos)`],
        [usd(ep.promedio), "Promedio"],
        [`${num(ep.p25)} a ${num(ep.p75)}`, "Rango central (25% a 75%)"],
        [`${num(ep.min)} a ${num(ep.max)}`, "Mínimo y máximo"],
      ]);
    }

    if (datos.propio && est.mediana_usd_m2 != null) {
      doc.setFillColor(...MARRON);
      doc.rect(M, y, 1, 6, "F");
      doc.setTextColor(...MARRON);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9.5);
      doc.text(textoVsMediana(datos.propio), M + 3, y + 4.2, { maxWidth: AN - 3 });
      y += 10;
    }
  }

  // Nota de cobertura
  if (datos.notas) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    const lineas = doc.splitTextToSize(datos.notas, AN - 6);
    const h = lineas.length * 3.7 + 5;
    doc.setFillColor(...ROSA);
    doc.roundedRect(M, y, AN, h, 1.5, 1.5, "F");
    doc.setTextColor(...MARRON);
    doc.text(lineas, M + 3, y + 5);
    y += h + 4;
  }

  // Mapa
  if (datos.mapa?.dataUrl) {
    const mh = (AN * datos.mapa.alto) / datos.mapa.ancho;
    if (y + mh + 10 > H - 20) {
      doc.addPage();
      y = M;
    }
    doc.addImage(datos.mapa.dataUrl, "JPEG", M, y, AN, mh);
    doc.setDrawColor(230, 214, 212);
    doc.rect(M, y, AN, mh);
    y += mh + 4;
    doc.setTextColor(...GRIS);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.text("Los números del mapa coinciden con la columna N° de la tabla. Las ubicaciones con borde punteado son aproximadas (zona).", M, y);
    y += 6;
  }

  // Tabla: va en páginas apaisadas (horizontales) para que entren los datos de la ficha
  const filas = datos.filas || [];
  const conDist = filas.some((f) => f.distanciaKm != null);
  const hay = (fn) => filas.some((f) => !vacio(fn(f)));
  const cols = [
    { id: "n", h: "N°", w: 9, al: "center" },
    { id: "aviso", h: "Aviso", w: 0, al: "left" }, // toma el ancho que sobra
    { id: "precio", h: "Precio", w: 24, al: "right" },
    { id: "sup", h: "Superficie", w: 23, al: "right" },
    { id: "usdm2", h: "USD/m²", w: 17, al: "right" },
    { id: "amb", h: "Amb.", w: 11, al: "center" },
    ...(hay((f) => f.dormitorios) ? [{ id: "dorm", h: "Dorm.", w: 12, al: "center" }] : []),
    ...(hay((f) => f.banos) ? [{ id: "banos", h: "Baños", w: 14, al: "center" }] : []),
    ...(hay((f) => f.estacionamiento) ? [{ id: "coch", h: "Coch.", w: 12, al: "center" }] : []),
    ...(hay((f) => f.antiguedad) ? [{ id: "antig", h: "Antig.", w: 19, al: "center" }] : []),
    ...(hay((f) => f.condicion) ? [{ id: "estado", h: "Estado", w: 22, al: "center" }] : []),
    ...(conDist ? [{ id: "dist", h: "Dist.", w: 16, al: "right" }] : []),
    { id: "link", h: "Link", w: 19, al: "center" },
  ];
  const WL = 297; // ancho de la hoja apaisada
  const anL = WL - M * 2;
  cols.find((c) => c.id === "aviso").w = anL - cols.reduce((t, c) => t + c.w, 0);
  const idxDe = (id) => cols.findIndex((c) => c.id === id);

  const celda = {
    n: (f) => String(f.n),
    aviso: (f) => {
      const sub = [f.ubicacion, f.fuente].filter(Boolean).join(" · ");
      return [f.titulo, sub, extrasFicha(f), f.observaciones].filter(Boolean).join("\n");
    },
    precio: (f) => precioTxt(f.precio, f.moneda),
    sup: (f) =>
      f.m2_totales
        ? m2Txt(f.m2_totales) + (f.m2_cubiertos ? `\n${m2Txt(f.m2_cubiertos)} cub.` : "")
        : f.m2_cubiertos ? `${m2Txt(f.m2_cubiertos)} cub.` : "—",
    usdm2: (f) => (f.usd_m2 ? num(f.usd_m2) : "—"),
    amb: (f) => f.ambientes ?? "—",
    dorm: (f) => entero(f.dormitorios),
    banos: (f) => entero(f.banos),
    coch: (f) => entero(f.estacionamiento),
    antig: (f) => (f.antiguedad ? String(f.antiguedad) : "—"),
    estado: (f) => (f.condicion ? String(f.condicion) : "—"),
    dist: (f) => distTxt(f.distanciaKm),
    link: (f) => (f.link ? "Ver aviso" : "—"),
  };
  const cuerpo = filas.map((f) => cols.map((c) => celda[c.id](f)));

  doc.addPage("a4", "l");
  y = M;
  doc.setTextColor(...GRIS);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.text("Avisos comparables. Los números coinciden con los del mapa. \"—\" significa que el aviso no publica ese dato.", M, y + 1);

  const idxLink = idxDe("link");
  const idxUsd = idxDe("usdm2");
  autoTable(doc, {
    startY: y + 4,
    head: [cols.map((c) => c.h)],
    body: cuerpo,
    margin: { left: M, right: M, bottom: 18, top: M },
    theme: "grid",
    styles: { font: "helvetica", fontSize: 8, cellPadding: 2, textColor: MARRON, lineColor: [230, 214, 212], lineWidth: 0.15, valign: "middle", overflow: "linebreak" },
    headStyles: { fillColor: BORDO, textColor: 255, fontStyle: "bold" },
    alternateRowStyles: { fillColor: [251, 248, 247] },
    columnStyles: Object.fromEntries(cols.map((c, i) => [i, { cellWidth: c.w, halign: c.al }])),
    didParseCell: (d) => {
      if (d.section === "head") {
        d.cell.styles.halign = cols[d.column.index]?.al === "left" ? "left" : "center";
        return;
      }
      if (d.section !== "body") return;
      const f = filas[d.row.index];
      if (!f) return;
      if (!f.enCalculo) d.cell.styles.textColor = GRIS;
      if (d.column.index === idxLink && f.link) {
        d.cell.styles.textColor = BORDO;
        d.cell.styles.fontStyle = "bold";
      }
      if (d.column.index === idxUsd && f.enCalculo) d.cell.styles.fontStyle = "bold";
    },
    didDrawCell: (d) => {
      if (d.section === "body" && d.column.index === idxLink) {
        const f = filas[d.row.index];
        if (f?.link) doc.link(d.cell.x, d.cell.y, d.cell.width, d.cell.height, { url: f.link });
      }
    },
  });

  // Pie con aviso legal y número de página
  const total = doc.getNumberOfPages();
  for (let i = 1; i <= total; i++) {
    doc.setPage(i);
    const pw = doc.internal.pageSize.getWidth();
    const ph = doc.internal.pageSize.getHeight();
    doc.setDrawColor(230, 214, 212);
    doc.line(M, ph - 15, pw - M, ph - 15);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.8);
    doc.setTextColor(...GRIS);
    doc.text(doc.splitTextToSize(AVISO_LEGAL, pw - M * 2 - 24), M, ph - 11.5);
    doc.text(`Página ${i} de ${total}`, pw - M, ph - 11.5, { align: "right" });
  }

  const nombre = nombreArchivo(datos, "pdf");
  descargar(doc.output("blob"), nombre);
  return nombre;
}

// ── Excel ────────────────────────────────────────────────────

export async function exportarExcel(datos) {
  const mod = await import("exceljs");
  const ExcelJS = mod.default || mod;
  const wb = new ExcelJS.Workbook();
  wb.creator = "Gestión Inmobiliaria";
  wb.created = new Date();
  const est = datos.estadisticas;
  const p = datos.parametros || {};
  const filas = datos.filas || [];

  const cBordo = "FF790303";
  const cRosa = "FFF3E6E5";
  const cMarron = "FF413529";
  const cGris = "FF7A6F69";

  // Hoja 1: resumen
  const rs = wb.addWorksheet("Resumen", { views: [{ showGridLines: false }] });
  rs.columns = [{ width: 32 }, { width: 70 }];
  rs.mergeCells("A1:B1");
  rs.getCell("A1").value = "Comparables de mercado";
  rs.getCell("A1").font = { name: "Georgia", size: 18, bold: true, color: { argb: cBordo } };
  rs.getRow(1).height = 30;
  rs.getCell("A2").value = `Generado el ${fechaTxt(datos.generado)}`;
  rs.getCell("A2").font = { size: 10, color: { argb: cGris } };

  let r = 4;
  const seccion = (t) => {
    rs.mergeCells(`A${r}:B${r}`);
    const c = rs.getCell(`A${r}`);
    c.value = t;
    c.font = { bold: true, color: { argb: "FFFFFFFF" } };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: cBordo } };
    r += 1;
  };
  const dato = (k, v, fmt) => {
    if (v == null || v === "") return;
    rs.getCell(`A${r}`).value = k;
    rs.getCell(`A${r}`).font = { bold: true, color: { argb: cMarron } };
    const c = rs.getCell(`B${r}`);
    c.value = v;
    c.alignment = { horizontal: "left", wrapText: true, vertical: "top" };
    if (fmt) c.numFmt = fmt;
    r += 1;
  };

  seccion("Propiedad a comparar");
  dato("Propiedad", datos.propiedad);
  dato("Zona o barrio", p.zona);
  dato("Tipo", p.tipo);
  dato("Superficie (m²)", p.m2 ? Number(p.m2) : null, "#,##0.##");
  dato("Ambientes", p.ambientes ? Number(p.ambientes) : null);
  dato("Precio publicado (USD)", p.precioPublicado ? Number(p.precioPublicado) : null, "#,##0");
  if (datos.propio) dato("USD/m² publicado", datos.propio.usdM2, "#,##0");
  r += 1;

  if (est) {
    if (est.mediana_usd_m2 != null) {
      seccion("Resultado (USD por m², avisos que publican la superficie cubierta)");
      dato("Mediana", est.mediana_usd_m2, "#,##0");
      dato("Promedio", est.promedio_usd_m2, "#,##0");
      dato("Percentil 25", est.p25_usd_m2, "#,##0");
      dato("Percentil 75", est.p75_usd_m2, "#,##0");
      dato("Mínimo", est.min_usd_m2, "#,##0");
      dato("Máximo", est.max_usd_m2, "#,##0");
      dato("Avisos usados en el cálculo", `${est.cantidad_usada} de ${est.cantidad_total}`);
      if (datos.propio) dato("Tu propiedad frente a la mediana", textoVsMediana(datos.propio));
      r += 1;
    } else {
      seccion("Resultado (USD por m²)");
      dato("Nota", "No se calculó el valor por m²: ningún aviso publica la superficie cubierta.");
      r += 1;
    }
    if (est.precio) {
      seccion("Resultado (precio publicado, USD, todos los avisos en dólares)");
      dato("Mediana", est.precio.mediana, "#,##0");
      dato("Promedio", est.precio.promedio, "#,##0");
      dato("Percentil 25", est.precio.p25, "#,##0");
      dato("Percentil 75", est.precio.p75, "#,##0");
      dato("Mínimo", est.precio.min, "#,##0");
      dato("Máximo", est.precio.max, "#,##0");
      dato("Avisos usados", `${est.precio.cantidad_usada} de ${est.cantidad_total}`);
      r += 1;
    }
  }
  if (datos.notas) {
    seccion("Cobertura de la búsqueda");
    dato("Nota", datos.notas);
    r += 1;
  }
  seccion("Importante");
  dato("Aviso legal", AVISO_LEGAL);

  // Hoja 2: comparables
  const ws = wb.addWorksheet("Comparables", { views: [{ state: "frozen", ySplit: 1 }] });
  // Cada columna sabe de dónde saca su valor, así el formato no depende de la posición
  const columnas = [
    { k: "n", h: "N°", w: 6, v: (f) => f.n },
    { k: "titulo", h: "Aviso", w: 46, v: (f) => f.titulo },
    { k: "ubicacion", h: "Ubicación", w: 30, v: (f) => f.ubicacion || null },
    { k: "fuente", h: "Fuente", w: 16, v: (f) => f.fuente || null },
    { k: "precio", h: "Precio", w: 14, v: (f) => f.precio ?? null, fmt: "#,##0" },
    { k: "moneda", h: "Moneda", w: 9, v: (f) => f.moneda || null },
    { k: "m2t", h: "Sup. total (m²)", w: 13, v: (f) => f.m2_totales ?? null, fmt: "#,##0" },
    { k: "m2c", h: "Sup. cubierta (m²)", w: 15, v: (f) => f.m2_cubiertos ?? null, fmt: "#,##0" },
    { k: "usd", h: "USD/m²", w: 10, v: (f) => f.usd_m2 ?? null, fmt: "#,##0", bold: true },
    { k: "amb", h: "Ambientes", w: 10, v: (f) => f.ambientes ?? null },
    { k: "dorm", h: "Dormitorios", w: 12, v: (f) => f.dormitorios ?? null },
    { k: "banos", h: "Baños", w: 8, v: (f) => f.banos ?? null },
    { k: "coch", h: "Cocheras", w: 10, v: (f) => f.estacionamiento ?? null },
    { k: "antig", h: "Antigüedad", w: 14, v: (f) => f.antiguedad || null },
    { k: "estado", h: "Estado", w: 14, v: (f) => f.condicion || null },
    { k: "orient", h: "Orientación", w: 13, v: (f) => f.orientacion || null },
    { k: "disp", h: "Disposición", w: 13, v: (f) => f.disposicion || null },
    { k: "exp", h: "Expensas", w: 11, v: (f) => f.expensas?.monto ?? null, fmt: "#,##0" },
    { k: "expMon", h: "Moneda expensas", w: 10, v: (f) => f.expensas?.moneda || null },
    { k: "compl", h: "Ficha completa (%)", w: 11, v: (f) => f.completitud ?? null, fmt: "0" },
    { k: "calc", h: "En el cálculo", w: 12, v: (f) => (f.enCalculo ? "Sí" : "No") },
    { k: "vs", h: "Frente a la mediana", w: 14, v: (f) => f.vsMediana ?? null, fmt: "+0%;-0%;0%" },
    { k: "dist", h: "Distancia a tu propiedad (km)", w: 16, v: (f) => (f.distanciaKm != null ? Number(f.distanciaKm.toFixed(2)) : null), fmt: "0.00" },
    { k: "lat", h: "Latitud", w: 11, v: (f) => f.lat ?? null, fmt: "0.000000" },
    { k: "lng", h: "Longitud", w: 11, v: (f) => f.lng ?? null, fmt: "0.000000" },
    { k: "prec", h: "Precisión de ubicación", w: 20, v: (f) => (f.precision ? PRECISION_TXT[f.precision] || f.precision : null) },
    { k: "obs", h: "Observaciones", w: 40, v: (f) => f.observaciones || null },
    { k: "link", h: "Link", w: 15, v: () => null },
  ];
  // Las columnas de la ficha que ningún aviso publica no se muestran (quedarían vacías)
  const visibles = columnas.filter((c) => {
    if (!["dorm", "banos", "coch", "estado", "orient", "disp", "exp", "expMon", "compl"].includes(c.k)) return true;
    return filas.some((f) => c.v(f) != null);
  });
  const col = (k) => visibles.findIndex((c) => c.k === k) + 1; // 1 = primera columna; 0 si no está
  ws.columns = visibles.map((c) => ({ header: c.h, width: c.w }));
  const cab = ws.getRow(1);
  cab.height = 34;
  cab.eachCell((c) => {
    c.font = { bold: true, color: { argb: "FFFFFFFF" } };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: cBordo } };
    c.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
  });

  const cLink = col("link");
  for (const f of [...filas].sort((a, b) => a.n - b.n)) {
    const fila = ws.addRow(visibles.map((c) => c.v(f)));
    fila.alignment = { vertical: "top", wrapText: true };
    fila.getCell(1).alignment = { vertical: "top", horizontal: "center" };
    visibles.forEach((c, i) => {
      if (c.fmt) fila.getCell(i + 1).numFmt = c.fmt;
      if (c.bold) fila.getCell(i + 1).font = { bold: true };
    });
    if (f.link) {
      fila.getCell(cLink).value = { text: "Abrir aviso", hyperlink: f.link };
      fila.getCell(cLink).font = { color: { argb: "FF0563C1" }, underline: true };
    }
    if (!f.enCalculo) {
      for (let i = 1; i < cLink; i++) {
        const c = fila.getCell(i);
        c.font = { ...(c.font || {}), color: { argb: cGris } };
      }
    }
  }
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: visibles.length } };

  // Hoja 3: mapa
  const wm = wb.addWorksheet("Mapa", { views: [{ showGridLines: false }] });
  wm.getColumn(1).width = 3;
  wm.getCell("B1").value = "Mapa de comparables";
  wm.getCell("B1").font = { name: "Georgia", size: 16, bold: true, color: { argb: cBordo } };
  if (datos.mapa?.dataUrl) {
    const w = 900;
    const h = Math.round((w * datos.mapa.alto) / datos.mapa.ancho);
    const id = wb.addImage({ base64: datos.mapa.dataUrl, extension: "jpeg" });
    wm.addImage(id, { tl: { col: 1, row: 2 }, ext: { width: w, height: h } });
    const filaTexto = 3 + Math.ceil(h / 20) + 1;
    wm.getCell(`B${filaTexto}`).value = "Los números de los pines coinciden con la columna N° de la hoja Comparables.";
    wm.getCell(`B${filaTexto + 1}`).value = "Los pines con borde punteado tienen ubicación aproximada (zona). Las coordenadas están en la hoja Comparables.";
    for (const k of [filaTexto, filaTexto + 1]) wm.getCell(`B${k}`).font = { size: 10, color: { argb: cGris } };
  } else {
    wm.getCell("B3").value = "No se pudo generar el mapa (no cargaron los mosaicos de OpenStreetMap). Probá exportar de nuevo.";
    wm.getCell("B3").font = { color: { argb: cGris } };
  }

  const buf = await wb.xlsx.writeBuffer();
  const nombre = nombreArchivo(datos, "xlsx");
  descargar(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), nombre);
  return nombre;
}
