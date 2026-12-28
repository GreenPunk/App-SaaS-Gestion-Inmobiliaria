// ─────────────────────────────────────────────────────────────
// comparablesGeo — utilidades de mapa del módulo Comparables
// (sin React). Se usa desde ModuloComparables.jsx, MapaComparables.jsx
// y comparablesExport.js.
// ─────────────────────────────────────────────────────────────

export const COLORES = {
  barato: "#2F6B4F",
  enLinea: "#B7791F",
  caro: "#B3261E",
  sinDato: "#8C817B",
  propia: "#413529",
};

export const ETIQUETA_CLASE = {
  barato: "Debajo de la mediana (10% o más)",
  enLinea: "Cerca de la mediana (±10%)",
  caro: "Encima de la mediana (10% o más)",
  sinDato: "Sin USD/m² (fuera del cálculo)",
};

export const ETIQUETA_PRECISION = {
  exacta: "Ubicación exacta",
  calle: "Calle, sin altura",
  zona: "Zona aproximada",
};

export const POI_TIPOS = {
  escuela: { letra: "E", nombre: "Escuela o universidad" },
  salud: { letra: "S", nombre: "Salud" },
  compras: { letra: "C", nombre: "Supermercado o shopping" },
  tren: { letra: "T", nombre: "Estación de tren" },
  parque: { letra: "P", nombre: "Parque" },
};

// Compara el USD/m² de un aviso con la mediana de la zona
export function clasificar(usdM2, mediana) {
  if (!usdM2 || !mediana) return "sinDato";
  const pct = Math.round((usdM2 / mediana - 1) * 100); // el mismo porcentaje que se muestra en el popup
  return pct <= -10 ? "barato" : pct >= 10 ? "caro" : "enLinea";
}

export function coordValida(lat, lng) {
  return Number.isFinite(lat) && Number.isFinite(lng) && lat < -20 && lat > -56 && lng < -53 && lng > -74;
}

export function distanciaKm(a, b) {
  const R = 6371;
  const rad = (x) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export const fmtDist = (km) =>
  km == null ? "—" : km < 1 ? Math.round(km * 1000).toLocaleString("es-AR") + " m" : km.toFixed(1).replace(".", ",") + " km";

export const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Puntos con las mismas coordenadas (por ejemplo, varios avisos ubicados en el mismo barrio)
// se abren en anillos alrededor del punto, para que no queden uno encima de otro.
// Recibe [{ id, lat, lng, precision }] y devuelve { [id]: { lat, lng } }.
export function dispersar(puntos) {
  const grupos = new Map();
  for (const p of puntos) {
    const k = `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`;
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(p);
  }
  const out = {};
  for (const g of grupos.values()) {
    g.forEach((p, i) => {
      if (i === 0) {
        out[p.id] = { lat: p.lat, lng: p.lng };
        return;
      }
      const anillo = 1 + Math.floor((i - 1) / 6);
      const ang = (((i - 1) % 6) * 60 + (anillo - 1) * 30) * (Math.PI / 180);
      const metros = (p.precision === "zona" ? 180 : 40) * anillo;
      out[p.id] = {
        lat: p.lat + (metros * Math.sin(ang)) / 111320,
        lng: p.lng + (metros * Math.cos(ang)) / (111320 * Math.cos((p.lat * Math.PI) / 180)),
      };
    });
  }
  return out;
}

// ── Ubicar avisos: llama al backend de a lotes y va avisando ─────────────

export async function geocodificarLote({ apiUrl, tenantId, items, centro, onLote, cancelado }) {
  const TAM = 8;
  for (let i = 0; i < items.length; i += TAM) {
    if (cancelado?.()) return;
    const lote = items.slice(i, i + TAM);
    const c = typeof centro === "function" ? centro() : centro;
    try {
      const r = await fetch(`${apiUrl}/api/comparables/geocodificar`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tenant_id: tenantId, items: lote, centro: c || undefined }),
      });
      const json = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(json.error || "No se pudo ubicar en el mapa.");
      if (cancelado?.()) return;
      onLote(json.resultados || {}, Math.min(i + TAM, items.length), items.length, null);
    } catch (e) {
      onLote(null, i, items.length, e.message || "No se pudo ubicar en el mapa.");
      return;
    }
  }
}

// ── Puntos de interés (OpenStreetMap / Overpass) ─────────────

