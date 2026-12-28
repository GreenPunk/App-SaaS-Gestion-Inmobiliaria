import React, { useState, useEffect } from "react";
import { DB, rowsToObj } from "../shared/supabase.js";
import { C, Badge, StatusBadge, PageHeader } from "../shared/ui.jsx";
import { repartoConsumoFijoPorOcupacion, estadoEnFecha } from "../shared/calculoConsumos.js";

// ─── Módulo "Consumos de Servicios" — personal, solo Alex Videla ─────────────
// Sigue el mismo patrón de props que el resto de los módulos de tenant
// (ModuloTasaciones, ModuloAlquileres, ModuloLeadsEmprendimientos), para que
// el AppShell lo despache igual: <ModuloConsumosServicios agent={...} onExit={...} config={...} .../>
//
// Gate de acceso: se monta solo si config.tenantId === tenant "Alex - Personal".
// El AppShell debería, además, no mostrar la entrada de sidebar salvo que el
// agente logueado pertenezca a ese tenant — este check es una segunda capa,
// no la única.
const TENANT_PERSONAL_ID = "a0c98aad-1760-4d3a-b685-fe8996bd820b";

const hoyIso = () => new Date().toISOString().slice(0, 10);

// Paleta fija por unidad — mismo color en todo el módulo para que cada
// depto se identifique de un vistazo en cualquier tabla. Colores suaves de
// fondo + un acento más fuerte para el borde izquierdo de la fila.
const UNIDAD_PALETTE = {
  PB1: { bg: "#EAF3FC", accent: "#3B82C4" },
  PB2: { bg: "#EAFAF0", accent: "#2E9E5B" },
  PB3: { bg: "#FFF7E6", accent: "#C9962E" },
  PA1: { bg: "#F5EEFB", accent: "#8B5FBF" },
  LOCAL: { bg: "#FDEEEA", accent: "#C4573B" },
};
function paletteUnidad(u) {
  return UNIDAD_PALETTE[u] || { bg: "#FDFAF6", accent: "#A8A29E" };
}

// ─── Sidebar del módulo — mismo patrón visual que AlqSidebar (Alquileres) ────
// Reemplaza la vieja topbar oscura + tabs horizontales por un menú lateral
// fijo, consistente con el resto de los módulos y con el hub de AppShell.
const CONSUMOS_TABS = [
  { id: "dashboard",  label: "Dashboard" },
  { id: "cargar",     label: "Cargar factura" },
  { id: "historial",  label: "Historial" },
  { id: "historico",  label: "Histórico por unidad" },
  { id: "cuentas",    label: "Cuentas personales" },
  { id: "tarjetas",   label: "Tarjetas" },
  { id: "ocupacion",  label: "Ocupación" },
  { id: "lecturas",   label: "Lecturas kWh" },
  { id: "config",     label: "Configuración" },
];

function ConsumosSidebar({ agent, tab, onNav, onExit, mobileOpen, onClose }) {
  const NavItem = ({ id, label }) => {
    const active = tab === id;
    return (
      <button
        onClick={() => { onNav(id); onClose && onClose(); }}
        style={{
          display: "block", width: "100%", textAlign: "left",
          padding: "9px 14px", border: "none", borderRadius: 7,
          fontSize: 13, fontWeight: active ? 600 : 400,
          background: active ? C.primary : "transparent",
          color: active ? "white" : "rgba(255,255,255,0.62)",
          cursor: "pointer", transition: "all 0.12s",
        }}
      >
        {label}
      </button>
    );
  };

  const sidebarContent = (
    <div style={{ width: 200, minWidth: 200, background: C.sidebarBg, display: "flex", flexDirection: "column", height: "100%", overflowY: "auto" }}>
      {/* Logo / título del módulo */}
      <div style={{ padding: "18px 14px 14px", borderBottom: "1px solid rgba(255,255,255,0.07)" }}>
        <div style={{ background: "rgba(201,168,76,0.15)", border: "1px solid rgba(201,168,76,0.35)", borderRadius: 8, padding: "8px 10px" }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: C.gold, letterSpacing: "1.5px", textTransform: "uppercase" }}>⚡ Consumos</div>
          <div style={{ fontSize: 9, color: "rgba(255,255,255,0.4)", letterSpacing: "0.8px", marginTop: 1 }}>Servicios — Personal</div>
        </div>
      </div>

      {/* Nav */}
      <div style={{ flex: 1, padding: "10px 8px" }}>
        <div style={{ fontSize: 9, letterSpacing: "1.8px", textTransform: "uppercase", color: "rgba(255,255,255,0.28)", padding: "0 8px", marginBottom: 4, fontWeight: 600 }}>
          Secciones
        </div>
        {CONSUMOS_TABS.map(t => <NavItem key={t.id} {...t} />)}
      </div>

      {/* Footer — misma posición fija que en el resto de los módulos */}
      <div style={{ padding: "12px 8px", borderTop: "1px solid rgba(255,255,255,0.07)" }}>
        <button
          onClick={() => { onExit(); onClose && onClose(); }}
          style={{ display: "block", width: "100%", textAlign: "left", padding: "9px 14px", border: "none", borderRadius: 7, fontSize: 12, fontWeight: 400, background: "transparent", color: "rgba(255,255,255,0.45)", cursor: "pointer", marginBottom: 8 }}
        >
          ← Volver a módulos
        </button>
        <div style={{ display: "flex", alignItems: "center", gap: 9, padding: "8px 10px", background: "rgba(255,255,255,0.06)", borderRadius: 8 }}>
          <div style={{ width: 28, height: 28, background: C.primary, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: "white" }}>
              {(agent?.name || "?").split(" ").map(w => w[0]).slice(0, 2).join("").toUpperCase()}
            </span>
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 12, color: "rgba(255,255,255,0.85)", fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{agent?.name?.split(" ")[0] || "Vos"}</div>
            <div style={{ fontSize: 10, color: "rgba(255,255,255,0.35)", marginTop: 1 }}>Uso personal</div>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <div className="alq-sidebar-desktop">{sidebarContent}</div>
      {mobileOpen && <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", zIndex: 299 }} />}
      <div className={`alq-sidebar-mobile${mobileOpen ? " open" : ""}`}>{sidebarContent}</div>
    </>
  );
}

/* Topbar móvil para hamburguesa — mismo patrón que AlqTopBar */
function ConsumosTopBarMobile({ onMenuOpen, tab }) {
  const label = CONSUMOS_TABS.find(t => t.id === tab)?.label || "Consumos";
  return (
    <div className="alq-topbar-mobile" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 1rem", height: 52, background: "white", borderBottom: `2px solid ${C.primary}`, position: "sticky", top: 0, zIndex: 100 }}>
      <button onClick={onMenuOpen} style={{ background: "none", border: "none", cursor: "pointer", padding: "6px 8px", display: "flex", flexDirection: "column", gap: 4 }}>
        <span style={{ display: "block", width: 20, height: 2, background: C.primary, borderRadius: 2 }} />
        <span style={{ display: "block", width: 14, height: 2, background: C.primary, borderRadius: 2 }} />
        <span style={{ display: "block", width: 20, height: 2, background: C.primary, borderRadius: 2 }} />
      </button>
      <span style={{ fontSize: 13, fontWeight: 700, color: C.primary }}>{label}</span>
      <span style={{ width: 32 }} />
    </div>
  );
}

export default function ModuloConsumosServicios({ agent, onExit, config, sharedState, onEvent }) {
  const tenantId = config?.tenantId;
  const [tab, setTab] = useState("ocupacion"); // dashboard | cargar | historial | ocupacion | config
  const [loading, setLoading] = useState(true);
  const [unidades, setUnidades] = useState([]); // ["PB1","PB2",...]
  const [configs, setConfigs] = useState([]); // todas las filas de serv_config, ya planas
  const [facturas, setFacturas] = useState([]); // todas las filas de serv_facturas, ya planas
  const [ocupacion, setOcupacion] = useState({}); // { PB1: [{desde, estado}], ... }
  const [unidadesInfo, setUnidadesInfo] = useState({}); // { PB1: { nombreReferencia, personas }, ... } — dato "actual", sin historial
  const [lecturasKwh, setLecturasKwh] = useState([]); // [{unidad, anio, mes, kwh, origen, _sbId}], una fila por unidad+período
  const [tarjetaItems, setTarjetaItems] = useState([]); // [{tarjeta, anio, mes, descripcion, monto, es_cuota, cuota_actual, cuota_total, monto_total_compra, _sbId}]
  const [cuentasHistorial, setCuentasHistorial] = useState([]); // [{periodo, alquiler, luz, gas, itemsCuadroA, tarjetaPesos, tarjetaDolares, totalCuadroA, totalGeneral, _sbId}] — "cierres" congelados de Cuentas Personales
  const [renderUrl, setRenderUrl] = useState(null); // backend en Render, para /api/consumos/extraer-factura
  const [formUnidad, setFormUnidad] = useState(null); // código de unidad con el mini-form abierto
  const [formEstado, setFormEstado] = useState("ocupado");
  const [formDesde, setFormDesde] = useState(hoyIso());
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const [mobileOpen, setMobileOpen] = useState(false); // sidebar en mobile

  useEffect(() => { cargarTodo(); }, [tenantId]);

  async function cargarTodo() {
    if (!tenantId) { setLoading(false); return; }
    setLoading(true);
    setError("");
    try {
      const [configRows, ocupacionRows, facturaRows, lecturasRows, tarjetaItemRows, cuentasHistorialRows, tenant] = await Promise.all([
        DB.list("serv_config", tenantId),
        DB.list("serv_ocupacion", tenantId),
        DB.list("serv_facturas", tenantId),
        DB.list("serv_lecturas_kwh", tenantId),
        DB.list("serv_tarjeta_items", tenantId),
        DB.list("serv_cuentas_historial", tenantId),
        DB.getTenant(tenantId),
      ]);
      setRenderUrl(tenant?.render_url || null);
      const configsPlanas = rowsToObj(configRows);
      setConfigs(configsPlanas);
      const unidadesCfg = configsPlanas.find(c => c.tipo === "unidades_lista");
      setUnidades(unidadesCfg?.codigos || []);
      const unidadesInfoCfg = configsPlanas.find(c => c.tipo === "unidades_info");
      setUnidadesInfo(unidadesInfoCfg?.datos || {});
      setFacturas(rowsToObj(facturaRows));
      setLecturasKwh(rowsToObj(lecturasRows));
      setTarjetaItems(rowsToObj(tarjetaItemRows));
      setCuentasHistorial(rowsToObj(cuentasHistorialRows));

      const ocupacionObj = rowsToObj(ocupacionRows);
      const agrupado = {};
      for (const row of ocupacionObj) {
        if (!row.unidad) continue;
        if (!agrupado[row.unidad]) agrupado[row.unidad] = [];
        agrupado[row.unidad].push({ desde: row.desde, estado: row.estado, registrado_el: row.registrado_el, _sbId: row._sbId });
      }
      for (const u of Object.keys(agrupado)) {
        agrupado[u].sort((a, b) => a.desde.localeCompare(b.desde));
      }
      setOcupacion(agrupado);
    } catch (e) {
      setError("No se pudo cargar la configuración/ocupación: " + e.message);
    } finally {
      setLoading(false);
    }
  }

  function abrirFormCambio(unidad) {
    const estadoActual = estadoEnFecha(ocupacion[unidad], hoyIso());
    setFormUnidad(unidad);
    setFormEstado(estadoActual === "ocupado" ? "desocupado" : "ocupado");
    setFormDesde(hoyIso());
  }

  async function confirmarCambio() {
    if (!formUnidad || !formDesde) return;
    setGuardando(true);
    try {
      // `desde`: fecha desde la que aplica realmente el cambio (puede ser
      // pasada, si te olvidaste de cargarlo el mismo día en que entraron o
      // se fueron los inquilinos). `registrado_el`: fecha en la que este
      // cambio se cargó de verdad en el sistema — siempre "hoy". Guardar
      // los dos deja rastro de cuándo hubo una carga tardía.
      await DB.insert("serv_ocupacion", { unidad: formUnidad, estado: formEstado, desde: formDesde, registrado_el: hoyIso() }, tenantId);
      setFormUnidad(null);
      await cargarTodo();
    } catch (e) {
      setError("No se pudo guardar el cambio: " + e.message);
    } finally {
      setGuardando(false);
    }
  }

  // Guarda (o actualiza, si ya existía) las lecturas de kWh de TODAS las
  // unidades para un mismo período, de una sola vez — reemplaza el flujo
  // anterior de cargar unidad por unidad. `valores` es
  // { unidad: { kwh, lectura, pct, esEstimacion } }; las unidades sin ningún
  // valor cargado se ignoran, así se puede guardar una fila parcial.
  // `pct` es el % de reparto que el usuario haya sobrescrito a mano para esa
  // unidad/período (opcional — si se deja vacío, el reparto se sigue
  // calculando en base a los kWh, ver resolverPctVariableLuz).
  // Cada unidad+período tiene un solo valor — si ya existe, se actualiza en
  // vez de insertar una fila duplicada.
  async function guardarLecturasPeriodo(anio, mes, valores) {
    setGuardando(true);
    setError("");
    try {
      for (const [unidad, val] of Object.entries(valores || {})) {
        const kwh = val?.kwh;
        const lectura = val?.lectura;
        const pct = val?.pct;
        const hayKwh = kwh !== "" && kwh != null;
        const hayLectura = lectura !== "" && lectura != null;
        const hayPct = pct !== "" && pct != null;
        if (!hayKwh && !hayLectura && !hayPct) continue; // fila sin nada cargado para esta unidad, se ignora
        const existente = lecturasKwh.find(l => l.unidad === unidad && Number(l.anio) === Number(anio) && Number(l.mes) === Number(mes));
        const payload = { unidad, anio: Number(anio), mes: Number(mes), origen: val.esEstimacion ? "estimacion_manual" : "carga_manual" };
        payload.kwh = hayKwh ? Number(kwh) : (existente?.kwh ?? null);
        payload.lectura = hayLectura ? Number(lectura) : (existente?.lectura ?? null);
        payload.pct = hayPct ? Number(pct) : (existente?.pct ?? null);
        if (existente) {
          await DB.update("serv_lecturas_kwh", existente._sbId, payload);
        } else {
          await DB.insert("serv_lecturas_kwh", payload, tenantId);
        }
      }
      await cargarTodo();
    } catch (e) {
      setError("No se pudieron guardar las lecturas de kWh: " + e.message);
    } finally {
      setGuardando(false);
    }
  }

  // Guarda (o actualiza) el nombre de referencia y/o la cantidad de personas
  // actuales de una unidad. A diferencia de Ocupación, esto NO guarda
  // historial — es un dato "actual" único por unidad, versionado como una
  // fila más de `serv_config` (tipo "unidades_info"), igual que el resto de
  // los parámetros del módulo. Sirve para identificar quién vive en cada
  // depto en toda la app, y la cantidad de personas queda disponible para
  // los cálculos que la necesiten (ej. reparto de gas por personas).
  async function guardarUnidadInfo(unidad, patch) {
    setGuardando(true);
    setError("");
    try {
      const cfgRow = configs.find(c => c.tipo === "unidades_info");
      const datosActuales = cfgRow?.datos || {};
      const datosNuevos = { ...datosActuales, [unidad]: { ...(datosActuales[unidad] || {}), ...patch } };
      if (cfgRow?._sbId) {
        await DB.update("serv_config", cfgRow._sbId, { tipo: "unidades_info", datos: datosNuevos });
      } else {
        await DB.insert("serv_config", { tipo: "unidades_info", datos: datosNuevos }, tenantId);
      }
      await cargarTodo();
    } catch (e) {
      setError("No se pudo guardar el dato de la unidad: " + e.message);
    } finally {
      setGuardando(false);
    }
  }

  // Guarda un ítem de un resumen de tarjeta (gasto suelto o cuota de un plan
  // en cuotas). Cada ítem queda asociado a la tarjeta + período en que
  // apareció en el resumen — así un plan de 12 cuotas termina siendo 12
  // filas (una por mes), lo que permite ver cuántas cuotas ya se pagaron y
  // cuántas faltan sin tener que recalcular nada.
  async function guardarItemTarjeta(payload) {
    setGuardando(true);
    setError("");
    try {
      await DB.insert("serv_tarjeta_items", payload, tenantId);
      const rows = await DB.list("serv_tarjeta_items", tenantId);
      setTarjetaItems(rowsToObj(rows));
    } catch (e) {
      setError("No se pudo guardar el ítem de tarjeta: " + e.message);
    } finally {
      setGuardando(false);
    }
  }

  // Inserta varios ítems de tarjeta de una sola vez (uno por unidad de la
  // lista `items`) y recién al final recarga la lista — usado por la carga
  // masiva cuando la IA devuelve todos los ítems de un resumen juntos, para
  // no recargar la tabla entera una vez por cada ítem.
  async function guardarItemsTarjetaMasivo(items) {
    setGuardando(true);
    setError("");
    try {
      for (const payload of items) {
        await DB.insert("serv_tarjeta_items", payload, tenantId);
      }
      const rows = await DB.list("serv_tarjeta_items", tenantId);
      setTarjetaItems(rowsToObj(rows));
    } catch (e) {
      setError("No se pudieron guardar los ítems extraídos por IA: " + e.message);
    } finally {
      setGuardando(false);
    }
  }

  // Borra varios ítems de tarjeta de una sola vez (usado antes de reinsertar
  // cuando se vuelve a leer con IA una factura ya extraída — así se
  // reemplazan los ítems viejos en vez de acumularlos duplicados).
  async function borrarItemsTarjetaMasivo(sbIds) {
    if (!sbIds || sbIds.length === 0) return;
    setGuardando(true);
    setError("");
    try {
      for (const sbId of sbIds) {
        await DB.remove("serv_tarjeta_items", sbId);
      }
      const rows = await DB.list("serv_tarjeta_items", tenantId);
      setTarjetaItems(rowsToObj(rows));
    } catch (e) {
      setError("No se pudieron borrar los ítems anteriores: " + e.message);
    } finally {
      setGuardando(false);
    }
  }

  async function borrarItemTarjeta(sbId) {
    setGuardando(true);
    setError("");
    try {
      await DB.remove("serv_tarjeta_items", sbId);
      setTarjetaItems(tarjetaItems.filter(i => i._sbId !== sbId));
    } catch (e) {
      setError("No se pudo borrar el ítem: " + e.message);
    } finally {
      setGuardando(false);
    }
  }

  // Congela una "foto" fija de los totales de Cuentas Personales de un mes
  // (`periodo` = "YYYY-MM") en `serv_cuentas_historial`. Guardar de nuevo el
  // mismo período actualiza esa fila en vez de duplicarla — se busca primero
  // por `periodo` entre lo ya cargado.
  async function guardarCierreCuentas(periodo, snapshot) {
    setGuardando(true);
    setError("");
    try {
      const existente = cuentasHistorial.find(h => h.periodo === periodo);
      const payload = { periodo, ...snapshot };
      if (existente?._sbId) {
        await DB.update("serv_cuentas_historial", existente._sbId, payload);
      } else {
        await DB.insert("serv_cuentas_historial", payload, tenantId);
      }
      const rows = await DB.list("serv_cuentas_historial", tenantId);
      setCuentasHistorial(rowsToObj(rows));
    } catch (e) {
      setError("No se pudo guardar el cierre del mes: " + e.message);
    } finally {
      setGuardando(false);
    }
  }

  async function borrarCierreCuentas(sbId) {
    setGuardando(true);
    setError("");
    try {
      await DB.remove("serv_cuentas_historial", sbId);
      setCuentasHistorial(cuentasHistorial.filter(h => h._sbId !== sbId));
    } catch (e) {
      setError("No se pudo borrar el cierre: " + e.message);
    } finally {
      setGuardando(false);
    }
  }

  if (tenantId !== TENANT_PERSONAL_ID) return null;

  if (loading) {
    return (
      <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <span style={{ color: C.primary, fontSize: 14 }}>Cargando módulo de consumos…</span>
      </div>
    );
  }

  return (
    <div className="alq-shell">
      <ConsumosSidebar agent={agent} tab={tab} onNav={setTab} onExit={onExit} mobileOpen={mobileOpen} onClose={() => setMobileOpen(false)} />

      <div className="alq-main">
      <ConsumosTopBarMobile onMenuOpen={() => setMobileOpen(true)} tab={tab} />

      <div className="page-content">
        {/* PageHeader se omite en "dashboard": esa pantalla está armada a
            propósito con paddings/márgenes reducidos ("dash-compacto") para
            entrar sin scroll en una sola vista — agregar el header de 18px
            rompería ese objetivo puntual. En el resto de las pestañas sí se
            usa, igual que en Leads y Alquileres. */}
        {tab !== "dashboard" && (
          <div style={{ marginBottom: 14 }}>
            <PageHeader titulo={CONSUMOS_TABS.find(t => t.id === tab)?.label || ""} />
          </div>
        )}
        {error && (
          <div className="rc" style={{ borderColor: C.primary, padding: "10px 14px", marginBottom: 14, color: C.primary, fontSize: 13 }}>
            {error}
          </div>
        )}

        {tab === "ocupacion" && (
          <PantallaOcupacion
            unidades={unidades}
            ocupacion={ocupacion}
            unidadesInfo={unidadesInfo}
            guardarUnidadInfo={guardarUnidadInfo}
            formUnidad={formUnidad}
            formEstado={formEstado}
            formDesde={formDesde}
            setFormEstado={setFormEstado}
            setFormDesde={setFormDesde}
            abrirFormCambio={abrirFormCambio}
            cerrarForm={() => setFormUnidad(null)}
            confirmarCambio={confirmarCambio}
            guardando={guardando}
          />
        )}

        {tab === "dashboard" && (
          <PantallaDashboard facturas={facturas} configs={configs} ocupacion={ocupacion} lecturasKwh={lecturasKwh} unidadesInfo={unidadesInfo} />
        )}
        {tab === "cargar" && (
          <PantallaCargarFactura tenantId={tenantId} renderUrl={renderUrl} onGuardado={cargarTodo} />
        )}
        {tab === "historial" && <PantallaHistorial facturas={facturas} />}
        {tab === "historico" && <PantallaHistoricoUnidades facturas={facturas} configs={configs} ocupacion={ocupacion} lecturasKwh={lecturasKwh} />}
        {tab === "cuentas"   && <PantallaCuentasPersonales tenantId={tenantId} facturas={facturas} configs={configs} ocupacion={ocupacion} lecturasKwh={lecturasKwh} unidadesInfo={unidadesInfo} tarjetaItems={tarjetaItems} cuentasHistorial={cuentasHistorial} guardarCierreCuentas={guardarCierreCuentas} borrarCierreCuentas={borrarCierreCuentas} guardando={guardando} />}
        {tab === "tarjetas"  && <PantallaTarjetas tenantId={tenantId} renderUrl={renderUrl} tarjetaItems={tarjetaItems} guardarItemTarjeta={guardarItemTarjeta} guardarItemsTarjetaMasivo={guardarItemsTarjetaMasivo} borrarItemTarjeta={borrarItemTarjeta} borrarItemsTarjetaMasivo={borrarItemsTarjetaMasivo} guardando={guardando} />}
        {tab === "lecturas"  && <PantallaLecturasKwh unidades={unidades} configs={configs} lecturasKwh={lecturasKwh} guardarLecturasPeriodo={guardarLecturasPeriodo} guardando={guardando} />}
        {tab === "config"    && <PantallaEnConstruccion titulo="Configuración" />}
      </div>
      </div>
    </div>
  );
}

