import { useState, useMemo, useEffect, useCallback, useRef, Fragment } from "react";
import { sbFetch } from "../shared/supabase.js";
import MapaComparables from "./MapaComparables.jsx";
import {
  COLORES, ETIQUETA_CLASE, ETIQUETA_PRECISION, POI_TIPOS,
  clasificar, coordValida, distanciaKm, fmtDist, esc, dispersar,
  geocodificarLote, buscarPois, generarImagenMapa,
} from "./comparablesGeo.js";
import { exportarPdf, exportarExcel } from "./comparablesExport.js";

// ─────────────────────────────────────────────────────────────
// ModuloComparables — comparables de mercado por zona
// Backend: POST /api/comparables/buscar, POST /api/comparables/geocodificar,
//          POST /api/comparables/guardar, GET /api/comparables/historial,
//          POST /api/comparables/historial/agrupar, POST /api/comparables/historial/borrar,
//          POST /api/comparables/propiedades/actualizar (trae propiedades desde Tokko)
//          POST /api/comparables/historial/completar (completa o corrige los datos de un aviso guardado: página, texto pegado o a mano)
//          POST /api/comparables/historial/avisos/agregar (suma a mano un aviso a la búsqueda guardada)
//          POST /api/comparables/historial/avisos/borrar (elimina avisos de la búsqueda guardada)
// Cada aviso nuevo se verifica en el backend: se abre su link y solo quedan los que muestran sus datos.
// Props (mismo contrato que el resto de los módulos de AppShell):
//   agent, onExit, config: { tenantId, backendUrl, logoUrl }
// ─────────────────────────────────────────────────────────────

const API_URL_DEFAULT = "https://app-gestion-backend-zhsr.onrender.com";

const TIPOS = ["Departamento", "Casa", "PH", "Lote / terreno", "Local comercial", "Oficina"];

// Paleta alineada con la de la app (ui.jsx, Stone/papel)
const C = {
  bordo: "#7A0C0C",
  marron: "#44403C",
  rosa: "#F9F0F0",
  hueso: "#FDFAF6",
  linea: "#EDE4D3",
  gris: "#78716C",
  ok: "#1A7A4A",
  aviso: "#9A5B00",
};

const MAX_AVISOS_TOTAL = 60;

const FLAG_TEXTO = {
  sin_precio: "Sin precio publicado, no entra en el cálculo",
  link_no_verificado: "Link sin verificar: abrilo y confirmá que sea el aviso",
  en_pesos: "Precio en pesos, no entra en el cálculo",
  sin_m2: "Sin superficie, no entra en el cálculo",
  sin_cubierta: "No publica la superficie cubierta: no se calcula el USD/m², entra solo por precio publicado",
  sin_moneda: "Sin moneda clara, no entra en el cálculo",
  sin_link: "Sin link al aviso",
  no_verificado: "Sin verificar: no entra en las estadísticas",
  // La base de superficie se muestra aparte (textoBase), no como etiqueta de advertencia
  sup_parcial: "",
  sup_total: "",
};

// Sobre qué superficie se calculó el USD/m² de un aviso (mismo método que tasaciones)
const textoBase = (a) => {
  const n = (v) => Math.round(v).toLocaleString("es-AR") + " m²";
  if (!a?.base_m2 || !a.m2_homologados) return "";
  if (a.base_m2 === "terreno") return "Base del USD/m²: terreno, " + n(a.m2_homologados);
  if (a.base_m2 === "homologada") return "Base del USD/m²: " + n(a.m2_homologados) + " homologados";
  if (a.base_m2 === "homologada_parcial")
    return "Base del USD/m²: " + n(a.m2_homologados) + " cubiertos. Homologación parcial: el aviso no publica semicubierta, descubierta ni balcón";
  return "";
};

const fmtUsd = (n) => (n == null ? "—" : "USD " + Math.round(n).toLocaleString("es-AR"));
const fmtPrecio = (n, moneda) =>
  n == null ? "—" : (moneda === "ARS" ? "$ " : "USD ") + Math.round(n).toLocaleString("es-AR");
const fmtM2 = (n) => (n == null ? "—" : Math.round(n).toLocaleString("es-AR") + " m²");
const fmtFecha = (iso) =>
  new Date(iso).toLocaleDateString("es-AR", { day: "2-digit", month: "short", year: "numeric" });

const TIPO_MAP = {
  terreno: "Lote / terreno", lote: "Lote / terreno", casa: "Casa", departamento: "Departamento",
  ph: "PH", local: "Local comercial", oficina: "Oficina",
};

// "GARIN" -> "Garin"; deja como está lo que ya viene con minúsculas
const titulo = (t) => {
  const v = String(t || "").trim();
  if (!v) return "";
  return v === v.toUpperCase() ? v.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase()) : v;
};

// Convierte una fila de `properties` en los datos que necesita el formulario
function aPropiedad(row) {
  const d = row?.data || {};
  if (!d.direccion && !d.barrio) return null;
  const tipo = TIPO_MAP[String(d.tipologia || "").toLowerCase()] || null;
  const esTerreno = tipo === "Lote / terreno";
  const num = (v) => parseFloat(v) || 0;
  const tot = num(d.supTotal);
  // Terrenos: superficie total. Resto: superficie homologada, la misma fórmula
  // que usa ModuloTasaciones (supComp): cubierta + semicubierta×0.5 + descubierta×0.2 + balcón×0.33
  const homologada =
    num(d.supCubierta) + num(d.supSemicubierta) * 0.5 + num(d.supDescubierta) * 0.2 + num(d.supBalcon) * 0.33;
  const supRaw = esTerreno ? tot : homologada || tot;
  const sup = Math.round(supRaw * 100) / 100;
  const precio = Number(d.precio) || 0;
  // Texto para el buscador rápido: dirección, zona, tipología, el código de Tokko (_tokkoId y _tokkoRef,
  // ej. "7854736" o "IHO7854736") y cualquier otro campo de código/referencia/título/nombre (menos los links)
  const extras = Object.keys(d)
    .filter((k) => /cod|ref|tokko|titulo|nombre/i.test(k) && !/url|link/i.test(k) && ["string", "number"].includes(typeof d[k]))
    .map((k) => d[k]);
  const buscable = [row.id, d.direccion, d.barrio, d.localidad, d.partido, d.tipologia, ...extras]
    .filter((v) => v != null && v !== "")
    .join(" ")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  return {
    id: row.id,
    buscable,
    direccion: d.direccion ? String(d.direccion) : "",
    lat: Number.isFinite(parseFloat(d._lat)) ? parseFloat(d._lat) : null,
    lng: Number.isFinite(parseFloat(d._lng)) ? parseFloat(d._lng) : null,
    etiqueta: [d.tipologia, d.direccion || d.barrio].filter(Boolean).join(" · "),
    zona: [titulo(d.barrio || d.localidad), titulo(d.partido)].filter(Boolean).join(", "),
    tipo,
    m2: sup > 0 && sup <= 20000 ? String(sup) : "",
    supDudosa: sup > 20000,
    ambientes: Number(d.ambientes) > 0 ? String(Number(d.ambientes)) : "",
    precio: precio > 0 ? String(precio) : "",
  };
}

const FORM_VACIO = { zona: "", tipo: "Departamento", m2: "", ambientes: "", precioPublicado: "", notas: "" };

const estilos = `
.cmp { font-family: Inter, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: ${C.marron}; background: ${C.hueso}; min-height: 100%; padding: 24px; box-sizing: border-box; }
.cmp * { box-sizing: border-box; }
.cmp h1, .cmp h2, .cmp .cmp-serif { font-family: inherit; font-weight: 700; letter-spacing: -0.2px; }
.cmp h1 { font-size: 26px; margin: 0 0 4px; color: ${C.bordo}; }
.cmp h2 { font-size: 18px; margin: 0 0 12px; }
.cmp-top { display: flex; gap: 16px; align-items: flex-start; margin-bottom: 20px; }
.cmp-top .cmp-sub { margin-bottom: 0; }
.cmp-aviso-sup { font-size: 12px; color: ${C.aviso}; margin-top: 4px; line-height: 1.4; }
.cmp-sub { margin: 0 0 20px; color: ${C.gris}; font-size: 14px; max-width: 60ch; line-height: 1.5; }
.cmp-layout { display: grid; grid-template-columns: 300px minmax(0, 1fr); gap: 24px; align-items: start; }
@media (max-width: 900px) { .cmp-layout { grid-template-columns: 1fr; } .cmp { padding: 16px; } }
.cmp-panel { background: #fff; border: 1.5px solid ${C.linea}; border-radius: 12px; padding: 18px; }
.cmp-field { display: block; margin-bottom: 14px; }
.cmp-field > span { display: block; font-size: 13px; font-weight: 600; margin-bottom: 5px; }
.cmp-field small { display: block; font-weight: 400; color: ${C.gris}; margin-top: 3px; font-size: 12px; }
.cmp input, .cmp select, .cmp textarea { width: 100%; font: inherit; font-size: 14px; padding: 9px 10px; border: 1px solid ${C.linea}; border-radius: 6px; background: #fff; color: ${C.marron}; }
.cmp textarea { resize: vertical; min-height: 60px; }
.cmp input:focus-visible, .cmp select:focus-visible, .cmp textarea:focus-visible, .cmp button:focus-visible, .cmp a:focus-visible { outline: 2px solid ${C.bordo}; outline-offset: 2px; }
.cmp-row { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.cmp-btn { font: inherit; font-size: 14px; font-weight: 600; border-radius: 6px; padding: 10px 14px; cursor: pointer; border: 1px solid ${C.bordo}; background: ${C.bordo}; color: #fff; }
.cmp-btn:hover:not(:disabled) { background: #550101; }
.cmp-btn:disabled { opacity: .55; cursor: not-allowed; }
.cmp-btn.sec { background: #fff; color: ${C.bordo}; }
.cmp-btn.sec:hover:not(:disabled) { background: ${C.rosa}; }
.cmp-btn.full { width: 100%; }
.cmp-error { background: #FBEAEA; border: 1px solid #E5B4B4; color: #7A1F1F; padding: 10px 12px; border-radius: 6px; font-size: 13px; margin-top: 12px; line-height: 1.4; }
.cmp-nota { background: ${C.rosa}; border-radius: 8px; padding: 10px 12px; font-size: 13px; line-height: 1.5; margin-bottom: 16px; }
.cmp-hero { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 28px; align-items: center; margin-bottom: 20px; }
@media (max-width: 640px) { .cmp-hero { grid-template-columns: 1fr; gap: 16px; } }
.cmp-big { font-size: 44px; line-height: 1; color: ${C.bordo}; font-weight: 700; letter-spacing: -1px; }
.cmp-big-label { font-size: 13px; color: ${C.gris}; margin-top: 6px; }
.cmp-rango { position: relative; height: 54px; margin: 6px 4px 0; }
.cmp-rango-barra { position: absolute; left: 0; right: 0; top: 22px; height: 6px; border-radius: 3px; background: ${C.rosa}; }
.cmp-rango-iqr { position: absolute; top: 22px; height: 6px; border-radius: 3px; background: ${C.bordo}; opacity: .35; }
.cmp-mark { position: absolute; top: 14px; width: 2px; height: 22px; background: ${C.bordo}; transform: translateX(-1px); }
.cmp-mark.propia { background: ${C.marron}; height: 30px; top: 10px; width: 3px; }
.cmp-mark-txt { position: absolute; top: 40px; transform: translateX(-50%); font-size: 11px; white-space: nowrap; color: ${C.gris}; }
.cmp-mark-txt.arriba { top: -2px; color: ${C.marron}; font-weight: 600; }
.cmp-dos { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; margin-bottom: 20px; align-items: start; }
@media (max-width: 1100px) { .cmp-dos { grid-template-columns: 1fr; } }
.cmp-est h2 { margin: 0 0 14px; font-size: 15px; }
.cmp-est .cmp-bloque { margin-bottom: 14px; }
.cmp-est .cmp-stats { margin: 14px 0 0; }
.cmp-est .cmp-vs { margin: 14px 0 0; }
.cmp-est .cmp-nota { margin-bottom: 0; }
.cmp-tokko { margin: 10px 0 0; display: grid; gap: 6px; }
.cmp-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 10px; margin-bottom: 20px; }
.cmp-stat { background: #fff; border: 1px solid ${C.linea}; border-radius: 8px; padding: 10px 12px; }
.cmp-stat b { display: block; font-size: 16px; }
.cmp-stat span { font-size: 12px; color: ${C.gris}; }
.cmp-vs { border-left: 3px solid ${C.marron}; padding: 8px 12px; margin-bottom: 20px; font-size: 14px; line-height: 1.5; background: #fff; }
.cmp-tabla-wrap { overflow-x: auto; background: #fff; border: 1.5px solid ${C.linea}; border-radius: 12px; }
.cmp table { width: 100%; border-collapse: collapse; font-size: 13px; min-width: 760px; }
.cmp th { text-align: left; padding: 10px 12px; background: #F5EFE4; color: ${C.gris}; font-size: 11px; font-weight: 700; letter-spacing: 0.5px; text-transform: uppercase; white-space: nowrap; border-bottom: 1.5px solid ${C.linea}; }
.cmp th button { all: unset; cursor: pointer; font-weight: 700; }
.cmp th button:focus-visible { outline: 2px solid ${C.bordo}; outline-offset: 2px; }
.cmp td { padding: 10px 12px; border-top: 1px solid ${C.linea}; vertical-align: top; }
.cmp tr.atipico td { color: ${C.gris}; background: #FCFAF9; }
.cmp tr.sinverif td { color: ${C.gris}; background: #FFFBF2; }
.cmp tr.sinverif td.fija { background: #FFFBF2; }
.cmp-evid { margin-top: 4px; }
.cmp-evid summary { cursor: pointer; font-size: 11px; color: ${C.marron}; }
.cmp-evid ul { margin: 4px 0 0; padding-left: 16px; font-size: 11px; color: ${C.gris}; }
.cmp td.num, .cmp th.num { text-align: right; white-space: nowrap; }
.cmp-tit { font-weight: 600; margin-bottom: 2px; }
.cmp-meta { color: ${C.gris}; font-size: 12px; }
.cmp-meta a { color: ${C.bordo}; }
.cmp-tag { display: inline-block; font-size: 11px; padding: 2px 7px; border-radius: 10px; background: ${C.rosa}; margin: 3px 4px 0 0; }
.cmp-tag.warn { background: #FBEFD9; color: ${C.aviso}; }
.cmp-acciones { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; margin: 16px 0; }
.cmp-ok { color: ${C.ok}; font-size: 13px; font-weight: 600; }
.cmp-vacio { padding: 40px 20px; text-align: center; color: ${C.gris}; line-height: 1.6; }
.cmp-hist { margin-top: 20px; }
.cmp-hist .hist-abrir { all: unset; display: block; flex: 1; min-width: 0; cursor: pointer; padding: 8px 6px; font-size: 13px; line-height: 1.4; }
.cmp-hist .hist-abrir:hover { background: ${C.rosa}; }
.cmp-hist .hist-abrir:focus-visible { outline: 2px solid ${C.bordo}; outline-offset: -2px; }
.cmp-hist .hist-item { display: flex; align-items: center; gap: 6px; border-top: 1px solid ${C.linea}; }
.cmp-hist .hist-item.sel { background: ${C.rosa}; }
.cmp-hist .hist-item.abierta .hist-abrir { box-shadow: inset 3px 0 0 ${C.bordo}; }
.cmp .hist-chk { width: auto; margin: 0 0 0 4px; flex: none; accent-color: ${C.bordo}; }
.cmp-hist .hist-grupo { margin-top: 10px; }
.cmp-hist .hist-grupo-cab { display: flex; align-items: center; gap: 6px; padding: 4px 0; }
.cmp-hist .hist-plegar { all: unset; flex: 1; min-width: 0; cursor: pointer; font-size: 13px; font-weight: 700; color: ${C.bordo}; padding: 4px 2px; }
.cmp-hist .hist-plegar:focus-visible { outline: 2px solid ${C.bordo}; outline-offset: 2px; }
.cmp-hist .hist-plegar span { font-weight: 400; color: ${C.gris}; }
.cmp-hist .hist-link { all: unset; cursor: pointer; font-size: 12px; color: ${C.bordo}; text-decoration: underline; padding: 2px 4px; }
.cmp-hist .hist-link:focus-visible { outline: 2px solid ${C.bordo}; outline-offset: 2px; }
.cmp-hist .hist-barra { background: ${C.hueso}; border: 1px solid ${C.linea}; border-radius: 8px; padding: 10px; margin: 8px 0 4px; display: grid; gap: 8px; }
.cmp-hist .hist-barra select, .cmp-hist .hist-barra input[type="text"] { padding: 6px 8px; font-size: 13px; }
.cmp-hist .hist-acciones { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.cmp-hist .hist-peligro { background: #FBEAEA; border: 1px solid #E5B4B4; color: #7A1F1F; border-radius: 6px; padding: 8px 10px; font-size: 13px; line-height: 1.4; }
.cmp-btn.peligro { background: #9B1C1C; border-color: #9B1C1C; }
.cmp-btn.peligro:hover:not(:disabled) { background: #7A1515; }
.cmp-btn.sec.peligro { background: #fff; color: #9B1C1C; }
.cmp-btn.sec.peligro:hover:not(:disabled) { background: #FBEAEA; }
.cmp-base { max-width: 18ch; margin-left: auto; }
.cmp-spin { display: inline-block; width: 14px; height: 14px; border: 2px solid rgba(255,255,255,.4); border-top-color: #fff; border-radius: 50%; animation: cmpspin .8s linear infinite; vertical-align: -2px; margin-right: 8px; }
@keyframes cmpspin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .cmp-spin { animation: none; } }

.cmp table { min-width: 0; table-layout: auto; }
.cmp td, .cmp th { padding: 9px 8px; }
.cmp td.aviso-col { min-width: 230px; max-width: 360px; overflow-wrap: anywhere; }
.cmp td.ant-col { min-width: 90px; }
.cmp th.fija, .cmp td.fija { position: sticky; right: 0; background: #fff; box-shadow: -6px 0 6px -6px rgba(65,53,41,.25); }
.cmp th.fija { background: ${C.rosa}; }
.cmp tr.atipico td.fija { background: #FCFAF9; }
.cmp-layout.ancho { grid-template-columns: minmax(0, 1fr); }
.cmp-tabla-nota { font-size: 12px; color: ${C.gris}; margin: 0 0 6px; }
.cmp-abrir.busca { color: ${C.marron}; border-color: ${C.marron}; border-style: dashed; }
.cmp-tag.ubic { background: #EEE9E4; color: ${C.marron}; }
.cmp td.centro, .cmp th.centro { text-align: center; white-space: nowrap; }
.cmp-abrir { display: inline-block; font-size: 12px; font-weight: 600; color: ${C.bordo}; border: 1px solid ${C.bordo}; border-radius: 6px; padding: 4px 9px; text-decoration: none; white-space: nowrap; }
.cmp-abrir:hover { background: ${C.rosa}; }
.cmp-n { display: inline-flex; align-items: center; justify-content: center; min-width: 24px; height: 24px; border-radius: 12px; background: ${C.rosa}; font-weight: 700; font-size: 12px; }
.cmp-mapa-panel { margin-bottom: 20px; }
.cmp-mapa-panel h2 { margin-bottom: 8px; }
.cmp-toggles { display: flex; flex-wrap: wrap; gap: 8px 18px; align-items: center; margin-bottom: 10px; font-size: 13px; }
.cmp-check { display: inline-flex; align-items: center; gap: 6px; cursor: pointer; }
.cmp-check input { width: auto; margin: 0; }
.cmp-check.off { opacity: .5; cursor: not-allowed; }
.cmp-btn.mini { font-size: 12px; padding: 5px 10px; }
.cmp-mapa { height: 480px; width: 100%; border: 1px solid ${C.linea}; border-radius: 8px; background: #E9E4DF; z-index: 0; }
@media (max-width: 640px) { .cmp-mapa { height: 380px; } }
.cmp-mapa-vacio { display: flex; align-items: center; justify-content: center; padding: 20px; text-align: center; color: ${C.gris}; font-size: 14px; }
.cmp-pin span { display: flex; align-items: center; justify-content: center; width: 30px; height: 30px; border-radius: 50%; color: #fff; font: 700 12px system-ui, sans-serif; border: 2.5px solid #fff; box-shadow: 0 1px 4px rgba(0,0,0,.45); }
.cmp-pin span.aprox { border: 2px dashed ${C.marron}; box-shadow: 0 0 0 2px #fff; opacity: .92; }
.cmp-pin.propia span { width: 36px; height: 36px; background: ${C.marron}; font-size: 19px; }
.cmp-circ span { display: block; background: rgba(255,255,255,.88); color: ${C.marron}; font: 700 11px system-ui, sans-serif; text-align: center; border-radius: 3px; line-height: 16px; }
.cmp-poi span { display: flex; align-items: center; justify-content: center; width: 16px; height: 16px; background: #5B6B7A; color: #fff; font: 700 10px system-ui, sans-serif; border: 1.5px solid #fff; box-shadow: 0 1px 3px rgba(0,0,0,.4); }
.cmp .cmp-pop { font: 13px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; color: ${C.marron}; }
.cmp .cmp-pop a { color: ${C.bordo}; font-weight: 600; }
.cmp .cmp-pop .m { color: ${C.gris}; font-size: 12px; }
.cmp-estado { font-size: 13px; color: ${C.gris}; margin-top: 8px; line-height: 1.5; }
.cmp-leyenda { display: flex; flex-wrap: wrap; gap: 6px 16px; margin-top: 10px; font-size: 12px; color: ${C.marron}; }
.cmp-leyenda span { display: inline-flex; align-items: center; gap: 6px; }
.cmp-chip { display: inline-block; width: 12px; height: 12px; border-radius: 50%; border: 1.5px solid #fff; box-shadow: 0 0 0 1px ${C.linea}; }
.cmp-chip.aprox { border: 1.5px dashed ${C.marron}; box-shadow: none; background: transparent; }
.cmp-tag.ok { background: #E4F3EA; color: ${C.ok}; }
.cmp-ficha { font-size: 12px; color: ${C.marron}; margin-top: 4px; line-height: 1.5; }
.cmp-acc-aviso { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.cmp-msg { font-size: 12px; line-height: 1.5; margin-top: 6px; padding: 6px 8px; border-radius: 6px; }
.cmp-msg.ok { background: #E4F3EA; color: ${C.ok}; }
.cmp-msg.error { background: #FBEFD9; color: ${C.aviso}; }
.cmp .cmp-chk { display: inline-flex; align-items: flex-start; gap: 8px; font-size: 13px; cursor: pointer; line-height: 1.4; }
.cmp .cmp-chk input[type="checkbox"] { width: auto; margin-top: 2px; }
.cmp tr.cmp-fila-panel td { background: #FFFBF2; padding: 14px 16px; }
.cmp-panel-ed { max-width: 920px; }
.cmp-panel-ed p { margin: 4px 0 8px; line-height: 1.5; }
.cmp-grupo-ed { border: 1px solid ${C.linea}; border-radius: 8px; margin: 0 0 10px; padding: 6px 10px 10px; }
.cmp-grupo-ed legend { font-size: 11px; font-weight: 700; letter-spacing: .5px; text-transform: uppercase; color: ${C.gris}; padding: 0 6px; }
.cmp-form-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 8px 12px; }
.cmp-field-ed { display: block; }
.cmp-field-ed > span { display: block; font-size: 12px; font-weight: 600; margin-bottom: 3px; }
.cmp-field-ed small { display: block; font-size: 11px; color: ${C.gris}; margin-top: 2px; }
.cmp-alta { background: #FFFBF2; border: 1.5px solid ${C.linea}; border-radius: 12px; padding: 14px 16px; margin: 0 0 12px; max-width: 920px; }
.cmp-alta p { margin: 4px 0 8px; line-height: 1.5; }
.cmp .cmp-sel { display: block; margin-top: 6px; cursor: pointer; }
.cmp .cmp-sel input[type="checkbox"] { width: auto; margin: 0; }
`;

