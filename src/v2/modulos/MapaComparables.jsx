import { useEffect, useRef, useState } from "react";
import { COLORES, POI_TIPOS, esc } from "./comparablesGeo.js";

// ─────────────────────────────────────────────────────────────
// MapaComparables — mapa interactivo (Leaflet + OpenStreetMap)
// Se centra en tu propiedad. Los pines llevan el mismo número que la tabla.
// Props:
//   centro   {lat,lng}|null   centro de la zona si no hay propiedad elegida
//   propia   {lat,lng,html}|null
//   puntos   [{id,n,lat,lng,color,precision,html}]  ya dispersados y filtrados
//   pois     [{tipo,nombre,lat,lng}]
//   circulos boolean          círculos de 500 m y 1 km alrededor de la propiedad
//   resetKey any              cuando cambia, el mapa vuelve a encuadrar
//   orden    {accion,n}       "centrar" | "todos", dispara un cambio de vista
// ─────────────────────────────────────────────────────────────

const LEAFLET_CSS = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.css";

function cargarCss() {
  if (document.getElementById("cmp-leaflet-css")) return;
  const l = document.createElement("link");
  l.id = "cmp-leaflet-css";
  l.rel = "stylesheet";
  l.href = LEAFLET_CSS;
  document.head.appendChild(l);
}

export default function MapaComparables({ centro, propia, puntos, pois, circulos, resetKey, orden }) {
  const elRef = useRef(null);
  const mapaRef = useRef(null);
  const vistaRef = useRef({ key: null, tipo: null });
  const [listo, setListo] = useState(false);
  const [falloCarga, setFalloCarga] = useState(false);

  // Crear el mapa (Leaflet se carga recién acá, así no pesa en el resto de la app)
  useEffect(() => {
    let vivo = true;
    cargarCss();
    import("leaflet")
      .then((mod) => {
        if (!vivo || !elRef.current) return;
        const L = mod.default || mod;
        const map = L.map(elRef.current, { scrollWheelZoom: false }).setView([-34.6, -58.4], 11);
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 19,
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>',
        }).addTo(map);
        const capas = { extras: L.layerGroup().addTo(map), pines: L.layerGroup().addTo(map) };
        // La rueda del mouse solo hace zoom después de tocar el mapa, para no trabar el scroll de la página
        map.on("click", () => map.scrollWheelZoom.enable());
        map.on("mouseout", () => map.scrollWheelZoom.disable());
        mapaRef.current = { L, map, capas };
        setTimeout(() => map.invalidateSize(), 0);
        setListo(true);
      })
      .catch(() => vivo && setFalloCarga(true));
    return () => {
      vivo = false;
      if (mapaRef.current) {
        mapaRef.current.map.remove();
        mapaRef.current = null;
      }
    };
  }, []);

  // Dibujar círculos, puntos de interés, pines y tu propiedad
  useEffect(() => {
    const m = mapaRef.current;
    if (!m) return;
    const { L, capas } = m;
    capas.extras.clearLayers();
    capas.pines.clearLayers();

    if (propia && circulos) {
      for (const [r, txt] of [[500, "500 m"], [1000, "1 km"]]) {
        L.circle([propia.lat, propia.lng], { radius: r, color: COLORES.propia, weight: 1.5, dashArray: "6 6", fill: false, interactive: false }).addTo(capas.extras);
        L.marker([propia.lat + r / 111320, propia.lng], {
          interactive: false,
          keyboard: false,
          icon: L.divIcon({ className: "cmp-circ", html: `<span>${txt}</span>`, iconSize: [46, 16], iconAnchor: [23, 8] }),
        }).addTo(capas.extras);
      }
    }

    for (const p of pois || []) {
      const t = POI_TIPOS[p.tipo];
      L.marker([p.lat, p.lng], {
        keyboard: false,
        icon: L.divIcon({ className: "cmp-poi", html: `<span>${t?.letra || "·"}</span>`, iconSize: [16, 16], iconAnchor: [8, 8] }),
      })
        .bindTooltip(`${esc(p.nombre)}${t ? " · " + esc(t.nombre) : ""}`, { direction: "top" })
        .addTo(capas.extras);
    }

    for (const p of puntos || []) {
      L.marker([p.lat, p.lng], {
        title: `Aviso ${p.n}`,
        alt: `Aviso ${p.n}`,
        riseOnHover: true,
        icon: L.divIcon({
          className: "cmp-pin",
          html: `<span class="${p.precision === "zona" ? "aprox" : ""}" style="background:${p.color}">${p.n}</span>`,
          iconSize: [30, 30],
          iconAnchor: [15, 15],
          popupAnchor: [0, -14],
        }),
      })
        .bindPopup(p.html, { maxWidth: 280 })
        .addTo(capas.pines);
    }

    if (propia) {
      L.marker([propia.lat, propia.lng], {
        title: "Tu propiedad",
        alt: "Tu propiedad",
        zIndexOffset: 1000,
        icon: L.divIcon({ className: "cmp-pin propia", html: "<span>★</span>", iconSize: [36, 36], iconAnchor: [18, 18], popupAnchor: [0, -16] }),
      })
        .bindPopup(propia.html || "Tu propiedad", { maxWidth: 260 })
        .addTo(capas.pines);
    }
  }, [listo, puntos, propia, pois, circulos]);

  const encuadrarTodos = () => {
    const m = mapaRef.current;
    if (!m) return;
    const pts = (puntos || []).map((p) => [p.lat, p.lng]);
    if (propia) pts.push([propia.lat, propia.lng]);
    if (!pts.length) return;
    m.map.fitBounds(m.L.latLngBounds(pts), { padding: [40, 40], maxZoom: 16 });
  };

  // Vista inicial: centrado en tu propiedad. Sin propiedad, se encuadran los avisos.
  useEffect(() => {
    const m = mapaRef.current;
    if (!m) return;
    if (vistaRef.current.key !== resetKey) vistaRef.current = { key: resetKey, tipo: null };
    const v = vistaRef.current;
    if (propia) {
      if (v.tipo !== "propia") {
        m.map.setView([propia.lat, propia.lng], 15);
        v.tipo = "propia";
      }
    } else if (puntos && puntos.length) {
      if (v.tipo !== "todos") {
        encuadrarTodos();
        v.tipo = "todos";
      }
    } else if (centro && !v.tipo) {
      m.map.setView([centro.lat, centro.lng], 14);
      v.tipo = "centro";
    }
  }, [listo, resetKey, propia, centro, puntos]);

  // Botones "Centrar" y "Ver todos"
  useEffect(() => {
    const m = mapaRef.current;
    if (!m || !orden?.n) return;
    if (orden.accion === "centrar" && propia) m.map.setView([propia.lat, propia.lng], 15);
    if (orden.accion === "todos") encuadrarTodos();
  }, [orden?.n]);

  if (falloCarga) {
    return <div className="cmp-mapa cmp-mapa-vacio">No se pudo cargar el mapa. Revisá la conexión y recargá la página.</div>;
  }
  return <div ref={elRef} className="cmp-mapa" role="region" aria-label="Mapa de comparables. La tabla de abajo tiene los mismos datos." />;
}