// ─── Editor: nombre de referencia + personas actuales de una unidad ──────────
// Dato "actual" (sin historial), guardado como una fila más de `serv_config`
// (tipo "unidades_info"). El nombre sirve para identificar de un vistazo
// quién vive en cada depto en toda la app; la cantidad de personas queda
// disponible para los cálculos que la necesiten (ej. reparto de gas).
function EditorInfoUnidad({ unidad, info, guardarUnidadInfo, guardando }) {
  const [nombre, setNombre] = useState(info?.nombreReferencia || "");
  const [personas, setPersonas] = useState(info?.personas ?? "");
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    setNombre(info?.nombreReferencia || "");
    setPersonas(info?.personas ?? "");
    setDirty(false);
  }, [info?.nombreReferencia, info?.personas]);

  function onGuardar() {
    guardarUnidadInfo(unidad, {
      nombreReferencia: nombre.trim(),
      personas: personas === "" ? null : Number(personas),
    });
    setDirty(false);
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 14, paddingBottom: 14, borderBottom: "1px solid #EDE4D3" }}>
      <div>
        <label style={{ display: "block", fontSize: 11, color: "#78716C" }}>Nombre de referencia</label>
        <input
          type="text"
          placeholder="ej. Familia Gómez"
          value={nombre}
          onChange={e => { setNombre(e.target.value); setDirty(true); }}
          style={{ width: "100%" }}
        />
      </div>
      <div>
        <label style={{ display: "block", fontSize: 11, color: "#78716C" }}>Personas actualmente</label>
        <input
          type="number"
          min={0}
          placeholder="cantidad"
          value={personas}
          onChange={e => { setPersonas(e.target.value); setDirty(true); }}
          style={{ width: 90 }}
        />
      </div>
      {dirty && (
        <button
          onClick={onGuardar}
          disabled={guardando}
          style={{ alignSelf: "flex-start", fontSize: 11.5, padding: "5px 10px", borderRadius: 6, border: "none", background: C.primary, color: "white", cursor: "pointer" }}
        >
          {guardando ? "Guardando…" : "Guardar datos"}
        </button>
      )}
    </div>
  );
}