const fmtNum = (n) => Math.round(n).toLocaleString("es-AR");

// unidad: texto para lectores de pantalla ("USD por m²" o "precio publicado en USD")
function RangoUsdM2({ est, propio, unidad = "USD por m²" }) {
  const puntos = [est.min_usd_m2, est.max_usd_m2];
  if (propio) puntos.push(propio);
  const lo = Math.min(...puntos);
  const hi = Math.max(...puntos);
  const span = hi - lo || 1;
  const pos = (v) => ((v - lo) / span) * 100;

  return (
    <div className="cmp-rango" role="img" aria-label={`Rango de ${unidad}: de ${fmtNum(est.min_usd_m2)} a ${fmtNum(est.max_usd_m2)}, mediana ${fmtNum(est.mediana_usd_m2)}`}>
      <div className="cmp-rango-barra" />
      <div className="cmp-rango-iqr" style={{ left: pos(est.p25_usd_m2) + "%", width: Math.max(pos(est.p75_usd_m2) - pos(est.p25_usd_m2), 1) + "%" }} />
      <div className="cmp-mark" style={{ left: pos(est.mediana_usd_m2) + "%" }} />
      <span className="cmp-mark-txt" style={{ left: pos(est.mediana_usd_m2) + "%" }}>mediana</span>
      <span className="cmp-mark-txt" style={{ left: "0%", transform: "none" }}>{fmtNum(est.min_usd_m2)}</span>
      <span className="cmp-mark-txt" style={{ left: "100%", transform: "translateX(-100%)" }}>{fmtNum(est.max_usd_m2)}</span>
      {propio ? (
        <>
          <div className="cmp-mark propia" style={{ left: pos(propio) + "%" }} />
          <span className="cmp-mark-txt arriba" style={{ left: pos(propio) + "%" }}>Tu propiedad</span>
        </>
      ) : null}
    </div>
  );
}


const conIds = (res) => ({
  ...res,
  avisos: (res?.avisos || []).map((a, i) => (a.id ? a : { ...a, id: "l" + i + "-" + (a.link || a.titulo || "").length })),
});

const NOMBRE_CAMPO = {
  precio: "precio", moneda: "moneda", m2_cubiertos: "superficie cubierta", m2_semicubiertos: "semicubierta", m2_descubiertos: "descubierta",
  m2_balcon: "balcón", m2_terreno: "terreno", m2_totales: "superficie total",
  dormitorios: "dormitorios", banos: "baños", estacionamiento: "cocheras", ambientes: "ambientes", antiguedad: "antigüedad",
  condicion: "estado", orientacion: "orientación", disposicion: "disposición", expensas: "expensas",
  direccion: "dirección", barrio: "barrio", localidad: "localidad", tipo: "tipo",
  titulo: "título", link: "link", fuente: "fuente",
};

const ORIGEN_TEXTO = { pagina: "la página del aviso", texto_pegado: "un texto pegado", manual: "carga a mano", busqueda: "la búsqueda" };

// Un aviso cuenta si no se verificó nada (búsquedas guardadas antes de la verificación), si su link se verificó bien
// o si el tasador confirmó sus datos a mano (mismo criterio que usa el backend para las estadísticas)
const verificadoOk = (a) => !a?.verificacion || a.verificacion.estado === "verificado" || a.confirmado_a_mano === true;

// Los avisos de búsquedas viejas pueden no tener el id que da el servidor (la pantalla les arma uno provisorio "l0-12")
const idDelServidor = (a) => !!a?.id && !/^l\d+-/.test(String(a.id));

const valorTexto = (campo, v) =>
  v && typeof v === "object" && "monto" in v
    ? `${v.moneda} ${Math.round(v.monto).toLocaleString("es-AR")}`
    : campo === "precio" ? Math.round(v).toLocaleString("es-AR") : String(v);