export async function buscarPois(centro, radio = 1500) {
  const a = `(around:${radio},${centro.lat},${centro.lng})`;
  const consulta = `[out:json][timeout:20];(
    nwr${a}["amenity"~"^(school|college|university|hospital|clinic)$"];
    nwr${a}["shop"~"^(supermarket|mall)$"];
    nwr${a}["railway"="station"];
    nwr${a}["leisure"="park"]["name"];
  );out center 120;`;
  const r = await fetch("https://overpass-api.de/api/interpreter", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: "data=" + encodeURIComponent(consulta),
  });
  if (!r.ok) throw new Error("No se pudieron cargar los puntos de interés.");
  const json = await r.json();
  const vistos = new Set();
  const out = [];
  for (const el of json.elements || []) {
    const t = el.tags || {};
    const lat = el.lat ?? el.center?.lat;
    const lng = el.lon ?? el.center?.lon;
    if (lat == null || lng == null) continue;
    let tipo = null;
    if (["school", "college", "university"].includes(t.amenity)) tipo = "escuela";
    else if (["hospital", "clinic"].includes(t.amenity)) tipo = "salud";
    else if (["supermarket", "mall"].includes(t.shop)) tipo = "compras";
    else if (t.railway === "station") tipo = "tren";
    else if (t.leisure === "park") tipo = "parque";
    if (!tipo) continue;
    const nombre = t.name || POI_TIPOS[tipo].nombre;
    const clave = `${tipo}|${nombre}`;
    if (vistos.has(clave)) continue;
    vistos.add(clave);
    out.push({ tipo, nombre, lat, lng });
  }
  return out.slice(0, 80);
}

// ── Mapa estático (imagen) para PDF y Excel ─────────────────
// Se arma sobre un canvas con los mosaicos de OpenStreetMap y se dibujan encima los
// mismos pines numerados que se ven en pantalla, así el número coincide con la tabla.

const TILE = 256;

function aPixel(lat, lng, z) {
  const n = TILE * 2 ** z;
  const s = Math.sin((lat * Math.PI) / 180);
  return { x: ((lng + 180) / 360) * n, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n };
}

function desplazar(lat, lng, metrosN, metrosE) {
  return { lat: lat + metrosN / 111320, lng: lng + metrosE / (111320 * Math.cos((lat * Math.PI) / 180)) };
}

function elegirZoom(centro, pts, ancho, alto, margen) {
  for (let z = 17; z >= 9; z--) {
    const c = aPixel(centro.lat, centro.lng, z);
    const cabe = pts.every((p) => {
      const q = aPixel(p.lat, p.lng, z);
      return Math.abs(q.x - c.x) <= ancho / 2 - margen && Math.abs(q.y - c.y) <= alto / 2 - margen;
    });
    if (cabe) return z;
  }
  return 9;
}

const crearCanvasNavegador = (w, h) => {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
};

const cargarImagenNavegador = (src) =>
  new Promise((ok, mal) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    const t = setTimeout(() => mal(new Error("timeout")), 8000);
    img.onload = () => { clearTimeout(t); ok(img); };
    img.onerror = () => { clearTimeout(t); mal(new Error("no cargó")); };
    img.src = src;
  });

function estrella(ctx, x, y, r) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 === 0 ? r : r * 0.45;
    const a = (Math.PI / 5) * i - Math.PI / 2;
    ctx.lineTo(x + rad * Math.cos(a), y + rad * Math.sin(a));
  }
  ctx.closePath();
}

/**
 * @param {object} o
 * @param {{lat,lng}|null} o.propia     tu propiedad (el mapa se centra en ella)
 * @param {{lat,lng}|null} o.centro     centro alternativo si no hay propiedad
 * @param {Array<{n,lat,lng,color,precision}>} o.puntos  pines ya dispersados
 * @param {Array<{tipo,lat,lng}>} o.pois
 * @param {boolean} o.circulos          dibuja los círculos de 500 m y 1 km
 * @param {object} deps                 solo para tests: { crearCanvas, cargarImagen }
 * @returns {Promise<{dataUrl,ancho,alto}|null>} null si no se pudieron bajar los mosaicos
 */