// ─── Pantalla: Ocupación de unidades ──────────────────────────────────────────
// Un estado (ocupado/desocupado) por unidad + fecha desde la que aplica.
// Cada confirmación agrega una fila nueva a serv_ocupacion — nunca se pisa
// la anterior, así el motor de cálculo puede reconstruir el reparto de
// cualquier mes pasado.
function PantallaOcupacion({ unidades, ocupacion, unidadesInfo, guardarUnidadInfo, formUnidad, formEstado, formDesde, setFormEstado, setFormDesde, abrirFormCambio, cerrarForm, confirmarCambio, guardando }) {
  if (!unidades.length) {
    return (
      <div className="rc rc-pad" style={{ color: "#78716C", fontSize: 13 }}>
        No hay una lista de unidades configurada todavía en <code>serv_config</code> (clave <code>unidades_lista</code>).
        Deberían ser las 5 unidades confirmadas: <strong>PB1, PB2, PB3, PA1, LOCAL</strong>.
      </div>
    );
  }

  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: 14 }}>
      {unidades.map(unidad => {
        const historial = ocupacion[unidad] || [];
        const estadoActual = estadoEnFecha(historial, hoyIso());
        const abierto = formUnidad === unidad;
        const info = unidadesInfo?.[unidad];
        return (
          <div key={unidad} className="rc">
            <div className="rc-header" style={{ justifyContent: "space-between" }}>
              <span className="rc-title">{unidad}{info?.nombreReferencia ? ` — ${info.nombreReferencia}` : ""}</span>
              <StatusBadge text={estadoActual === "ocupado" ? "Ocupado" : "Desocupado"} tone={estadoActual === "ocupado" ? "green" : "red"} />
            </div>
            <div className="rc-pad">
              <EditorInfoUnidad unidad={unidad} info={info} guardarUnidadInfo={guardarUnidadInfo} guardando={guardando} />

              {historial.length === 0 && (
                <p style={{ fontSize: 12, color: "#A8A29E", margin: "0 0 10px" }}>
                  Sin historial cargado — se asume "ocupado" por defecto hasta que cargues el primer cambio.
                </p>
              )}
              {historial.length > 0 && (
                <ul style={{ margin: "0 0 12px", padding: "0 0 0 16px", fontSize: 12, color: "#78716C" }}>
                  {historial.map((h, i) => (
                    <li key={i}>
                      {h.estado === "ocupado" ? "Ocupado" : "Desocupado"} desde {h.desde}
                      {h.registrado_el && h.registrado_el !== h.desde && (
                        <span style={{ color: "#A8A29E" }}> (cargado el {h.registrado_el})</span>
                      )}
                    </li>
                  ))}
                </ul>
              )}

              {!abierto && (
                <button
                  onClick={() => abrirFormCambio(unidad)}
                  style={{ fontSize: 12, padding: "6px 12px", borderRadius: 7, border: `1.5px solid ${C.primary}`, background: "white", color: C.primary, cursor: "pointer" }}
                >
                  Cambiar estado
                </button>
              )}

              {abierto && (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  <select value={formEstado} onChange={e => setFormEstado(e.target.value)}>
                    <option value="ocupado">Ocupado</option>
                    <option value="desocupado">Desocupado</option>
                  </select>
                  <input type="date" value={formDesde} onChange={e => setFormDesde(e.target.value)} />
                  <p style={{ fontSize: 10.5, color: "#A8A29E", margin: "-4px 0 0" }}>
                    Elegí la fecha real en la que empezó este estado (podés poner una fecha pasada si te olvidaste de cargarlo antes).
                  </p>
                  <div style={{ display: "flex", gap: 8 }}>
                    <button
                      onClick={confirmarCambio}
                      disabled={guardando}
                      style={{ flex: 1, fontSize: 12, padding: "7px 10px", borderRadius: 7, border: "none", background: C.primary, color: "white", cursor: "pointer" }}
                    >
                      {guardando ? "Guardando…" : "Confirmar"}
                    </button>
                    <button
                      onClick={cerrarForm}
                      disabled={guardando}
                      style={{ fontSize: 12, padding: "7px 10px", borderRadius: 7, border: "1px solid #EDE4D3", background: "white", color: "#78716C", cursor: "pointer" }}
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ─── Pantalla: Lecturas de kWh por unidad ─────────────────────────────────────
// Acá se carga el dato que en el Excel alimentaba el % de reparto del
// consumo variable de luz (hoja "Consumos KWH"): cuánto consumió cada
// unidad, mes a mes. El histórico 2023-2026 ya viene migrado; de acá en
// adelante, cargar la lectura de cada unidad todos los meses (junto con la
// factura de Edenor) es lo que mantiene el reparto del consumo variable
// actualizado en vez de usar un % fijo. Un solo valor por unidad+período —
// cargar de nuevo el mismo mes actualiza el valor anterior, no lo duplica.
function PantallaLecturasKwh({ unidades, configs, lecturasKwh, guardarLecturasPeriodo, guardando }) {
  const participacion = configs.find(c => c.tipo === "unidades_participacion");
  const unidadesLuz = participacion?.luz || unidades;

  const hoy = new Date();
  const periodos = [...new Set(lecturasKwh.map(l => `${l.anio}-${String(l.mes).padStart(2, "0")}`))]
    .sort((a, b) => b.localeCompare(a));

  const [editando, setEditando] = useState(null); // "YYYY-MM" del período en edición, o null si ninguna fila se está editando
  const [valores, setValores] = useState({}); // { unidad: { kwh, lectura, pct, esEstimacion } } — solo del período en edición
  const [nuevoAnio, setNuevoAnio] = useState(hoy.getFullYear());
  const [nuevoMes, setNuevoMes] = useState(hoy.getMonth() + 1);
  const [agregandoNuevo, setAgregandoNuevo] = useState(false); // true si la fila en edición es un período que todavía no existía

  function periodoAnterior(a, m) {
    return m === 1 ? [a - 1, 12] : [a, m - 1];
  }

  // Última lectura de medidor (registro continuo) conocida de la unidad en
  // el período inmediatamente anterior — se usa como referencia para
  // sugerir el consumo del mes como diferencia (actual − anterior), pero ya
  // NO se escribe sola en el input de consumo (ver bug de antes: se
  // recalculaba en cada tecla tipeada y quedaba pegada con el primer
  // dígito). El input de consumo es siempre 100% editable a mano.
  function lecturaAnteriorDe(u, a, m) {
    const [pa, pm] = periodoAnterior(a, m);
    const l = lecturasKwh.find(x => x.unidad === u && Number(x.anio) === pa && Number(x.mes) === pm);
    return (l?.lectura != null) ? Number(l.lectura) : null;
  }

  // Consumo sugerido = lectura actual (la tipeada en el form) − lectura del
  // período anterior. Se recalcula en cada render a partir del estado
  // `valores`, así que siempre refleja el número completo, nunca un dígito
  // suelto. Devuelve null si falta la lectura actual o la del mes anterior.
  function consumoSugeridoDe(u, a, m) {
    const val = valores[u];
    const lecturaActual = val?.lectura !== "" && val?.lectura != null ? Number(val.lectura) : null;
    if (lecturaActual == null || isNaN(lecturaActual)) return null;
    const anterior = lecturaAnteriorDe(u, a, m);
    if (anterior == null) return null;
    return Math.round((lecturaActual - anterior) * 100) / 100;
  }

  // Suma de los consumos (kWh) de todas las unidades del edificio para el
  // período en edición, tal como están tipeados/precargados ahora mismo en
  // el form — es la base "100%" contra la que se calcula el % sugerido de
  // cada unidad.
  function totalConsumoPeriodo() {
    let total = 0;
    for (const u of unidadesLuz) {
      const v = valores[u]?.kwh;
      const n = v !== "" && v != null ? Number(v) : NaN;
      if (!isNaN(n)) total += n;
    }
    return total;
  }

  // % sugerido de una unidad = su consumo (kWh) tipeado / la suma de todas
  // las unidades del mismo período, ×100. null si falta el consumo de esa
  // unidad o si todavía no hay ningún consumo cargado en el período.
  function pctSugeridoDe(u) {
    const v = valores[u]?.kwh;
    const n = v !== "" && v != null ? Number(v) : NaN;
    if (isNaN(n)) return null;
    const total = totalConsumoPeriodo();
    if (!total) return null;
    return Math.round((n / total) * 1000) / 10; // 1 decimal
  }

  function valoresDePeriodo(a, m) {
    const obj = {};
    for (const u of unidadesLuz) {
      const l = lecturasKwh.find(x => x.unidad === u && Number(x.anio) === a && Number(x.mes) === m);
      obj[u] = {
        kwh: l && l.kwh != null ? String(l.kwh) : "",
        lectura: l && l.lectura != null ? String(l.lectura) : "",
        pct: l && l.pct != null ? String(l.pct) : "",
        esEstimacion: l?.origen === "estimacion_manual",
      };
    }
    return obj;
  }

  function abrirEdicion(periodo) {
    const [a, m] = periodo.split("-").map(Number);
    setValores(valoresDePeriodo(a, m));
    setEditando(periodo);
    setAgregandoNuevo(false);
  }

  function abrirNuevoPeriodo() {
    const a = Number(nuevoAnio), m = Number(nuevoMes);
    const periodo = `${a}-${String(m).padStart(2, "0")}`;
    setValores(valoresDePeriodo(a, m)); // por si ya existiera algún dato suelto de ese período
    setEditando(periodo);
    setAgregandoNuevo(true);
  }

  function cancelarEdicion() {
    setEditando(null);
    setAgregandoNuevo(false);
  }

  async function onGuardarFila() {
    const [a, m] = editando.split("-").map(Number);
    await guardarLecturasPeriodo(a, m, valores);
    setEditando(null);
    setAgregandoNuevo(false);
  }

  // Cambia un campo (lectura / kwh / pct / esEstimacion) de una unidad. Cada
  // campo es independiente y 100% editable a mano — nada se sobreescribe
  // solo. El consumo y el % sugeridos se muestran aparte (ver
  // consumoSugeridoDe / pctSugeridoDe) para que el usuario los use como
  // referencia y los copie si quiere, sin que el sistema se los imponga.
  function setValorUnidad(unidad, campo, valor) {
    setValores(v => {
      const actual = v[unidad] || { kwh: "", lectura: "", pct: "", esEstimacion: false };
      return { ...v, [unidad]: { ...actual, [campo]: valor } };
    });
  }

  // Si se está agregando un período nuevo que todavía no tiene ninguna fila
  // en el histórico, se muestra arriba de todo mientras se edita.
  const periodosAMostrar = agregandoNuevo && editando && !periodos.includes(editando)
    ? [editando, ...periodos]
    : periodos;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16, maxWidth: 1080 }}>
      <div className="rc">
        <div className="rc-header" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
          <span className="rc-title">Lecturas kWh por período ({periodos.length} período{periodos.length === 1 ? "" : "s"})</span>
          {!editando && (
            <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <input type="number" value={nuevoAnio} onChange={e => setNuevoAnio(e.target.value)} style={{ width: 70 }} title="Año" />
              <input type="number" min={1} max={12} value={nuevoMes} onChange={e => setNuevoMes(e.target.value)} style={{ width: 50 }} title="Mes (1-12)" />
              <button
                onClick={abrirNuevoPeriodo}
                style={{ fontSize: 12, padding: "6px 12px", borderRadius: 7, border: `1.5px solid ${C.primary}`, background: "white", color: C.primary, cursor: "pointer" }}
              >
                + Agregar período
              </button>
            </div>
          )}
        </div>
        <div className="rc-pad" style={{ overflowX: "auto" }}>
          <table>
            <thead>
              <tr>
                <th>Período</th>
                {unidadesLuz.map(u => <th key={u}>{u}<div style={{ fontWeight: 400, fontSize: 10, color: "#A8A29E" }}>lectura / consumo / %</div></th>)}
                <th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {periodosAMostrar.map(periodo => {
                const [a, m] = periodo.split("-").map(Number);
                const enEdicion = editando === periodo;
                return (
                  <tr key={periodo}>
                    <td>{periodo}</td>
                    {unidadesLuz.map(u => {
                      if (enEdicion) {
                        const val = valores[u] || { kwh: "", lectura: "", pct: "", esEstimacion: false };
                        const sugerido = consumoSugeridoDe(u, a, m);
                        const pctSugerido = pctSugeridoDe(u);
                        return (
                          <td key={u}>
                            <input
                              type="number"
                              step="0.01"
                              placeholder="lectura"
                              title="Lectura del medidor (registro continuo/acumulado)"
                              value={val.lectura}
                              onChange={e => setValorUnidad(u, "lectura", e.target.value)}
                              style={{ width: 80, marginBottom: 2 }}
                            />

                            <input
                              type="number"
                              step="0.01"
                              placeholder="consumo kWh"
                              title="Consumo del mes (kWh) — el que se usa para el reparto. Editable a mano."
                              value={val.kwh}
                              onChange={e => setValorUnidad(u, "kwh", e.target.value)}
                              style={{ width: 80 }}
                            />
                            <div style={{ fontSize: 9.5, color: "#A8A29E", margin: "1px 0 2px" }}>
                              {sugerido != null ? (
                                <>
                                  sugerido: {sugerido} kWh{" "}
                                  <button
                                    type="button"
                                    onClick={() => setValorUnidad(u, "kwh", String(sugerido))}
                                    style={{ fontSize: 9.5, padding: "0 3px", border: "none", background: "none", color: C.primary, cursor: "pointer", textDecoration: "underline" }}
                                  >
                                    usar
                                  </button>
                                </>
                              ) : "sin sugerencia (falta lectura anterior)"}
                            </div>

                            <input
                              type="number"
                              step="0.1"
                              placeholder="% edificio"
                              title="% de reparto sobre el consumo total del edificio en este período. Editable a mano."
                              value={val.pct}
                              onChange={e => setValorUnidad(u, "pct", e.target.value)}
                              style={{ width: 80 }}
                            />
                            <div style={{ fontSize: 9.5, color: "#A8A29E", margin: "1px 0 2px" }}>
                              {pctSugerido != null ? (
                                <>
                                  sugerido: {pctSugerido}%{" "}
                                  <button
                                    type="button"
                                    onClick={() => setValorUnidad(u, "pct", String(pctSugerido))}
                                    style={{ fontSize: 9.5, padding: "0 3px", border: "none", background: "none", color: C.primary, cursor: "pointer", textDecoration: "underline" }}
                                  >
                                    usar
                                  </button>
                                </>
                              ) : "sin sugerencia (falta consumo)"}
                            </div>

                            <label style={{ display: "flex", alignItems: "center", gap: 3, fontSize: 10, color: "#A8A29E", marginTop: 2 }}>
                              <input
                                type="checkbox"
                                checked={val.esEstimacion}
                                onChange={e => setValorUnidad(u, "esEstimacion", e.target.checked)}
                              />
                              est.
                            </label>
                          </td>
                        );
                      }
                      const l = lecturasKwh.find(x => x.unidad === u && Number(x.anio) === a && Number(x.mes) === m);
                      const anomalo = l?.origen === "migracion_excel_anomalia_revisar";
                      const estimado = l?.origen === "estimacion_manual";
                      return (
                        <td key={u} style={anomalo ? { color: "#c33" } : estimado ? { color: "#8A5A00" } : undefined}>
                          {l ? (
                            <>
                              <div style={{ fontSize: 10.5, color: "#A8A29E" }}>{l.lectura != null ? `lect. ${l.lectura}` : "sin lectura"}</div>
                              <div>{l.kwh != null ? `${l.kwh} kWh` : "sin consumo"}</div>
                              <div style={{ fontSize: 10.5, color: "#A8A29E" }}>{l.pct != null ? `${l.pct}%` : ""}</div>
                              {anomalo && <div style={{ fontSize: 10 }}>⚠ revisar (Excel)</div>}
                              {estimado && <div style={{ fontSize: 10 }}>(estimación)</div>}
                            </>
                          ) : "—"}
                        </td>
                      );
                    })}
                    <td>
                      {enEdicion ? (
                        <div style={{ display: "flex", gap: 6 }}>
                          <button
                            onClick={onGuardarFila}
                            disabled={guardando}
                            style={{ fontSize: 11.5, padding: "5px 10px", borderRadius: 6, border: "none", background: C.primary, color: "white", cursor: "pointer" }}
                          >
                            {guardando ? "Guardando…" : "Guardar"}
                          </button>
                          <button
                            onClick={cancelarEdicion}
                            disabled={guardando}
                            style={{ fontSize: 11.5, padding: "5px 10px", borderRadius: 6, border: "1px solid #EDE4D3", background: "white", color: "#78716C", cursor: "pointer" }}
                          >
                            Cancelar
                          </button>
                        </div>
                      ) : (
                        <button
                          onClick={() => abrirEdicion(periodo)}
                          disabled={!!editando}
                          style={{ fontSize: 11.5, padding: "5px 10px", borderRadius: 6, border: `1.5px solid ${C.primary}`, background: "white", color: C.primary, cursor: editando ? "default" : "pointer", opacity: editando ? 0.5 : 1 }}
                        >
                          Editar
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
              {periodosAMostrar.length === 0 && (
                <tr><td colSpan={unidadesLuz.length + 2} style={{ color: "#A8A29E", fontSize: 12 }}>Todavía no hay lecturas cargadas.</td></tr>
              )}
            </tbody>
          </table>
        </div>
        <p style={{ fontSize: 11, color: "#A8A29E", padding: "0 14px 12px" }}>
          Cada unidad tiene tres datos por período: la <strong>lectura</strong> (el registro continuo/acumulado que marca el medidor ese mes), el <strong>consumo</strong> (los kWh de ese mes) y el <strong>%</strong> de reparto sobre el consumo total del edificio. Los tres son editables a mano — nada se sobreescribe solo. Debajo de consumo y de % aparece el cálculo real como sugerencia (consumo = lectura actual − lectura del mes anterior; % = consumo de la unidad / suma de consumos de todas las unidades del período) — tocá "usar" para copiarlo al campo, o dejá tu propio valor si preferís corregirlo. Podés cargar todas las unidades del período de una sola vez y guardarlas con un click; dejá en blanco las que todavía no tengas. Marcá "est." en la unidad cuyo consumo sea una estimación tuya (no lectura real del medidor) — una lectura real siempre tiene prioridad al calcular el reparto.
        </p>
      </div>
    </div>
  );
}

// ─── Pantalla: Dashboard ───────────────────────────────────────────────────
// Primera versión: reparto de LUZ del último período cargado, usando el
// motor de ocupación para el consumo fijo. El resto (gas, bomba, alquiler,
// Visa, comparativa histórica) queda para la próxima sesión — ver los
// "Pendientes" al pie del plan.
//
// Por qué solo luz por ahora: es el único servicio cuyas facturas migradas
// ya traen "consumo_fijo" y "consumo_variable" separados (Edenor). Las
// facturas de Naturgy migradas solo traen total + m³ + personas, sin ese
// desglose — por eso el reparto de gas sigue con el criterio viejo (por
// personas) hasta que se decida si vale la pena volver a extraer un cargo
// fijo aparte también para gas.
// Calcula el % de consumo variable de cada unidad para un período puntual,
// a partir de las lecturas de kWh cargadas en `serv_lecturas_kwh` (reemplaza
// el % fijo que antes se pegaba a mano desde el Excel — ver PLAN, hallazgo
// de la sexta sesión). Devuelve null si no hay lecturas para ese período
// (factura sin lecturas cargadas todavía), para que quien llama pueda
// decidir el fallback (hoy: la última config estática conocida).
// `anomalo: true` marca períodos con lecturas migradas del Excel que traían
// valores negativos (corrección de medidor no aclarada) — el % sale igual,
// pero se muestra con advertencia en vez de como un dato confiable.
// `soloReales`: si es true, ignora filas cargadas como estimación tuya
// (`origen: "estimacion_manual"`) y solo cuenta lecturas reales del medidor
// (carga manual del visor, o migradas del Excel). Se usa así para el primer
// paso de `resolverPctVariableLuz` — la estimación manual se resuelve aparte.
function pctVariablePorLecturas(lecturasKwh, unidadesLuz, anio, mes, { soloReales = false } = {}) {
  let delPeriodo = lecturasKwh.filter(l => Number(l.anio) === Number(anio) && Number(l.mes) === Number(mes) && unidadesLuz.includes(l.unidad));
  if (soloReales) delPeriodo = delPeriodo.filter(l => l.origen !== "estimacion_manual");
  if (!delPeriodo.length) return null;
  const anomalo = delPeriodo.some(l => l.origen === "migracion_excel_anomalia_revisar");
  const porUnidad = {};
  let total = 0;
  for (const u of unidadesLuz) {
    const lec = delPeriodo.find(l => l.unidad === u);
    const kwh = lec ? Number(lec.kwh) : 0;
    porUnidad[u] = kwh;
    total += kwh;
  }
  if (total <= 0) return { pct: null, anomalo, total, cantidadUnidadesConDato: delPeriodo.length };
  const pct = {};
  for (const u of unidadesLuz) pct[u] = (porUnidad[u] / total) * 100;
  return { pct, anomalo, total, cantidadUnidadesConDato: delPeriodo.length };
}

// Referencia automática para períodos sin lectura propia: para cada unidad,
// busca su última lectura REAL conocida en o antes del período pedido
// (ignora estimaciones manuales de otros meses) y calcula el % que resultaría
// de esos últimos datos reales — sirve como "idea" de referencia, pero NO
// pesa la cantidad de personas actuales de cada depto (eso queda a tu
// criterio manual, ver `estimacion_manual`). Devuelve también de qué período
// viene el dato de referencia de cada unidad, para poder mostrarlo.
function estimacionReferenciaKwh(lecturasKwh, unidadesLuz, anio, mes) {
  const clave = Number(anio) * 12 + Number(mes);
  const porUnidad = {};
  const origenPeriodo = {};
  for (const u of unidadesLuz) {
    const reales = lecturasKwh
      .filter(l => l.unidad === u && l.origen !== "estimacion_manual" && (Number(l.anio) * 12 + Number(l.mes)) <= clave)
      .sort((a, b) => (Number(b.anio) * 12 + Number(b.mes)) - (Number(a.anio) * 12 + Number(a.mes)));
    porUnidad[u] = reales[0] ? Number(reales[0].kwh) || 0 : 0;
    origenPeriodo[u] = reales[0] ? `${String(reales[0].mes).padStart(2, "0")}/${reales[0].anio}` : null;
  }
  const total = Object.values(porUnidad).reduce((s, v) => s + v, 0);
  if (total <= 0) return null;
  const pct = {};
  for (const u of unidadesLuz) pct[u] = (porUnidad[u] / total) * 100;
  return { pct, origenPeriodo };
}

// Resuelve el % de reparto de consumo variable de luz para un período,
// probando en orden (y usándolo en Dashboard/Histórico/Cuentas Personales
// para que los tres calculen siempre lo mismo):
//   1. Lectura REAL cargada para ese período exacto (dato más confiable).
//   2. Estimación tuya cargada a mano para ese período exacto
//      (`origen: "estimacion_manual"`, pantalla "Lecturas kWh").
//   3. Referencia automática: última lectura real conocida por unidad,
//      mostrada solo como idea, nunca como reemplazo de tu criterio.
//   4. Último recurso: el % fijo viejo pegado del Excel (`serv_config`).
function resolverPctVariableLuz(lecturasKwh, configs, unidadesLuz, anio, mes) {
  const real = pctVariablePorLecturas(lecturasKwh, unidadesLuz, anio, mes, { soloReales: true });
  if (real?.pct) return { pct: real.pct, fuente: "real", anomalo: real.anomalo, cantidadUnidadesConDato: real.cantidadUnidadesConDato };

  const hayEstimacionDelPeriodo = lecturasKwh.some(l => l.origen === "estimacion_manual" && Number(l.anio) === Number(anio) && Number(l.mes) === Number(mes) && unidadesLuz.includes(l.unidad));
  if (hayEstimacionDelPeriodo) {
    const manual = pctVariablePorLecturas(lecturasKwh, unidadesLuz, anio, mes);
    if (manual?.pct) return { pct: manual.pct, fuente: "manual" };
  }

  const referencia = estimacionReferenciaKwh(lecturasKwh, unidadesLuz, anio, mes);
  if (referencia?.pct) return { pct: referencia.pct, fuente: "referencia", origenPeriodo: referencia.origenPeriodo };

  const pctVariableCfg = configs.find(c => c.tipo?.startsWith("reparto_luz_consumo_variable_pct"));
  if (pctVariableCfg) {
    const pct = {};
    for (const u of unidadesLuz) pct[u] = pctVariableCfg[u] || 0;
    return { pct, fuente: "fijo_antiguo" };
  }
  return { pct: null, fuente: "sin_dato" };
}

// Cartel que explica de dónde salió el % de consumo variable usado, según
// `resolverPctVariableLuz`. Nunca oculta que es una estimación cuando lo es.
function EstadoFuentePct({ resuelto, anio, mes }) {
  const periodo = `${String(mes).padStart(2, "0")}/${anio}`;
  if (resuelto.fuente === "real") {
    return (
      <div className="rc" style={{ borderColor: resuelto.anomalo ? "#c33" : "#3a9", padding: "7px 12px", fontSize: 12.5, color: resuelto.anomalo ? "#a22" : "#276" }}>
        {resuelto.anomalo
          ? <>Consumo variable repartido con lecturas de kWh de {periodo}, pero este período tiene una lectura marcada como anómala en el histórico migrado del Excel (corrección de medidor sin aclarar) — revisar antes de confiar en este número.</>
          : <>Consumo variable repartido según kWh reales cargados para {periodo} ({resuelto.cantidadUnidadesConDato} unidad{resuelto.cantidadUnidadesConDato === 1 ? "" : "es"} con lectura).</>}
      </div>
    );
  }
  if (resuelto.fuente === "manual") {
    return (
      <div className="rc" style={{ borderColor: "#8A5A00", background: C.goldBg, padding: "7px 12px", fontSize: 12.5, color: "#8A5A00" }}>
        Consumo variable repartido con el % que estimaste vos a mano para {periodo} (pestaña "Lecturas kWh") — no hay lectura real del medidor cargada para este mes.
      </div>
    );
  }
  if (resuelto.fuente === "referencia") {
    const detalle = Object.entries(resuelto.origenPeriodo || {}).filter(([, v]) => v).map(([u, v]) => `${u}: ${v}`).join(" · ");
    return (
      <div className="rc" style={{ borderColor: "#EDE4D3", padding: "7px 12px", fontSize: 12.5, color: "#78716C" }}>
        No hay lectura ni estimación tuya para {periodo} — como idea de referencia, se calculó el % con la última lectura real conocida de cada unidad{detalle && <> ({detalle})</>}. No pesa la cantidad de personas actuales; si querés, cargá tu propia estimación en "Lecturas kWh".
      </div>
    );
  }
  return (
    <div className="rc" style={{ borderColor: "#EDE4D3", padding: "7px 12px", fontSize: 12.5, color: "#78716C" }}>
      Todavía no hay ninguna lectura de kWh cargada — el consumo variable se reparte con el último % fijo conocido (config vieja pegada del Excel).
    </div>
  );
}

// Reparte un monto en partes iguales entre la cantidad total de unidades
// que participan de luz — confirmado con Ale: el Consumo fijo y los
// Impuestos/tasa/otros de luz SIEMPRE se dividen por la cantidad de deptos
// (hoy 4), estén ocupados o no, sin pesar días de ocupación ni personas.
// (El consumo variable sigue aparte, por lectura real de kWh — ver
// `resolverPctVariableLuz` — y el Gas sigue con su propio criterio de
// personas × días, sin tocar.)
function repartoIgualitarioPorUnidades(monto, unidades) {
  const porUnidad = {};
  const n = unidades.length;
  for (const u of unidades) porUnidad[u] = n > 0 ? Math.round((monto / n) * 100) / 100 : 0;
  return porUnidad;
}

function PantallaDashboard({ facturas, configs, ocupacion, lecturasKwh, unidadesInfo }) {
  const participacion = configs.find(c => c.tipo === "unidades_participacion");
  const unidadesLuz = participacion?.luz || [];

  const facturasEdenor = facturas
    .filter(f => f.fuente === "edenor")
    .sort((a, b) => (b.anio - a.anio) || (b.mes - a.mes));
  const ultimaFactura = facturasEdenor[0];

  if (!ultimaFactura) {
    return <div className="rc rc-pad" style={{ color: "#A8A29E", fontSize: 13 }}>Todavía no hay facturas de Edenor cargadas.</div>;
  }
  if (!unidadesLuz.length) {
    return <div className="rc rc-pad" style={{ color: "#A8A29E", fontSize: 13 }}>Falta configurar qué unidades participan del reparto de luz (<code>serv_config</code>, <code>unidades_participacion</code>).</div>;
  }

  const { anio, mes, consumo_fijo, consumo_variable, impuestos = 0, tasa_municipal = 0, otros = 0, total } = ultimaFactura;
  const { inicio: periodoInicio, fin: finMes } = periodoFacturacion(anio, mes);

  const historialLuz = {};
  for (const u of unidadesLuz) historialLuz[u] = ocupacion[u] || [];

  // `diasOcupado` se sigue calculando solo para mostrarlo como dato
  // informativo en la columna "Días ocupado" de la tabla — ya NO se usa
  // para repartir el consumo fijo (ver `repartoIgualitarioPorUnidades`).
  const { diasOcupado } = repartoConsumoFijoPorOcupacion(consumo_fijo, historialLuz, periodoInicio, finMes);
  const fijaPorUnidad = repartoIgualitarioPorUnidades(consumo_fijo, unidadesLuz);

  // % de consumo variable — resuelto con `resolverPctVariableLuz`: real del
  // período > estimación manual tuya del período > referencia automática
  // (última lectura real conocida) > % fijo viejo del Excel. Ver comentario
  // de esa función para el orden completo.
  const resuelto = resolverPctVariableLuz(lecturasKwh, configs, unidadesLuz, anio, mes);
  const variablePorUnidad = {};
  for (const u of unidadesLuz) {
    variablePorUnidad[u] = Math.round(consumo_variable * ((resuelto.pct?.[u] || 0) / 100) * 100) / 100;
  }

  // Impuestos + tasa municipal + otros: confirmado con Ale — se reparten
  // en partes iguales entre la cantidad de unidades, igual que el consumo
  // fijo (no proporcional a días ocupado ni a personas).
  const otrosCargos = impuestos + tasa_municipal + (otros || 0);
  const otrosPorUnidad = repartoIgualitarioPorUnidades(otrosCargos, unidadesLuz);

  const filas = unidadesLuz.map(u => {
    const total = Math.round((fijaPorUnidad[u] + variablePorUnidad[u] + otrosPorUnidad[u]) * 100) / 100;
    return { unidad: u, fija: fijaPorUnidad[u], variable: variablePorUnidad[u], otros: otrosPorUnidad[u], total, diasOcupado: diasOcupado[u] };
  });

  // Gas — reparto por personas (criterio confirmado, ver plan), calculado
  // sobre la última factura de Naturgy con `montoGasUnidad` por cada unidad
  // que participa del gas (`unidades_participacion.gas`).
  const participacionGas = configs.find(c => c.tipo === "unidades_participacion");
  const unidadesGas = participacionGas?.gas || [];
  const facturasNaturgy = facturas
    .filter(f => f.fuente === "naturgy")
    .sort((a, b) => (b.anio - a.anio) || (b.mes - a.mes));
  const filasGas = unidadesGas
    .map(u => ({ unidad: u, ...montoGasUnidad(facturasNaturgy, configs, ocupacion, u, unidadesInfo) }))
    .filter(f => f.monto != null);
  const totalGasFactura = facturasNaturgy[0]?.total ?? null;
  const periodoGas = facturasNaturgy[0] ? `${String(facturasNaturgy[0].mes).padStart(2, "0")}/${facturasNaturgy[0].anio}` : null;

  // Tabla nueva: personas por depto (mismo dato que usa el reparto de gas,
  // `unidadesInfo[u].personas`) y el consumo de kWh de cada unidad para
  // ESTE período puntual (lectura del medidor + kWh consumidos), con el %
  // que ya resolvió `resolverPctVariableLuz` más arriba — no usa días
  // ocupado ni cantidad de personas para estas dos últimas columnas, solo
  // la lectura real y el consumo del período (confirmado con Ale, no tocar
  // el reparto de consumo fijo/impuestos por días-ocupado).
  // Incluye también las unidades que participan de gas pero no de luz
  // (ej. PA1, que no tiene medidor propio de Edenor) — para esas, lectura
  // y consumo de luz quedan en "—", pero las personas sí importan porque
  // ese dato se usa para el reparto de gas.
  const unidadesPersonasLuz = [...unidadesLuz, ...unidadesGas.filter(u => !unidadesLuz.includes(u))];
  const filasPersonasLuz = unidadesPersonasLuz.map(u => {
    const personas = Number(unidadesInfo?.[u]?.personas) || 0;
    const lecturaUnidad = lecturasKwh.find(l => l.unidad === u && Number(l.anio) === Number(anio) && Number(l.mes) === Number(mes));
    const lectura = lecturaUnidad?.lectura != null ? Number(lecturaUnidad.lectura) : null;
    const consumoKwh = lecturaUnidad?.kwh != null ? Number(lecturaUnidad.kwh) : null;
    const pctConsumo = resuelto.pct?.[u] != null ? resuelto.pct[u] : null;
    return { unidad: u, personas, lectura, consumoKwh, pctConsumo };
  });
  const totalPersonasLuz = filasPersonasLuz.reduce((s, f) => s + f.personas, 0);

  return (
    <div className="dash-compacto" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {/* Estilos acotados a esta pantalla — achican paddings/márgenes para que
          entre todo en una sola vista sin scroll, sin tocar el resto del módulo.
          Las tablas usan width:auto (en vez del 100% global) para que se
          ajusten al contenido en vez de estirarse a todo el ancho del panel. */}
      <style>{`
        .dash-compacto .rc-header { padding: 8px 12px; }
        .dash-compacto .rc-pad { padding: 8px 12px; }
        .dash-compacto table { width: auto; }
        .dash-compacto table th, .dash-compacto table td { padding: 4px 10px; }
        .dash-compacto table tr[data-unidad] td:first-child { border-left: 3px solid transparent; }
        .dash-compacto .totales-resaltados { display: flex; flex-wrap: wrap; gap: 6px 18px; margin-top: 8px; padding-top: 8px; border-top: 1px solid #EDE4D3; }
        .dash-compacto .totales-resaltados .etiqueta { font-size: 11.5px; color: #A8A29E; }
        .dash-compacto .totales-resaltados .valor { font-size: 12.5px; font-weight: 700; color: #44403C; }
        .dash-compacto .totales-resaltados .valor.total { color: ${C.primary}; }
      `}</style>

      <div className="rc" style={{ borderColor: C.goldBorder, background: C.goldBg, padding: "7px 12px", fontSize: 12, color: "#8A5A00" }}>
        Bomba de agua sigue pendiente de confirmar unidades (ver plan). Consumo fijo e impuestos/tasa/otros de luz se reparten en partes iguales entre las {unidadesLuz.length} unidades — confirmado, no depende de días ocupados ni de personas.
        {!Object.keys(ocupacion).length && " La columna \"Días ocupado\" es solo informativa — como todavía no cargaste ocupación, se asume el período completo."}
      </div>

      <EstadoFuentePct resuelto={resuelto} anio={anio} mes={mes} />

      <div className="rc" style={{ maxWidth: "fit-content" }}>
        <div className="rc-header">
          <span className="rc-title">Luz — {String(mes).padStart(2, "0")}/{anio}</span>
        </div>
        <div className="rc-pad" style={{ overflowX: "auto" }}>
          <table>
            <thead>
              <tr><th>Unidad</th><th>Días ocupado</th><th>Consumo fijo</th><th>Consumo variable</th><th>Impuestos/otros</th><th>Total</th></tr>
            </thead>
            <tbody>
              {filas.map(f => {
                const pal = paletteUnidad(f.unidad);
                return (
                  <tr key={f.unidad} data-unidad={f.unidad} style={{ background: pal.bg }}>
                    <td style={{ borderLeft: `3px solid ${pal.accent}` }}>{f.unidad}{unidadesInfo?.[f.unidad]?.nombreReferencia && <div style={{ fontSize: 10.5, color: "#A8A29E" }}>{unidadesInfo[f.unidad].nombreReferencia}</div>}</td>
                    <td>{f.diasOcupado}</td>
                    <td>${f.fija.toLocaleString("es-AR")}</td>
                    <td>${f.variable.toLocaleString("es-AR")}</td>
                    <td>${f.otros.toLocaleString("es-AR")}</td>
                    <td><strong>${f.total.toLocaleString("es-AR")}</strong></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="totales-resaltados">
            <div><span className="etiqueta">Consumo fijo: </span><span className="valor">${consumo_fijo.toLocaleString("es-AR")}</span></div>
            <div><span className="etiqueta">Consumo variable: </span><span className="valor">${consumo_variable.toLocaleString("es-AR")}</span></div>
            <div><span className="etiqueta">Impuestos/otros: </span><span className="valor">${otrosCargos.toLocaleString("es-AR")}</span></div>
            <div><span className="etiqueta">Total: </span><span className="valor total">${total.toLocaleString("es-AR")}</span></div>
          </div>
        </div>
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
        <div className="rc" style={{ maxWidth: "fit-content" }}>
          <div className="rc-header">
            <span className="rc-title">Gas — {periodoGas || "sin factura cargada"}</span>
          </div>
          <div className="rc-pad" style={{ overflowX: "auto" }}>
            {filasGas.length ? (
              <>
                <table>
                  <thead>
                    <tr><th>Unidad</th><th>Días ocupado</th><th>Total</th></tr>
                  </thead>
                  <tbody>
                    {filasGas.map(f => {
                      const pal = paletteUnidad(f.unidad);
                      return (
                        <tr key={f.unidad} data-unidad={f.unidad} style={{ background: pal.bg }}>
                          <td style={{ borderLeft: `3px solid ${pal.accent}` }}>{f.unidad}{unidadesInfo?.[f.unidad]?.nombreReferencia && <div style={{ fontSize: 10.5, color: "#A8A29E" }}>{unidadesInfo[f.unidad].nombreReferencia}</div>}</td>
                          <td>{f.diasOcupado}</td>
                          <td><strong>${f.monto.toLocaleString("es-AR")}</strong></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {totalGasFactura != null && (
                  <div className="totales-resaltados">
                    <div><span className="etiqueta">Total: </span><span className="valor total">${totalGasFactura.toLocaleString("es-AR")}</span></div>
                  </div>
                )}
              </>
            ) : (
              <p style={{ fontSize: 12.5, color: "#A8A29E" }}>
                Falta la última factura de Naturgy, o la cantidad de personas por unidad (cargala en la pestaña "Ocupación").
              </p>
            )}
          </div>
        </div>

        <div className="rc" style={{ maxWidth: "fit-content" }}>
          <div className="rc-header">
            <span className="rc-title">Personas y consumo de luz — {String(mes).padStart(2, "0")}/{anio}</span>
          </div>
          <div className="rc-pad" style={{ overflowX: "auto" }}>
            <table>
              <thead>
                <tr><th>Unidad</th><th>Personas</th><th>% personas</th><th>Lectura</th><th>Consumo (kWh)</th><th>% consumo</th></tr>
              </thead>
              <tbody>
                {filasPersonasLuz.map(f => {
                  const pal = paletteUnidad(f.unidad);
                  const pctPersonas = totalPersonasLuz > 0 ? (f.personas / totalPersonasLuz) * 100 : 0;
                  return (
                    <tr key={f.unidad} data-unidad={f.unidad} style={{ background: pal.bg }}>
                      <td style={{ borderLeft: `3px solid ${pal.accent}` }}>{f.unidad}{unidadesInfo?.[f.unidad]?.nombreReferencia && <div style={{ fontSize: 10.5, color: "#A8A29E" }}>{unidadesInfo[f.unidad].nombreReferencia}</div>}</td>
                      <td>{f.personas}</td>
                      <td>{pctPersonas.toFixed(1)}%</td>
                      <td>{f.lectura != null ? f.lectura.toLocaleString("es-AR") : "—"}</td>
                      <td>{f.consumoKwh != null ? `${f.consumoKwh.toLocaleString("es-AR")} kWh` : "—"}</td>
                      <td>{f.pctConsumo != null ? `${f.pctConsumo.toFixed(1)}%` : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="totales-resaltados">
              <div><span className="etiqueta">Personas: </span><span className="valor">{totalPersonasLuz}</span></div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Pantalla: Histórico por unidad ───────────────────────────────────────────
// Mismo criterio que el Dashboard: consumo fijo e impuestos/otros por
// partes iguales entre unidades (`repartoIgualitarioPorUnidades`), consumo
// variable por lectura real de kWh — recorriendo TODAS las facturas de
// Edenor cargadas, no solo la última, para ver la evolución período a
// período. Por ahora solo luz (igual que el Dashboard) — cuando se sume el
// reparto de gas por consumo real y el de bomba de agua, se puede ampliar
// acá también.
// Edenor factura tomando la lectura del medidor del día 25 de un mes al 24
// del mes siguiente (no el mes calendario) — por eso los "días ocupado" que
// se usan para repartir consumo fijo, impuestos/otros de luz, y también el
// reparto de gas por ocupación, se cuentan sobre ESE rango, no sobre el mes
// completo. Un período rotulado "MM/AAAA" (el mes de la factura) corresponde
// a 25/(MM-1)/AAAA hasta 24/MM/AAAA (el `fin` es exclusivo: hasta el
// 25/MM/AAAA sin incluirlo, así el 24 queda como último día contado).
// Cálculo fijo — no cambiar sin confirmar con Ale.
function periodoFacturacion(anio, mes) {
  const mesPrev = mes === 1 ? 12 : mes - 1;
  const anioPrev = mes === 1 ? anio - 1 : anio;
  const inicio = `${anioPrev}-${String(mesPrev).padStart(2, "0")}-25`;
  const fin = `${anio}-${String(mes).padStart(2, "0")}-25`;
  return { inicio, fin };
}

function calcularRepartoPeriodo(factura, unidadesLuz, ocupacion) {
  const { anio, mes, consumo_fijo, consumo_variable, impuestos = 0, tasa_municipal = 0, otros = 0, total } = factura;
  if (consumo_fijo == null || consumo_variable == null) return null; // factura incompleta, no se puede repartir

  const { inicio: periodoInicio, fin: finMes } = periodoFacturacion(anio, mes);

  const historialLuz = {};
  for (const u of unidadesLuz) historialLuz[u] = ocupacion[u] || [];

  // `diasOcupado` queda solo como dato informativo (columna de la tabla) —
  // el reparto de fijo e impuestos/otros de luz es por partes iguales entre
  // unidades, confirmado con Ale (ver `repartoIgualitarioPorUnidades`).
  const { diasOcupado } = repartoConsumoFijoPorOcupacion(consumo_fijo, historialLuz, periodoInicio, finMes);
  const fijaPorUnidad = repartoIgualitarioPorUnidades(consumo_fijo, unidadesLuz);

  const otrosCargos = impuestos + tasa_municipal + (otros || 0);
  const otrosPorUnidad = repartoIgualitarioPorUnidades(otrosCargos, unidadesLuz);

  return { anio, mes, totalFactura: total, fijaPorUnidad, otrosPorUnidad, diasOcupado, consumo_fijo, consumo_variable, otrosCargos };
}

function PantallaHistoricoUnidades({ facturas, configs, ocupacion, lecturasKwh }) {
  const participacion = configs.find(c => c.tipo === "unidades_participacion");
  const unidadesLuz = participacion?.luz || [];

  const facturasEdenor = facturas
    .filter(f => f.fuente === "edenor")
    .sort((a, b) => (b.anio - a.anio) || (b.mes - a.mes));

  if (!facturasEdenor.length) {
    return <div className="rc rc-pad" style={{ color: "#A8A29E", fontSize: 13 }}>Todavía no hay facturas de Edenor cargadas.</div>;
  }
  if (!unidadesLuz.length) {
    return <div className="rc rc-pad" style={{ color: "#A8A29E", fontSize: 13 }}>Falta configurar qué unidades participan del reparto de luz (<code>serv_config</code>, <code>unidades_participacion</code>).</div>;
  }

  const periodos = facturasEdenor
    .map(f => calcularRepartoPeriodo(f, unidadesLuz, ocupacion))
    .filter(Boolean);

  return (
    <div className="rc">
      <div className="rc-header"><span className="rc-title">Histórico de luz por unidad ({periodos.length} período{periodos.length === 1 ? "" : "s"})</span></div>
      <div className="rc-pad" style={{ overflowX: "auto" }}>
        <table>
          <thead>
            <tr>
              <th>Período</th>
              {unidadesLuz.map(u => <th key={u} colSpan={2} style={{ textAlign: "center" }}>{u}</th>)}
            </tr>
            <tr>
              <th></th>
              {unidadesLuz.map(u => (
                <React.Fragment key={u}>
                  <th style={{ fontWeight: 400, color: "#A8A29E" }}>Días</th>
                  <th style={{ fontWeight: 400, color: "#A8A29E" }}>Total</th>
                </React.Fragment>
              ))}
            </tr>
          </thead>
          <tbody>
            {periodos.map(p => {
              const resuelto = resolverPctVariableLuz(lecturasKwh, configs, unidadesLuz, p.anio, p.mes);
              const etiquetaFuente = { real: null, manual: " (estimado por vos)", referencia: " (referencia)", fijo_antiguo: " (%fijo)" }[resuelto.fuente];
              return (
                <tr key={`${p.anio}-${p.mes}`}>
                  <td>
                    {String(p.mes).padStart(2, "0")}/{p.anio}
                    {resuelto.fuente === "real" && resuelto.anomalo && <span title="Lectura de kWh marcada como anómala en el histórico migrado — revisar" style={{ color: "#c33" }}> ⚠</span>}
                    {etiquetaFuente && <span style={{ color: "#A8A29E" }}>{etiquetaFuente}</span>}
                  </td>
                  {unidadesLuz.map(u => {
                    const pctU = resuelto.pct?.[u] || 0;
                    const variable = Math.round(p.consumo_variable * (pctU / 100) * 100) / 100;
                    const totalU = Math.round((p.fijaPorUnidad[u] + variable + p.otrosPorUnidad[u]) * 100) / 100;
                    return (
                      <React.Fragment key={u}>
                        <td>{p.diasOcupado[u]}</td>
                        <td><strong>${totalU.toLocaleString("es-AR")}</strong></td>
                      </React.Fragment>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
        <p style={{ fontSize: 11, color: "#A8A29E", marginTop: 10 }}>
          Consumo fijo e impuestos/otros por días-ocupado (mismo criterio que el Dashboard). El % de consumo variable sigue el mismo orden que el Dashboard: lectura real del período, estimación tuya cargada a mano, referencia automática (última lectura real conocida), y por último el % fijo viejo del Excel — ⚠ marca lecturas migradas con un valor anómalo (revisar). Todavía solo luz.
        </p>
      </div>
    </div>
  );
}

// ─── Pantalla: Cuentas Personales ─────────────────────────────────────────────
// Separada del resto del módulo (que reparte gastos ENTRE las 4-5 unidades del
// edificio): acá se arma lo que Ale paga de su propio bolsillo — alquiler de
// donde vive (contrato en `alq_contratos`, gestionado por Inmobiliaria Álvarez,
// Ale es el inquilino) + su parte de luz/gas del edificio (unidad "PB2", mismo
// motor de reparto que el Dashboard/Histórico) + ítems sueltos que sumen o
// resten (ej. descuento de gestión inmobiliaria, algo puntual de un mes) +
// resumen de la tarjeta en dólares. Fuente de la config: serv_config
// (tipo: "cuentas_personales_config") — contrato_alquiler_id, contrato_alquiler_tenant_id, unidad_personal.
const mesActualIso = () => hoyIso().slice(0, 7); // "YYYY-MM"

// `periodoFiltro` (formato "YYYY-MM") es el "mes de datos" elegido en
// Cuentas Personales. Si hay una factura de Edenor cargada para ese período
// exacto, se usa esa; si no, se cae de respaldo a la más reciente cargada
// (`sinDatoDelMes: true` para poder avisarlo en la pantalla).
function montoLuzUnidad(facturasEdenor, configs, ocupacion, unidad, lecturasKwh, periodoFiltro) {
  const participacion = configs.find(c => c.tipo === "unidades_participacion");
  const unidadesLuz = participacion?.luz || [];
  if (!unidadesLuz.includes(unidad)) return null;
  const delPeriodo = periodoFiltro
    ? facturasEdenor.find(f => `${f.anio}-${String(f.mes).padStart(2, "0")}` === periodoFiltro)
    : null;
  const ultima = delPeriodo || facturasEdenor[0];
  if (!ultima) return null;
  const sinDatoDelMes = !!periodoFiltro && !delPeriodo && !!ultima;
  const p = calcularRepartoPeriodo(ultima, unidadesLuz, ocupacion);
  if (!p) return null;
  const resuelto = resolverPctVariableLuz(lecturasKwh || [], configs, unidadesLuz, p.anio, p.mes);
  const pctU = resuelto.pct?.[unidad] || 0;
  const variable = Math.round(p.consumo_variable * (pctU / 100) * 100) / 100;
  const monto = Math.round((p.fijaPorUnidad[unidad] + variable + p.otrosPorUnidad[unidad]) * 100) / 100;
  return { monto, periodo: `${String(p.mes).padStart(2, "0")}/${p.anio}`, fuente: resuelto.fuente, anomalo: !!resuelto.anomalo, sinDatoDelMes };
}

// Reparto de gas por personas × días de ocupación — el peso de cada unidad
// es su cantidad de personas actuales (misma fuente que antes: `unidadesInfo`,
// serv_config tipo "unidades_info", con respaldo en `reparto_gas_personas_actual`)
// multiplicada por los días que estuvo ocupada dentro del período de la
// factura (usa `repartoConsumoFijoPorOcupacion` solo para calcular esos
// días — luz ya NO usa este motor para el consumo fijo, ver
// `repartoIgualitarioPorUnidades`). Así una unidad que estuvo desocupada
// parte del mes no paga como si hubiese tenido gente todo el período.
// GAS: no tocar este criterio.
function montoGasUnidad(facturasNaturgy, configs, ocupacion, unidad, unidadesInfo, periodoFiltro) {
  const participacion = configs.find(c => c.tipo === "unidades_participacion");
  const unidadesGas = participacion?.gas || [];
  if (!unidadesGas.includes(unidad)) return null;
  const delPeriodo = periodoFiltro
    ? facturasNaturgy.find(f => `${f.anio}-${String(f.mes).padStart(2, "0")}` === periodoFiltro)
    : null;
  const ultima = delPeriodo || facturasNaturgy[0];
  if (!ultima || ultima.total == null) return null;
  const sinDatoDelMes = !!periodoFiltro && !delPeriodo;

  const { inicio: periodoInicio, fin: finMes } = periodoFacturacion(ultima.anio, ultima.mes);
  const historialGas = {};
  for (const u of unidadesGas) historialGas[u] = ocupacion?.[u] || [];
  const { diasOcupado } = repartoConsumoFijoPorOcupacion(1, historialGas, periodoInicio, finMes);

  const personasCfg = configs.find(c => c.tipo === "reparto_gas_personas_actual");
  // "PA1" a veces sigue guardado con la clave vieja "P1-1" (pendiente de corregir
  // en serv_config — ver plan) — soportamos las dos para no romper el cálculo.
  const personasDe = (u) => {
    const deOcupacion = unidadesInfo?.[u]?.personas;
    if (deOcupacion != null && deOcupacion !== "") return Number(deOcupacion);
    return Number(personasCfg?.[u] ?? (u === "PA1" ? personasCfg?.["P1-1"] : undefined) ?? 0);
  };
  const pesoDe = (u) => personasDe(u) * (diasOcupado?.[u] || 0);
  const totalPeso = unidadesGas.reduce((s, u) => s + pesoDe(u), 0);
  if (!totalPeso) return null;
  const monto = Math.round(ultima.total * (pesoDe(unidad) / totalPeso) * 100) / 100;
  return {
    monto,
    periodo: `${String(ultima.mes).padStart(2, "0")}/${ultima.anio}`,
    sinDatoDelMes,
    diasOcupado: diasOcupado?.[unidad] ?? null,
    personas: personasDe(unidad),
  };
}

// Selector chico de período (año + mes) que trabaja con un string "YYYY-MM".
// Se usa para elegir el ciclo a cerrar, el mes de datos a cargar, y el
// período de un ítem suelto — todo lo que antes estaba fijo al mes en curso.
function SelectorPeriodo({ value, onChange, disabled }) {
  const [anio, mesStr] = (value || mesActualIso()).split("-");
  const mes = Number(mesStr);
  const anioActual = new Date().getFullYear();
  const anios = [];
  for (let a = anioActual + 1; a >= 2023; a--) anios.push(a);
  return (
    <span style={{ display: "inline-flex", gap: 6 }}>
      <select disabled={disabled} value={mes} onChange={e => onChange(`${anio}-${String(e.target.value).padStart(2, "0")}`)} style={{ fontSize: 13, minWidth: 62, padding: "6px 8px" }}>
        {Array.from({ length: 12 }, (_, i) => i + 1).map(m => <option key={m} value={m}>{String(m).padStart(2, "0")}</option>)}
      </select>
      <select disabled={disabled} value={anio} onChange={e => onChange(`${e.target.value}-${mesStr}`)} style={{ fontSize: 13, minWidth: 78, padding: "6px 8px" }}>
        {anios.map(a => <option key={a} value={a}>{a}</option>)}
      </select>
    </span>
  );
}

// Un color de acento distinto por tarjeta de "Cuentas Personales", para que
// se distingan de un vistazo (mismo lenguaje visual que UNIDAD_PALETTE:
// fondo suave + acento en el borde izquierdo). "Cuadro A" reutiliza el verde
// de PB2 porque es justamente el alquiler de esa unidad.
const CUENTAS_CARD_STYLE = {
  selector: { bg: "#F4F5F6", accent: "#9AA5B1" },
  cuadroA: { bg: UNIDAD_PALETTE.PB2.bg, accent: UNIDAD_PALETTE.PB2.accent },
  contrato: { bg: UNIDAD_PALETTE.PB3.bg, accent: UNIDAD_PALETTE.PB3.accent },
  cuadroB: { bg: UNIDAD_PALETTE.PA1.bg, accent: UNIDAD_PALETTE.PA1.accent },
  historial: { bg: UNIDAD_PALETTE.PB1.bg, accent: UNIDAD_PALETTE.PB1.accent },
};

// Claves estables de cada tarjeta de "Cuentas Personales" — se usan para
// guardar/leer el orden elegido en el modo edición (ver más abajo). El orden
// de este array es el que se usa la primera vez, antes de que Ale reordene
// nada.
const CUENTAS_CARD_KEYS = ["selector", "cuadroA", "contrato", "cuadroB", "historial"];

function PantallaCuentasPersonales({ tenantId, facturas, configs, ocupacion, lecturasKwh, unidadesInfo, tarjetaItems, cuentasHistorial, guardarCierreCuentas, borrarCierreCuentas, guardando }) {
  const cfg = configs.find(c => c.tipo === "cuentas_personales_config");
  const [loading, setLoading] = useState(true);
  const [contrato, setContrato] = useState(null);
  const [pagos, setPagos] = useState([]);
  const [dolar, setDolar] = useState(null);
  const [items, setItems] = useState([]);
  const [error, setError] = useState("");
  const [nuevoLabel, setNuevoLabel] = useState("");
  const [nuevoMonto, setNuevoMonto] = useState("");
  const [nuevoRecurrente, setNuevoRecurrente] = useState(false);
  const [nuevoPeriodo, setNuevoPeriodo] = useState(mesActualIso()); // período del ítem suelto — permite cargarlo en un ciclo ya cerrado
  const [visaPesos, setVisaPesos] = useState("");
  const [visaDolares, setVisaDolares] = useState("");

  // ── Modo edición: reordenar tarjetas arrastrando ──────────────────────────
  // El orden es una lista de CUENTAS_CARD_KEYS; se guarda en `serv_config`
  // (tipo "cuentas_personales_orden") para que persista entre sesiones. Es
  // un reordenamiento (CSS `order` dentro del flex column existente), no
  // posicionamiento libre en x/y — así el layout se sigue adaptando solo al
  // ancho de pantalla y no se rompe la responsividad en mobile.
  const ordenCfg = configs.find(c => c.tipo === "cuentas_personales_orden");
  const [orden, setOrden] = useState(() => {
    const guardado = Array.isArray(ordenCfg?.orden) ? ordenCfg.orden.filter(k => CUENTAS_CARD_KEYS.includes(k)) : [];
    const faltantes = CUENTAS_CARD_KEYS.filter(k => !guardado.includes(k));
    return [...guardado, ...faltantes]; // por si en el futuro se agrega una tarjeta nueva, aparece al final
  });
  const [modoEdicion, setModoEdicion] = useState(false);
  const [arrastrando, setArrastrando] = useState(null); // cardKey que se está arrastrando, o null
  const [guardandoOrden, setGuardandoOrden] = useState(false);

  async function guardarOrden(nuevoOrden) {
    setGuardandoOrden(true);
    try {
      if (ordenCfg?._sbId) {
        await DB.update("serv_config", ordenCfg._sbId, { tipo: "cuentas_personales_orden", orden: nuevoOrden });
      } else {
        await DB.insert("serv_config", { tipo: "cuentas_personales_orden", orden: nuevoOrden }, tenantId);
      }
    } catch (e) {
      // El orden nuevo ya está aplicado en pantalla aunque no se haya podido
      // guardar (ej. sin conexión) — se pierde recién al recargar la página.
    } finally {
      setGuardandoOrden(false);
    }
  }

  function onDropTarjeta(cardKeyDestino) {
    return (e) => {
      e.preventDefault();
      const origen = arrastrando;
      setArrastrando(null);
      if (!origen || origen === cardKeyDestino) return;
      setOrden(prev => {
        const copia = [...prev];
        const iDesde = copia.indexOf(origen);
        const iHacia = copia.indexOf(cardKeyDestino);
        if (iDesde === -1 || iHacia === -1) return prev;
        copia.splice(iDesde, 1);
        copia.splice(iHacia, 0, origen);
        guardarOrden(copia);
        return copia;
      });
    };
  }

  // Estilo final de una tarjeta: el `order` CSS se aplica siempre (define la
  // posición visual dentro del contenedor flex-column existente); el resto
  // (cursor, contorno punteado, opacity al arrastrar) solo en modo edición.
  function estiloTarjeta(cardKey, base) {
    const estilo = { ...base, order: orden.indexOf(cardKey) };
    if (modoEdicion) {
      estilo.position = "relative";
      estilo.cursor = "grab";
      estilo.opacity = arrastrando === cardKey ? 0.4 : 1;
      estilo.outline = "2px dashed #A8A29E";
      estilo.outlineOffset = 2;
    }
    return estilo;
  }
  // Handlers de drag nativos del navegador — vacío fuera de modo edición,
  // así las tarjetas no interfieren con selección de texto/clicks normales.
  function dragHandlers(cardKey) {
    if (!modoEdicion) return {};
    return {
      draggable: true,
      onDragStart: () => setArrastrando(cardKey),
      onDragOver: (e) => e.preventDefault(),
      onDrop: onDropTarjeta(cardKey),
      onDragEnd: () => setArrastrando(null),
    };
  }
  // Chip "⠿ arrastrar" que se muestra arriba a la derecha de cada tarjeta,
  // solo en modo edición — puramente visual, no interfiere con el drag del
  // navegador (que se dispara desde cualquier punto de la tarjeta).
  function ManijaArrastre() {
    if (!modoEdicion) return null;
    return (
      <span style={{ position: "absolute", top: 6, right: 8, fontSize: 11, color: "#78716C", background: "white", padding: "1px 6px", borderRadius: 10, border: "1px solid #EDE4D3", pointerEvents: "none", zIndex: 1 }}>
        ⠿ arrastrar
      </span>
    );
  }

  // "Ciclo a cerrar": el período bajo el que se guarda el cierre en el
  // Historial. "Mes de datos": el período del que se traen las facturas de
  // luz/gas, los ítems sueltos y la tarjeta — normalmente son el mismo mes,
  // pero se pueden separar (ej: cerrar el ciclo de agosto mientras todavía
  // se están cargando datos de julio).
  const [ciclo, setCiclo] = useState(mesActualIso());
  const [mesDatos, setMesDatos] = useState(mesActualIso());
  // Qué factura(s)/grupo(s) de tarjeta usar como ítem de "Tarjeta" del cierre.
  // [] = automático (matchea `mesDatos` para AMBAS tarjetas, con respaldo al
  // último cargado). Si Ale tilda uno o más grupos del listado, esos pisan
  // la detección automática y sus montos se SUMAN — así se puede combinar,
  // por ejemplo, Visa de agosto (cierra fin de mes) con Mastercard de julio
  // (cierra a mitad de mes), que es el caso normal porque las dos tarjetas
  // no cierran el mismo día.
  const [gruposTarjetaElegidos, setGruposTarjetaElegidos] = useState([]); // ["tarjeta|YYYY-MM", ...]

  const facturasEdenor = facturas.filter(f => f.fuente === "edenor").sort((a, b) => (b.anio - a.anio) || (b.mes - a.mes));
  const facturasNaturgy = facturas.filter(f => f.fuente === "naturgy").sort((a, b) => (b.anio - a.anio) || (b.mes - a.mes));
  const facturasVisa = facturas.filter(f => f.fuente === "visa").sort((a, b) => (b.anio - a.anio) || (b.mes - a.mes));
  // Preferí la factura de Visa que corresponde al mes de datos elegido; si
  // todavía no se cargó la de ese mes, caé de respaldo a la última cargada
  // — para no dejar los campos vacíos.
  const facturaVisaPeriodoActual = facturasVisa.find(f => `${f.anio}-${String(f.mes).padStart(2, "0")}` === mesDatos);
  const facturaVisaUsada = facturaVisaPeriodoActual || facturasVisa[0];

  // Todos los grupos tarjeta+período disponibles (para el selector manual de
  // "qué factura cargar como ítem" — punto 5 del pedido). Se excluyen los
  // placeholders de archivo (`es_resumen_archivo`, monto 0) del cálculo del total.
  const gruposTarjetaDisponibles = {};
  for (const i of (tarjetaItems || [])) {
    if (i.es_resumen_archivo || i.es_pago) continue;
    const per = `${i.anio}-${String(i.mes).padStart(2, "0")}`;
    const clave = `${i.tarjeta}|${per}`;
    if (!gruposTarjetaDisponibles[clave]) gruposTarjetaDisponibles[clave] = { tarjeta: i.tarjeta, periodo: per, items: [] };
    gruposTarjetaDisponibles[clave].items.push(i);
  }
  const listaGruposTarjeta = Object.entries(gruposTarjetaDisponibles)
    .map(([clave, g]) => ({ clave, ...g, total: g.items.reduce((s, i) => s + Number(i.monto || 0), 0) }))
    .sort((a, b) => b.periodo.localeCompare(a.periodo) || a.tarjeta.localeCompare(b.tarjeta));

  // Fuente real que usa Ale para cargar la tarjeta: la pestaña "Tarjetas"
  // (`serv_tarjeta_items`), no "Cargar factura" (que quedó sin uso para
  // Visa). Si Ale tildó uno o más grupos del listado, se usan y SUMAN esos
  // (permite combinar, ej., Visa de un período con Mastercard de otro,
  // porque las dos tarjetas no cierran el mismo día). Si no, prioridad
  // automática: ítems reales (Visa+Mastercard, sin contar los placeholders
  // de archivo `es_resumen_archivo`) del mes de datos elegido. Si no hay
  // nada cargado ahí por "Tarjetas", cae de respaldo al viejo flujo de la
  // factura de Visa (mes de datos / última cargada).
  const gruposElegidosInfo = gruposTarjetaElegidos
    .map(clave => gruposTarjetaDisponibles[clave])
    .filter(Boolean);
  const itemsTarjetaMesActual = gruposElegidosInfo.length
    ? gruposElegidosInfo.flatMap(g => g.items)
    : (tarjetaItems || []).filter(i => !i.es_resumen_archivo && !i.es_pago && `${i.anio}-${String(i.mes).padStart(2, "0")}` === mesDatos);
  const sumaTarjetaItemsMes = itemsTarjetaMesActual.reduce((s, i) => s + Number(i.monto || 0), 0);
  const hayItemsTarjetaMes = itemsTarjetaMesActual.length > 0;
  // Separado en pesos y dólares — a los ítems cargados a mano/IA se les
  // puede marcar la moneda; por defecto (ítems viejos sin ese dato) se
  // asumen en pesos, que es como se venían cargando siempre.
  const sumaTarjetaItemsMesUSD = itemsTarjetaMesActual.filter(i => i.moneda === "usd").reduce((s, i) => s + Number(i.monto || 0), 0);
  const sumaTarjetaItemsMesARS = sumaTarjetaItemsMes - sumaTarjetaItemsMesUSD;

  useEffect(() => {
    let activo = true;
    async function cargar() {
      setLoading(true);
      setError("");
      try {
        const [contratoData, pagosData, dolarData, itemRows] = await Promise.all([
          DB.getContratoAlquilerPropio(cfg?.contrato_alquiler_id),
          DB.getPagosContratoAlquiler(cfg?.contrato_alquiler_id),
          DB.getCotizacionDolarTarjeta(),
          DB.list("serv_cuentas_items", tenantId),
        ]);
        if (!activo) return;
        setContrato(contratoData);
        setPagos(pagosData);
        setDolar(dolarData);
        setItems(rowsToObj(itemRows));
      } catch (e) {
        if (activo) setError("No se pudo cargar Cuentas Personales: " + e.message);
      } finally {
        if (activo) setLoading(false);
      }
    }
    cargar();
    return () => { activo = false; };
  }, [tenantId, cfg?.contrato_alquiler_id]);

  useEffect(() => {
    if (hayItemsTarjetaMes) {
      setVisaPesos(String(sumaTarjetaItemsMesARS));
      // Si los ítems de tarjeta ya traen algo marcado en dólares, se usa esa
      // suma; si no, los dólares se completan a mano como siempre (o desde
      // la vieja factura de Visa, si hay).
      setVisaDolares(sumaTarjetaItemsMesUSD > 0 ? String(sumaTarjetaItemsMesUSD) : (facturaVisaUsada?.total_dolares != null ? String(facturaVisaUsada.total_dolares) : ""));
    } else {
      setVisaPesos(facturaVisaUsada?.total_pesos != null ? String(facturaVisaUsada.total_pesos) : "");
      setVisaDolares(facturaVisaUsada?.total_dolares != null ? String(facturaVisaUsada.total_dolares) : "");
    }
  }, [facturaVisaUsada?._sbId, hayItemsTarjetaMes, sumaTarjetaItemsMesARS, sumaTarjetaItemsMesUSD, gruposTarjetaElegidos]);

  // Al cambiar el ciclo a cerrar, el mes de datos y el ítem nuevo lo siguen
  // por defecto (Ale puede después despegarlos a mano si hace falta).
  useEffect(() => {
    setMesDatos(ciclo);
    setNuevoPeriodo(ciclo);
    setGruposTarjetaElegidos([]);
  }, [ciclo]);

  if (!cfg) {
    return <div className="rc rc-pad" style={{ color: "#A8A29E", fontSize: 13 }}>Falta configurar <code>cuentas_personales_config</code> en <code>serv_config</code> (unidad, contrato de alquiler).</div>;
  }
  if (loading) return <div className="rc rc-pad" style={{ color: "#A8A29E", fontSize: 13 }}>Cargando…</div>;

  async function agregarItem() {
    if (!nuevoLabel.trim() || nuevoMonto === "") return;
    const payload = { label: nuevoLabel.trim(), monto: Number(nuevoMonto), recurrente: nuevoRecurrente };
    // El período del ítem es el que Ale eligió en el selector de "Cargar en
    // el período" — por defecto el mes de datos actual, pero se puede elegir
    // cualquier ciclo ya cerrado para anotar un gasto que se olvidó en su momento.
    if (!nuevoRecurrente) payload.periodo = nuevoPeriodo || mesActualIso();
    await DB.insert("serv_cuentas_items", payload, tenantId);
    const rows = await DB.list("serv_cuentas_items", tenantId);
    setItems(rowsToObj(rows));
    setNuevoLabel(""); setNuevoMonto(""); setNuevoRecurrente(false);
  }

  async function borrarItem(sbId) {
    await DB.remove("serv_cuentas_items", sbId);
    setItems(items.filter(i => i._sbId !== sbId));
  }

  // Ítems visibles en el mes de datos elegido: los recurrentes siempre, más los puntuales cuyo período coincida.
  const itemsDelMes = items.filter(i => i.recurrente || i.periodo === mesDatos);

  const pagoActual = pagos[0]; // más reciente por id desc
  // Historial de aumentos del contrato de Videla, Alexis Emmanuel (PB2) —
  // viene tal cual de `alq_contratos.data.historialAumentos` (cada entrada ya
  // trae pct, montoAnterior y montoNuevo). Solo informativo, ver más abajo.
  const historialAumentos = Array.isArray(contrato?.historialAumentos) ? contrato.historialAumentos : [];
  const ultimoAumento = historialAumentos.length ? historialAumentos[historialAumentos.length - 1] : null;
  // El valor "actual" del alquiler sale siempre del contrato en Supabase
  // (`alq_contratos`, vía cfg.contrato_alquiler_id → contrato de Videla,
  // Alexis Emmanuel, PB2), no del último pago: si un aumento se aplicó
  // después de cobrar el mes en curso, el pago todavía tiene el monto viejo
  // y este cuadro debe reflejar igual el valor vigente hoy. Solo si no hay
  // contrato cargado se cae de respaldo al monto del último pago.
  const montoAlquiler = contrato?.montoActual != null ? Number(contrato.montoActual) : (pagoActual?.montoContrato != null ? Number(pagoActual.montoContrato) : null);
  const periodoAlquiler = pagoActual?.periodo || null;
  const pctAplicado = ultimoAumento?.pct ?? pagoActual?.pctAplicado ?? pagoActual?.pctAplicadoManual ?? null;

  const luz = montoLuzUnidad(facturasEdenor, configs, ocupacion, cfg.unidad_personal, lecturasKwh, mesDatos);
  const gas = montoGasUnidad(facturasNaturgy, configs, ocupacion, cfg.unidad_personal, unidadesInfo, mesDatos);

  const sumaItems = itemsDelMes.reduce((s, i) => s + Number(i.monto || 0), 0);
  const totalCuadroA = (montoAlquiler || 0) + (luz?.monto || 0) + (gas?.monto || 0) + sumaItems;

  const pesosNum = Number(visaPesos) || 0;
  const dolaresNum = Number(visaDolares) || 0;
  const dolarVenta = dolar?.venta || 0;
  const totalVisaARS = Math.round((pesosNum + dolaresNum * dolarVenta) * 100) / 100;
  const totalGeneral = Math.round((totalVisaARS + totalCuadroA) * 100) / 100;

  return (
    <div className="cuentas-compacto">
      {/* Estilos acotados a esta pantalla — mismo criterio que .dash-compacto:
          achica paddings/tipografía de las tablas para que se vea más denso
          (como el Dashboard), y le agrega una sombra tenue + un borde de
          color a la izquierda de cada tarjeta (el color lo define
          CUENTAS_CARD_STYLE por tarjeta, más abajo).
          El contenedor es un grid de 2 columnas: las tarjetas "anchas"
          (aviso de error, barra de modo edición, selector, cuadroB,
          historial) piden las 2 columnas con gridColumn "1 / -1"; cuadroA
          y contrato NO piden span, así que el grid las acomoda solas, una
          al lado de la otra. Esto es más robusto que armar un flex-row
          aparte porque el auto-placement de CSS Grid nunca superpone
          tarjetas sin importar el orden en que se arrastren en modo
          edición. En mobile colapsa a 1 columna. */}
      <style>{`
        .cuentas-compacto { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; align-items: start; }
        .cuentas-compacto .rc { box-shadow: 0 2px 8px rgba(0,0,0,0.07); border-left-width: 4px; border-left-style: solid; transition: box-shadow 0.15s ease; min-width: 0; }
        .cuentas-compacto .rc-header { padding: 6px 12px !important; }
        .cuentas-compacto .rc-pad { padding: 6px 12px !important; }
        .cuentas-compacto .rc-title { font-size: 12.5px !important; }
        .cuentas-compacto .rc-pad table { font-size: 12px !important; width: auto !important; }
        .cuentas-compacto .rc-pad table th,
        .cuentas-compacto .rc-pad table td { padding: 3px 10px !important; line-height: 1.25 !important; }
        .cuentas-compacto .rc-pad label { font-size: 10.5px !important; margin-bottom: 1px !important; }
        .cuentas-compacto-tabla-scroll { overflow-x: auto; }
        @media (max-width: 860px) {
          .cuentas-compacto { grid-template-columns: 1fr; }
        }
      `}</style>

      {error && <div className="rc" style={{ borderColor: C.primary, padding: "10px 14px", color: C.primary, fontSize: 13, order: -1, gridColumn: "1 / -1" }}>{error}</div>}

      {/* Barra de modo edición — activa el drag para reordenar las tarjetas
          de abajo. El orden se guarda en Supabase (serv_config) apenas soltás
          una tarjeta, así que no hace falta un botón de "guardar" aparte. */}
      <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 10, order: -1, gridColumn: "1 / -1" }}>
        {modoEdicion && <span style={{ fontSize: 11.5, color: "#78716C" }}>{guardandoOrden ? "Guardando orden…" : "Arrastrá una tarjeta para moverla"}</span>}
        <button
          onClick={() => setModoEdicion(m => !m)}
          style={{
            fontSize: 12, padding: "6px 12px", borderRadius: 7, cursor: "pointer",
            border: modoEdicion ? "none" : `1.5px solid ${C.primary}`,
            background: modoEdicion ? C.primary : "white",
            color: modoEdicion ? "white" : C.primary,
          }}
        >
          {modoEdicion ? "Listo" : "Ordenar tarjetas"}
        </button>
      </div>

      {/* Selector de ciclo a cerrar y mes de datos — separados para poder
          cargar/corregir un mes atrasado sin perder de vista qué ciclo se
          va a guardar en el Historial. */}
      <div
        className="rc"
        {...dragHandlers("selector")}
        style={estiloTarjeta("selector", { background: CUENTAS_CARD_STYLE.selector.bg, borderLeftColor: CUENTAS_CARD_STYLE.selector.accent, gridColumn: "1 / -1" })}
      >
        <ManijaArrastre />
        <div className="rc-pad" style={{ display: "flex", gap: 28, flexWrap: "wrap", alignItems: "flex-end" }}>
          <div>
            <label style={{ display: "block", fontSize: 11, color: "#78716C", marginBottom: 3, whiteSpace: "nowrap" }}>Ciclo a cerrar (se guarda con este período en el Historial)</label>
            <SelectorPeriodo value={ciclo} onChange={setCiclo} />
          </div>
          <div>
            <label style={{ display: "block", fontSize: 11, color: "#78716C", marginBottom: 3, whiteSpace: "nowrap" }}>Mes de datos a cargar (de dónde se traen facturas/tarjeta/ítems)</label>
            <SelectorPeriodo value={mesDatos} onChange={setMesDatos} />
          </div>
          {mesDatos !== ciclo && (
            <span style={{ fontSize: 11, color: "#8A5A00" }}>
              Vas a guardar el cierre de <strong>{ciclo}</strong> usando datos de <strong>{mesDatos}</strong>.
            </span>
          )}
        </div>
      </div>

      {/* Cuadro A — Alquiler + servicios */}
      <div
        className="rc"
        {...dragHandlers("cuadroA")}
        style={estiloTarjeta("cuadroA", { background: CUENTAS_CARD_STYLE.cuadroA.bg, borderLeftColor: CUENTAS_CARD_STYLE.cuadroA.accent })}
      >
        <ManijaArrastre />
        <div className="rc-header"><span className="rc-title">Alquiler + servicios{periodoAlquiler ? ` — ${periodoAlquiler}` : ""}</span></div>
        <div className="rc-pad">
          <table>
            <tbody>
              <tr>
                <td>Alquiler{pctAplicado ? ` (+${pctAplicado}%)` : ""}</td>
                <td style={{ textAlign: "right" }}>{montoAlquiler != null ? `$${montoAlquiler.toLocaleString("es-AR")}` : "—"}</td>
              </tr>
              <tr>
                <td>
                  Luz ({cfg.unidad_personal}){luz?.periodo ? ` — ${luz.periodo}` : ""}
                  {luz?.fuente === "manual" && <span title="% estimado a mano para este período" style={{ color: "#8A5A00", fontSize: 11 }}> (estimado por vos)</span>}
                  {luz?.fuente === "referencia" && <span title="Sin lectura ni estimación para este período — referencia con la última lectura real conocida" style={{ color: "#A8A29E", fontSize: 11 }}> (referencia)</span>}
                  {luz?.fuente === "fijo_antiguo" && <span title="Sin ninguna lectura cargada — usa el % fijo viejo del Excel" style={{ color: "#A8A29E", fontSize: 11 }}> (%fijo)</span>}
                  {luz?.anomalo && <span title="Lectura de kWh anómala en el histórico migrado — revisar" style={{ color: "#c33" }}> ⚠</span>}
                  {luz?.sinDatoDelMes && <span title={`No hay factura de Edenor para ${mesDatos} — se muestra la más reciente cargada`} style={{ color: "#8A5A00", fontSize: 11 }}> (sin factura de {mesDatos})</span>}
                </td>
                <td style={{ textAlign: "right" }}>{luz ? `$${luz.monto.toLocaleString("es-AR")}` : "—"}</td>
              </tr>
              <tr>
                <td>
                  Gas ({cfg.unidad_personal}){gas?.periodo ? ` — ${gas.periodo}` : ""}
                  {gas?.sinDatoDelMes && <span title={`No hay factura de Naturgy para ${mesDatos} — se muestra la más reciente cargada`} style={{ color: "#8A5A00", fontSize: 11 }}> (sin factura de {mesDatos})</span>}
                </td>
                <td style={{ textAlign: "right" }}>{gas ? `$${gas.monto.toLocaleString("es-AR")}` : "—"}</td>
              </tr>
              {itemsDelMes.map(i => (
                <tr key={i._sbId}>
                  <td>
                    {i.label} {i.recurrente ? <Badge text="fijo" color="green" /> : <Badge text={i.periodo} color="gold" />}
                    <button onClick={() => borrarItem(i._sbId)} style={{ marginLeft: 8, border: "none", background: "transparent", color: "#C0392B", cursor: "pointer", fontSize: 11 }}>quitar</button>
                  </td>
                  <td style={{ textAlign: "right", color: Number(i.monto) < 0 ? "#C0392B" : "#44403C" }}>
                    {Number(i.monto) < 0 ? "-" : ""}${Math.abs(Number(i.monto)).toLocaleString("es-AR")}
                  </td>
                </tr>
              ))}
              <tr>
                <td><strong>Total</strong></td>
                <td style={{ textAlign: "right" }}><strong>${totalCuadroA.toLocaleString("es-AR")}</strong></td>
              </tr>
            </tbody>
          </table>

          <div style={{ display: "flex", gap: 8, marginTop: 10, alignItems: "center", flexWrap: "wrap" }}>
            <input placeholder="Concepto (ej: Atmosférico)" value={nuevoLabel} onChange={e => setNuevoLabel(e.target.value)} style={{ padding: "5px 8px", fontSize: 12, border: "1px solid #EDE4D3", borderRadius: 6 }} />
            <input placeholder="Monto (negativo si resta)" type="number" value={nuevoMonto} onChange={e => setNuevoMonto(e.target.value)} style={{ padding: "5px 8px", fontSize: 12, border: "1px solid #EDE4D3", borderRadius: 6, width: 160 }} />
            <label style={{ fontSize: 11.5, color: "#78716C", display: "flex", alignItems: "center", gap: 4 }}>
              <input type="checkbox" checked={nuevoRecurrente} onChange={e => setNuevoRecurrente(e.target.checked)} /> Fijo todos los meses
            </label>
            {!nuevoRecurrente && (
              <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <label style={{ fontSize: 11, color: "#78716C" }}>Cargar en el período:</label>
                <SelectorPeriodo value={nuevoPeriodo} onChange={setNuevoPeriodo} />
              </span>
            )}
            <button onClick={agregarItem} style={{ padding: "5px 14px", fontSize: 12, background: C.primary, color: "white", border: "none", borderRadius: 6, cursor: "pointer" }}>Agregar ítem</button>
          </div>
          <p style={{ fontSize: 10.5, color: "#A8A29E", marginTop: 5 }}>
            Si no marcás "Fijo", el ítem queda anotado solo para el período elegido arriba ({nuevoPeriodo}) — podés elegir cualquier ciclo, incluso uno ya cerrado, para un gasto que te olvidaste de anotar en su momento.
          </p>
        </div>
      </div>

      {/* Info contrato de alquiler — solo informativo, no interviene en los
          cálculos de Cuadro A (esos usan `montoAlquiler`, calculado arriba a
          partir de `contrato.montoActual`). */}
      <div
        className="rc"
        {...dragHandlers("contrato")}
        style={estiloTarjeta("contrato", { background: CUENTAS_CARD_STYLE.contrato.bg, borderLeftColor: CUENTAS_CARD_STYLE.contrato.accent })}
      >
        <ManijaArrastre />
        <div className="rc-header" style={{ justifyContent: "space-between", flexWrap: "wrap", rowGap: 2 }}>
          <span className="rc-title">Contrato de alquiler — Videla, Alexis Emmanuel (PB2)</span>
          <span style={{ fontSize: 11, color: "#A8A29E" }}>Informativo, no afecta los cálculos</span>
        </div>
        <div className="rc-pad">
          {!contrato ? (
            <p style={{ fontSize: 12.5, color: "#A8A29E" }}>No se pudo cargar el contrato desde Supabase (revisá <code>contrato_alquiler_id</code> en <code>cuentas_personales_config</code>).</p>
          ) : (
            <>
              <div style={{ display: "flex", gap: 16, flexWrap: "wrap", marginBottom: 8 }}>
                <div>
                  <div style={{ fontSize: 10.5, color: "#78716C" }}>Valor inicial del contrato</div>
                  <div style={{ fontSize: 14.5, fontWeight: 700 }}>{contrato.montoInicial != null ? `$${Number(contrato.montoInicial).toLocaleString("es-AR")}` : "—"}</div>
                  {contrato.fechaInicio && <div style={{ fontSize: 10.5, color: "#A8A29E" }}>desde {contrato.fechaInicio}</div>}
                </div>
                <div>
                  <div style={{ fontSize: 10.5, color: "#78716C" }}>Valor actual del contrato</div>
                  <div style={{ fontSize: 14.5, fontWeight: 700 }}>{contrato.montoActual != null ? `$${Number(contrato.montoActual).toLocaleString("es-AR")}` : "—"}</div>
                  <div style={{ fontSize: 10.5, color: "#A8A29E" }}>este es el que se usa en "Alquiler" arriba</div>
                </div>
              </div>
              {historialAumentos.length === 0 ? (
                <p style={{ fontSize: 12.5, color: "#A8A29E" }}>Todavía no se registró ningún aumento sobre este contrato.</p>
              ) : (
                <div className="cuentas-compacto-tabla-scroll">
                <table>
                  <thead>
                    <tr><th>Fecha</th><th>Período índice</th><th>Índice</th><th>Monto anterior</th><th>Monto nuevo</th><th>Aumento</th><th>Diferencia</th></tr>
                  </thead>
                  <tbody>
                    {[...historialAumentos].reverse().map((a, i) => {
                      const anterior = a.montoAnterior != null ? Number(a.montoAnterior) : null;
                      const nuevo = a.montoNuevo != null ? Number(a.montoNuevo) : null;
                      const diferencia = (anterior != null && nuevo != null) ? nuevo - anterior : null;
                      return (
                        <tr key={a.fecha ? `${a.fecha}-${i}` : i}>
                          <td>{a.fecha || "—"}</td>
                          <td>{a.periodo || "—"}</td>
                          <td>{a.indice || "—"}{a.fuente ? ` (${a.fuente})` : ""}</td>
                          <td style={{ textAlign: "right" }}>{anterior != null ? `$${anterior.toLocaleString("es-AR")}` : "—"}</td>
                          <td style={{ textAlign: "right" }}>{nuevo != null ? `$${nuevo.toLocaleString("es-AR")}` : "—"}</td>
                          <td style={{ textAlign: "right" }}>{a.pct != null ? `+${a.pct}%` : "—"}</td>
                          <td style={{ textAlign: "right", color: diferencia == null ? undefined : (diferencia >= 0 ? "#2E9E5B" : "#C0392B") }}>
                            {diferencia == null ? "—" : `${diferencia >= 0 ? "+" : ""}$${diferencia.toLocaleString("es-AR")}`}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Cuadro B — Tarjeta y gasto en dólares */}
      <div
        className="rc"
        {...dragHandlers("cuadroB")}
        style={estiloTarjeta("cuadroB", { background: CUENTAS_CARD_STYLE.cuadroB.bg, borderLeftColor: CUENTAS_CARD_STYLE.cuadroB.accent })}
      >
        <ManijaArrastre />
        <div className="rc-header" style={{ justifyContent: "space-between", flexWrap: "wrap", rowGap: 2 }}>
          <span className="rc-title">Tarjeta (USD) y total general</span>
          {dolar && <span style={{ fontSize: 11.5, color: "#A8A29E" }}>Dólar tarjeta: ${dolar.venta?.toLocaleString("es-AR")} ({dolar.fecha ? new Date(dolar.fecha).toLocaleDateString("es-AR") : ""})</span>}
        </div>
        <div className="rc-pad">
          <div style={{ marginBottom: 8 }}>
            <label style={{ fontSize: 10.5, color: "#A8A29E", display: "block", marginBottom: 3 }}>
              Factura(s)/período(s) de tarjeta a usar para este cierre
              {gruposTarjetaElegidos.length > 0 && (
                <button
                  type="button"
                  onClick={() => setGruposTarjetaElegidos([])}
                  style={{ marginLeft: 8, fontSize: 10.5, color: C.primary, background: "none", border: "none", cursor: "pointer", padding: 0, textDecoration: "underline" }}
                >
                  volver a automático
                </button>
              )}
            </label>
            {gruposTarjetaElegidos.length === 0 && (
              <p style={{ fontSize: 10.5, color: "#A8A29E", margin: "0 0 4px" }}>Automático (mes de datos: {mesDatos})</p>
            )}
            <div style={{ display: "flex", flexDirection: "column", gap: 3, maxHeight: 140, overflowY: "auto", border: "1px solid #EDE4D3", borderRadius: 6, padding: "6px 8px" }}>
              {listaGruposTarjeta.length === 0 && (
                <span style={{ fontSize: 11.5, color: "#A8A29E" }}>Todavía no hay ítems cargados en "Tarjetas".</span>
              )}
              {listaGruposTarjeta.map(g => {
                const marcado = gruposTarjetaElegidos.includes(g.clave);
                return (
                  <label key={g.clave} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={marcado}
                      onChange={e => setGruposTarjetaElegidos(prev =>
                        e.target.checked ? [...prev, g.clave] : prev.filter(c => c !== g.clave)
                      )}
                    />
                    {TARJETA_LABEL[g.tarjeta] || g.tarjeta} — {g.periodo} (${g.total.toLocaleString("es-AR")}, {g.items.length} ítem{g.items.length === 1 ? "" : "s"})
                  </label>
                );
              })}
            </div>
            <p style={{ fontSize: 9.5, color: "#A8A29E", margin: "3px 0 0" }}>
              Tildá uno o más para combinarlos (ej. Visa de un mes + Mastercard de otro, porque no cierran el mismo día). Sin nada tildado, se usa el modo automático.
            </p>
          </div>
          <div style={{ display: "flex", gap: 16, flexWrap: "wrap", marginBottom: 8 }}>
            <div>
              <label style={{ fontSize: 10.5, color: "#A8A29E", display: "block" }}>Tarjeta — Pesos</label>
              <input type="number" value={visaPesos} onChange={e => setVisaPesos(e.target.value)} style={{ padding: "5px 8px", fontSize: 12, border: "1px solid #EDE4D3", borderRadius: 6, width: 150 }} />
            </div>
            <div>
              <label style={{ fontSize: 10.5, color: "#A8A29E", display: "block" }}>Tarjeta — Dólares</label>
              <input type="number" value={visaDolares} onChange={e => setVisaDolares(e.target.value)} style={{ padding: "5px 8px", fontSize: 12, border: "1px solid #EDE4D3", borderRadius: 6, width: 150 }} />
            </div>
          </div>
          <p style={{ fontSize: 10.5, color: "#A8A29E", marginBottom: 8 }}>
            {gruposElegidosInfo.length
              ? `Pesos/dólares precargados con la suma de ${gruposElegidosInfo.map(g => `${TARJETA_LABEL[g.tarjeta] || g.tarjeta} ${g.periodo}`).join(" + ")} que tildaste arriba — los podés editar acá sin que se modifique lo guardado en "Tarjetas".`
              : hayItemsTarjetaMes
                ? `Pesos precargados con la suma de los ${itemsTarjetaMesActual.length} ítem${itemsTarjetaMesActual.length === 1 ? "" : "s"} en pesos cargados en "Tarjetas" para ${mesDatos} (Visa + Mastercard)${sumaTarjetaItemsMesUSD > 0 ? `, más los ítems marcados en dólares aparte` : ""} — los podés editar acá sin que se modifique lo guardado allá.`
                : facturaVisaPeriodoActual
                  ? `Todavía no cargaste ítems en "Tarjetas" para ${mesDatos} — se precargan del resumen de Visa de "Cargar factura" de ese mes.`
                  : facturasVisa[0]
                    ? `Todavía no hay ítems en "Tarjetas" ni resumen de Visa para ${mesDatos} — se precargan del último resumen de Visa cargado (${String(facturasVisa[0].mes).padStart(2, "0")}/${facturasVisa[0].anio}). Lo ideal es cargar los ítems del mes en "Tarjetas".`
                    : `Todavía no hay ítems en "Tarjetas" ni ningún resumen de Visa cargado — completá los campos a mano.`}
          </p>
          <table>
            <tbody>
              <tr><td>Total tarjeta (ARS)</td><td style={{ textAlign: "right" }}><strong>${totalVisaARS.toLocaleString("es-AR")}</strong></td></tr>
              <tr><td>Alquiler + servicios (Cuadro A)</td><td style={{ textAlign: "right" }}>${totalCuadroA.toLocaleString("es-AR")}</td></tr>
              <tr><td><strong>Total general</strong></td><td style={{ textAlign: "right" }}><strong>${totalGeneral.toLocaleString("es-AR")}</strong></td></tr>
            </tbody>
          </table>

          <div style={{ marginTop: 10 }}>
            <button
              onClick={() => guardarCierreCuentas(ciclo, {
                alquiler: montoAlquiler || 0,
                luz: luz?.monto || 0,
                gas: gas?.monto || 0,
                itemsCuadroA: itemsDelMes.map(i => ({ label: i.label, monto: Number(i.monto || 0) })),
                totalCuadroA,
                tarjetaPesos: pesosNum,
                tarjetaDolares: dolaresNum,
                totalVisaARS,
                totalGeneral,
                mesDatos,
              })}
              disabled={guardando}
              style={{ padding: "7px 16px", borderRadius: 7, border: "none", background: C.primary, color: "white", fontSize: 12, cursor: "pointer" }}
            >
              {guardando ? "Guardando…" : `Guardar cierre de ${ciclo}`}
            </button>
            <p style={{ fontSize: 10.5, color: "#A8A29E", margin: "5px 0 0" }}>
              Congela una foto fija de estos totales para el ciclo {ciclo} en el historial de abajo{mesDatos !== ciclo ? ` (con datos de ${mesDatos})` : ""}. Guardar de nuevo el mismo ciclo actualiza el cierre en vez de duplicarlo.
            </p>
          </div>
        </div>
      </div>

      {/* Historial de cierres — foto fija mes a mes, no se recalcula */}
      <div
        className="rc"
        {...dragHandlers("historial")}
        style={estiloTarjeta("historial", { background: CUENTAS_CARD_STYLE.historial.bg, borderLeftColor: CUENTAS_CARD_STYLE.historial.accent })}
      >
        <ManijaArrastre />
        <div className="rc-header"><span className="rc-title">Historial de cierres</span></div>
        <div className="rc-pad">
          {(!cuentasHistorial || cuentasHistorial.length === 0) ? (
            <p style={{ fontSize: 12.5, color: "#A8A29E" }}>Todavía no guardaste ningún cierre mensual.</p>
          ) : (
            <div className="cuentas-compacto-tabla-scroll">
            <table>
              <thead><tr><th>Período</th><th>Alquiler+servicios</th><th>Tarjeta (ARS)</th><th>Total general</th><th></th></tr></thead>
              <tbody>
                {[...cuentasHistorial].sort((a, b) => b.periodo.localeCompare(a.periodo)).map(h => (
                  <tr key={h._sbId}>
                    <td>{h.periodo}{h.mesDatos && h.mesDatos !== h.periodo ? <span style={{ color: "#A8A29E", fontSize: 11 }}> (datos de {h.mesDatos})</span> : ""}</td>
                    <td style={{ textAlign: "right" }}>${Number(h.totalCuadroA || 0).toLocaleString("es-AR")}</td>
                    <td style={{ textAlign: "right" }}>${Number(h.totalVisaARS || 0).toLocaleString("es-AR")}</td>
                    <td style={{ textAlign: "right" }}><strong>${Number(h.totalGeneral || 0).toLocaleString("es-AR")}</strong></td>
                    <td><button onClick={() => borrarCierreCuentas(h._sbId)} style={{ border: "none", background: "transparent", color: "#C0392B", cursor: "pointer", fontSize: 11 }}>quitar</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Pantalla: Tarjetas ────────────────────────────────────────────────────
// Historial de ítems de los resúmenes de tarjeta (Visa y Mastercard, aunque
// hoy solo se use Visa activamente), separado de "Cuentas Personales" (que
// solo suma el total del mes para saber cuánto juntar). Acá se carga cada
// ítem del resumen por separado — sobre todo los que están en cuotas — para
// poder ver cuántas cuotas quedan y el total comprometido por tarjeta.
// Un plan de N cuotas se carga como una fila por mes (una por cada cuota que
// va apareciendo en el resumen), no como una sola fila con todo el plan.
const TARJETAS = ["visa", "mastercard"];
const TARJETA_LABEL = { visa: "Visa", mastercard: "Mastercard" };

// Sube uno o varios archivos de factura de tarjeta a `serv-adjuntos` (mismo
// helper que usa "Cargar factura") y, por cada uno, además de dejar el
// archivo linkeado (`es_resumen_archivo: true`, para poder verlo desde el
// Historial), le pide a la IA (`/api/consumos/extraer-items-tarjeta`) que
// lea todos los ítems del resumen y los inserta automáticamente en
// `serv_tarjeta_items` — el resultado queda igual que si Ale los hubiera
// tipeado uno por uno a mano, listos para revisar/corregir en el Historial.
// Si la IA falla (o no hay renderUrl configurado), el archivo queda subido
// igual, solo que sin ítems — se pueden cargar a mano después.
function PantallaCargaMasivaTarjetas({ tenantId, renderUrl, guardarItemTarjeta, guardarItemsTarjetaMasivo, onSubido }) {
  const hoy = new Date();
  const [cola, setCola] = useState([]); // [{ id, file, tarjeta, anio, mes, estado, error, itemsCargados }]
  const [subiendoTodo, setSubiendoTodo] = useState(false);

  // Si el nombre del archivo trae la fecha en formato AAAA-MM (o AAAA_MM),
  // como suelen exportar los bancos (ej. "visa_2026-05.pdf"), se usa ese
  // año/mes para precargar la fila en vez del mes actual por defecto — evita
  // el bug de que todo quede etiquetado con el mes en que se subió en lugar
  // del período real de cada factura.
  function periodoDesdeNombreArchivo(nombre) {
    const match = String(nombre || "").match(/(20\d{2})[-_](0[1-9]|1[0-2])(?!\d)/);
    if (!match) return null;
    return { anio: Number(match[1]), mes: Number(match[2]) };
  }

  function agregarArchivos(fileList) {
    const nuevos = Array.from(fileList || []).map((file, i) => {
      const detectado = periodoDesdeNombreArchivo(file.name);
      return {
        id: `${Date.now()}-${i}-${file.name}`,
        file, tarjeta: "visa",
        anio: detectado?.anio ?? hoy.getFullYear(),
        mes: detectado?.mes ?? hoy.getMonth() + 1,
        estado: "pendiente", error: null, itemsCargados: null,
      };
    });
    setCola(c => [...c, ...nuevos]);
  }

  function actualizar(id, campo, valor) {
    setCola(c => c.map(x => x.id === id ? { ...x, [campo]: valor } : x));
  }

  function quitar(id) {
    setCola(c => c.filter(x => x.id !== id));
  }

  async function subirTodo() {
    setSubiendoTodo(true);
    for (const item of cola) {
      if (item.estado === "ok" || item.estado === "ok_sin_ia") continue;
      setCola(c => c.map(x => x.id === item.id ? { ...x, estado: "subiendo", error: null } : x));
      try {
        const archivoInfo = await DB.subirFacturaServicio(tenantId, item.tarjeta, item.file);
        await guardarItemTarjeta({
          tarjeta: item.tarjeta, anio: Number(item.anio), mes: Number(item.mes),
          descripcion: "(factura original)", monto: 0, es_cuota: false,
          es_resumen_archivo: true, archivo_url: archivoInfo?.url, archivo_nombre: archivoInfo?.nombre,
        });

        if (!renderUrl) {
          setCola(c => c.map(x => x.id === item.id ? { ...x, estado: "ok_sin_ia" } : x));
          continue;
        }

        setCola(c => c.map(x => x.id === item.id ? { ...x, estado: "extrayendo" } : x));
        try {
          const formData = new FormData();
          formData.append("factura", item.file);
          formData.append("tarjeta", item.tarjeta);
          const res = await fetch(`${renderUrl}/api/consumos/extraer-items-tarjeta`, { method: "POST", body: formData });
          const json = await res.json();
          if (!res.ok) throw new Error(json.error || "Error al extraer los ítems");
          const items = Array.isArray(json.items) ? json.items : [];
          const pagos = Array.isArray(json.pagos) ? json.pagos : [];

          const payloadsItems = items
            .filter(it => it && it.descripcion && it.monto != null)
            .map(it => ({
              tarjeta: item.tarjeta, anio: Number(item.anio), mes: Number(item.mes),
              descripcion: String(it.descripcion), monto: Number(it.monto),
              es_cuota: !!it.es_cuota,
              moneda: it.moneda === "usd" ? "usd" : "ars", // por defecto pesos si la IA no distingue moneda
              ...(it.cuota_actual != null ? { cuota_actual: Number(it.cuota_actual) } : {}),
              ...(it.cuota_total != null ? { cuota_total: Number(it.cuota_total) } : {}),
              ...(it.monto_total_compra != null ? { monto_total_compra: Number(it.monto_total_compra) } : {}),
              ...(it.categoria ? { categoria: String(it.categoria) } : {}),
              origen: "carga_ia",
            }));

          const payloadsPagos = pagos
            .filter(p => p && p.monto != null)
            .map(p => ({
              tarjeta: item.tarjeta, anio: Number(item.anio), mes: Number(item.mes),
              descripcion: String(p.descripcion || "Pago recibido"), monto: Number(p.monto),
              es_pago: true, es_cuota: false,
              moneda: p.moneda === "usd" ? "usd" : "ars",
              ...(p.fecha ? { fecha_pago: String(p.fecha) } : {}),
              origen: "carga_ia",
            }));

          const payloads = [...payloadsItems, ...payloadsPagos];
          if (payloads.length > 0) await guardarItemsTarjetaMasivo(payloads);
          setCola(c => c.map(x => x.id === item.id ? { ...x, estado: "ok", itemsCargados: payloadsItems.length } : x));
        } catch (eIA) {
          // El archivo ya quedó subido — solo falló la lectura automática de
          // ítems, así que no es un error bloqueante, se puede completar a mano.
          setCola(c => c.map(x => x.id === item.id ? { ...x, estado: "ok_sin_ia", error: eIA.message } : x));
        }
      } catch (e) {
        setCola(c => c.map(x => x.id === item.id ? { ...x, estado: "error", error: e.message } : x));
      }
    }
    setSubiendoTodo(false);
    onSubido && onSubido();
  }

  const hayPendientes = cola.some(x => !["ok", "ok_sin_ia"].includes(x.estado));

  return (
    <div className="rc">
      <div className="rc-header"><span className="rc-title">Carga masiva de facturas</span></div>
      <div className="rc-pad" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <input
          type="file"
          accept="image/*,.pdf"
          multiple
          onChange={e => { agregarArchivos(e.target.files); e.target.value = ""; }}
        />
        <p style={{ fontSize: 11, color: "#A8A29E", margin: 0 }}>
          Elegí varias fotos/PDF de resumen a la vez (podés seguir agregando más después). Para cada uno, indicá tarjeta y período — se suben todos juntos y la IA lee automáticamente los ítems de cada resumen y los carga en el Historial de esa tarjeta y período (revisalos ahí por si hay que corregir algo). Si la lectura automática falla para algún archivo, el archivo queda igual subido y podés cargar sus ítems a mano.
        </p>

        {cola.length > 0 && (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {cola.map(item => (
              <div key={item.id} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", padding: "6px 8px", background: "#FDFAF6", borderRadius: 6 }}>
                <span style={{ fontSize: 11.5, maxWidth: 140, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={item.file.name}>{item.file.name}</span>
                <select value={item.tarjeta} onChange={e => actualizar(item.id, "tarjeta", e.target.value)} disabled={["ok", "ok_sin_ia"].includes(item.estado)} style={{ fontSize: 11.5 }}>
                  {TARJETAS.map(t => <option key={t} value={t}>{TARJETA_LABEL[t]}</option>)}
                </select>
                <input type="number" value={item.anio} onChange={e => actualizar(item.id, "anio", e.target.value)} disabled={["ok", "ok_sin_ia"].includes(item.estado)} style={{ width: 60, fontSize: 11.5 }} />
                <input type="number" min={1} max={12} value={item.mes} onChange={e => actualizar(item.id, "mes", e.target.value)} disabled={["ok", "ok_sin_ia"].includes(item.estado)} style={{ width: 44, fontSize: 11.5 }} />
                {item.estado === "pendiente" && <span style={{ fontSize: 11, color: "#A8A29E" }}>Pendiente</span>}
                {item.estado === "subiendo" && <span style={{ fontSize: 11, color: "#8A5A00" }}>Subiendo…</span>}
                {item.estado === "extrayendo" && <span style={{ fontSize: 11, color: "#8A5A00" }}>Leyendo ítems con IA…</span>}
                {item.estado === "ok" && <span style={{ fontSize: 11, color: "#276" }} title={`${item.itemsCargados ?? 0} ítems cargados por IA`}>✓ {item.itemsCargados ?? 0} ítem{item.itemsCargados === 1 ? "" : "s"} cargados</span>}
                {item.estado === "ok_sin_ia" && <span style={{ fontSize: 11, color: "#8A5A00" }} title={item.error || "No se pudo leer automáticamente"}>✓ Subida — cargá los ítems a mano</span>}
                {item.estado === "error" && <span style={{ fontSize: 11, color: "#C0392B" }} title={item.error}>Error</span>}
                <button onClick={() => quitar(item.id)} style={{ marginLeft: "auto", border: "none", background: "transparent", color: "#C0392B", cursor: "pointer", fontSize: 11 }}>quitar</button>
              </div>
            ))}
            <button
              onClick={subirTodo}
              disabled={subiendoTodo || !hayPendientes}
              style={{ alignSelf: "flex-start", padding: "7px 14px", borderRadius: 7, border: "none", background: C.primary, color: "white", fontSize: 12.5, cursor: "pointer" }}
            >
              {subiendoTodo ? "Subiendo…" : `Subir ${cola.filter(x => !["ok", "ok_sin_ia"].includes(x.estado)).length} factura${cola.filter(x => !["ok", "ok_sin_ia"].includes(x.estado)).length === 1 ? "" : "s"}`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

// Botón para volver a pasar por la IA una factura de tarjeta que ya estaba
// subida (de antes de que la extracción automática estuviera conectada, o
// que falló en su momento) — sin tener que volver a elegir el archivo desde
// la computadora: lo trae de vuelta desde la URL donde ya está guardado en
// Storage y lo manda al mismo endpoint que usa la carga masiva de una
// factura nueva (`/api/consumos/extraer-items-tarjeta`), así queda extraída
// exactamente de la misma forma.
function BotonExtraerIA({ archivo, tarjeta, anio, mes, renderUrl, tarjetaItems, guardarItemsTarjetaMasivo, borrarItemsTarjetaMasivo }) {
  const [estado, setEstado] = useState("idle"); // idle | extrayendo | ok | error
  const [itemsCargados, setItemsCargados] = useState(null);
  const [pagosCargados, setPagosCargados] = useState(null);
  const [error, setError] = useState(null);

  async function extraer() {
    if (!renderUrl) { setError("Falta configurar la URL del backend (render_url del tenant)."); setEstado("error"); return; }
    setEstado("extrayendo");
    setError(null);
    try {
      const resArchivo = await fetch(archivo.archivo_url);
      if (!resArchivo.ok) throw new Error("No se pudo descargar el archivo ya subido");
      const blob = await resArchivo.blob();
      const file = new File([blob], archivo.archivo_nombre || "factura", { type: blob.type || "application/octet-stream" });

      const formData = new FormData();
      formData.append("factura", file);
      formData.append("tarjeta", tarjeta);
      const res = await fetch(`${renderUrl}/api/consumos/extraer-items-tarjeta`, { method: "POST", body: formData });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Error al extraer los ítems");
      const items = Array.isArray(json.items) ? json.items : [];
      const pagos = Array.isArray(json.pagos) ? json.pagos : [];

      // ANTES de insertar lo nuevo: borrar los ítems/pagos que ya habían
      // quedado cargados por una lectura de IA anterior para esta misma
      // tarjeta+período (carga masiva o "Extraer con IA" previo) — así esta
      // acción REEMPLAZA la lectura anterior en vez de duplicarla. Los ítems
      // cargados a mano (sin ese origen) no se tocan.
      const idsAReemplazar = (tarjetaItems || [])
        .filter(i =>
          i.tarjeta === tarjeta &&
          Number(i.anio) === Number(anio) &&
          Number(i.mes) === Number(mes) &&
          !i.es_resumen_archivo &&
          (i.origen === "carga_ia" || i.origen === "carga_ia_reextraccion")
        )
        .map(i => i._sbId);
      if (idsAReemplazar.length > 0) await borrarItemsTarjetaMasivo(idsAReemplazar);

      const payloadsItems = items
        .filter(it => it && it.descripcion && it.monto != null)
        .map(it => ({
          tarjeta, anio: Number(anio), mes: Number(mes),
          descripcion: String(it.descripcion), monto: Number(it.monto),
          es_cuota: !!it.es_cuota,
          moneda: it.moneda === "usd" ? "usd" : "ars", // por defecto pesos si la IA no distingue moneda
          ...(it.cuota_actual != null ? { cuota_actual: Number(it.cuota_actual) } : {}),
          ...(it.cuota_total != null ? { cuota_total: Number(it.cuota_total) } : {}),
          ...(it.monto_total_compra != null ? { monto_total_compra: Number(it.monto_total_compra) } : {}),
          ...(it.categoria ? { categoria: String(it.categoria) } : {}),
          origen: "carga_ia_reextraccion",
        }));

      const payloadsPagos = pagos
        .filter(p => p && p.monto != null)
        .map(p => ({
          tarjeta, anio: Number(anio), mes: Number(mes),
          descripcion: String(p.descripcion || "Pago recibido"), monto: Number(p.monto),
          es_pago: true, es_cuota: false,
          moneda: p.moneda === "usd" ? "usd" : "ars",
          ...(p.fecha ? { fecha_pago: String(p.fecha) } : {}),
          origen: "carga_ia_reextraccion",
        }));

      const payloads = [...payloadsItems, ...payloadsPagos];
      if (payloads.length > 0) await guardarItemsTarjetaMasivo(payloads);
      setItemsCargados(payloadsItems.length);
      setPagosCargados(payloadsPagos.length);
      setEstado("ok");
    } catch (e) {
      setError(e.message);
      setEstado("error");
    }
  }

  if (estado === "ok") {
    return (
      <span style={{ fontSize: 11, color: "#276" }}>
        ✓ {itemsCargados ?? 0} ítem{itemsCargados === 1 ? "" : "s"}{pagosCargados > 0 ? ` y ${pagosCargados} pago${pagosCargados === 1 ? "" : "s"}` : ""} cargados por IA
      </span>
    );
  }
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
      <button
        onClick={extraer}
        disabled={estado === "extrayendo"}
        title="Le pide a la IA que vuelva a leer esta factura y REEMPLAZA los ítems/pagos que ya se habían cargado por IA para este período (no duplica; los cargados a mano no se tocan)"
        style={{ border: "1px solid " + C.primary, background: "transparent", color: C.primary, cursor: "pointer", fontSize: 11, borderRadius: 5, padding: "2px 8px" }}
      >
        {estado === "extrayendo" ? "Leyendo con IA…" : "Extraer con IA"}
      </button>
      {estado === "error" && <span style={{ fontSize: 10.5, color: "#C0392B" }} title={error}>Error</span>}
    </span>
  );
}

function PantallaTarjetas({ tenantId, renderUrl, tarjetaItems, guardarItemTarjeta, guardarItemsTarjetaMasivo, borrarItemTarjeta, borrarItemsTarjetaMasivo, guardando }) {
  const hoy = new Date();
  const [tarjeta, setTarjeta] = useState("visa");
  const [anio, setAnio] = useState(hoy.getFullYear());
  const [mes, setMes] = useState(hoy.getMonth() + 1);
  const [descripcion, setDescripcion] = useState("");
  const [monto, setMonto] = useState("");
  const [moneda, setMoneda] = useState("ars"); // "ars" | "usd" — para separar el consumo en pesos del consumo en dólares
  const [esCuota, setEsCuota] = useState(false);
  const [cuotaActual, setCuotaActual] = useState("");
  const [cuotaTotal, setCuotaTotal] = useState("");
  const [montoTotalCompra, setMontoTotalCompra] = useState("");
  const [grupoAbierto, setGrupoAbierto] = useState(null); // "tarjeta-anio-mes" del período expandido en el Historial
  const [vistaStats, setVistaStats] = useState("evolucion"); // evolucion | categorias | anual — qué variable mostrar en "Estadísticas de consumo"

  async function agregar() {
    if (!descripcion.trim() || monto === "" || !anio || !mes) return;
    const payload = {
      tarjeta, anio: Number(anio), mes: Number(mes),
      descripcion: descripcion.trim(), monto: Number(monto), es_cuota: esCuota, moneda,
    };
    if (esCuota) {
      if (cuotaActual !== "") payload.cuota_actual = Number(cuotaActual);
      if (cuotaTotal !== "") payload.cuota_total = Number(cuotaTotal);
      if (montoTotalCompra !== "") payload.monto_total_compra = Number(montoTotalCompra);
    }
    await guardarItemTarjeta(payload);
    setDescripcion(""); setMonto(""); setEsCuota(false); setCuotaActual(""); setCuotaTotal(""); setMontoTotalCompra("");
  }

  // Ítems "reales" (excluye los placeholders de carga masiva, que tienen
  // monto 0 y no son gasto real) — se usan para estadísticas y totales.
  const itemsReales = tarjetaItems.filter(i => !i.es_resumen_archivo && !i.es_pago);
  // Pagos/acreditaciones detectados por la IA en los resúmenes — separados de
  // los ítems de consumo, para mostrar cuánto se pagó realmente sin que se
  // mezcle con lo que se gastó.
  const pagosReales = tarjetaItems.filter(i => i.es_pago);

  // Los ítems viejos no tienen `moneda` cargada — se asumen en pesos (así se
  // venían cargando siempre) para no romper nada de lo ya guardado.
  const esUsd = (i) => i.moneda === "usd";

  // Resumen: monto en pesos y dólares de la FACTURA MÁS RECIENTE cargada de
  // cada tarjeta — no necesariamente el mes calendario en curso, porque el
  // resumen de una tarjeta puede cargarse antes o después que el de la otra
  // (ej. Visa cierra a fin de mes, Mastercard a mitad de mes). Se toma, para
  // cada tarjeta, el período (año-mes) más nuevo que tenga algún ítem real
  // cargado, y se suma solo lo de ese período — así el cuadro siempre
  // muestra "lo último que tengo cargado", nunca un mes vacío por casualidad
  // del calendario. También se guarda cuál fue ese período para mostrarlo.
  const periodoKey = (i) => `${i.anio}-${String(i.mes).padStart(2, "0")}`;
  const totalPorTarjeta = {};
  const periodoPorTarjeta = {};
  for (const t of TARJETAS) {
    const delT = itemsReales.filter(i => i.tarjeta === t);
    if (delT.length) {
      const ultimoPeriodo = delT.reduce((max, i) => (periodoKey(i) > max ? periodoKey(i) : max), "0000-00");
      const delUltimo = delT.filter(i => periodoKey(i) === ultimoPeriodo);
      periodoPorTarjeta[t] = ultimoPeriodo;
      totalPorTarjeta[t] = {
        ars: delUltimo.filter(i => !esUsd(i)).reduce((s, i) => s + Number(i.monto || 0), 0),
        usd: delUltimo.filter(esUsd).reduce((s, i) => s + Number(i.monto || 0), 0),
      };
    } else {
      periodoPorTarjeta[t] = null;
      totalPorTarjeta[t] = { ars: 0, usd: 0 };
    }
  }
  const totalCombinadoARS = Object.values(totalPorTarjeta).reduce((s, v) => s + v.ars, 0);
  const totalCombinadoUSD = Object.values(totalPorTarjeta).reduce((s, v) => s + v.usd, 0);

  const cuotasActivas = itemsReales.filter(i => i.es_cuota && i.cuota_total && i.cuota_actual && Number(i.cuota_actual) < Number(i.cuota_total));
  // Para no listar la misma compra una vez por cada cuota ya cargada, se
  // agrupa por tarjeta+descripcion+moneda+cuota_total+monto por cuota (NO por
  // monto_total_compra: ese campo suele venir vacío/inconsistente entre
  // lecturas de IA distintas de la misma factura, y agrupar por él dejaba
  // ver el mismo plan dos veces con "faltan" distintos) y se muestra la
  // cuota más avanzada de cada grupo (la última cargada).
  const gruposCuotas = {};
  for (const i of cuotasActivas) {
    const clave = `${i.tarjeta}|${i.descripcion}|${i.moneda || "ars"}|${i.cuota_total}|${Number(i.monto || 0).toFixed(2)}`;
    if (!gruposCuotas[clave] || Number(i.cuota_actual) > Number(gruposCuotas[clave].cuota_actual)) gruposCuotas[clave] = i;
  }
  // "Activo" no es solo "la cuota más avanzada cargada es menor a la total":
  // si estás cargando facturas VIEJAS (backfill), puede que la única cuota
  // que cargaste de un plan sea, por ejemplo, "4/12" de hace 8 meses — y en
  // ese caso ya pasaron de sobra los meses como para que el plan esté
  // terminado hoy, aunque nunca hayas cargado la cuota 12/12. Para no
  // mostrar como "pendiente" algo que en la realidad ya se terminó de
  // pagar, se calcula el período en el que DEBERÍA caer la última cuota
  // (período de la cuota cargada + cuotas que faltaban) y, si ese período
  // ya pasó respecto de hoy, el plan se da por finalizado y no se cuenta
  // como comprometido pendiente — pero se lista aparte, para que puedas
  // confirmarlo o corregirlo si en realidad seguís pagándolo.
  function sumarMeses(anio, mes, delta) {
    const total = anio * 12 + (mes - 1) + delta;
    return { anio: Math.floor(total / 12), mes: (total % 12) + 1 };
  }
  const hoyPeriodoKey = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, "0")}`;
  const gruposConEstado = Object.values(gruposCuotas).map(i => {
    const faltan = Number(i.cuota_total) - Number(i.cuota_actual);
    const fin = sumarMeses(Number(i.anio), Number(i.mes), faltan);
    const finPeriodoKey = `${fin.anio}-${String(fin.mes).padStart(2, "0")}`;
    return { item: i, finPeriodoKey, probablementeFinalizado: finPeriodoKey < hoyPeriodoKey };
  });
  const planesActivos = gruposConEstado.filter(g => !g.probablementeFinalizado).map(g => g.item);
  const planesProbablementeFinalizados = gruposConEstado.filter(g => g.probablementeFinalizado).map(g => g.item);
  const comprometidoPendiente = planesActivos.reduce((s, i) => s + Number(i.monto || 0) * (Number(i.cuota_total) - Number(i.cuota_actual)), 0);

  // Estadísticas de consumo: evolución mensual (últimos 12 períodos con
  // datos) por tarjeta y combinado, promedio mensual y desglose por año
  // sobre TODO el histórico (no solo los últimos 12), más un ranking de las
  // categorías que más acumulan gastado.
  // Un solo recorrido de itemsReales agrupando por período — de acá salen
  // tanto la evolución mensual (recortada a 12) como el promedio y el
  // desglose por año (sobre el histórico completo).
  const totalesPorPeriodo = {};
  for (const i of itemsReales) {
    const p = `${i.anio}-${String(i.mes).padStart(2, "0")}`;
    if (!totalesPorPeriodo[p]) totalesPorPeriodo[p] = { ars: 0, usd: 0 };
    if (esUsd(i)) totalesPorPeriodo[p].usd += Number(i.monto || 0);
    else totalesPorPeriodo[p].ars += Number(i.monto || 0);
  }
  const periodosConDatosTodos = Object.keys(totalesPorPeriodo).sort((a, b) => a.localeCompare(b));
  // Solo se grafican barras de las últimas 3 facturas/períodos — no tiene
  // sentido agregar una barra más por cada factura nueva que se cargue para
  // siempre; el resto de la evolución histórica se resume como "otras
  // variables" (promedio mensual, desglose por año) más abajo, sin barras.
  const periodosConDatos = periodosConDatosTodos.slice(-3);
  const evolucionMensual = periodosConDatos.map(p => ({ periodo: p, totalArs: totalesPorPeriodo[p].ars, totalUsd: totalesPorPeriodo[p].usd }));
  const maxTotalMensualArs = Math.max(1, ...evolucionMensual.map(e => e.totalArs));
  const maxTotalMensualUsd = Math.max(1, ...evolucionMensual.map(e => e.totalUsd));

  // Promedio mensual histórico: en ARS se promedia sobre todos los períodos
  // con algún consumo (en cualquier moneda); en USD se promedia solo sobre
  // los períodos que tuvieron consumo en dólares (si no, el promedio se
  // vería artificialmente bajo por los meses sin gasto en esa moneda).
  const cantPeriodosTotales = periodosConDatosTodos.length;
  const promedioMensualArs = cantPeriodosTotales
    ? periodosConDatosTodos.reduce((s, p) => s + totalesPorPeriodo[p].ars, 0) / cantPeriodosTotales
    : 0;
  const periodosConUsd = periodosConDatosTodos.filter(p => totalesPorPeriodo[p].usd > 0);
  const promedioMensualUsd = periodosConUsd.length
    ? periodosConUsd.reduce((s, p) => s + totalesPorPeriodo[p].usd, 0) / periodosConUsd.length
    : 0;

  // Desglose por año: total y promedio mensual de ESE año (sobre los meses
  // de ese año que tienen algún dato, no siempre 12).
  const totalesPorAnio = {};
  for (const p of periodosConDatosTodos) {
    const anioP = p.slice(0, 4);
    if (!totalesPorAnio[anioP]) totalesPorAnio[anioP] = { ars: 0, usd: 0, meses: 0, mesesUsd: 0 };
    totalesPorAnio[anioP].ars += totalesPorPeriodo[p].ars;
    totalesPorAnio[anioP].usd += totalesPorPeriodo[p].usd;
    totalesPorAnio[anioP].meses += 1;
    if (totalesPorPeriodo[p].usd > 0) totalesPorAnio[anioP].mesesUsd += 1;
  }
  const desgloseAnual = Object.entries(totalesPorAnio)
    .map(([anioP, v]) => ({
      anio: anioP, ars: v.ars, usd: v.usd,
      promedioArs: v.meses ? v.ars / v.meses : 0,
      promedioUsd: v.mesesUsd ? v.usd / v.mesesUsd : 0,
      meses: v.meses,
    }))
    .sort((a, b) => b.anio.localeCompare(a.anio));

  // Agrupa por categoría cuando la IA la asignó (carga masiva) — mucho más
  // útil para ver patrones de gasto que agrupar por descripción cruda, que
  // varía comercio a comercio. Los ítems cargados a mano (sin categoría)
  // caen en "(sin categoría)". Separado en pesos y dólares, igual que el resto.
  const gastoPorCategoriaARS = {};
  const gastoPorCategoriaUSD = {};
  for (const i of itemsReales) {
    const clave = (i.categoria || "").trim() || "(sin categoría)";
    const bolsa = esUsd(i) ? gastoPorCategoriaUSD : gastoPorCategoriaARS;
    bolsa[clave] = (bolsa[clave] || 0) + Number(i.monto || 0);
  }
  const rankingDescripciones = Object.entries(gastoPorCategoriaARS).sort((a, b) => b[1] - a[1]).slice(0, 8);
  const maxGastoDescripcion = Math.max(1, ...rankingDescripciones.map(([, v]) => v));
  const rankingDescripcionesUSD = Object.entries(gastoPorCategoriaUSD).sort((a, b) => b[1] - a[1]).slice(0, 8);
  const maxGastoDescripcionUSD = Math.max(1, ...rankingDescripcionesUSD.map(([, v]) => v));

  // Historial agrupado por tarjeta + período (mes/año) — cada grupo se
  // expande para mostrar el detalle completo de sus ítems (y el link a la
  // factura adjunta, si se subió por la carga masiva).
  const grupos = {};
  for (const i of tarjetaItems) {
    const clave = `${i.tarjeta}-${i.anio}-${String(i.mes).padStart(2, "0")}`;
    if (!grupos[clave]) grupos[clave] = { tarjeta: i.tarjeta, anio: i.anio, mes: i.mes, items: [] };
    grupos[clave].items.push(i);
  }
  const gruposOrdenados = Object.values(grupos).sort((a, b) => (b.anio - a.anio) || (b.mes - a.mes));

  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(320px, 480px) 1fr", gap: 20, alignItems: "start" }}>
      {/* ─── Columna izquierda: resumen, estadísticas y carga ─── */}
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div className="rc">
          <div className="rc-header"><span className="rc-title">Resumen — última factura por tarjeta</span></div>
          <div className="rc-pad">
            <table>
              <thead><tr><th></th><th>Período</th><th style={{ textAlign: "right" }}>Pesos</th><th style={{ textAlign: "right" }}>Dólares</th></tr></thead>
              <tbody>
                {TARJETAS.map(t => (
                  <tr key={t}>
                    <td>{TARJETA_LABEL[t]}</td>
                    <td style={{ color: "#A8A29E", fontSize: 12 }}>{periodoPorTarjeta[t] ? periodoPorTarjeta[t].split("-").reverse().join("/") : "—"}</td>
                    <td style={{ textAlign: "right" }}>${totalPorTarjeta[t].ars.toLocaleString("es-AR")}</td>
                    <td style={{ textAlign: "right" }}>{totalPorTarjeta[t].usd > 0 ? `U$S ${totalPorTarjeta[t].usd.toLocaleString("es-AR")}` : "—"}</td>
                  </tr>
                ))}
                <tr>
                  <td><strong>Total combinado</strong></td>
                  <td></td>
                  <td style={{ textAlign: "right" }}><strong>${totalCombinadoARS.toLocaleString("es-AR")}</strong></td>
                  <td style={{ textAlign: "right" }}><strong>{totalCombinadoUSD > 0 ? `U$S ${totalCombinadoUSD.toLocaleString("es-AR")}` : "—"}</strong></td>
                </tr>
              </tbody>
            </table>
            <p style={{ fontSize: 10.5, color: "#A8A29E", margin: "6px 0 0" }}>
              Cada fila muestra la última factura cargada de esa tarjeta, aunque no coincida con el mes en curso.
            </p>
            {planesActivos.length > 0 && (
              <>
                <p style={{ fontSize: 12, color: "#78716C", marginTop: 14, marginBottom: 6 }}>
                  <strong>{planesActivos.length}</strong> plan{planesActivos.length === 1 ? "" : "es"} de cuotas activo{planesActivos.length === 1 ? "" : "s"} — comprometido pendiente (sin contar la cuota de este mes): <strong>${comprometidoPendiente.toLocaleString("es-AR")}</strong>
                </p>
                <table>
                  <thead><tr><th>Tarjeta</th><th>Ítem</th><th>Cuota</th><th>Monto c/u</th><th>Faltan</th></tr></thead>
                  <tbody>
                    {planesActivos.map((i, idx) => (
                      <tr key={idx}>
                        <td>{TARJETA_LABEL[i.tarjeta] || i.tarjeta}</td>
                        <td>{i.descripcion}</td>
                        <td>{i.cuota_actual}/{i.cuota_total}</td>
                        <td>${Number(i.monto).toLocaleString("es-AR")}</td>
                        <td>{Number(i.cuota_total) - Number(i.cuota_actual)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
            {planesProbablementeFinalizados.length > 0 && (
              <>
                <p style={{ fontSize: 11.5, color: "#A8A29E", marginTop: 14, marginBottom: 6 }}>
                  {planesProbablementeFinalizados.length} plan{planesProbablementeFinalizados.length === 1 ? "" : "es"} probablemente ya finalizado{planesProbablementeFinalizados.length === 1 ? "" : "s"} — la última cuota cargada es vieja y, contando los meses, ya deberían estar pagas todas. No se suman al comprometido pendiente. Si seguís pagando alguno, cargá su factura más reciente para corregirlo:
                </p>
                <table>
                  <thead><tr><th>Tarjeta</th><th>Ítem</th><th>Última cuota cargada</th><th>Debería terminar en</th></tr></thead>
                  <tbody>
                    {planesProbablementeFinalizados.map((i, idx) => {
                      const fin = sumarMeses(Number(i.anio), Number(i.mes), Number(i.cuota_total) - Number(i.cuota_actual));
                      return (
                        <tr key={idx} style={{ color: "#A8A29E" }}>
                          <td>{TARJETA_LABEL[i.tarjeta] || i.tarjeta}</td>
                          <td>{i.descripcion}</td>
                          <td>{i.cuota_actual}/{i.cuota_total} ({String(i.mes).padStart(2, "0")}/{i.anio})</td>
                          <td>{String(fin.mes).padStart(2, "0")}/{fin.anio}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </>
            )}
          </div>
        </div>

        <div className="rc">
          <div className="rc-header" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
            <span className="rc-title">Estadísticas de consumo</span>
            <div style={{ display: "flex", gap: 4 }}>
              {[["evolucion", "Evolución"], ["categorias", "Por categoría"], ["anual", "Por año"]].map(([k, l]) => (
                <button
                  key={k}
                  onClick={() => setVistaStats(k)}
                  style={{
                    fontSize: 11, padding: "4px 9px", borderRadius: 6, cursor: "pointer",
                    border: `1px solid ${vistaStats === k ? C.primary : "#EDE4D3"}`,
                    background: vistaStats === k ? C.primary : "white",
                    color: vistaStats === k ? "white" : "#78716C",
                    fontWeight: vistaStats === k ? 700 : 500,
                  }}
                >
                  {l}
                </button>
              ))}
            </div>
          </div>
          <div className="rc-pad">
            {!periodosConDatosTodos.length ? (
              <p style={{ fontSize: 12.5, color: "#A8A29E" }}>Todavía no hay ítems cargados para calcular estadísticas.</p>
            ) : vistaStats === "evolucion" ? (
              <>
                <p style={{ fontSize: 11.5, color: "#78716C", margin: "0 0 8px" }}>Total en pesos — últimas {evolucionMensual.length} facturas:</p>
                <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                  {evolucionMensual.map(e => (
                    <div key={e.periodo} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <span style={{ fontSize: 10.5, color: "#A8A29E", width: 52 }}>{e.periodo}</span>
                      <div style={{ flex: 1, background: "#EDE4D3", borderRadius: 4, height: 14, overflow: "hidden" }}>
                        <div style={{ width: `${(e.totalArs / maxTotalMensualArs) * 100}%`, background: C.primary, height: "100%" }} />
                      </div>
                      <span style={{ fontSize: 10.5, color: "#78716C", width: 78, textAlign: "right" }}>${e.totalArs.toLocaleString("es-AR")}</span>
                    </div>
                  ))}
                </div>

                {maxTotalMensualUsd > 1 && (
                  <>
                    <p style={{ fontSize: 11.5, color: "#78716C", margin: "14px 0 8px" }}>Total en dólares — últimas facturas:</p>
                    <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                      {evolucionMensual.filter(e => e.totalUsd > 0).map(e => (
                        <div key={e.periodo} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <span style={{ fontSize: 10.5, color: "#A8A29E", width: 52 }}>{e.periodo}</span>
                          <div style={{ flex: 1, background: "#EDE4D3", borderRadius: 4, height: 14, overflow: "hidden" }}>
                            <div style={{ width: `${(e.totalUsd / maxTotalMensualUsd) * 100}%`, background: "#2E7D32", height: "100%" }} />
                          </div>
                          <span style={{ fontSize: 10.5, color: "#78716C", width: 78, textAlign: "right" }}>U$S {e.totalUsd.toLocaleString("es-AR")}</span>
                        </div>
                      ))}
                    </div>
                  </>
                )}

                {/* Otras variables — resumidas como texto, sin agregar una barra
                    más por cada factura que se vaya cargando. */}
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 14, paddingTop: 12, borderTop: "1px solid #EDE4D3" }}>
                  <div style={{ fontSize: 11.5, color: "#78716C" }}>
                    <span style={{ color: "#A8A29E" }}>Promedio mensual (pesos, histórico): </span>
                    <strong>${Math.round(promedioMensualArs).toLocaleString("es-AR")}</strong>
                  </div>
                  {promedioMensualUsd > 0 && (
                    <div style={{ fontSize: 11.5, color: "#78716C" }}>
                      <span style={{ color: "#A8A29E" }}>Promedio mensual (dólares): </span>
                      <strong>U$S {Math.round(promedioMensualUsd).toLocaleString("es-AR")}</strong>
                    </div>
                  )}
                  <div style={{ fontSize: 11.5, color: "#78716C" }}>
                    <span style={{ color: "#A8A29E" }}>Períodos con datos: </span>
                    <strong>{cantPeriodosTotales}</strong>
                  </div>
                </div>
              </>
            ) : vistaStats === "categorias" ? (
              <>
                {rankingDescripciones.length > 0 && (
                  <>
                    <p style={{ fontSize: 11.5, color: "#78716C", margin: "0 0 8px" }}>Mayor gasto en pesos por categoría (histórico):</p>
                    <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                      {rankingDescripciones.map(([desc, v]) => (
                        <div key={desc} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <span style={{ fontSize: 10.5, color: "#78716C", width: 130, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={desc}>{desc}</span>
                          <div style={{ flex: 1, background: "#EDE4D3", borderRadius: 4, height: 14, overflow: "hidden" }}>
                            <div style={{ width: `${(v / maxGastoDescripcion) * 100}%`, background: C.goldBorder || "#C9A24B", height: "100%" }} />
                          </div>
                          <span style={{ fontSize: 10.5, color: "#78716C", width: 78, textAlign: "right" }}>${v.toLocaleString("es-AR")}</span>
                        </div>
                      ))}
                    </div>
                  </>
                )}

                {rankingDescripcionesUSD.length > 0 && (
                  <>
                    <p style={{ fontSize: 11.5, color: "#78716C", margin: "14px 0 8px" }}>Mayor gasto en dólares por categoría (histórico):</p>
                    <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                      {rankingDescripcionesUSD.map(([desc, v]) => (
                        <div key={desc} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <span style={{ fontSize: 10.5, color: "#78716C", width: 130, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={desc}>{desc}</span>
                          <div style={{ flex: 1, background: "#EDE4D3", borderRadius: 4, height: 14, overflow: "hidden" }}>
                            <div style={{ width: `${(v / maxGastoDescripcionUSD) * 100}%`, background: "#2E7D32", height: "100%" }} />
                          </div>
                          <span style={{ fontSize: 10.5, color: "#78716C", width: 78, textAlign: "right" }}>U$S {v.toLocaleString("es-AR")}</span>
                        </div>
                      ))}
                    </div>
                  </>
                )}

                {!rankingDescripciones.length && !rankingDescripcionesUSD.length && (
                  <p style={{ fontSize: 12.5, color: "#A8A29E" }}>Todavía no hay categorías cargadas (solo los ítems extraídos por IA traen categoría).</p>
                )}
              </>
            ) : (
              <>
                <p style={{ fontSize: 11.5, color: "#78716C", margin: "0 0 8px" }}>Total y promedio mensual por año:</p>
                <table>
                  <thead>
                    <tr><th>Año</th><th style={{ textAlign: "right" }}>Total pesos</th><th style={{ textAlign: "right" }}>Prom./mes</th><th style={{ textAlign: "right" }}>Total dólares</th><th style={{ textAlign: "right" }}>Prom./mes</th></tr>
                  </thead>
                  <tbody>
                    {desgloseAnual.map(a => (
                      <tr key={a.anio}>
                        <td>{a.anio}</td>
                        <td style={{ textAlign: "right" }}>${Math.round(a.ars).toLocaleString("es-AR")}</td>
                        <td style={{ textAlign: "right", color: "#A8A29E" }}>${Math.round(a.promedioArs).toLocaleString("es-AR")}</td>
                        <td style={{ textAlign: "right" }}>{a.usd > 0 ? `U$S ${Math.round(a.usd).toLocaleString("es-AR")}` : "—"}</td>
                        <td style={{ textAlign: "right", color: "#A8A29E" }}>{a.promedioUsd > 0 ? `U$S ${Math.round(a.promedioUsd).toLocaleString("es-AR")}` : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
          </div>
        </div>

        <div className="rc">
          <div className="rc-header"><span className="rc-title">Cargar ítem del resumen</span></div>
          <div className="rc-pad" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
              <div>
                <label style={{ display: "block", fontSize: 11, color: "#78716C" }}>Tarjeta</label>
                <select value={tarjeta} onChange={e => setTarjeta(e.target.value)}>
                  {TARJETAS.map(t => <option key={t} value={t}>{TARJETA_LABEL[t]}</option>)}
                </select>
              </div>
              <div>
                <label style={{ display: "block", fontSize: 11, color: "#78716C" }}>Año</label>
                <input type="number" value={anio} onChange={e => setAnio(e.target.value)} style={{ width: 80 }} />
              </div>
              <div>
                <label style={{ display: "block", fontSize: 11, color: "#78716C" }}>Mes (1-12)</label>
                <input type="number" min={1} max={12} value={mes} onChange={e => setMes(e.target.value)} style={{ width: 60 }} />
              </div>
            </div>
            <input placeholder="Descripción (ej: Notebook cuotas, Supermercado)" value={descripcion} onChange={e => setDescripcion(e.target.value)} style={{ padding: "6px 8px", fontSize: 12.5, border: "1px solid #EDE4D3", borderRadius: 6 }} />
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
              <div>
                <label style={{ display: "block", fontSize: 11, color: "#78716C" }}>Monto de este mes</label>
                <input type="number" value={monto} onChange={e => setMonto(e.target.value)} style={{ width: 120 }} />
              </div>
              <div>
                <label style={{ display: "block", fontSize: 11, color: "#78716C" }}>Moneda</label>
                <select value={moneda} onChange={e => setMoneda(e.target.value)}>
                  <option value="ars">Pesos</option>
                  <option value="usd">Dólares</option>
                </select>
              </div>
              <label style={{ fontSize: 12, color: "#78716C", display: "flex", alignItems: "center", gap: 6 }}>
                <input type="checkbox" checked={esCuota} onChange={e => setEsCuota(e.target.checked)} /> Es una cuota de un plan
              </label>
            </div>
            {esCuota && (
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
                <div>
                  <label style={{ display: "block", fontSize: 11, color: "#78716C" }}>Cuota actual</label>
                  <input type="number" min={1} value={cuotaActual} onChange={e => setCuotaActual(e.target.value)} style={{ width: 80 }} />
                </div>
                <div>
                  <label style={{ display: "block", fontSize: 11, color: "#78716C" }}>Cuotas totales</label>
                  <input type="number" min={1} value={cuotaTotal} onChange={e => setCuotaTotal(e.target.value)} style={{ width: 80 }} />
                </div>
                <div>
                  <label style={{ display: "block", fontSize: 11, color: "#78716C" }}>Monto total de la compra (opcional)</label>
                  <input type="number" value={montoTotalCompra} onChange={e => setMontoTotalCompra(e.target.value)} style={{ width: 140 }} />
                </div>
              </div>
            )}
            <button
              onClick={agregar}
              disabled={guardando}
              style={{ alignSelf: "flex-start", padding: "8px 16px", borderRadius: 7, border: "none", background: C.primary, color: "white", fontSize: 13, cursor: "pointer" }}
            >
              {guardando ? "Guardando…" : "Agregar ítem"}
            </button>
            <p style={{ fontSize: 11, color: "#A8A29E", margin: 0 }}>
              Si es una compra en cuotas, cargá una fila por cada mes que aparece en el resumen (cuota 1/12, después 2/12, etc.) — así queda el historial completo y se puede ver cuántas faltan.
            </p>
          </div>
        </div>

        <PantallaCargaMasivaTarjetas tenantId={tenantId} renderUrl={renderUrl} guardarItemTarjeta={guardarItemTarjeta} guardarItemsTarjetaMasivo={guardarItemsTarjetaMasivo} />
      </div>

      {/* ─── Columna derecha: historial agrupado por tarjeta + período ─── */}
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        {TARJETAS.map(t => {
          const gruposTarjeta = gruposOrdenados.filter(g => g.tarjeta === t);
          return (
            <div className="rc" key={t}>
              <div className="rc-header"><span className="rc-title">{TARJETA_LABEL[t]} — historial</span></div>
              <div className="rc-pad">
                {gruposTarjeta.length === 0 && (
                  <p style={{ fontSize: 12.5, color: "#A8A29E" }}>Todavía no hay facturas cargadas de {TARJETA_LABEL[t]}.</p>
                )}
                {gruposTarjeta.map(g => {
                  const clave = `${g.tarjeta}-${g.anio}-${String(g.mes).padStart(2, "0")}`;
                  const periodo = `${String(g.mes).padStart(2, "0")}/${g.anio}`;
                  const itemsDelGrupo = g.items.filter(i => !i.es_resumen_archivo && !i.es_pago);
                  const archivosDelGrupo = g.items.filter(i => i.es_resumen_archivo);
                  const pagosDelGrupo = g.items.filter(i => i.es_pago);
                  const itemsArsGrupo = itemsDelGrupo.filter(i => !esUsd(i));
                  const itemsUsdGrupo = itemsDelGrupo.filter(esUsd);
                  const totalGrupoArs = itemsArsGrupo.reduce((s, i) => s + Number(i.monto || 0), 0);
                  const totalGrupoUsd = itemsUsdGrupo.reduce((s, i) => s + Number(i.monto || 0), 0);
                  const totalPagadoArsGrupo = pagosDelGrupo.filter(i => !esUsd(i)).reduce((s, i) => s + Number(i.monto || 0), 0);
                  const totalPagadoUsdGrupo = pagosDelGrupo.filter(esUsd).reduce((s, i) => s + Number(i.monto || 0), 0);
                  const abierto = grupoAbierto === clave;
                  return (
                    <div key={clave} style={{ borderBottom: "1px solid #EDE4D3", padding: "10px 0" }}>
                      <div
                        onClick={() => setGrupoAbierto(abierto ? null : clave)}
                        style={{ display: "flex", justifyContent: "space-between", alignItems: "center", cursor: "pointer" }}
                      >
                        <span style={{ fontSize: 13 }}>
                          {periodo} — {itemsDelGrupo.length} ítem{itemsDelGrupo.length === 1 ? "" : "s"}
                          {archivosDelGrupo.length > 0 && (
                            <span style={{ color: "#8A5A00" }}> · {archivosDelGrupo.length} factura{archivosDelGrupo.length === 1 ? "" : "s"} adjunta{archivosDelGrupo.length === 1 ? "" : "s"}</span>
                          )}
                          {pagosDelGrupo.length > 0 && (
                            <span style={{ color: "#2E7D32" }}> · pagado {totalPagadoArsGrupo > 0 ? `$${totalPagadoArsGrupo.toLocaleString("es-AR")}` : ""}{totalPagadoUsdGrupo > 0 ? `${totalPagadoArsGrupo > 0 ? " + " : ""}U$S ${totalPagadoUsdGrupo.toLocaleString("es-AR")}` : ""}</span>
                          )}
                        </span>
                        <span style={{ fontSize: 13, fontWeight: 700 }}>
                          ${totalGrupoArs.toLocaleString("es-AR")}{totalGrupoUsd > 0 ? ` + U$S ${totalGrupoUsd.toLocaleString("es-AR")}` : ""} {abierto ? "▲" : "▼"}
                        </span>
                      </div>

                      {abierto && (
                        <div style={{ marginTop: 10 }}>
                          {archivosDelGrupo.length > 0 && (
                            <div style={{ display: "flex", flexDirection: "column", gap: 4, marginBottom: 10 }}>
                              {archivosDelGrupo.map(a => (
                                <div key={a._sbId} style={{ fontSize: 11.5, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                                  {a.archivo_url ? (
                                    <a href={a.archivo_url} target="_blank" rel="noreferrer" style={{ color: C.primary }}>Ver factura adjunta{a.archivo_nombre ? ` (${a.archivo_nombre})` : ""}</a>
                                  ) : (
                                    <span style={{ color: "#A8A29E" }}>Factura subida sin archivo</span>
                                  )}
                                  {a.archivo_url && (
                                    <BotonExtraerIA archivo={a} tarjeta={g.tarjeta} anio={g.anio} mes={g.mes} renderUrl={renderUrl} tarjetaItems={tarjetaItems} guardarItemsTarjetaMasivo={guardarItemsTarjetaMasivo} borrarItemsTarjetaMasivo={borrarItemsTarjetaMasivo} />
                                  )}
                                  <button onClick={() => borrarItemTarjeta(a._sbId)} style={{ border: "none", background: "transparent", color: "#C0392B", cursor: "pointer", fontSize: 11 }}>quitar</button>
                                </div>
                              ))}
                            </div>
                          )}
                          {itemsDelGrupo.length ? (
                            <table>
                              <thead><tr><th>Descripción</th><th>Categoría</th><th>Cuota</th><th>Moneda</th><th>Monto</th><th></th></tr></thead>
                              <tbody>
                                {itemsDelGrupo.map(i => (
                                  <tr key={i._sbId}>
                                    <td>{i.descripcion}</td>
                                    <td style={{ fontSize: 11.5, color: "#78716C" }}>{i.categoria || "—"}</td>
                                    <td>{i.es_cuota && i.cuota_total ? `${i.cuota_actual}/${i.cuota_total}` : "—"}</td>
                                    <td style={{ fontSize: 11.5, color: esUsd(i) ? "#2E7D32" : "#78716C" }}>{esUsd(i) ? "USD" : "ARS"}</td>
                                    <td style={{ textAlign: "right" }}>{esUsd(i) ? "U$S " : "$"}{Number(i.monto).toLocaleString("es-AR")}</td>
                                    <td><button onClick={() => borrarItemTarjeta(i._sbId)} style={{ border: "none", background: "transparent", color: "#C0392B", cursor: "pointer", fontSize: 11 }}>quitar</button></td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          ) : (
                            <p style={{ fontSize: 12, color: "#A8A29E" }}>Todavía no cargaste los ítems de esta factura — usá "Cargar ítem del resumen" a la izquierda, o "Extraer con IA" arriba si ya tenés el archivo subido.</p>
                          )}
                          {pagosDelGrupo.length > 0 && (
                            <div style={{ marginTop: 12 }}>
                              <p style={{ fontSize: 11.5, color: "#2E7D32", margin: "0 0 6px", fontWeight: 600 }}>
                                Pagos/acreditaciones detectados en el resumen: {totalPagadoArsGrupo > 0 ? `$${totalPagadoArsGrupo.toLocaleString("es-AR")}` : ""}{totalPagadoUsdGrupo > 0 ? `${totalPagadoArsGrupo > 0 ? " + " : ""}U$S ${totalPagadoUsdGrupo.toLocaleString("es-AR")}` : ""}
                              </p>
                              <table>
                                <thead><tr><th>Descripción</th><th>Fecha</th><th>Monto</th><th></th></tr></thead>
                                <tbody>
                                  {pagosDelGrupo.map(p => (
                                    <tr key={p._sbId}>
                                      <td>{p.descripcion}</td>
                                      <td style={{ fontSize: 11.5, color: "#78716C" }}>{p.fecha_pago || "—"}</td>
                                      <td style={{ textAlign: "right", color: "#2E7D32" }}>{esUsd(p) ? "U$S " : "$"}{Number(p.monto).toLocaleString("es-AR")}</td>
                                      <td><button onClick={() => borrarItemTarjeta(p._sbId)} style={{ border: "none", background: "transparent", color: "#C0392B", cursor: "pointer", fontSize: 11 }}>quitar</button></td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─── Pantalla: Cargar factura ──────────────────────────────────────────────
// Subís la foto/PDF, elegís la fuente, la IA (backend → Anthropic, prompt
// específico por fuente en `prompts_extraccion_facturas.md`) precarga el
// formulario. Revisás/corregís y recién ahí confirmás — nada se guarda sin
// confirmación. También podés saltear la IA y cargar todo a mano.
const CAMPOS_POR_FUENTE = {
  edenor: [
    { key: "anio", label: "Año", tipo: "number" },
    { key: "mes", label: "Mes (1-12)", tipo: "number" },
    { key: "total", label: "Total", tipo: "number" },
    { key: "consumo_fijo", label: "Consumo fijo", tipo: "number" },
    { key: "consumo_variable", label: "Consumo variable", tipo: "number" },
    { key: "kwh_consumidos", label: "kWh consumidos", tipo: "number" },
    { key: "valor_kwh", label: "Valor kWh", tipo: "number" },
    { key: "impuestos", label: "Impuestos", tipo: "number" },
    { key: "tasa_municipal", label: "Tasa municipal", tipo: "number" },
    { key: "otros", label: "Otros cargos", tipo: "number" },
    { key: "periodo_desde", label: "Período desde", tipo: "date" },
    { key: "periodo_hasta", label: "Período hasta", tipo: "date" },
  ],
  naturgy: [
    { key: "anio", label: "Año", tipo: "number" },
    { key: "mes", label: "Mes (1-12)", tipo: "number" },
    { key: "total", label: "Total", tipo: "number" },
    { key: "consumo_fijo", label: "Consumo fijo (si la factura lo desglosa)", tipo: "number" },
    { key: "consumo_variable", label: "Consumo variable (si la factura lo desglosa)", tipo: "number" },
    { key: "m3_consumidos", label: "m³ consumidos", tipo: "number" },
    { key: "impuestos", label: "Impuestos", tipo: "number" },
    { key: "tasa_municipal", label: "Tasa municipal", tipo: "number" },
    { key: "otros", label: "Otros cargos (mora, carta documento, etc)", tipo: "number" },
    { key: "personas", label: "Personas totales (para reparto por personas)", tipo: "number" },
    { key: "periodo_desde", label: "Período desde", tipo: "date" },
    { key: "periodo_hasta", label: "Período hasta", tipo: "date" },
  ],
  visa: [
    { key: "anio", label: "Año", tipo: "number" },
    { key: "mes", label: "Mes (1-12)", tipo: "number" },
    { key: "total_pesos", label: "Total (pesos)", tipo: "number" },
    { key: "total_dolares", label: "Total (dólares)", tipo: "number" },
    { key: "cotizacion_aplicada", label: "Cotización aplicada", tipo: "number" },
    { key: "fecha_cierre", label: "Fecha de cierre", tipo: "date" },
    { key: "fecha_vencimiento", label: "Fecha de vencimiento", tipo: "date" },
  ],
  mastercard: [
    { key: "anio", label: "Año", tipo: "number" },
    { key: "mes", label: "Mes (1-12)", tipo: "number" },
    { key: "total_pesos", label: "Total (pesos)", tipo: "number" },
    { key: "total_dolares", label: "Total (dólares)", tipo: "number" },
    { key: "cotizacion_aplicada", label: "Cotización aplicada", tipo: "number" },
    { key: "fecha_cierre", label: "Fecha de cierre", tipo: "date" },
    { key: "fecha_vencimiento", label: "Fecha de vencimiento", tipo: "date" },
  ],
};

function PantallaCargarFactura({ tenantId, renderUrl, onGuardado }) {
  const [fuente, setFuente] = useState("edenor");
  const [archivo, setArchivo] = useState(null);
  const [campos, setCampos] = useState(null); // null = todavía no hay formulario abierto
  const [origen, setOrigen] = useState(null); // "carga_ia" | "carga_manual"
  const [extrayendo, setExtrayendo] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const [ok, setOk] = useState("");

  function abrirFormularioVacio() {
    const vacio = {};
    for (const c of CAMPOS_POR_FUENTE[fuente]) vacio[c.key] = "";
    setCampos(vacio);
    setOrigen("carga_manual");
    setError("");
    setOk("");
  }

  async function extraerConIA() {
    if (!archivo) { setError("Elegí primero la foto/PDF de la factura."); return; }
    if (!renderUrl) { setError("No se encontró la URL del backend (render_url) para este tenant."); return; }
    setExtrayendo(true);
    setError("");
    setOk("");
    try {
      const formData = new FormData();
      formData.append("factura", archivo);
      formData.append("fuente", fuente);
      const res = await fetch(`${renderUrl}/api/consumos/extraer-factura`, { method: "POST", body: formData });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Error al extraer datos de la factura");

      // Cualquier campo esperado que la IA no haya devuelto (o vino null)
      // queda como string vacío en el formulario — se nota a simple vista
      // qué falta completar a mano.
      const precargado = {};
      for (const c of CAMPOS_POR_FUENTE[fuente]) {
        const v = json.campos?.[c.key];
        precargado[c.key] = (v === null || v === undefined) ? "" : v;
      }
      setCampos(precargado);
      setOrigen("carga_ia");
    } catch (e) {
      setError("No se pudo extraer con IA: " + e.message + " — podés cargar el formulario a mano.");
    } finally {
      setExtrayendo(false);
    }
  }

  function setCampo(key, value) {
    setCampos(prev => ({ ...prev, [key]: value }));
  }

  async function confirmarFactura() {
    if (!campos.anio || !campos.mes) { setError("Faltan año y/o mes del período."); return; }
    setGuardando(true);
    setError("");
    try {
      let archivoInfo = null;
      if (archivo) archivoInfo = await DB.subirFacturaServicio(tenantId, fuente, archivo);

      const payload = { fuente, origen: origen || "carga_manual", estado: "confirmada" };
      for (const c of CAMPOS_POR_FUENTE[fuente]) {
        const raw = campos[c.key];
        if (raw === "" || raw === null || raw === undefined) continue; // no guardar campos vacíos
        payload[c.key] = c.tipo === "number" ? Number(raw) : raw;
      }
      if (archivoInfo) { payload.archivo_url = archivoInfo.url; payload.archivo_nombre = archivoInfo.nombre; }

      await DB.insert("serv_facturas", payload, tenantId);
      setOk(`Factura de ${fuente} (${String(campos.mes).padStart(2, "0")}/${campos.anio}) guardada.`);
      setCampos(null);
      setArchivo(null);
      setOrigen(null);
      await onGuardado();
    } catch (e) {
      setError("No se pudo guardar la factura: " + e.message);
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16, maxWidth: 520 }}>
      {error && <div className="rc" style={{ borderColor: C.primary, padding: "10px 14px", color: C.primary, fontSize: 13 }}>{error}</div>}
      {ok && <div className="rc" style={{ borderColor: "#3a9", padding: "10px 14px", color: "#276", fontSize: 13 }}>{ok}</div>}

      <div className="rc">
        <div className="rc-header"><span className="rc-title">1. Elegí la fuente y subí la factura</span></div>
        <div className="rc-pad" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <select value={fuente} onChange={e => { setFuente(e.target.value); setCampos(null); }}>
            <option value="edenor">Edenor (luz)</option>
            <option value="naturgy">Naturgy (gas)</option>
            <option value="visa">Visa (tarjeta)</option>
            <option value="mastercard">Mastercard (tarjeta)</option>
          </select>
          <input type="file" accept="image/*,.pdf" onChange={e => setArchivo(e.target.files?.[0] || null)} />
          <div style={{ display: "flex", gap: 8 }}>
            <button
              onClick={extraerConIA}
              disabled={extrayendo || !archivo}
              style={{ flex: 1, fontSize: 12.5, padding: "8px 12px", borderRadius: 7, border: "none", background: C.primary, color: "white", cursor: "pointer" }}
            >
              {extrayendo ? "Leyendo factura…" : "Extraer con IA"}
            </button>
            <button
              onClick={abrirFormularioVacio}
              style={{ fontSize: 12.5, padding: "8px 12px", borderRadius: 7, border: `1.5px solid ${C.primary}`, background: "white", color: C.primary, cursor: "pointer" }}
            >
              Cargar a mano
            </button>
          </div>
        </div>
      </div>

      {campos && (
        <div className="rc">
          <div className="rc-header" style={{ justifyContent: "space-between" }}>
            <span className="rc-title">2. Revisá y confirmá</span>
            {origen === "carga_ia" && <Badge text="Precargado por IA" color="gold" />}
          </div>
          <div className="rc-pad" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {CAMPOS_POR_FUENTE[fuente].map(c => (
              <label key={c.key} style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 12, color: "#44403C" }}>
                {c.label}
                <input
                  type={c.tipo}
                  step={c.tipo === "number" ? "0.01" : undefined}
                  value={campos[c.key]}
                  onChange={e => setCampo(c.key, e.target.value)}
                  style={{ borderColor: campos[c.key] === "" ? "#E0A030" : undefined }}
                />
              </label>
            ))}
            <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
              <button
                onClick={confirmarFactura}
                disabled={guardando}
                style={{ flex: 1, fontSize: 13, padding: "9px 12px", borderRadius: 7, border: "none", background: C.primary, color: "white", cursor: "pointer", fontWeight: 700 }}
              >
                {guardando ? "Guardando…" : "Confirmar y guardar"}
              </button>
              <button
                onClick={() => { setCampos(null); setOrigen(null); }}
                disabled={guardando}
                style={{ fontSize: 13, padding: "9px 12px", borderRadius: 7, border: "1px solid #EDE4D3", background: "white", color: "#78716C", cursor: "pointer" }}
              >
                Cancelar
              </button>
            </div>
            <p style={{ fontSize: 10.5, color: "#A8A29E", margin: "4px 0 0" }}>
              Los campos marcados en naranja quedaron vacíos (la IA no los pudo leer, o estás cargando a mano) — completalos antes de confirmar si corresponde.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Pantalla: Historial ───────────────────────────────────────────────────
// Lista simple de todas las facturas ya cargadas (migradas + nuevas),
// ordenadas por fecha descendente, con el total y un link al archivo
// original cuando existe. Sin edición ni filtros todavía — ver plan.
const FUENTE_LABEL = { edenor: "Edenor (luz)", naturgy: "Naturgy (gas)", visa: "Visa (tarjeta)", mastercard: "Mastercard (tarjeta)" };

// Formatea el valor de un campo según su tipo (number/date), o "—" si está vacío.
function formatCampoValor(valor, tipo) {
  if (valor === null || valor === undefined || valor === "") return "—";
  if (tipo === "number") {
    const n = Number(valor);
    return Number.isFinite(n) ? `$${n.toLocaleString("es-AR")}` : String(valor);
  }
  return String(valor);
}

function PantallaHistorial({ facturas }) {
  const [abierta, setAbierta] = useState(null); // _sbId de la fila expandida, o null

  const ordenadas = [...facturas].sort((a, b) => (b.anio - a.anio) || (b.mes - a.mes) || (b.fuente || "").localeCompare(a.fuente || ""));

  if (!ordenadas.length) {
    return <div className="rc rc-pad" style={{ color: "#A8A29E", fontSize: 13 }}>Todavía no hay facturas cargadas.</div>;
  }

  return (
    <div className="rc">
      <div className="rc-header"><span className="rc-title">Historial de facturas ({ordenadas.length})</span></div>
      <div className="rc-pad" style={{ maxHeight: 480, overflowY: "auto" }}>
        <table>
          <thead style={{ position: "sticky", top: 0, background: "white", zIndex: 1 }}>
            <tr><th></th><th>Período</th><th>Fuente</th><th>Total</th><th>Origen</th><th>Archivo</th></tr>
          </thead>
          <tbody>
            {ordenadas.map(f => {
              const total = f.total ?? f.total_pesos ?? null;
              const expandida = abierta === f._sbId;
              // Todos los campos definidos para esta fuente en el formulario de carga —
              // así el detalle siempre muestra la misma lista completa (con "—" en los
              // que la factura no trae), en vez de solo los campos que esa factura tiene.
              const campos = CAMPOS_POR_FUENTE[f.fuente] || [];
              return (
                <React.Fragment key={f._sbId}>
                  <tr
                    onClick={() => setAbierta(expandida ? null : f._sbId)}
                    style={{ cursor: "pointer" }}
                  >
                    <td style={{ color: "#A8A29E", width: 16 }}>{expandida ? "▾" : "▸"}</td>
                    <td>{f.mes ? String(f.mes).padStart(2, "0") : "?"}/{f.anio || "?"}</td>
                    <td>{FUENTE_LABEL[f.fuente] || f.fuente}</td>
                    <td>{total != null ? `$${total.toLocaleString("es-AR")}` : "—"}</td>
                    <td>{f.origen === "migracion_excel" ? <span style={{ color: "#A8A29E", fontSize: 11.5 }}>Excel</span> : f.origen === "carga_ia" ? <Badge text="IA" color="gold" /> : <Badge text="Manual" color="green" />}</td>
                    <td>{f.archivo_url ? <a href={f.archivo_url} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()}>Ver</a> : "—"}</td>
                  </tr>
                  {expandida && (
                    <tr>
                      <td></td>
                      <td colSpan={5} style={{ background: "#FDFAF6", padding: "10px 14px" }}>
                        {campos.length ? (
                          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))", gap: "6px 20px" }}>
                            {campos.map(c => (
                              <div key={c.key} style={{ fontSize: 12.5 }}>
                                <span style={{ color: "#A8A29E" }}>{c.label}: </span>
                                <span style={{ color: (f[c.key] === null || f[c.key] === undefined || f[c.key] === "") ? "#C77700" : "#44403C" }}>
                                  {formatCampoValor(f[c.key], c.tipo)}
                                </span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <span style={{ color: "#A8A29E", fontSize: 12.5 }}>Sin campos definidos para esta fuente.</span>
                        )}
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function PantallaEnConstruccion({ titulo }) {
  return (
    <div className="rc rc-pad" style={{ color: "#A8A29E", fontSize: 13 }}>
      {titulo} — pendiente para la próxima sesión (ver plan).
    </div>
  );
}