// Ficha del aviso en una línea: dormitorios, baños, cocheras, antigüedad, estado, orientación, disposición y expensas
const fichaTexto = (a) =>
  [
    a.dormitorios != null ? `${a.dormitorios} dorm.` : null,
    a.banos != null ? `${a.banos} ${Number(a.banos) === 1 ? "baño" : "baños"}` : null,
    a.estacionamiento != null ? `${a.estacionamiento} coch.` : null,
    a.antiguedad || null,
    a.condicion || null,
    a.orientacion ? `Orient. ${a.orientacion}` : null,
    a.disposicion || null,
    a.expensas?.monto ? `Expensas ${valorTexto("expensas", a.expensas)}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

const faltantesTexto = (a) => (a.faltantes?.length ? a.faltantes.map((c) => NOMBRE_CAMPO[c] || c).join(", ") : "");

// De dónde salió cada dato y qué había antes de cargarlo a mano
const origenTexto = (a) => {
  const o = a.origen_campos || {};
  const por = (tipo) => Object.keys(o).filter((k) => o[k] === tipo).map((k) => NOMBRE_CAMPO[k] || k);
  const manual = por("manual");
  const texto = por("texto_pegado");
  const originales = a.originales ? Object.entries(a.originales).map(([k, v]) => `${NOMBRE_CAMPO[k] || k}: ${valorTexto(k, v)}`) : [];
  return [
    manual.length ? "Cargado a mano: " + manual.join(", ") : null,
    originales.length ? "Valor que traía antes (de la página): " + originales.join("; ") : null,
    texto.length ? "Leído de un texto pegado: " + texto.join(", ") : null,
    a.confirmado_a_mano ? "Datos confirmados a mano por el tasador" : null,
  ]
    .filter(Boolean)
    .join(". ");
};

// Campos que se pueden cargar a mano (los mismos que acepta el backend), agrupados para el formulario
const GRUPOS_EDICION = [
  { titulo: "Precio", campos: [{ k: "precio", et: "Precio", tipo: "num" }, { k: "moneda", et: "Moneda", tipo: "moneda" }] },
  {
    titulo: "Superficies (m²)",
    campos: [
      { k: "m2_cubiertos", et: "Cubierta", tipo: "num" }, { k: "m2_semicubiertos", et: "Semicubierta", tipo: "num0" },
      { k: "m2_descubiertos", et: "Descubierta", tipo: "num0" }, { k: "m2_balcon", et: "Balcón", tipo: "num0" },
      { k: "m2_terreno", et: "Terreno", tipo: "num" }, { k: "m2_totales", et: "Total", tipo: "num" },
    ],
  },
  {
    titulo: "Ficha",
    campos: [
      { k: "dormitorios", et: "Dormitorios", tipo: "ent" }, { k: "banos", et: "Baños", tipo: "ent" },
      { k: "estacionamiento", et: "Cocheras", tipo: "ent" }, { k: "ambientes", et: "Ambientes", tipo: "ent" },
      { k: "antiguedad", et: "Antigüedad (años o texto)", tipo: "texto" }, { k: "condicion", et: "Estado", tipo: "texto" },
      { k: "orientacion", et: "Orientación", tipo: "texto" }, { k: "disposicion", et: "Disposición", tipo: "texto" },
    ],
  },
  { titulo: "Expensas", campos: [{ k: "expensas_monto", et: "Monto", tipo: "num" }, { k: "expensas_moneda", et: "Moneda", tipo: "moneda" }] },
  { titulo: "Ubicación", campos: [{ k: "direccion", et: "Dirección (calle y altura)", tipo: "texto" }, { k: "barrio", et: "Barrio", tipo: "texto" }, { k: "localidad", et: "Localidad", tipo: "texto" }] },
];

// Valor inicial de cada casilla del formulario, tal como se escribe en la Argentina (coma decimal)
const valorInicialEdicion = (a, k) => {
  if (k === "expensas_monto") return a.expensas?.monto != null ? String(a.expensas.monto).replace(".", ",") : "";
  if (k === "expensas_moneda") return a.expensas?.moneda || "";
  const v = a[k];
  if (v == null) return "";
  return typeof v === "number" ? String(v).replace(".", ",") : String(v);
};

// "57,82", "1.041" y "240.000" → número. Se manda como número para que el servidor no confunda el punto
function numeroDeTexto(t) {
  let x = String(t).trim().replace(/\s/g, "");
  if (!x) return null;
  if (x.includes(",")) x = x.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(x)) x = x.replace(/\./g, "");
  const n = Number(x);
  return Number.isFinite(n) ? n : NaN;
}

// Formulario de alta a mano: todo vacío salvo el tipo, que se completa con el de la búsqueda
const ALTA_VACIA = Object.fromEntries(
  ["titulo", "link", "fuente", "tipo", ...GRUPOS_EDICION.flatMap((g) => g.campos.map((c) => c.k))].map((k) => [k, ""])
);

// Lo escrito en el formulario → los datos que acepta el servidor (solo lo que se completó; lo vacío queda «no publicado»)
function camposDeAlta(v) {
  const campos = {};
  const invalidos = [];
  for (const g of GRUPOS_EDICION) {
    for (const c of g.campos) {
      if (c.k.startsWith("expensas_")) continue;
      const t = (v[c.k] ?? "").trim();
      if (!t) continue;
      if (c.tipo === "num" || c.tipo === "num0" || c.tipo === "ent") {
        const n = numeroDeTexto(t);
        if (Number.isNaN(n)) invalidos.push(c.et);
        else campos[c.k] = n;
      } else campos[c.k] = t;
    }
  }
  const monto = (v.expensas_monto ?? "").trim();
  if (monto || v.expensas_moneda) {
    const n = monto ? numeroDeTexto(monto) : NaN;
    if (Number.isNaN(n) || !v.expensas_moneda) invalidos.push("Expensas (monto y moneda)");
    else campos.expensas = { monto: n, moneda: v.expensas_moneda };
  }
  if ((v.tipo ?? "").trim()) campos.tipo = v.tipo.trim();
  return { campos, invalidos };
}

// Contadores que muestra la pantalla; se recalculan igual que en el servidor cuando cambia la lista de avisos
const contadoresDe = (avisos, prev) => ({
  sin_link: avisos.filter((a) => !a.link).length,
  ...(prev?.verificacion
    ? {
        verificacion: {
          ...prev.verificacion,
          verificados: avisos.filter((a) => a.verificacion?.estado === "verificado").length,
          sin_verificar: avisos.filter((a) => a.verificacion && a.verificacion.estado !== "verificado").length,
        },
      }
    : {}),
});

// Lo que la página del aviso dice textualmente, para comparar a ojo con el aviso
const textoEvidencia = (a) =>
  a.evidencia?.length
    ? "La página dice: " + a.evidencia.map((e) => (NOMBRE_CAMPO[e.campo] || e.campo) + " «" + e.texto + "»").join("; ")
    : null;

const observacionesDe = (a, { sinFicha = false } = {}) =>
  [
    a.atipico ? "Muy fuera de la zona, no entra en el cálculo" : null,
    ...(a.flags || []).map((f) => (f in FLAG_TEXTO ? FLAG_TEXTO[f] : f)),
    a.verificacion && a.verificacion.estado !== "verificado" && a.verificacion.motivo
      ? "Sin verificar: " + a.verificacion.motivo + ". Los datos son los de la búsqueda, no están confirmados en el aviso"
      : null,
    a.solo_pagina ? "Datos leídos de la propia página del aviso" : null,
    textoEvidencia(a),
    a.motivo_sin_link ? "Sin link: " + a.motivo_sin_link : null,
    a.datos_pagina?.length ? "Corregido con lo que muestra la página: " + a.datos_pagina.map((c) => NOMBRE_CAMPO[c] || c).join(", ") : null,
    !sinFicha && fichaTexto(a) ? "Ficha: " + fichaTexto(a) : null,
    faltantesTexto(a) ? "Faltan datos: " + faltantesTexto(a) : null,
    a.agregado_a_mano ? "Aviso agregado a mano por el tasador: no lo leyó la app de una publicación" : null,
    origenTexto(a) || null,
    a.ubic_origen === "pagina" ? "Ubicación tomada de la página del aviso" : a.ubicacion_origen === "titulo_o_url" ? "Ubicación tomada del título o de la URL del aviso" : null,
    textoBase(a),
  ]
    .filter(Boolean)
    .join(". ");

// Normaliza para buscar sin importar mayúsculas ni tildes
const normalizar = (t) =>
  String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();

// Si el aviso no trae link directo, un enlace de búsqueda (claramente rotulado) para encontrarlo
const urlBusquedaAviso = (a) =>
  "https://www.google.com/search?q=" +
  encodeURIComponent([a.titulo, a.fuente, a.ubicacion, "venta"].filter(Boolean).join(" "));

// Estado de la ubicación de un aviso, para que siempre quede claro por qué no está en el mapa
const textoUbicacion = (estado) =>
  ({
    no_publicada: "Ubicación no publicada en el aviso",
    no_ubicada: "Ubicación publicada pero no se pudo ubicar en el mapa",
    zona: "Ubicación aproximada: solo se pudo ubicar la zona",
    calle: "Ubicación por calle, sin altura exacta",
  }[estado] || "");

const urlSegura = (u) => (typeof u === "string" && /^https?:\/\//i.test(u) ? u : null);

function popupAviso(f) {
  const vs = f.vsMediana == null ? "" : ` (${f.vsMediana >= 0 ? "+" : ""}${Math.round(f.vsMediana * 100)}% frente a la mediana)`;
  const sup = f.m2_totales ? fmtM2(f.m2_totales) : f.m2_cubiertos ? fmtM2(f.m2_cubiertos) + " cub." : "sin superficie";
  const href = urlSegura(f.link);
  return `<div class="cmp-pop">
    <b>${f.n}. ${esc(f.titulo)}</b>
    <div>${esc(fmtPrecio(f.precio, f.moneda))} · ${esc(sup)}</div>
    <div>USD/m²: <b>${f.usd_m2 ? f.usd_m2.toLocaleString("es-AR") : "—"}</b>${esc(vs)}</div>
    ${textoBase(f) ? `<div class="m">${esc(textoBase(f))}</div>` : ""}
    ${f.enCalculo ? "" : `<div class="m">${esc(observacionesDe(f) || "Fuera del cálculo")}</div>`}
    <div class="m">${esc([f.fuente, ETIQUETA_PRECISION[f.geo?.precision], f.distanciaKm != null ? fmtDist(f.distanciaKm) + " de tu propiedad" : ""].filter(Boolean).join(" · "))}</div>
    ${href ? `<div style="margin-top:4px"><a href="${esc(href)}" target="_blank" rel="noopener noreferrer">Abrir aviso</a></div>` : ""}
  </div>`;
}

// Baja el logo de la inmobiliaria para el PDF. Si no se puede (CORS, formato), el PDF sale sin logo.
async function cargarLogo(url) {
  try {
    const r = await fetch(url, { mode: "cors" });
    const blob = await r.blob();
    const formato = blob.type === "image/png" ? "PNG" : blob.type === "image/jpeg" ? "JPEG" : null;
    if (!formato) return null;
    const dataUrl = await new Promise((ok, mal) => {
      const fr = new FileReader();
      fr.onload = () => ok(fr.result);
      fr.onerror = mal;
      fr.readAsDataURL(blob);
    });
    const dim = await new Promise((ok, mal) => {
      const img = new Image();
      img.onload = () => ok({ ancho: img.naturalWidth, alto: img.naturalHeight });
      img.onerror = mal;
      img.src = dataUrl;
    });
    return { dataUrl, formato, ...dim };
  } catch {
    return null;
  }
}

// Formulario para sumar un aviso a mano. Los mismos datos que se pueden corregir en un aviso (GRUPOS_EDICION), más título, link y fuente.
function FormularioAlta({ valores, onCambio, onGuardar, onCancelar, guardando, error }) {
  const poner = (k) => (e) => onCambio(k, e.target.value);
  return (
    <div className="cmp-alta" role="group" aria-label="Agregar un aviso a mano">
      <b>Agregar un aviso a mano</b>
      <p className="cmp-meta">
        Cargá solo lo que figura en el aviso. Lo que dejes vacío queda como «no publicado»: no se estima ni se copia de otro aviso.
        El precio y la moneda son obligatorios. Como lo cargás vos, el aviso cuenta en las estadísticas y queda marcado «Agregado a mano».
        No gasta tokens.
      </p>
      <fieldset className="cmp-grupo-ed">
        <legend>El aviso</legend>
        <div className="cmp-form-grid">
          <label className="cmp-field-ed">
            <span>Título (opcional)</span>
            <input type="text" value={valores.titulo} onChange={poner("titulo")} maxLength={200} />
          </label>
          <label className="cmp-field-ed">
            <span>Tipo</span>
            <select value={valores.tipo} onChange={poner("tipo")}>
              <option value="">—</option>
              {TIPOS.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </label>
          <label className="cmp-field-ed">
            <span>Link de la publicación (opcional)</span>
            <input type="text" inputMode="url" value={valores.link} onChange={poner("link")} placeholder="https://…" />
          </label>
          <label className="cmp-field-ed">
            <span>Fuente (opcional)</span>
            <input type="text" value={valores.fuente} onChange={poner("fuente")} maxLength={60} />
            <small>Portal o inmobiliaria</small>
          </label>
        </div>
      </fieldset>
      {GRUPOS_EDICION.map((g) => (
        <fieldset key={g.titulo} className="cmp-grupo-ed">
          <legend>{g.titulo === "Precio" ? "Precio (obligatorio)" : g.titulo}</legend>
          <div className="cmp-form-grid">
            {g.campos.map((c) => (
              <label key={c.k} className="cmp-field-ed">
                <span>{c.et}</span>
                {c.tipo === "moneda" ? (
                  <select value={valores[c.k] ?? ""} onChange={poner(c.k)}>
                    <option value="">{c.k === "moneda" ? "Elegí la moneda" : "—"}</option>
                    <option value="USD">USD</option>
                    <option value="ARS">ARS (pesos)</option>
                  </select>
                ) : (
                  <input type="text" inputMode={c.tipo === "texto" ? "text" : "decimal"} value={valores[c.k] ?? ""} onChange={poner(c.k)} />
                )}
              </label>
            ))}
          </div>
        </fieldset>
      ))}
      {error ? <div className="cmp-msg error" role="alert">{error}</div> : null}
      <div className="cmp-acciones" style={{ margin: "8px 0 0" }}>
        <button className="cmp-btn mini" onClick={onGuardar} disabled={guardando}>{guardando ? "Agregando…" : "Agregar aviso"}</button>
        <button className="cmp-btn sec mini" onClick={onCancelar} disabled={guardando}>Cancelar</button>
      </div>
    </div>
  );
}

export default function ModuloComparables({ onExit, config = {} }) {
  const apiUrl = (config.backendUrl || API_URL_DEFAULT).replace(/\/$/, "");
  const tenantId = config.tenantId;
  const [form, setForm] = useState(FORM_VACIO);
  const [cargando, setCargando] = useState(false);
  const [ampliando, setAmpliando] = useState(false);
  const [error, setError] = useState("");
  const [resultado, setResultado] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const [guardado, setGuardado] = useState(false);
  const [historial, setHistorial] = useState([]);
  const [histEstado, setHistEstado] = useState("cargando"); // "cargando" | "ok" | "error"
  const [orden, setOrden] = useState({ key: "usd_m2", dir: 1 });
  const [propiedades, setPropiedades] = useState([]);
  const [propiedadId, setPropiedadId] = useState("");
  const [busquedaProp, setBusquedaProp] = useState("");
  const [formVisible, setFormVisible] = useState(true);

  // Actualización de la lista de propiedades desde Tokko
  const [tokkoOcupado, setTokkoOcupado] = useState(false);
  const [tokkoMsg, setTokkoMsg] = useState("");
  const [tokkoError, setTokkoError] = useState("");

  // Búsquedas guardadas: selección, grupos plegados, acciones
  const [abiertaId, setAbiertaId] = useState(null);
  const [seleccion, setSeleccion] = useState([]);
  const [plegados, setPlegados] = useState({});
  const [destino, setDestino] = useState("");
  const [grupoNuevo, setGrupoNuevo] = useState("");
  const [confirmaBorrar, setConfirmaBorrar] = useState(false);
  const [histOcupado, setHistOcupado] = useState(false);
  const [histError, setHistError] = useState("");
  const [renombrando, setRenombrando] = useState(null); // { grupo, valor }

  // Mapa
  const [geo, setGeo] = useState({}); // id de aviso -> { lat, lng, precision } | null (se intentó y no se pudo)
  const [propiaGeo, setPropiaGeo] = useState(null);
  const [zonaGeo, setZonaGeo] = useState(null);
  const [geoEstado, setGeoEstado] = useState({ cargando: false, hechos: 0, total: 0, error: "" });
  const [mapaKey, setMapaKey] = useState(0);
  const [ordenMapa, setOrdenMapa] = useState({ accion: "", n: 0 });
  const [mostrarCirculos, setMostrarCirculos] = useState(true);
  const [mostrarPois, setMostrarPois] = useState(false);
  const [soloEnCalculo, setSoloEnCalculo] = useState(false);
  const [pois, setPois] = useState([]);
  const [poisClave, setPoisClave] = useState("");
  const [poisEstado, setPoisEstado] = useState("");
  const [exportando, setExportando] = useState("");
  // Completar y corregir datos de los avisos guardados
  const [soloIncompletos, setSoloIncompletos] = useState(false);
  const [completando, setCompletando] = useState({}); // id de aviso -> true mientras se lee su página
  const [panel, setPanel] = useState(null); // { id, modo: "texto" | "manual" }
  const [textoPegado, setTextoPegado] = useState("");
  const [edicion, setEdicion] = useState({}); // casilla -> texto
  const [confirmarEd, setConfirmarEd] = useState(false);
  const [guardandoAviso, setGuardandoAviso] = useState(false);
  const [msgAviso, setMsgAviso] = useState({}); // id de aviso -> { tipo: "ok" | "error", texto }
  const [confirmaMasivo, setConfirmaMasivo] = useState(false);
  const [masivoOcupado, setMasivoOcupado] = useState(false);
  const [masivoMsg, setMasivoMsg] = useState("");
  const [avisoExport, setAvisoExport] = useState("");
  // Agregar avisos a mano y eliminar avisos de la búsqueda guardada
  const [agregando, setAgregando] = useState(false);
  const [alta, setAlta] = useState(ALTA_VACIA);
  const [guardandoAlta, setGuardandoAlta] = useState(false);
  const [altaError, setAltaError] = useState("");
  const [altaMsg, setAltaMsg] = useState("");
  const [marcados, setMarcados] = useState([]); // ids de avisos marcados para eliminar
  const [confirmaEliminar, setConfirmaEliminar] = useState(null); // ids a eliminar, mientras se pide confirmación
  const [eliminando, setEliminando] = useState(false);
  const [elimMsg, setElimMsg] = useState("");

  const geoToken = useRef(0);
  const ultimaAbierta = useRef(false); // la última búsqueda guardada se abre sola una vez, al entrar
  const propiaRef = useRef(null);
  const zonaRef = useRef(null);
  const propiaDe = useRef("");
  propiaRef.current = propiaGeo;
  zonaRef.current = zonaGeo;

  const set = (campo) => (e) => setForm((f) => ({ ...f, [campo]: e.target.value }));

  // Con el servidor de Render dormido, las primeras llamadas pueden fallar (502/503) mientras despierta:
  // al entrar se reintenta unos segundos en lugar de dejar la lista vacía sin avisar.
  const cargarHistorial = useCallback(async ({ reintentos = 0 } = {}) => {
    if (!tenantId) return null;
    for (let i = 0; i <= reintentos; i++) {
      try {
        const r = await fetch(`${apiUrl}/api/comparables/historial?tenant_id=${tenantId}`);
        if (r.ok) {
          const lista = await r.json();
          if (Array.isArray(lista)) {
            setHistorial(lista);
            setHistEstado("ok");
            const ids = new Set(lista.map((h) => h.id));
            setSeleccion((sel) => sel.filter((id) => ids.has(id)));
            return lista;
          }
        }
      } catch (e) {
        // Se reintenta
      }
      if (i < reintentos) await new Promise((ok) => setTimeout(ok, 5000 * (i + 1)));
    }
    setHistEstado("error");
    return null;
  }, [apiUrl, tenantId]);

  useEffect(() => {
    cargarHistorial({ reintentos: 4 });
  }, [cargarHistorial]);

  // Propiedades del tenant (tabla properties de Supabase), para completar el formulario con un clic
  const cargarPropiedades = useCallback(async () => {
    if (!tenantId) return;
    try {
      const rows = await sbFetch(`properties?tenant_id=eq.${tenantId}&select=id,data&order=id.desc`);
      if (Array.isArray(rows)) setPropiedades(rows.map(aPropiedad).filter(Boolean));
    } catch (e) {
      // Opcional: si falla, el formulario se completa a mano
    }
  }, [tenantId]);

  useEffect(() => {
    cargarPropiedades();
  }, [cargarPropiedades]);

  // Trae de Tokko las propiedades nuevas y completa datos vacíos de las existentes (la apikey la usa el backend)
  const actualizarTokko = async () => {
    setTokkoOcupado(true);
    setTokkoMsg("");
    setTokkoError("");
    try {
      const r = await fetch(`${apiUrl}/api/comparables/propiedades/actualizar`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tenant_id: tenantId }),
      });
      const json = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(json.error || "No se pudo actualizar desde Tokko.");
      await cargarPropiedades();
      const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
      const partes = [
        plural(json.nuevas || 0, "propiedad nueva", "propiedades nuevas"),
        plural(json.actualizadas || 0, "completada con datos de Tokko", "completadas con datos de Tokko"),
        `${json.sin_cambios || 0} sin cambios`,
      ];
      if (json.errores) partes.push(plural(json.errores, "con error", "con error"));
      setTokkoMsg(`Tokko tiene ${json.total_tokko || 0} propiedades. ${partes.join(", ")}.`);
    } catch (e) {
      setTokkoError(e.message);
    } finally {
      setTokkoOcupado(false);
    }
  };

  // Ubicación de tu propiedad: usa las coordenadas cargadas (_lat/_lng); si no tiene, la busca por dirección
  useEffect(() => {
    if (!propiedadId) {
      propiaDe.current = "";
      setPropiaGeo(null);
      return;
    }
    if (propiaDe.current === propiedadId) return;
    const p = propiedades.find((x) => String(x.id) === propiedadId);
    if (!p) return;
    propiaDe.current = propiedadId;
    if (coordValida(p.lat, p.lng)) {
      setPropiaGeo({ lat: p.lat, lng: p.lng, precision: "exacta", fuente: "propiedad" });
      return;
    }
    setPropiaGeo(null);
    if (!tenantId || !(p.direccion || p.zona)) return;
    geocodificarLote({
      apiUrl,
      tenantId,
      items: [{ id: "propia", direccion: p.direccion, barrio: p.zona, zona: p.zona }],
      onLote: (r) => {
        if (propiaDe.current === propiedadId && r?.propia) setPropiaGeo({ ...r.propia, fuente: "osm" });
      },
    });
  }, [propiedadId, propiedades, tenantId, apiUrl]);

  const elegirPropiedad = (e) => {
    const id = e.target.value;
    setPropiedadId(id);
    propiaDe.current = "";
    setPropiaGeo(null);
    setZonaGeo(null);
    setGeo({});
    setResultado(null);
    setGuardado(false);
    setError("");
    setAvisoExport("");
    const p = propiedades.find((x) => String(x.id) === id);
    if (!p) return;
    setForm((f) => ({
      ...FORM_VACIO,
      zona: p.zona,
      tipo: p.tipo || f.tipo,
      m2: p.m2,
      ambientes: p.ambientes,
      precioPublicado: p.precio,
    }));
  };

  // Ubica en el mapa los avisos que todavía no tienen ubicación, de a lotes, y va dibujando
  const ubicarAvisos = useCallback(
    async (res, geoActual) => {
      const token = ++geoToken.current;
      const cancelado = () => token !== geoToken.current;
      const zona = res.parametros?.zona || "";
      const centro = () => propiaRef.current || zonaRef.current || undefined;

      const nuevos = {};
      const items = [];
      for (const a of res.avisos) {
        if (a.id in geoActual) continue;
        // El backend ya leyó las coordenadas de la página del aviso: se usan directo, sin consultar el mapa.
        // Si hay un centro conocido y quedan muy lejos, se descartan (puede ser la oficina de la inmobiliaria).
        if (a.ubic_origen === "pagina" && Number.isFinite(a.lat) && Number.isFinite(a.lng)) {
          const c0 = centro();
          if (!c0 || distanciaKm(c0, { lat: a.lat, lng: a.lng }) <= 60) {
            nuevos[a.id] = { lat: a.lat, lng: a.lng, precision: a.ubic_precision || "calle", fuente: "aviso" };
            continue;
          }
        }
        if (!(a.direccion || a.barrio || a.ubicacion)) {
          nuevos[a.id] = null; // sin ningún dato de ubicación: no lo ponemos en el mapa
          continue;
        }
        items.push({ id: a.id, direccion: a.direccion, barrio: a.barrio || a.ubicacion, localidad: a.localidad, zona });
      }
      if (Object.keys(nuevos).length) setGeo((g) => ({ ...g, ...nuevos }));
      if (!items.length) {
        setGeoEstado({ cargando: false, hechos: 0, total: 0, error: "" });
        return;
      }

      setGeoEstado({ cargando: true, hechos: 0, total: items.length, error: "" });

      // Sin propiedad elegida, primero ubicamos la zona: sirve de centro del mapa y orienta al resto
      if (!propiaRef.current && !zonaRef.current && zona) {
        await geocodificarLote({
          apiUrl, tenantId, cancelado,
          items: [{ id: "__zona", barrio: zona, zona }],
          onLote: (r) => {
            if (r?.__zona) {
              zonaRef.current = r.__zona;
              setZonaGeo(r.__zona);
            }
          },
        });
      }

      await geocodificarLote({
        apiUrl, tenantId, items, cancelado, centro,
        onLote: (resultados, hechos, total, err) => {
          if (err) {
            setGeoEstado({ cargando: false, hechos, total, error: err });
            return;
          }
          setGeo((g) => ({ ...g, ...resultados }));
          setGeoEstado({ cargando: hechos < total, hechos, total, error: "" });
        },
      });
    },
    [apiUrl, tenantId]
  );

  // Pide los avisos al backend. Con `ampliar`, suma avisos nuevos a los que ya están.
  const pedirAvisos = async ({ ampliar, forzar }) => {
    if (!tenantId) {
      setError("Elegí una inmobiliaria antes de buscar.");
      return;
    }
    if (!form.zona.trim()) {
      setError("Indicá la zona o el barrio para buscar.");
      return;
    }
    setError("");
    setAvisoExport("");
    ampliar ? setAmpliando(true) : setCargando(true);
    setGuardado(false);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 180000);

    try {
      const r = await fetch(`${apiUrl}/api/comparables/buscar`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tenant_id: tenantId,
          zona: form.zona,
          tipo: form.tipo,
          m2: form.m2,
          ambientes: form.ambientes,
          notas: form.notas,
          ampliar: !!ampliar,
          forzar: !!forzar,
          previos: ampliar ? resultado.avisos : undefined,
          // avisos que eliminaste de esta búsqueda: no tienen que volver a aparecer
          excluir: ampliar && resultado.eliminados?.length ? resultado.eliminados : undefined,
        }),
        signal: controller.signal,
      });
      const json = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(json.error || "La búsqueda falló. Probá de nuevo en un momento.");
      const res = conIds(json);
      if (ampliar && resultado.eliminados?.length) res.eliminados = resultado.eliminados;
      setResultado(res);
      if (ampliar) {
        ubicarAvisos(res, geo);
      } else {
        setGeo({});
        setZonaGeo(null);
        zonaRef.current = null;
        setPois([]);
        setPoisClave("");
        setMapaKey((k) => k + 1);
        setMarcados([]);
        setConfirmaEliminar(null);
        setAgregando(false);
        setElimMsg("");
        setAltaMsg("");
        ubicarAvisos(res, {});
      }
    } catch (e) {
      setError(
        e.name === "AbortError"
          ? ampliar
            ? "Ampliar la búsqueda tardó demasiado. Probá de nuevo."
            : "La búsqueda tardó demasiado. Probá con una zona más acotada."
          : e.message || "No se pudo completar la búsqueda."
      );
    } finally {
      clearTimeout(timer);
      setCargando(false);
      setAmpliando(false);
    }
  };

  const buscar = () => pedirAvisos({ ampliar: false });
  const buscarDeNuevo = () => pedirAvisos({ ampliar: false, forzar: true });
  const ampliar = () => pedirAvisos({ ampliar: true });

  const guardar = async () => {
    if (!resultado) return;
    setGuardando(true);
    setError("");
    try {
      const r = await fetch(`${apiUrl}/api/comparables/guardar`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tenant_id: tenantId,
          parametros: { ...resultado.parametros, precioPublicado: form.precioPublicado || null, propiedad_id: propiedadId || null },
          resultado: { ...resultado, geo, zonaGeo, propiaGeo },
        }),
      });
      const json = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(json.error || "No se pudo guardar la búsqueda.");
      setGuardado(true);
      setAbiertaId(json.id ?? null);
      cargarHistorial();
    } catch (e) {
      setError(e.message);
    } finally {
      setGuardando(false);
    }
  };

  const abrirGuardada = (item) => {
    setAbiertaId(item.id);
    const p = item.data?.parametros || {};
    const res = item.data?.resultado ? conIds(item.data.resultado) : null;
    setForm({
      zona: p.zona || "",
      tipo: p.tipo || "Departamento",
      m2: p.m2 || "",
      ambientes: p.ambientes || "",
      precioPublicado: p.precioPublicado || "",
      notas: p.notas || "",
    });
    const pid = p.propiedad_id ? String(p.propiedad_id) : "";
    propiaDe.current = pid;
    setPropiedadId(pid);
    const g = res?.geo || {};
    setGeo(g);
    setPropiaGeo(res?.propiaGeo || null);
    setZonaGeo(res?.zonaGeo || null);
    zonaRef.current = res?.zonaGeo || null;
    propiaRef.current = res?.propiaGeo || null;
    setPois([]);
    setPoisClave("");
    setResultado(res);
    setMapaKey((k) => k + 1);
    setGuardado(true);
    setError("");
    setAvisoExport("");
    setMarcados([]);
    setConfirmaEliminar(null);
    setAgregando(false);
    setElimMsg("");
    setAltaMsg("");
    setPanel(null);
    if (res) ubicarAvisos(res, g);
  };

  // Al entrar al módulo se abre la última búsqueda guardada, salvo que ya haya una búsqueda en pantalla.
  useEffect(() => {
    if (ultimaAbierta.current || !historial.length) return;
    ultimaAbierta.current = true;
    if (resultado || cargando || ampliando) return;
    const ultima = historial.find((h) => h.data?.resultado);
    if (ultima) abrirGuardada(ultima);
  }, [historial]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Completar y corregir datos de los avisos (sin repetir la búsqueda y sin gastar tokens) ──
  // Solo funciona con la búsqueda guardada: el servidor lee el aviso de la base, lo cambia y recalcula las estadísticas.
  const puedeCompletar = guardado && abiertaId != null && !cargando && !ampliando;

  const ponerMsg = (id, tipo, texto) => setMsgAviso((m) => ({ ...m, [id]: texto ? { tipo, texto } : undefined }));

  const postCompletar = async (cuerpo) => {
    const r = await fetch(`${apiUrl}/api/comparables/historial/completar`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tenant_id: tenantId, busqueda_id: abiertaId, ...cuerpo }),
    });
    const json = await r.json().catch(() => ({}));
    if (!r.ok) {
      const detalle = Array.isArray(json.errores)
        ? " " + json.errores.map((e) => `${NOMBRE_CAMPO[e.campo] || e.campo || "dato"}: ${e.motivo}`).join("; ") + "."
        : "";
      throw new Error((json.error || "No se pudo completar el aviso.") + detalle);
    }
    return json;
  };

  // Pone en pantalla los avisos que devolvió el servidor y sus estadísticas nuevas. Si cambió la ubicación de alguno, lo vuelve a ubicar.
  const aplicarAvisosNuevos = (nuevos, estadisticas) => {
    if (!resultado || !nuevos?.length) return;
    const porId = new Map(nuevos.map((a) => [a.id, a]));
    const cambioUbic = nuevos.filter((n) => {
      const v = resultado.avisos.find((a) => a.id === n.id);
      return v && (v.direccion !== n.direccion || v.barrio !== n.barrio || v.localidad !== n.localidad || v.lat !== n.lat || v.lng !== n.lng);
    });
    const res = {
      ...resultado,
      avisos: resultado.avisos.map((a) => (porId.has(a.id) ? porId.get(a.id) : a)),
      estadisticas: estadisticas || resultado.estadisticas,
    };
    setResultado(res);
    if (cambioUbic.length) {
      const g = { ...geo };
      cambioUbic.forEach((n) => delete g[n.id]);
      setGeo(g);
      ubicarAvisos(res, g);
    }
  };

  const textoCambios = (cambios) =>
    (cambios || []).map((c) => `${NOMBRE_CAMPO[c.campo] || c.campo}${c.despues != null ? ": " + valorTexto(c.campo, c.despues) : " (borrado)"}`).join(", ");

  const marcarCompletando = (ids, valor) => setCompletando((c) => ({ ...c, ...Object.fromEntries(ids.map((id) => [id, valor])) }));

  // Vuelve a leer el link de uno o más avisos (hasta 12 por llamada)
  const completarPagina = async (ids) => {
    marcarCompletando(ids, true);
    try {
      const json = await postCompletar({ modo: "pagina", aviso_ids: ids });
      aplicarAvisosNuevos(json.avisos, json.estadisticas);
      return json.informe || [];
    } finally {
      marcarCompletando(ids, false);
    }
  };

  const releerAviso = async (a) => {
    ponerMsg(a.id, "ok", "");
    try {
      const [inf] = await completarPagina([a.id]);
      if (!inf) ponerMsg(a.id, "error", "No se pudo leer el aviso.");
      else if (!inf.actualizado) ponerMsg(a.id, "error", `No se pudo leer la página (${inf.motivo || inf.estado}). Podés pegar el texto de la publicación o cargar los datos a mano.`);
      else if (!inf.cambios?.length) ponerMsg(a.id, "ok", "Se leyó la página: no había datos nuevos. Lo que sigue faltando no está publicado en la ficha.");
      else ponerMsg(a.id, "ok", "Datos actualizados desde la página: " + textoCambios(inf.cambios) + ".");
    } catch (e) {
      ponerMsg(a.id, "error", e.message);
    }
  };

  // (la lista de avisos para completar en masa, idsParaCompletar, se arma más abajo, junto a las filas)
  const completarMasivo = async () => {
    setConfirmaMasivo(false);
    setMasivoOcupado(true);
    setMasivoMsg("");
    const ids = idsParaCompletar.slice(0, 12);
    try {
      const informe = await completarPagina(ids);
      const ok = informe.filter((i) => i.actualizado);
      const conCambios = ok.filter((i) => i.cambios?.length).length;
      const fallaron = informe.length - ok.length;
      setMasivoMsg(
        `Se leyeron ${ok.length} de ${informe.length} páginas: ${conCambios} con datos nuevos` +
          (fallaron ? ` y ${fallaron} que el portal no dejó leer (esos se completan con texto pegado o a mano).` : ".") +
          (idsParaCompletar.length > ids.length ? ` Quedan ${idsParaCompletar.length - ids.length} avisos más: volvé a tocar el botón.` : "")
      );
    } catch (e) {
      setMasivoMsg("No se pudo completar: " + e.message);
    } finally {
      setMasivoOcupado(false);
    }
  };

  const abrirPanel = (a, modo) => {
    if (panel && panel.id === a.id && panel.modo === modo) {
      setPanel(null);
      return;
    }
    ponerMsg(a.id, "ok", "");
    setPanel({ id: a.id, modo });
    setTextoPegado("");
    setConfirmarEd(!!a.confirmado_a_mano);
    setEdicion(Object.fromEntries(GRUPOS_EDICION.flatMap((g) => g.campos).map((c) => [c.k, valorInicialEdicion(a, c.k)])));
  };

  const leerTextoPegado = async (a) => {
    setGuardandoAviso(true);
    ponerMsg(a.id, "ok", "");
    try {
      const json = await postCompletar({ modo: "texto", aviso_id: a.id, texto: textoPegado });
      aplicarAvisosNuevos([json.aviso], json.estadisticas);
      if (json.cambios?.length) {
        ponerMsg(a.id, "ok", "Datos leídos del texto: " + textoCambios(json.cambios) + ".");
        setPanel(null);
        setTextoPegado("");
      } else if (json.encontrados?.length) {
        ponerMsg(a.id, "ok", "El texto confirma lo que el aviso ya tenía: no hubo cambios.");
        setPanel(null);
      } else {
        ponerMsg(a.id, "error", json.mensaje || "No encontré datos en ese texto.");
      }
    } catch (e) {
      ponerMsg(a.id, "error", e.message);
    } finally {
      setGuardandoAviso(false);
    }
  };

  // Carga a mano: manda solo lo que cambió. Un casillero vacío borra el dato.
  const guardarEdicion = async (a) => {
    const campos = {};
    const invalidos = [];
    const cambio = (k) => (edicion[k] ?? "").trim() !== valorInicialEdicion(a, k).trim();
    for (const g of GRUPOS_EDICION) {
      for (const c of g.campos) {
        if (c.k.startsWith("expensas_") || !cambio(c.k)) continue;
        const t = (edicion[c.k] ?? "").trim();
        if (!t) campos[c.k] = null;
        else if (c.tipo === "num" || c.tipo === "num0" || c.tipo === "ent") {
          const n = numeroDeTexto(t);
          if (Number.isNaN(n)) invalidos.push(c.et);
          else campos[c.k] = n;
        } else campos[c.k] = t;
      }
    }
    if (cambio("expensas_monto") || cambio("expensas_moneda")) {
      const t = (edicion.expensas_monto ?? "").trim();
      if (!t) campos.expensas = null;
      else {
        const n = numeroDeTexto(t);
        if (Number.isNaN(n) || !edicion.expensas_moneda) invalidos.push("Expensas (monto y moneda)");
        else campos.expensas = { monto: n, moneda: edicion.expensas_moneda };
      }
    }
    if (invalidos.length) {
      ponerMsg(a.id, "error", "Revisá estos datos: " + invalidos.join(", ") + ".");
      return;
    }
    const cuerpo = { modo: "manual", aviso_id: a.id, campos };
    if (confirmarEd !== !!a.confirmado_a_mano) cuerpo.confirmar = confirmarEd;
    if (!Object.keys(campos).length && cuerpo.confirmar === undefined) {
      ponerMsg(a.id, "error", "No cambiaste ningún dato.");
      return;
    }
    setGuardandoAviso(true);
    ponerMsg(a.id, "ok", "");
    try {
      const json = await postCompletar(cuerpo);
      aplicarAvisosNuevos([json.aviso], json.estadisticas);
      ponerMsg(a.id, "ok", json.cambios?.length ? "Guardado a mano: " + textoCambios(json.cambios) + "." : "Confirmación actualizada.");
      setPanel(null);
    } catch (e) {
      ponerMsg(a.id, "error", e.message);
    } finally {
      setGuardandoAviso(false);
    }
  };

  // ── Agregar avisos a mano y eliminar avisos (solo en la búsqueda guardada; no gasta tokens) ──
  const postAvisos = async (ruta, cuerpo) => {
    const r = await fetch(`${apiUrl}/api/comparables/historial/avisos/${ruta}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tenant_id: tenantId, busqueda_id: abiertaId, ...cuerpo }),
    });
    const json = await r.json().catch(() => ({}));
    if (!r.ok) {
      const detalle = Array.isArray(json.errores)
        ? " " + json.errores.map((e) => `${NOMBRE_CAMPO[e.campo] || e.campo || "dato"}: ${e.motivo}`).join("; ") + "."
        : "";
      throw new Error((json.error || "No se pudo completar la operación.") + detalle);
    }
    return json;
  };

  const abrirAlta = () => {
    setAlta({ ...ALTA_VACIA, tipo: form.tipo || "" });
    setAltaError("");
    setAltaMsg("");
    setPanel(null);
    setAgregando(true);
  };

  const guardarAlta = async () => {
    const { campos, invalidos } = camposDeAlta(alta);
    if (invalidos.length) {
      setAltaError("Revisá estos datos: " + invalidos.join(", ") + ".");
      return;
    }
    setGuardandoAlta(true);
    setAltaError("");
    try {
      const json = await postAvisos("agregar", { titulo: alta.titulo, link: alta.link, fuente: alta.fuente, campos });
      const avisos = [...resultado.avisos, json.aviso];
      const res = { ...resultado, avisos, estadisticas: json.estadisticas, ...contadoresDe(avisos, resultado) };
      setResultado(res);
      ubicarAvisos(res, geo); // ubica en el mapa solo el aviso nuevo
      setAgregando(false);
      setAlta(ALTA_VACIA);
      setAltaMsg(`Se agregó el aviso ${avisos.length} («${json.aviso.titulo}») y las estadísticas se recalcularon.`);
    } catch (e) {
      setAltaError(e.message);
    } finally {
      setGuardandoAlta(false);
    }
  };

  const alternarMarcado = (id) => setMarcados((m) => (m.includes(id) ? m.filter((x) => x !== id) : [...m, id]));

  const eliminarAvisos = async (ids) => {
    setEliminando(true);
    setElimMsg("");
    try {
      const json = await postAvisos("borrar", { aviso_ids: ids });
      const quitar = new Set(json.eliminados || ids);
      const avisos = resultado.avisos.filter((a) => !quitar.has(a.id));
      const res = {
        ...resultado,
        avisos,
        estadisticas: json.estadisticas,
        eliminados: json.lista_eliminados || resultado.eliminados,
        ...contadoresDe(avisos, resultado),
      };
      setResultado(res);
      setGeo((g) => Object.fromEntries(Object.entries(g).filter(([id]) => !quitar.has(id))));
      setMarcados((m) => m.filter((id) => !quitar.has(id)));
      if (panel && quitar.has(panel.id)) setPanel(null);
      setConfirmaEliminar(null);
      const n = quitar.size;
      setElimMsg(
        `Se ${n === 1 ? "eliminó 1 aviso" : `eliminaron ${n} avisos`}. ` +
          (avisos.length ? `Las estadísticas se recalcularon con los ${avisos.length} que quedan.` : "La búsqueda quedó sin avisos.")
      );
    } catch (e) {
      const msg = "No se pudo eliminar: " + e.message;
      if (panel && ids.length === 1 && panel.id === ids[0]) ponerMsg(ids[0], "error", msg);
      else setElimMsg(msg);
    } finally {
      setEliminando(false);
    }
  };

  // ── Búsquedas guardadas: agrupar y borrar ──
  const grupoDe = (h) => String(h.data?.grupo || "").trim();

  const gruposExistentes = useMemo(
    () => [...new Set(historial.map(grupoDe).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es")),
    [historial]
  );

  // Secciones a mostrar: los grupos con nombre (A-Z) y al final las que no tienen grupo
  const secciones = useMemo(() => {
    const porGrupo = new Map();
    for (const h of historial) {
      const g = grupoDe(h);
      if (!porGrupo.has(g)) porGrupo.set(g, []);
      porGrupo.get(g).push(h);
    }
    const nombrados = [...porGrupo.keys()].filter(Boolean).sort((a, b) => a.localeCompare(b, "es"));
    const out = nombrados.map((g) => ({ grupo: g, items: porGrupo.get(g) }));
    if (porGrupo.has("")) out.push({ grupo: "", items: porGrupo.get("") });
    return out;
  }, [historial]);

  const hayGrupos = gruposExistentes.length > 0;

  const alternarSel = (id) => {
    setConfirmaBorrar(false);
    setSeleccion((sel) => (sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id]));
  };
  const alternarSeccion = (items) => {
    setConfirmaBorrar(false);
    const ids = items.map((h) => h.id);
    const todas = ids.every((id) => seleccion.includes(id));
    setSeleccion((sel) => (todas ? sel.filter((id) => !ids.includes(id)) : [...new Set([...sel, ...ids])]));
  };

  const postHistorial = async (ruta, cuerpo) => {
    const r = await fetch(`${apiUrl}/api/comparables/historial/${ruta}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tenant_id: tenantId, ...cuerpo }),
    });
    const json = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(json.error || "No se pudo completar la acción.");
    return json;
  };

  const moverSeleccion = async () => {
    const ids = seleccion;
    const grupo = destino === "__nuevo" ? grupoNuevo.trim() : destino === "__ninguno" ? "" : destino;
    if (!ids.length) return;
    if (destino === "" || (destino === "__nuevo" && !grupo)) {
      setHistError("Elegí un grupo o escribí el nombre del grupo nuevo.");
      return;
    }
    setHistOcupado(true);
    setHistError("");
    try {
      await postHistorial("agrupar", { ids, grupo });
      setSeleccion([]);
      setDestino("");
      setGrupoNuevo("");
      await cargarHistorial();
    } catch (e) {
      setHistError(e.message);
    } finally {
      setHistOcupado(false);
    }
  };

  const borrarSeleccion = async () => {
    const ids = seleccion;
    if (!ids.length) return;
    setHistOcupado(true);
    setHistError("");
    try {
      await postHistorial("borrar", { ids });
      if (abiertaId != null && ids.includes(abiertaId)) {
        // La búsqueda que está en pantalla ya no está guardada: se puede volver a guardar
        setAbiertaId(null);
        setGuardado(false);
      }
      setSeleccion([]);
      setConfirmaBorrar(false);
      await cargarHistorial();
    } catch (e) {
      setHistError(e.message);
    } finally {
      setHistOcupado(false);
    }
  };

  const renombrarGrupo = async () => {
    if (!renombrando) return;
    const nuevo = renombrando.valor.trim();
    const ids = historial.filter((h) => grupoDe(h) === renombrando.grupo).map((h) => h.id);
    if (!nuevo || nuevo === renombrando.grupo || !ids.length) {
      setRenombrando(null);
      return;
    }
    setHistOcupado(true);
    setHistError("");
    try {
      await postHistorial("agrupar", { ids, grupo: nuevo });
      setRenombrando(null);
      await cargarHistorial();
    } catch (e) {
      setHistError(e.message);
    } finally {
      setHistOcupado(false);
    }
  };

  const cambiarOrden = (key) =>
    setOrden((o) => (o.key === key ? { key, dir: -o.dir } : { key, dir: 1 }));

  const est = resultado?.estadisticas;

  // Filas de la tabla: cada aviso con su número fijo (el mismo del mapa), ubicación y distancia
  const filas = useMemo(() => {
    if (!resultado) return [];
    const mediana = est?.mediana_usd_m2;
    return resultado.avisos.map((a, i) => {
      const g = geo[a.id] || null;
      const enCalculo = !!a.usd_m2 && !a.atipico && verificadoOk(a);
      const tieneUbic = !!(a.direccion || a.barrio || a.ubicacion);
      const ubicEstado = !tieneUbic
        ? "no_publicada"
        : g
          ? g.precision === "zona" || g.precision === "calle" ? g.precision : "ok"
          : a.id in geo ? "no_ubicada" : "pendiente";
      return {
        ...a,
        ubicEstado,
        n: i + 1,
        enCalculo,
        clase: enCalculo ? clasificar(a.usd_m2, mediana) : "sinDato",
        vsMediana: a.usd_m2 && mediana ? a.usd_m2 / mediana - 1 : null,
        geo: g,
        distanciaKm: propiaGeo && g ? distanciaKm(propiaGeo, g) : null,
        observaciones: [observacionesDe(a), textoUbicacion(ubicEstado)].filter(Boolean).join(". "),
      };
    });
  }, [resultado, geo, propiaGeo, est]);

  const filasOrdenadas = useMemo(() => {
    const arr = [...filas];
    const { key, dir } = orden;
    arr.sort((a, b) => {
      const va = a[key];
      const vb = b[key];
      if (va == null && vb == null) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;
      return (va - vb) * dir;
    });
    return arr;
  }, [filas, orden]);

  const filasVista = useMemo(
    () => (soloIncompletos ? filasOrdenadas.filter((a) => a.faltantes?.length) : filasOrdenadas),
    [filasOrdenadas, soloIncompletos]
  );
  const cantIncompletos = filas.filter((f) => f.faltantes?.length).length;
  // Avisos con datos faltantes que tienen link, de a 12 por vez (tope del servidor por llamada)
  const idsParaCompletar = filas.filter((f) => f.faltantes?.length && urlSegura(f.link) && idDelServidor(f)).map((f) => f.id);

  // Comparación con la propiedad propia (opcional)
  const propio = useMemo(() => {
    const precio = Number(form.precioPublicado);
    const m2 = Number(form.m2);
    if (!precio || !m2 || !resultado?.estadisticas?.mediana_usd_m2) return null;
    const usdM2 = Math.round(precio / m2);
    const dif = usdM2 / resultado.estadisticas.mediana_usd_m2 - 1;
    return { usdM2, dif };
  }, [form.precioPublicado, form.m2, resultado]);

  // Tu precio publicado contra la mediana de precios de los avisos (referencia, sin ajustar por superficie)
  const propioPrecio = useMemo(() => {
    const precio = Number(form.precioPublicado);
    const ep = resultado?.estadisticas?.precio;
    if (!precio || !ep?.mediana) return null;
    return { precio, dif: precio / ep.mediana - 1 };
  }, [form.precioPublicado, resultado]);

  const propiedadElegida = propiedades.find((p) => String(p.id) === propiedadId) || null;

  // Buscador rápido: todas las palabras tienen que aparecer (dirección, barrio, tipología, código…)
  const propiedadesFiltradas = useMemo(() => {
    const palabras = normalizar(busquedaProp).split(/\s+/).filter(Boolean);
    if (!palabras.length) return propiedades;
    return propiedades.filter(
      (p) => String(p.id) === propiedadId || palabras.every((w) => p.buscable.includes(w))
    );
  }, [propiedades, busquedaProp, propiedadId]);

  // Pines del mapa. La dispersión se calcula con todos los avisos ubicados,
  // así los pines no se mueven al prender o apagar el filtro.
  const puntosMapa = useMemo(() => {
    const ubicados = filas.filter((f) => f.geo);
    const disp = dispersar(ubicados.map((f) => ({ id: f.id, lat: f.geo.lat, lng: f.geo.lng, precision: f.geo.precision })));
    return ubicados
      .filter((f) => !soloEnCalculo || f.enCalculo)
      .map((f) => ({
        id: f.id,
        n: f.n,
        lat: disp[f.id].lat,
        lng: disp[f.id].lng,
        color: COLORES[f.clase],
        precision: f.geo.precision,
        html: popupAviso(f),
      }));
  }, [filas, soloEnCalculo]);

  const propiaMapa = useMemo(() => {
    if (!propiaGeo) return null;
    const dato = propio ? `USD ${propio.usdM2.toLocaleString("es-AR")}/m² publicado` : "";
    return {
      lat: propiaGeo.lat,
      lng: propiaGeo.lng,
      html: `<div class="cmp-pop"><b>Tu propiedad</b><div>${esc(propiedadElegida?.etiqueta || form.zona)}</div>${dato ? `<div>${esc(dato)}</div>` : ""}</div>`,
    };
  }, [propiaGeo, propio, propiedadElegida, form.zona]);

  const centroMapa = propiaGeo || zonaGeo;

  // Puntos de interés cercanos (se cargan recién cuando se activa la opción)
  useEffect(() => {
    if (!mostrarPois || !centroMapa) return undefined;
    const clave = `${centroMapa.lat.toFixed(3)},${centroMapa.lng.toFixed(3)}`;
    if (poisClave === clave) return undefined;
    let vivo = true;
    setPoisEstado("cargando");
    buscarPois(centroMapa)
      .then((r) => { if (vivo) { setPois(r); setPoisClave(clave); setPoisEstado("ok"); } })
      .catch(() => { if (vivo) setPoisEstado("error"); });
    return () => { vivo = false; };
  }, [mostrarPois, centroMapa?.lat, centroMapa?.lng]); // eslint-disable-line react-hooks/exhaustive-deps

  const poisVisibles = mostrarPois && poisEstado === "ok" ? pois : [];

  const exportar = async (tipo) => {
    if (!resultado) return;
    setExportando(tipo);
    setError("");
    setAvisoExport("");
    try {
      const mapa = await generarImagenMapa({
        propia: propiaGeo,
        centro: centroMapa,
        puntos: puntosMapa.map((p) => ({ n: p.n, lat: p.lat, lng: p.lng, color: p.color, precision: p.precision })),
        pois: poisVisibles,
        circulos: mostrarCirculos && !!propiaGeo,
      });
      const logo = tipo === "pdf" && config.logoUrl ? await cargarLogo(config.logoUrl) : null;
      const p = resultado.parametros || {};
      const datos = {
        generado: new Date().toISOString(),
        propiedad: propiedadElegida?.etiqueta || null,
        parametros: { zona: p.zona || form.zona, tipo: p.tipo || form.tipo, m2: form.m2, ambientes: form.ambientes, precioPublicado: form.precioPublicado },
        estadisticas: est,
        propio,
        notas: [
          resultado.notas,
          resultado.verificacion?.descartados
            ? `Se descartaron ${resultado.verificacion.descartados} avisos: su link no existe, no figura en los resultados de la búsqueda, es un listado o no coincide con la página.`
            : null,
          resultado.verificacion?.sin_verificar
            ? `${resultado.verificacion.sin_verificar} avisos quedan sin verificar (el portal no dejó leer su página): sus datos no están confirmados y no entran en el cálculo.`
            : null,
        ].filter(Boolean).join(" "),
        filas: filas.map((f) => ({
          n: f.n, titulo: f.titulo, ubicacion: f.ubicacion || (f.ubicEstado === "no_publicada" ? "Ubicación no publicada" : ""), fuente: f.fuente, link: urlSegura(f.link),
          precio: f.precio, moneda: f.moneda, m2_totales: f.m2_totales, m2_cubiertos: f.m2_cubiertos,
          usd_m2: f.usd_m2, ambientes: f.ambientes, antiguedad: f.antiguedad, enCalculo: f.enCalculo,
          vsMediana: f.vsMediana, distanciaKm: f.distanciaKm, lat: f.geo?.lat ?? null, lng: f.geo?.lng ?? null,
          precision: f.geo?.precision || null,
          // La ficha (dormitorios, baños, etc.) va en columnas propias: no se repite en las observaciones
          observaciones: [observacionesDe(f, { sinFicha: true }), textoUbicacion(f.ubicEstado)].filter(Boolean).join(". "),
          dormitorios: f.dormitorios ?? null, banos: f.banos ?? null, estacionamiento: f.estacionamiento ?? null,
          condicion: f.condicion || null, orientacion: f.orientacion || null, disposicion: f.disposicion || null,
          expensas: f.expensas || null, completitud: f.completitud ?? null,
        })),
        mapa,
        logo,
      };
      if (tipo === "pdf") await exportarPdf(datos);
      else await exportarExcel(datos);
      if (!mapa && (puntosMapa.length || propiaGeo)) {
        setAvisoExport("El archivo se generó sin el mapa: no cargaron los mosaicos de OpenStreetMap. Probá exportar de nuevo.");
      }
    } catch (e) {
      setError("No se pudo generar el archivo: " + (e.message || "error desconocido"));
    } finally {
      setExportando("");
    }
  };

  const flechaOrden = (key) => (orden.key === key ? (orden.dir === 1 ? " ↑" : " ↓") : "");
  const ocupado = cargando || ampliando;
  const sinUbicar = filas.filter((f) => !f.geo).length;
  const cuentaPrecision = filas.reduce((acc, f) => (f.geo ? { ...acc, [f.geo.precision]: (acc[f.geo.precision] || 0) + 1 } : acc), {});
  const clasesUsadas = [...new Set(puntosMapa.map((p) => p.color))];

  return (
    <div className="cmp">
      <style>{estilos}</style>

      <div className="cmp-top">
        {onExit ? <button className="cmp-btn sec" onClick={onExit}>Volver</button> : null}
        <div>
          <h1>Comparables de mercado</h1>
          <p className="cmp-sub">
            Buscá avisos en venta de la zona y mirá cuánto se pide por metro cuadrado. Es una referencia para
            orientar la conversación con el propietario, no una tasación.
          </p>
        </div>
      </div>

      <div className={"cmp-layout" + (formVisible ? "" : " ancho")}>
        {/* ── Formulario ── */}
        <div style={formVisible ? undefined : { display: "none" }}>
          <div className="cmp-panel">
            <h2>Propiedad a comparar</h2>

            {propiedades.length > 0 ? (
              <label className="cmp-field">
                <span>Elegir de mis propiedades</span>
                <input
                  type="search"
                  value={busquedaProp}
                  onChange={(e) => setBusquedaProp(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && propiedadesFiltradas.length === 1) {
                      e.preventDefault();
                      elegirPropiedad({ target: { value: String(propiedadesFiltradas[0].id) } });
                    }
                  }}
                  placeholder="Buscar por dirección, barrio o código…"
                  aria-label="Buscar entre mis propiedades"
                  style={{ marginBottom: 6 }}
                />
                <select value={propiedadId} onChange={elegirPropiedad}>
                  <option value="">Cargar a mano</option>
                  {propiedadesFiltradas.map((p) => (
                    <option key={p.id} value={p.id}>{p.etiqueta}</option>
                  ))}
                </select>
                <small role="status">
                  {busquedaProp.trim()
                    ? propiedadesFiltradas.length === 0
                      ? "Ninguna propiedad coincide con la búsqueda."
                      : `${propiedadesFiltradas.length} de ${propiedades.length} propiedades`
                    : `${propiedades.length} propiedades`}
                </small>
                {propiedadElegida?.supDudosa ? (
                  <div className="cmp-aviso-sup">
                    La superficie cargada en esta propiedad parece un error, así que la dejé vacía. Completala a mano.
                  </div>
                ) : null}
              </label>
            ) : null}

            {tenantId ? (
              <div className="cmp-tokko">
                <button type="button" className="cmp-btn sec mini" onClick={actualizarTokko} disabled={tokkoOcupado}>
                  {tokkoOcupado ? "Actualizando desde Tokko…" : "Actualizar lista desde Tokko"}
                </button>
                {tokkoMsg ? <small role="status">{tokkoMsg}</small> : null}
                {tokkoError ? <div className="cmp-error" role="alert" style={{ marginTop: 0 }}>{tokkoError}</div> : null}
              </div>
            ) : null}

            <label className="cmp-field">
              <span>Zona o barrio</span>
              <input
                value={form.zona}
                onChange={set("zona")}
                onKeyDown={(e) => e.key === "Enter" && !ocupado && buscar()}
                placeholder="Ej: Garín, Escobar"
              />
            </label>

            <label className="cmp-field">
              <span>Tipo</span>
              <select value={form.tipo} onChange={set("tipo")}>
                {TIPOS.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </label>

            <div className="cmp-row">
              <label className="cmp-field">
                <span>Superficie (m²)</span>
                <input type="number" min="0" inputMode="decimal" value={form.m2} onChange={set("m2")} />
              </label>
              <label className="cmp-field">
                <span>Ambientes</span>
                <input type="number" min="0" inputMode="numeric" value={form.ambientes} onChange={set("ambientes")} />
              </label>
            </div>

            <label className="cmp-field">
              <span>Precio publicado (USD)</span>
              <input type="number" min="0" inputMode="numeric" value={form.precioPublicado} onChange={set("precioPublicado")} />
              <small>Opcional. Con la superficie, te muestra dónde queda frente a la zona.</small>
            </label>

            <label className="cmp-field">
              <span>Otras características</span>
              <textarea value={form.notas} onChange={set("notas")} placeholder="Cochera, pileta, a estrenar, barrio cerrado…" />
            </label>

            <button className="cmp-btn full" onClick={buscar} disabled={ocupado}>
              {cargando ? (<><span className="cmp-spin" aria-hidden="true" />Buscando avisos…</>) : "Buscar comparables"}
            </button>
            {ocupado ? (
              <p className="cmp-meta" style={{ marginTop: 10 }}>
                Puede tardar hasta un minuto o dos: se consultan varios portales.
              </p>
            ) : null}
            {error ? <div className="cmp-error" role="alert">{error}</div> : null}
          </div>

          {historial.length === 0 && histEstado !== "ok" ? (
            <div className="cmp-panel cmp-hist">
              <h2>Búsquedas guardadas</h2>
              {histEstado === "cargando" ? (
                <p className="cmp-meta" style={{ margin: 0 }}>Cargando… si el servidor estaba dormido puede tardar un minuto.</p>
              ) : (
                <>
                  <div className="cmp-error" role="alert">
                    No se pudieron cargar las búsquedas guardadas. Puede ser que el servidor recién esté despertando.
                  </div>
                  <button
                    type="button"
                    className="cmp-btn sec mini"
                    style={{ marginTop: 8 }}
                    onClick={() => { setHistEstado("cargando"); cargarHistorial({ reintentos: 2 }); }}
                  >
                    Reintentar
                  </button>
                </>
              )}
            </div>
          ) : null}

          {historial.length > 0 ? (
            <div className="cmp-panel cmp-hist">
              <h2>Búsquedas guardadas</h2>
              {seleccion.length === 0 ? (
                <p className="cmp-meta" style={{ margin: "0 0 4px" }}>
                  Tildá una o más búsquedas para agruparlas o borrarlas.
                </p>
              ) : (
                <div className="hist-barra" role="group" aria-label="Acciones sobre las búsquedas seleccionadas">
                  <div className="cmp-meta">
                    <b>{seleccion.length}</b> {seleccion.length === 1 ? "seleccionada" : "seleccionadas"}
                    {" · "}
                    <button type="button" className="hist-link" onClick={() => { setSeleccion([]); setConfirmaBorrar(false); setHistError(""); }}>
                      Quitar selección
                    </button>
                  </div>
                  <select value={destino} onChange={(e) => { setDestino(e.target.value); setHistError(""); }} aria-label="Mover a un grupo">
                    <option value="">Mover a un grupo…</option>
                    {gruposExistentes.map((g) => (
                      <option key={g} value={g}>{g}</option>
                    ))}
                    <option value="__nuevo">Grupo nuevo…</option>
                    {seleccion.some((id) => { const h = historial.find((x) => x.id === id); return h && grupoDe(h); }) ? (
                      <option value="__ninguno">Sacar del grupo</option>
                    ) : null}
                  </select>
                  {destino === "__nuevo" ? (
                    <input
                      type="text"
                      value={grupoNuevo}
                      maxLength={60}
                      placeholder="Nombre del grupo (ej. Garín 2026)"
                      aria-label="Nombre del grupo nuevo"
                      onChange={(e) => setGrupoNuevo(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter") moverSeleccion(); }}
                    />
                  ) : null}
                  <div className="hist-acciones">
                    <button type="button" className="cmp-btn mini" onClick={moverSeleccion} disabled={histOcupado || !destino}>
                      Mover
                    </button>
                    {!confirmaBorrar ? (
                      <button type="button" className="cmp-btn sec peligro mini" onClick={() => setConfirmaBorrar(true)} disabled={histOcupado}>
                        Borrar…
                      </button>
                    ) : null}
                  </div>
                  {confirmaBorrar ? (
                    <div className="hist-peligro" role="alert">
                      ¿Borrar {seleccion.length === 1 ? "esta búsqueda guardada" : `estas ${seleccion.length} búsquedas guardadas`}? No se puede deshacer.
                      <div className="hist-acciones" style={{ marginTop: 8 }}>
                        <button type="button" className="cmp-btn peligro mini" onClick={borrarSeleccion} disabled={histOcupado}>
                          {histOcupado ? "Borrando…" : "Sí, borrar"}
                        </button>
                        <button type="button" className="cmp-btn sec mini" onClick={() => setConfirmaBorrar(false)} disabled={histOcupado}>
                          Cancelar
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
              )}
              {histError ? <div className="cmp-error" role="alert">{histError}</div> : null}

              {secciones.map(({ grupo, items }) => {
                const plegado = !!plegados[grupo];
                const todas = items.every((h) => seleccion.includes(h.id));
                const algunas = !todas && items.some((h) => seleccion.includes(h.id));
                const nombreSeccion = grupo || "Sin grupo";
                return (
                  <div key={grupo || "__sin"} className="hist-grupo">
                    {hayGrupos ? (
                      <div className="hist-grupo-cab">
                        <input
                          type="checkbox"
                          className="hist-chk"
                          checked={todas}
                          ref={(el) => { if (el) el.indeterminate = algunas; }}
                          onChange={() => alternarSeccion(items)}
                          aria-label={`Seleccionar todas las búsquedas de ${nombreSeccion}`}
                        />
                        {renombrando && renombrando.grupo === grupo && grupo ? (
                          <>
                            <input
                              type="text"
                              value={renombrando.valor}
                              maxLength={60}
                              autoFocus
                              aria-label={`Nuevo nombre para el grupo ${grupo}`}
                              onChange={(e) => setRenombrando({ grupo, valor: e.target.value })}
                              onKeyDown={(e) => { if (e.key === "Enter") renombrarGrupo(); if (e.key === "Escape") setRenombrando(null); }}
                              style={{ padding: "4px 6px", fontSize: 13 }}
                            />
                            <button type="button" className="hist-link" onClick={renombrarGrupo} disabled={histOcupado}>Guardar</button>
                            <button type="button" className="hist-link" onClick={() => setRenombrando(null)}>Cancelar</button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              className="hist-plegar"
                              aria-expanded={!plegado}
                              onClick={() => setPlegados((p) => ({ ...p, [grupo]: !p[grupo] }))}
                            >
                              {plegado ? "▸" : "▾"} {nombreSeccion} <span>({items.length})</span>
                            </button>
                            {grupo ? (
                              <button type="button" className="hist-link" onClick={() => setRenombrando({ grupo, valor: grupo })}>
                                Renombrar
                              </button>
                            ) : null}
                          </>
                        )}
                      </div>
                    ) : null}
                    {plegado
                      ? null
                      : items.map((h) => {
                          const p = h.data?.parametros || {};
                          const med = h.data?.resultado?.estadisticas?.mediana_usd_m2;
                          const medPrecio = h.data?.resultado?.estadisticas?.precio?.mediana;
                          const marcada = seleccion.includes(h.id);
                          const etiqueta = `${p.zona || "Sin zona"} ${p.tipo || ""}, ${fmtFecha(h.created_at)}`;
                          return (
                            <div key={h.id} className={"hist-item" + (marcada ? " sel" : "") + (h.id === abiertaId ? " abierta" : "")}>
                              <input
                                type="checkbox"
                                className="hist-chk"
                                checked={marcada}
                                onChange={() => alternarSel(h.id)}
                                aria-label={`Seleccionar la búsqueda ${etiqueta}`}
                              />
                              <button type="button" className="hist-abrir" onClick={() => abrirGuardada(h)}>
                                <b>{p.zona || "Sin zona"}</b> · {p.tipo || ""}
                                <div className="cmp-meta">
                                  {fmtFecha(h.created_at)}
                                  {med ? ` · mediana USD ${med.toLocaleString("es-AR")}/m²` : medPrecio ? ` · mediana precio USD ${medPrecio.toLocaleString("es-AR")}` : ""}
                                </div>
                              </button>
                            </div>
                          );
                        })}
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>

        {/* ── Resultados ── */}
        <div>
          {!resultado ? (
            <div className="cmp-panel cmp-vacio">
              Completá la zona y buscá para ver los avisos comparables.
              <br />
              Cuanto más parecidos sean el tipo, la superficie y los ambientes, mejor la referencia.
            </div>
          ) : (
            <>
              {resultado.notas ? <div className="cmp-nota">{resultado.notas}</div> : null}

              {resultado.verificacion && resultado.verificacion.modo !== "off" ? (
                <div className="cmp-nota" role="status">
                  <b>Links verificados:</b> {resultado.verificacion.verificados} {resultado.verificacion.verificados === 1 ? "aviso" : "avisos"}.
                  {resultado.verificacion.modo === "estricto"
                    ? " Solo se muestran avisos cuyo link se abrió y mostró el precio y otros datos del aviso."
                    : " Un aviso verificado muestra los datos que dice su propia página."}
                  {resultado.verificacion.sin_verificar > 0
                    ? ` ${resultado.verificacion.sin_verificar} ${resultado.verificacion.sin_verificar === 1 ? "aviso quedó" : "avisos quedaron"} sin verificar porque el portal no dejó leer la página: se muestran marcados, con los datos de la búsqueda sin confirmar, y no entran en las estadísticas.`
                    : ""}
                  {resultado.verificacion.de_listados && (resultado.verificacion.de_listados.avisos_leidos > 0 || resultado.verificacion.de_listados.ilegibles > 0)
                    ? ` Además se leyeron ${resultado.verificacion.de_listados.avisos_leidos} avisos directamente de su página${resultado.verificacion.de_listados.ilegibles > 0 ? ` (otros ${resultado.verificacion.de_listados.ilegibles} no se pudieron leer y no se muestran)` : ""}.`
                    : ""}
                  {resultado.verificacion.descartados > 0 ? (
                    <details style={{ marginTop: 6 }}>
                      <summary style={{ cursor: "pointer" }}>
                        Descartados: {resultado.verificacion.descartados}. Ver motivos
                      </summary>
                      <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
                        {(resultado.verificacion.lista || []).map((d, i) => (
                          <li key={i}>
                            {d.link && urlSegura(d.link) ? (
                              <a href={urlSegura(d.link)} target="_blank" rel="noopener noreferrer">{d.titulo}</a>
                            ) : (
                              d.titulo
                            )}
                            {d.fuente ? ` (${d.fuente})` : ""}: {d.motivo}
                          </li>
                        ))}
                      </ul>
                    </details>
                  ) : null}
                </div>
              ) : null}

              {resultado.desde_cache || resultado.consumo ? (
                <p className="cmp-meta" style={{ margin: "0 0 12px" }}>
                  {resultado.desde_cache ? (
                    <>
                      Resultado guardado de hace {resultado.cache_edad_min < 1 ? "menos de un minuto" : `${resultado.cache_edad_min} min`}: no gastó crédito.{" "}
                      <button type="button" className="hist-link" onClick={buscarDeNuevo} disabled={cargando}>Buscar de nuevo</button>
                    </>
                  ) : resultado.consumo ? (
                    <>
                      Consumo de esta búsqueda: {resultado.consumo.costo_usd != null ? `unos USD ${resultado.consumo.costo_usd.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 3 })}` : "costo no estimado"}
                      {" "}({Math.round((resultado.consumo.tokens_entrada + resultado.consumo.tokens_salida) / 1000)} mil tokens, {resultado.consumo.busquedas_web} búsquedas web).
                    </>
                  ) : null}
                </p>
              ) : null}

              {est ? (
                <div className="cmp-dos">
                  <div className="cmp-panel cmp-est">
                    <h2>Valor por m²</h2>
                    {est.mediana_usd_m2 != null ? (
                      <>
                        <div className="cmp-bloque">
                          <div className="cmp-big">{fmtUsd(est.mediana_usd_m2)}</div>
                          <div className="cmp-big-label">mediana por m² · {est.cantidad_usada} {est.cantidad_usada === 1 ? "aviso" : "avisos"}</div>
                        </div>
                        <RangoUsdM2 est={est} propio={propio?.usdM2} />
                        {propio ? (
                          <div className="cmp-vs">
                            Tu propiedad está publicada a <b>{fmtUsd(propio.usdM2)}/m²</b>, un{" "}
                            <b>{Math.abs(Math.round(propio.dif * 100))}%</b>{" "}
                            {propio.dif >= 0 ? "por encima" : "por debajo"} de la mediana de la zona.
                          </div>
                        ) : null}
                        <div className="cmp-stats">
                          <div className="cmp-stat"><b>{fmtUsd(est.promedio_usd_m2)}</b><span>Promedio por m²</span></div>
                          <div className="cmp-stat"><b>{fmtUsd(est.p25_usd_m2)} a {fmtUsd(est.p75_usd_m2).replace("USD ", "")}</b><span>Rango central (25% a 75%)</span></div>
                          <div className="cmp-stat"><b>{fmtUsd(est.min_usd_m2)} a {fmtUsd(est.max_usd_m2).replace("USD ", "")}</b><span>Mínimo y máximo</span></div>
                          <div className="cmp-stat"><b>{est.cantidad_usada} de {est.cantidad_total}</b><span>Avisos usados en el cálculo</span></div>
                        </div>
                        <p className="cmp-meta" style={{ margin: "12px 0 0" }}>
                          Solo entran los avisos que publican la superficie cubierta. Se usan todas las superficies que traiga cada aviso.
                        </p>
                      </>
                    ) : (
                      <div className="cmp-nota">
                        No se pudo calcular el valor por m²: ningún aviso publica la superficie cubierta.
                        Mirá el precio publicado, que sí se calcula con todos los avisos en dólares.
                      </div>
                    )}
                  </div>

                  <div className="cmp-panel cmp-est">
                    <h2>Precio publicado</h2>
                    {est.precio ? (
                      <>
                        <div className="cmp-bloque">
                          <div className="cmp-big">{fmtUsd(est.precio.mediana)}</div>
                          <div className="cmp-big-label">mediana del precio · {est.precio.cantidad_usada} {est.precio.cantidad_usada === 1 ? "aviso" : "avisos"}</div>
                        </div>
                        <RangoUsdM2
                          est={{
                            min_usd_m2: est.precio.min, max_usd_m2: est.precio.max,
                            p25_usd_m2: est.precio.p25, p75_usd_m2: est.precio.p75, mediana_usd_m2: est.precio.mediana,
                          }}
                          propio={propioPrecio?.precio}
                          unidad="precio publicado en USD"
                        />
                        {propioPrecio ? (
                          <div className="cmp-vs">
                            Tu propiedad está publicada a <b>{fmtUsd(propioPrecio.precio)}</b>, un{" "}
                            <b>{Math.abs(Math.round(propioPrecio.dif * 100))}%</b>{" "}
                            {propioPrecio.dif >= 0 ? "por encima" : "por debajo"} de la mediana de los precios. Es una referencia: no ajusta por superficie.
                          </div>
                        ) : null}
                        <div className="cmp-stats">
                          <div className="cmp-stat"><b>{fmtUsd(est.precio.promedio)}</b><span>Promedio</span></div>
                          <div className="cmp-stat"><b>{fmtUsd(est.precio.p25)} a {fmtUsd(est.precio.p75).replace("USD ", "")}</b><span>Rango central (25% a 75%)</span></div>
                          <div className="cmp-stat"><b>{fmtUsd(est.precio.min)} a {fmtUsd(est.precio.max).replace("USD ", "")}</b><span>Mínimo y máximo</span></div>
                          <div className="cmp-stat"><b>{est.precio.cantidad_usada} de {est.cantidad_total}</b><span>Avisos con precio en USD</span></div>
                        </div>
                        <p className="cmp-meta" style={{ margin: "12px 0 0" }}>
                          Entran todos los avisos con precio en dólares, tengan o no superficie publicada.
                        </p>
                      </>
                    ) : (
                      <div className="cmp-nota">No hay avisos con precio en dólares para calcular estadísticas del precio publicado.</div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="cmp-nota">
                  {resultado.avisos.length === 0 && (resultado.verificacion?.descartados > 0 || resultado.verificacion?.de_listados?.ilegibles > 0)
                    ? "No quedó ningún aviso con link real y datos comprobables. Mirá los motivos más arriba: si el portal bloquea la lectura automática, probá con otra zona o cargá a mano los comparables que conozcas."
                    : "No hay avisos en dólares para calcular estadísticas. Revisá la tabla y probá con una zona más amplia."}
                </div>
              )}

              {/* ── Mapa ── */}
              {filas.length > 0 ? (
                <div className="cmp-panel cmp-mapa-panel">
                  <h2>Mapa</h2>
                  <div className="cmp-toggles">
                    <label className={"cmp-check" + (propiaGeo ? "" : " off")}>
                      <input type="checkbox" checked={mostrarCirculos && !!propiaGeo} disabled={!propiaGeo} onChange={(e) => setMostrarCirculos(e.target.checked)} />
                      Círculos de 500 m y 1 km
                    </label>
                    <label className="cmp-check">
                      <input type="checkbox" checked={mostrarPois} disabled={!centroMapa} onChange={(e) => setMostrarPois(e.target.checked)} />
                      Puntos de interés cercanos
                    </label>
                    <label className="cmp-check">
                      <input type="checkbox" checked={soloEnCalculo} onChange={(e) => setSoloEnCalculo(e.target.checked)} />
                      Ocultar avisos fuera del cálculo
                    </label>
                    {propiaGeo ? (
                      <button className="cmp-btn sec mini" onClick={() => setOrdenMapa((o) => ({ accion: "centrar", n: o.n + 1 }))}>Centrar en mi propiedad</button>
                    ) : null}
                    <button className="cmp-btn sec mini" onClick={() => setOrdenMapa((o) => ({ accion: "todos", n: o.n + 1 }))}>Ver todos los avisos</button>
                  </div>

                  <MapaComparables
                    centro={centroMapa}
                    propia={propiaMapa}
                    puntos={puntosMapa}
                    pois={poisVisibles}
                    circulos={mostrarCirculos && !!propiaGeo}
                    resetKey={mapaKey}
                    orden={ordenMapa}
                  />

                  <div className="cmp-leyenda" aria-label="Leyenda del mapa">
                    {propiaGeo ? <span><b style={{ color: COLORES.propia }}>★</b> Tu propiedad</span> : null}
                    {["barato", "enLinea", "caro", "sinDato"].filter((k) => clasesUsadas.includes(COLORES[k])).map((k) => (
                      <span key={k}><i className="cmp-chip" style={{ background: COLORES[k] }} />{ETIQUETA_CLASE[k]}</span>
                    ))}
                    {cuentaPrecision.zona ? <span><i className="cmp-chip aprox" />Borde punteado: ubicación aproximada (zona)</span> : null}
                    {mostrarPois && poisEstado === "ok" ? (
                      <span>{Object.entries(POI_TIPOS).map(([k, t]) => `${t.letra} ${t.nombre}`).join(" · ")}</span>
                    ) : null}
                  </div>

                  <p className="cmp-estado" role="status">
                    {geoEstado.cargando
                      ? `Ubicando avisos en el mapa… ${geoEstado.hechos} de ${geoEstado.total}`
                      : geoEstado.error
                        ? `No se pudieron ubicar todos los avisos: ${geoEstado.error}`
                        : `Ubicados ${filas.length - sinUbicar} de ${filas.length} avisos` +
                          (cuentaPrecision.exacta || cuentaPrecision.calle || cuentaPrecision.zona
                            ? ` (${cuentaPrecision.exacta || 0} exactos, ${cuentaPrecision.calle || 0} por calle, ${cuentaPrecision.zona || 0} por zona).`
                            : ".") +
                          (sinUbicar ? ` ${sinUbicar} no aparecen en el mapa: ${filas.filter((f) => f.ubicEstado === "no_publicada").length} no publican ubicación y ${filas.filter((f) => f.ubicEstado === "no_ubicada").length} no se pudieron ubicar (el detalle está en la tabla).` : "")}
                    {" "}La mayoría de los portales no publica la dirección exacta, por eso muchos pines marcan la zona y no la puerta de la propiedad.
                    {propiedadId && !propiaGeo && !geoEstado.cargando ? " No se pudo ubicar tu propiedad: el mapa se centra en la zona." : ""}
                    {mostrarPois && poisEstado === "cargando" ? " Cargando puntos de interés…" : ""}
                    {mostrarPois && poisEstado === "error" ? " No se pudieron cargar los puntos de interés. Desactivá y volvé a activar la opción para reintentar." : ""}
                  </p>
                </div>
              ) : null}

              <div className="cmp-acciones" style={{ margin: "0 0 8px" }}>
                <span className="cmp-meta">
                  {filas.length} avisos · {filas.filter((f) => f.enCalculo).length} usados en el cálculo
                  {cantIncompletos ? ` · ${cantIncompletos} con datos faltantes` : ""}
                </span>
                <button className="cmp-btn sec mini" onClick={() => setFormVisible((v) => !v)}>
                  {formVisible ? "Ver tabla a todo el ancho" : "Mostrar formulario"}
                </button>
                {cantIncompletos ? (
                  <label className="cmp-chk">
                    <input type="checkbox" checked={soloIncompletos} onChange={(e) => setSoloIncompletos(e.target.checked)} />
                    Solo avisos con datos faltantes
                  </label>
                ) : null}
                <button
                  className="cmp-btn sec mini"
                  onClick={abrirAlta}
                  disabled={!puedeCompletar || agregando}
                  title={!puedeCompletar ? "Guardá la búsqueda para agregar avisos" : "Sumar un aviso que cargás vos"}
                >
                  Agregar aviso a mano
                </button>
                {marcados.length ? (
                  <>
                    <button className="cmp-btn sec peligro mini" onClick={() => setConfirmaEliminar(marcados)} disabled={!puedeCompletar || eliminando}>
                      Eliminar marcados ({marcados.length})
                    </button>
                    <button className="cmp-btn sec mini" onClick={() => setMarcados([])} disabled={eliminando}>Quitar marcas</button>
                  </>
                ) : null}
                {cantIncompletos && idsParaCompletar.length && !confirmaMasivo ? (
                  <button className="cmp-btn sec mini" onClick={() => setConfirmaMasivo(true)} disabled={!puedeCompletar || masivoOcupado}>
                    {masivoOcupado ? "Leyendo páginas…" : "Completar datos desde las páginas"}
                  </button>
                ) : null}
              </div>
              {confirmaMasivo ? (
                <div className="cmp-nota" role="alertdialog" aria-label="Confirmar lectura de páginas">
                  Se van a volver a leer hasta {Math.min(12, idsParaCompletar.length)} páginas de avisos (de {idsParaCompletar.length} con datos faltantes).
                  No gasta tokens de la API, pero cuenta para el límite de lecturas por hora. Los datos cargados a mano no se pisan.
                  <div className="cmp-acciones" style={{ margin: "8px 0 0" }}>
                    <button className="cmp-btn mini" onClick={completarMasivo}>Leer páginas</button>
                    <button className="cmp-btn sec mini" onClick={() => setConfirmaMasivo(false)}>Cancelar</button>
                  </div>
                </div>
              ) : null}
              {masivoMsg ? <div className="cmp-nota" role="status">{masivoMsg}</div> : null}
              {confirmaEliminar ? (
                <div className="cmp-nota" role="alertdialog" aria-label="Confirmar la eliminación de avisos">
                  Vas a eliminar {confirmaEliminar.length} {confirmaEliminar.length === 1 ? "aviso" : "avisos"} de esta búsqueda guardada:{" "}
                  {confirmaEliminar
                    .map((id) => filas.find((f) => f.id === id))
                    .filter(Boolean)
                    .map((f) => `${f.n}. ${String(f.titulo).slice(0, 50)}`)
                    .join(" · ")}
                  . Las estadísticas se recalculan sin ellos y, si ampliás la búsqueda, no vuelven a aparecer. No se puede deshacer.
                  <div className="cmp-acciones" style={{ margin: "8px 0 0" }}>
                    <button className="cmp-btn peligro mini" onClick={() => eliminarAvisos(confirmaEliminar)} disabled={eliminando}>
                      {eliminando ? "Eliminando…" : "Sí, eliminar"}
                    </button>
                    <button className="cmp-btn sec mini" onClick={() => setConfirmaEliminar(null)} disabled={eliminando}>Cancelar</button>
                  </div>
                </div>
              ) : null}
              {elimMsg ? <div className={"cmp-msg " + (elimMsg.startsWith("No se pudo") ? "error" : "ok")} role="status">{elimMsg}</div> : null}
              {altaMsg ? <div className="cmp-msg ok" role="status">{altaMsg}</div> : null}
              {agregando ? (
                <FormularioAlta
                  valores={alta}
                  onCambio={(k, v) => setAlta((x) => ({ ...x, [k]: v }))}
                  onGuardar={guardarAlta}
                  onCancelar={() => { setAgregando(false); setAltaError(""); }}
                  guardando={guardandoAlta}
                  error={altaError}
                />
              ) : null}
              {!puedeCompletar && !guardado ? (
                <p className="cmp-meta">Para completar, corregir, agregar o eliminar avisos, primero guardá la búsqueda: los cambios se guardan en ella.</p>
              ) : null}
              <p className="cmp-tabla-nota">Si la tabla no entra en la pantalla, deslizá hacia los costados. El botón de la publicación queda siempre visible a la derecha.</p>
              <div className="cmp-tabla-wrap">
                {filasOrdenadas.length === 0 ? (
                  <div className="cmp-vacio">No se encontraron avisos. Probá con otra zona o con menos filtros.</div>
                ) : filasVista.length === 0 ? (
                  <div className="cmp-vacio">Ningún aviso tiene datos faltantes.</div>
                ) : (
                  <table>
                    <thead>
                      <tr>
                        <th className="centro"><button onClick={() => cambiarOrden("n")}>N°{flechaOrden("n")}</button></th>
                        <th>Aviso</th>
                        <th className="num"><button onClick={() => cambiarOrden("precio")}>Precio{flechaOrden("precio")}</button></th>
                        <th className="num"><button onClick={() => cambiarOrden("m2_totales")}>Superficie{flechaOrden("m2_totales")}</button></th>
                        <th className="num"><button onClick={() => cambiarOrden("usd_m2")}>USD/m²{flechaOrden("usd_m2")}</button></th>
                        <th className="num">Amb.</th>
                        <th className="num">Dorm.</th>
                        <th className="num">Baños</th>
                        <th className="num">Coch.</th>
                        {propiaGeo ? <th className="num"><button onClick={() => cambiarOrden("distanciaKm")}>Dist.{flechaOrden("distanciaKm")}</button></th> : null}
                        <th>Antigüedad</th>
                        <th className="centro fija">Publicación</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filasVista.map((a) => {
                        const href = urlSegura(a.link);
                        const ncols = 12 + (propiaGeo ? 1 : 0);
                        const puedeEsteAviso = puedeCompletar && idDelServidor(a);
                        const enPanel = panel && panel.id === a.id ? panel.modo : null;
                        const msg = msgAviso[a.id];
                        return (
                          <Fragment key={a.id}>
                          <tr className={[a.atipico ? "atipico" : "", a.verificacion && a.verificacion.estado !== "verificado" && !a.confirmado_a_mano ? "sinverif" : ""].filter(Boolean).join(" ")}>
                            <td className="centro">
                              <span className="cmp-n">{a.n}</span>
                              {puedeEsteAviso ? (
                                <label className="cmp-sel" title="Marcar para eliminar">
                                  <input
                                    type="checkbox"
                                    checked={marcados.includes(a.id)}
                                    onChange={() => alternarMarcado(a.id)}
                                    aria-label={`Marcar el aviso ${a.n} para eliminarlo`}
                                  />
                                </label>
                              ) : null}
                            </td>
                            <td className="aviso-col">
                              <div className="cmp-tit">{a.titulo}</div>
                              <div className="cmp-meta">
                                {[a.ubicacion || (a.ubicEstado === "no_publicada" ? "Ubicación no publicada" : ""), a.fuente].filter(Boolean).join(" · ")}
                              </div>
                              <div>
                                {textoUbicacion(a.ubicEstado) ? <span className="cmp-tag ubic">{textoUbicacion(a.ubicEstado)}</span> : null}
                                {(a.caracteristicas || []).map((c, j) => (
                                  <span key={j} className="cmp-tag">{c}</span>
                                ))}
                                {a.verificacion?.estado === "verificado" ? <span className="cmp-tag">Link verificado</span> : null}
                                {a.solo_pagina ? <span className="cmp-tag">Leído de la página</span> : null}
                                {a.verificacion && a.verificacion.estado !== "verificado" && a.verificacion.motivo ? (
                                  <span className="cmp-tag warn">Sin verificar: {a.verificacion.motivo}. Datos de la búsqueda, sin confirmar en el aviso</span>
                                ) : null}
                                {a.atipico ? <span className="cmp-tag warn">Muy fuera de la zona, no entra en el cálculo</span> : null}
                                {a.flags.filter((f) => f !== "sin_link" && f !== "no_verificado" && FLAG_TEXTO[f]).map((f) => (
                                  <span key={f} className="cmp-tag warn">{FLAG_TEXTO[f]}</span>
                                ))}
                                {!href ? (
                                  <span className="cmp-tag warn">
                                    {a.motivo_sin_link ? `Sin link directo (${a.motivo_sin_link}). ` : "Sin link directo del aviso. "}El botón lo busca en Google
                                  </span>
                                ) : null}
                              </div>
                              <div>
                                {a.agregado_a_mano ? <span className="cmp-tag ok">Agregado a mano</span> : a.editado_a_mano ? <span className="cmp-tag ok">Cargado a mano</span> : null}
                                {a.confirmado_a_mano && !a.agregado_a_mano ? <span className="cmp-tag ok">Datos confirmados a mano</span> : null}
                                {a.completitud != null ? (
                                  <span className="cmp-tag">{a.completitud >= 100 ? "Ficha completa" : `Ficha al ${a.completitud}%`}</span>
                                ) : null}
                                {faltantesTexto(a) ? <span className="cmp-tag warn">Faltan: {faltantesTexto(a)}</span> : null}
                              </div>
                              {fichaTexto(a) ? <div className="cmp-ficha">{fichaTexto(a)}</div> : null}
                              <div className="cmp-acc-aviso">
                                <button
                                  className="cmp-btn sec mini"
                                  onClick={() => releerAviso(a)}
                                  disabled={!puedeEsteAviso || !href || !!completando[a.id]}
                                  title={!puedeCompletar ? "Guardá la búsqueda para completar datos" : !href ? "El aviso no tiene link" : "Vuelve a leer la página del aviso"}
                                >
                                  {completando[a.id] ? "Leyendo…" : "Releer página"}
                                </button>
                                <button className="cmp-btn sec mini" onClick={() => abrirPanel(a, "texto")} disabled={!puedeEsteAviso} title={!puedeCompletar ? "Guardá la búsqueda para completar datos" : "Pegá el texto de la publicación"}>
                                  Pegar texto
                                </button>
                                <button className="cmp-btn sec mini" onClick={() => abrirPanel(a, "manual")} disabled={!puedeEsteAviso} title={!puedeCompletar ? "Guardá la búsqueda para completar datos" : "Cargar o corregir datos a mano"}>
                                  Editar datos
                                </button>
                                <button className="cmp-btn sec peligro mini" onClick={() => abrirPanel(a, "eliminar")} disabled={!puedeEsteAviso} title={!puedeCompletar ? "Guardá la búsqueda para eliminar avisos" : "Eliminar este aviso de la búsqueda guardada"}>
                                  Eliminar
                                </button>
                              </div>
                              {msg ? <div className={"cmp-msg " + msg.tipo} role="status">{msg.texto}</div> : null}
                              {Object.keys(a.origen_campos || {}).length ? (
                                <details className="cmp-evid">
                                  <summary>Origen de los datos</summary>
                                  <ul>
                                    {Object.entries(a.origen_campos || {}).map(([k, o]) => (
                                      <li key={k}><b>{NOMBRE_CAMPO[k] || k}:</b> {ORIGEN_TEXTO[o] || o}{a.originales && k in a.originales ? ` (la página decía ${valorTexto(k, a.originales[k])})` : ""}</li>
                                    ))}
                                  </ul>
                                </details>
                              ) : null}
                              {a.evidencia?.length ? (
                                <details className="cmp-evid">
                                  <summary>Qué dice la página</summary>
                                  <ul>
                                    {a.evidencia.map((e, j) => (
                                      <li key={j}><b>{NOMBRE_CAMPO[e.campo] || e.campo}:</b> «{e.texto}»</li>
                                    ))}
                                  </ul>
                                </details>
                              ) : null}
                            </td>
                            <td className="num">{fmtPrecio(a.precio, a.moneda)}</td>
                            <td className="num">
                              {fmtM2(a.m2_totales)}
                              {a.m2_cubiertos ? <div className="cmp-meta">{fmtM2(a.m2_cubiertos)} cub.</div> : null}
                            </td>
                            <td className="num">
                              <b>{a.usd_m2 ? a.usd_m2.toLocaleString("es-AR") : "—"}</b>
                              {textoBase(a) ? (
                                <div className="cmp-meta cmp-base" title={textoBase(a)}>
                                  {a.base_m2 === "homologada" ? "s/ " + Math.round(a.m2_homologados).toLocaleString("es-AR") + " m² homolog."
                                    : a.base_m2 === "terreno" ? "s/ terreno"
                                    : "s/ cubierta (parcial)"}
                                </div>
                              ) : null}
                            </td>
                            <td className="num">{a.ambientes ?? "—"}</td>
                            <td className="num">{a.dormitorios ?? "—"}</td>
                            <td className="num">{a.banos ?? "—"}</td>
                            <td className="num">{a.estacionamiento ?? "—"}</td>
                            {propiaGeo ? <td className="num">{fmtDist(a.distanciaKm)}</td> : null}
                            <td className="ant-col">{a.antiguedad || "—"}</td>
                            <td className="centro fija">
                              {href ? (
                                <a className="cmp-abrir" href={href} target="_blank" rel="noopener noreferrer" aria-label={`Abrir el aviso ${a.n} en una pestaña nueva`}>
                                  Abrir aviso
                                </a>
                              ) : (
                                <a className="cmp-abrir busca" href={urlBusquedaAviso(a)} target="_blank" rel="noopener noreferrer" aria-label={`Buscar el aviso ${a.n} en Google, en una pestaña nueva`}>
                                  Buscar aviso
                                </a>
                              )}
                            </td>
                          </tr>
                          {enPanel ? (
                            <tr className="cmp-fila-panel">
                              <td colSpan={ncols}>
                                {enPanel === "eliminar" ? (
                                  <div className="cmp-panel-ed">
                                    <b>¿Eliminar el aviso {a.n} de esta búsqueda?</b>
                                    <p className="cmp-meta">
                                      «{a.titulo}». Se borra de la búsqueda guardada y las estadísticas se recalculan sin él. No se puede deshacer
                                      {a.agregado_a_mano ? "." : "; si ampliás la búsqueda, tampoco vuelve a aparecer."}
                                    </p>
                                    <div className="cmp-acciones" style={{ margin: "8px 0 0" }}>
                                      <button className="cmp-btn peligro mini" onClick={() => eliminarAvisos([a.id])} disabled={eliminando}>
                                        {eliminando ? "Eliminando…" : "Sí, eliminar"}
                                      </button>
                                      <button className="cmp-btn sec mini" onClick={() => setPanel(null)} disabled={eliminando}>Cancelar</button>
                                    </div>
                                  </div>
                                ) : enPanel === "texto" ? (
                                  <div className="cmp-panel-ed">
                                    <b>Pegar el texto de la publicación (aviso {a.n})</b>
                                    <p className="cmp-meta">
                                      Abrí el aviso, copiá la ficha (superficies, dormitorios, baños, antigüedad, estado…) y pegala acá. Solo se toma lo que el
                                      texto dice con su rótulo; lo que no figura queda vacío. Los datos cargados a mano no se pisan. No gasta tokens.
                                    </p>
                                    <textarea
                                      rows={6}
                                      value={textoPegado}
                                      onChange={(e) => setTextoPegado(e.target.value)}
                                      placeholder={"Ejemplo:\n145 m² cub.\n3 dormitorios\n2 baños\nAntigüedad: 5 años\nEstado: Muy bueno"}
                                      aria-label="Texto de la publicación"
                                    />
                                    <div className="cmp-acciones" style={{ margin: "8px 0 0" }}>
                                      <button className="cmp-btn mini" onClick={() => leerTextoPegado(a)} disabled={guardandoAviso || textoPegado.trim().length < 20}>
                                        {guardandoAviso ? "Leyendo…" : "Leer el texto"}
                                      </button>
                                      <button className="cmp-btn sec mini" onClick={() => setPanel(null)} disabled={guardandoAviso}>Cancelar</button>
                                      {textoPegado.trim().length < 20 ? <span className="cmp-meta">Pegá al menos 20 caracteres.</span> : null}
                                    </div>
                                  </div>
                                ) : (
                                  <div className="cmp-panel-ed">
                                    <b>Cargar o corregir datos a mano (aviso {a.n})</b>
                                    <p className="cmp-meta">
                                      Se guardan solo los casilleros que cambies y quedan marcados «cargado a mano», con el valor de la página a la vista.
                                      Un casillero vacío borra el dato. Si dejás el aviso sin una superficie cubierta, no se calcula el USD/m².
                                    </p>
                                    {GRUPOS_EDICION.map((g) => (
                                      <fieldset key={g.titulo} className="cmp-grupo-ed">
                                        <legend>{g.titulo}</legend>
                                        <div className="cmp-form-grid">
                                          {g.campos.map((c) => {
                                            const orig = a.originales && c.k in a.originales ? a.originales[c.k] : null;
                                            return (
                                              <label key={c.k} className="cmp-field-ed">
                                                <span>{c.et}</span>
                                                {c.tipo === "moneda" ? (
                                                  <select value={edicion[c.k] ?? ""} onChange={(e) => setEdicion((x) => ({ ...x, [c.k]: e.target.value }))}>
                                                    <option value="">—</option>
                                                    <option value="USD">USD</option>
                                                    <option value="ARS">ARS (pesos)</option>
                                                  </select>
                                                ) : (
                                                  <input
                                                    type="text"
                                                    inputMode={c.tipo === "texto" ? "text" : "decimal"}
                                                    value={edicion[c.k] ?? ""}
                                                    onChange={(e) => setEdicion((x) => ({ ...x, [c.k]: e.target.value }))}
                                                  />
                                                )}
                                                {orig != null ? <small>La página decía: {valorTexto(c.k, orig)}</small> : null}
                                                {a.origen_campos?.[c.k === "expensas_monto" || c.k === "expensas_moneda" ? "expensas" : c.k] === "manual" ? <small>Cargado a mano</small> : null}
                                              </label>
                                            );
                                          })}
                                        </div>
                                      </fieldset>
                                    ))}
                                    <label className="cmp-chk">
                                      <input type="checkbox" checked={confirmarEd} onChange={(e) => setConfirmarEd(e.target.checked)} />
                                      Confirmo estos datos: revisé el aviso y están bien (habilita contarlo en las estadísticas aunque no se haya podido verificar su link)
                                    </label>
                                    <div className="cmp-acciones" style={{ margin: "8px 0 0" }}>
                                      <button className="cmp-btn mini" onClick={() => guardarEdicion(a)} disabled={guardandoAviso}>
                                        {guardandoAviso ? "Guardando…" : "Guardar cambios"}
                                      </button>
                                      <button className="cmp-btn sec mini" onClick={() => setPanel(null)} disabled={guardandoAviso}>Cancelar</button>
                                    </div>
                                  </div>
                                )}
                                {msg && msg.tipo === "error" ? <div className="cmp-msg error" role="alert">{msg.texto}</div> : null}
                              </td>
                            </tr>
                          ) : null}
                          </Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>

              <div className="cmp-acciones">
                <button className="cmp-btn" onClick={guardar} disabled={guardando || guardado}>
                  {guardando ? "Guardando…" : "Guardar búsqueda"}
                </button>
                <button className="cmp-btn sec" onClick={buscar} disabled={ocupado}>Actualizar búsqueda</button>
                {resultado.hay_mas && filas.length < MAX_AVISOS_TOTAL ? (
                  <button className="cmp-btn sec" onClick={ampliar} disabled={ocupado}>
                    {ampliando ? (<>Buscando más avisos…</>) : "Ampliar búsqueda (hasta 20 avisos más)"}
                  </button>
                ) : null}
                <button className="cmp-btn sec" onClick={() => exportar("pdf")} disabled={!!exportando || geoEstado.cargando}>
                  {exportando === "pdf" ? "Generando PDF…" : "Exportar PDF"}
                </button>
                <button className="cmp-btn sec" onClick={() => exportar("excel")} disabled={!!exportando || geoEstado.cargando}>
                  {exportando === "excel" ? "Generando Excel…" : "Exportar Excel"}
                </button>
                {guardado ? <span className="cmp-ok">Búsqueda guardada</span> : null}
              </div>
              {geoEstado.cargando ? (
                <p className="cmp-meta">Para exportar, esperá a que termine de ubicar los avisos en el mapa.</p>
              ) : null}
              {filas.length >= MAX_AVISOS_TOTAL ? (
                <p className="cmp-meta">Llegaste al máximo de {MAX_AVISOS_TOTAL} avisos por búsqueda.</p>
              ) : null}
              {avisoExport ? <div className="cmp-nota" role="status">{avisoExport}</div> : null}

              <p className="cmp-meta">
                Datos tomados de avisos publicados en la web. Los precios son de oferta, no de cierre, y
                pueden estar desactualizados. Verificá los avisos clave antes de usarlos en un informe.
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