export async function generarImagenMapa(o, deps = {}) {
  const crearCanvas = deps.crearCanvas || crearCanvasNavegador;
  const cargarImagen = deps.cargarImagen || cargarImagenNavegador;
  const ancho = o.ancho || 1200;
  const alto = o.alto || 720;
  const puntos = o.puntos || [];
  const pois = o.pois || [];
  const propia = o.propia || null;

  if (!puntos.length && !propia && !o.centro) return null;

  // Centro: tu propiedad; si no hay, el centro de los puntos
  let centro = propia || o.centro;
  if (!centro) {
    const lats = puntos.map((p) => p.lat);
    const lngs = puntos.map((p) => p.lng);
    centro = { lat: (Math.min(...lats) + Math.max(...lats)) / 2, lng: (Math.min(...lngs) + Math.max(...lngs)) / 2 };
  }

  const aEncuadrar = [...puntos];
  if (propia) aEncuadrar.push(propia);
  if (propia && o.circulos) {
    for (const [n, e] of [[500, 0], [-500, 0], [0, 500], [0, -500]]) aEncuadrar.push(desplazar(propia.lat, propia.lng, n, e));
  }
  const z = elegirZoom(centro, aEncuadrar.length ? aEncuadrar : [centro], ancho, alto, 34);
  const c = aPixel(centro.lat, centro.lng, z);
  const ox = c.x - ancho / 2;
  const oy = c.y - alto / 2;
  const proy = (p) => {
    const q = aPixel(p.lat, p.lng, z);
    return { x: q.x - ox, y: q.y - oy };
  };

  const canvas = crearCanvas(ancho, alto);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#E9E4DF";
  ctx.fillRect(0, 0, ancho, alto);

  // Mosaicos
  const n = 2 ** z;
  const pedidos = [];
  for (let tx = Math.floor(ox / TILE); tx <= Math.floor((ox + ancho) / TILE); tx++) {
    for (let ty = Math.floor(oy / TILE); ty <= Math.floor((oy + alto) / TILE); ty++) {
      if (ty < 0 || ty >= n) continue;
      const wx = ((tx % n) + n) % n;
      pedidos.push({ tx, ty, url: `https://tile.openstreetmap.org/${z}/${wx}/${ty}.png` });
    }
  }
  const imgs = await Promise.allSettled(pedidos.map((p) => cargarImagen(p.url)));
  let fallos = 0;
  imgs.forEach((r, i) => {
    if (r.status === "fulfilled") ctx.drawImage(r.value, pedidos[i].tx * TILE - ox, pedidos[i].ty * TILE - oy, TILE, TILE);
    else fallos += 1;
  });
  if (pedidos.length === 0 || fallos > pedidos.length / 2) return null;

  const fuente = (px, peso = "") => `${peso} ${px}px Arial, Helvetica, sans-serif`.trim();

  // Círculos de 500 m y 1 km
  if (propia && o.circulos) {
    const pp = proy(propia);
    const mPorPx = (156543.03392 * Math.cos((propia.lat * Math.PI) / 180)) / 2 ** z;
    ctx.save();
    ctx.strokeStyle = "#413529";
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 7]);
    ctx.font = fuente(12, "bold");
    ctx.textAlign = "center";
    for (const [m, txt] of [[500, "500 m"], [1000, "1 km"]]) {
      const r = m / mPorPx;
      ctx.beginPath();
      ctx.arc(pp.x, pp.y, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.save();
      ctx.setLineDash([]);
      const w = ctx.measureText(txt).width + 8;
      ctx.fillStyle = "rgba(255,255,255,.85)";
      ctx.fillRect(pp.x - w / 2, pp.y - r - 9, w, 16);
      ctx.fillStyle = "#413529";
      ctx.fillText(txt, pp.x, pp.y - r + 3);
      ctx.restore();
    }
    ctx.restore();
  }

  // Puntos de interés
  const usados = new Set();
  for (const p of pois) {
    const q = proy(p);
    if (q.x < 0 || q.y < 0 || q.x > ancho || q.y > alto) continue;
    usados.add(p.tipo);
    ctx.fillStyle = "#5B6B7A";
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.rect(q.x - 7, q.y - 7, 14, 14);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#fff";
    ctx.font = fuente(10, "bold");
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(POI_TIPOS[p.tipo]?.letra || "·", q.x, q.y + 0.5);
  }

  // Pines numerados
  for (const p of puntos) {
    const q = proy(p);
    if (q.x < -20 || q.y < -20 || q.x > ancho + 20 || q.y > alto + 20) continue;
    ctx.beginPath();
    ctx.arc(q.x, q.y, 13, 0, Math.PI * 2);
    ctx.globalAlpha = p.precision === "zona" ? 0.82 : 1;
    ctx.fillStyle = p.color;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = "#fff";
    ctx.setLineDash([]);
    ctx.stroke();
    if (p.precision === "zona") {
      ctx.beginPath();
      ctx.arc(q.x, q.y, 16.5, 0, Math.PI * 2);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = "#413529";
      ctx.setLineDash([3, 3]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.fillStyle = "#fff";
    ctx.font = fuente(String(p.n).length > 2 ? 10 : 12, "bold");
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(p.n), q.x, q.y + 0.5);
  }

  // Tu propiedad
  if (propia) {
    const q = proy(propia);
    estrella(ctx, q.x, q.y, 19);
    ctx.fillStyle = COLORES.propia;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#fff";
    ctx.stroke();
  }

  // Atribución obligatoria de OpenStreetMap (sobre el mapa)
  ctx.font = fuente(11);
  ctx.textAlign = "right";
  ctx.textBaseline = "alphabetic";
  const at = "© OpenStreetMap contributors";
  const wa = ctx.measureText(at).width + 10;
  ctx.fillStyle = "rgba(255,255,255,.85)";
  ctx.fillRect(ancho - wa, alto - 18, wa, 18);
  ctx.fillStyle = "#413529";
  ctx.fillText(at, ancho - 5, alto - 5);

  // Leyenda: va en una franja debajo del mapa, así nunca tapa pines
  const filas = [];
  if (propia) filas.push({ t: "Tu propiedad", tipo: "estrella" });
  for (const k of ["barato", "enLinea", "caro", "sinDato"]) {
    if (puntos.some((p) => p.color === COLORES[k])) filas.push({ t: ETIQUETA_CLASE[k], tipo: "punto", color: COLORES[k] });
  }
  if (puntos.some((p) => p.precision === "zona")) filas.push({ t: "Borde punteado: ubicación aproximada (zona)", tipo: "aprox" });
  if (propia && o.circulos) filas.push({ t: "Círculos de 500 m y 1 km", tipo: "linea" });
  if (usados.size) filas.push({ t: [...usados].map((k) => `${POI_TIPOS[k].letra} ${POI_TIPOS[k].nombre}`).join("  ·  "), tipo: "texto" });

  let salida = canvas;
  let altoTotal = alto;
  if (filas.length) {
    ctx.font = fuente(12);
    const items = filas.map((f) => ({ ...f, w: ctx.measureText(f.t).width + (f.tipo === "texto" ? 0 : 22) + 22 }));
    // Reparte los items en líneas
    const lineas = [[]];
    let usado = 0;
    for (const it of items) {
      if (usado + it.w > ancho - 28 && lineas[lineas.length - 1].length) {
        lineas.push([]);
        usado = 0;
      }
      lineas[lineas.length - 1].push(it);
      usado += it.w;
    }
    const hFranja = lineas.length * 24 + 14;
    altoTotal = alto + hFranja;
    salida = crearCanvas(ancho, altoTotal);
    const c2 = salida.getContext("2d");
    c2.drawImage(canvas, 0, 0);
    c2.fillStyle = "#FBF8F7";
    c2.fillRect(0, alto, ancho, hFranja);
    c2.strokeStyle = "#E6D6D4";
    c2.lineWidth = 1;
    c2.beginPath();
    c2.moveTo(0, alto + 0.5);
    c2.lineTo(ancho, alto + 0.5);
    c2.stroke();
    lineas.forEach((linea, li) => {
      let x = 14;
      const y = alto + 19 + li * 24;
      for (const f of linea) {
        const cx = x + 8;
        c2.setLineDash([]);
        if (f.tipo === "punto") {
          c2.beginPath(); c2.arc(cx, y, 6, 0, Math.PI * 2); c2.fillStyle = f.color; c2.fill();
        } else if (f.tipo === "estrella") {
          estrella(c2, cx, y, 8); c2.fillStyle = COLORES.propia; c2.fill();
        } else if (f.tipo === "aprox") {
          c2.beginPath(); c2.arc(cx, y, 6, 0, Math.PI * 2); c2.strokeStyle = "#413529"; c2.lineWidth = 1.5; c2.setLineDash([2, 2]); c2.stroke(); c2.setLineDash([]);
        } else if (f.tipo === "linea") {
          c2.beginPath(); c2.moveTo(cx - 8, y); c2.lineTo(cx + 8, y); c2.strokeStyle = "#413529"; c2.lineWidth = 2; c2.setLineDash([4, 3]); c2.stroke(); c2.setLineDash([]);
        }
        c2.fillStyle = "#413529";
        c2.font = fuente(12);
        c2.textAlign = "left";
        c2.textBaseline = "middle";
        c2.fillText(f.t, f.tipo === "texto" ? x : x + 22, y);
        x += f.w;
      }
    });
  }

  return { dataUrl: salida.toDataURL("image/jpeg", 0.9), ancho, alto: altoTotal, zoom: z };
}
