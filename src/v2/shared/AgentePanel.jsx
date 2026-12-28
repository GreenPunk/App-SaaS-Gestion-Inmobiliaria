/**
 * AgentePanel.jsx
 * ─────────────────────────────────────────────────────────────
 * Panel flotante de chat con IA para el SaaS Inmobiliaria.
 * Se renderiza encima de cualquier módulo (tasaciones / alquileres).
 *
 * Props:
 *   tenantId   : string | null  — UUID del tenant activo
 *   agentEmail : string         — email del agente logueado
 *   backendUrl : string | null  — URL base del backend Render (ej: https://mi-backend.onrender.com)
 *
 * El panel está minimizado por defecto (solo un botón flotante).
 * Al abrirlo muestra el historial de chat y un input.
 * Usa SSE (Server-Sent Events) para streaming de respuestas.
 * ─────────────────────────────────────────────────────────────
 */

import { useState, useRef, useEffect, useCallback } from "react";

// ── Constantes ────────────────────────────────────────────────
const DEFAULT_BACKEND = "https://backend-alvarez-inmobiliaria.onrender.com";
const MAX_HISTORIAL   = 30; // mensajes que se guardan en sessionStorage

// ── Key de sessionStorage aislada por agente y tenant ─────────
// Formato: chat_{tenantId}_{agentEmail}
// Garantiza que dos agentes distintos, o el mismo agente en tenants distintos,
// nunca compartan historial de chat aunque usen el mismo navegador.
function storageKey(tenantId, agentEmail) {
  const t = (tenantId  || "sin-tenant").replace(/[^a-zA-Z0-9-]/g, "");
  const a = (agentEmail || "sin-agente").replace(/[^a-zA-Z0-9@._-]/g, "");
  return `chat_${t}_${a}`;
}

// ── Limpiar todos los historiales de chat de un agente ────────
// Llamar al hacer logout para que el próximo usuario no vea nada.
export function limpiarHistorialAgente(tenantId, agentEmail) {
  try {
    const key = storageKey(tenantId, agentEmail);
    sessionStorage.removeItem(key);
  } catch {}
}

function leerHistorial(tenantId, agentEmail) {
  try {
    const raw = sessionStorage.getItem(storageKey(tenantId, agentEmail));
    return raw ? JSON.parse(raw) : [];
  } catch { return []; }
}

function guardarHistorial(msgs, tenantId, agentEmail) {
  try {
    sessionStorage.setItem(
      storageKey(tenantId, agentEmail),
      JSON.stringify(msgs.slice(-MAX_HISTORIAL))
    );
  } catch {}
}

// ── Detectar si la respuesta del bot contiene una acción JSON ─
// Busca un bloque ```json { "accion": "crear_recordatorio", ... } ```
function extraerAccion(texto) {
  try {
    // Buscar bloque markdown ```json ... ``` o JSON crudo con "accion"
    const match = texto.match(/```json\s*([\s\S]*?)\s*```/) || texto.match(/(\{[\s\S]*"accion"\s*:[\s\S]*\})/);
    if (!match) return null;
    const obj = JSON.parse(match[1]);
    if (obj?.accion === "crear_recordatorio") return obj;
    return null;
  } catch { return null; }
}

// ── Formatear fecha ISO para mostrar al usuario ───────────────
function formatearFecha(isoStr) {
  if (!isoStr) return "";
  try {
    const d = new Date(isoStr);
    return d.toLocaleString("es-AR", {
      weekday: "long", day: "2-digit", month: "long",
      hour: "2-digit", minute: "2-digit",
    });
  } catch { return isoStr; }
}

// ── Componente ────────────────────────────────────────────────
export default function AgentePanel({ tenantId, agentEmail, agentNombre, agentRole, backendUrl }) {
  const base = backendUrl || DEFAULT_BACKEND;

  const [abierto,    setAbierto]    = useState(false);
  const [minimizado, setMinimizado] = useState(false);
  // Historial inicializado con la key aislada por agente+tenant
  const [mensajes,   setMensajes]   = useState(() => leerHistorial(tenantId, agentEmail));
  const [input,      setInput]      = useState("");
  const [cargando,   setCargando]   = useState(false);
  const [contexto,   setContexto]   = useState(null); // cacheado del backend

  // Estado para la confirmación de recordatorio pendiente
  const [accionPendiente, setAccionPendiente] = useState(null); // { accion, asunto, destino_nombre, fecha_envio, mensaje }
  const [confirmando,     setConfirmando]     = useState(false);
  const [confirmMsg,      setConfirmMsg]      = useState(null); // { ok, texto }

  const bottomRef   = useRef(null);
  const inputRef    = useRef(null);
  const abortRef    = useRef(null); // AbortController para cancelar stream

  // Scroll al fondo al agregar mensajes
  useEffect(() => {
    if (abierto && !minimizado) {
      bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [mensajes, abierto, minimizado]);

  // Focus en input al abrir
  useEffect(() => {
    if (abierto && !minimizado) {
      setTimeout(() => inputRef.current?.focus(), 80);
    }
  }, [abierto, minimizado]);

  // Guardar historial en sessionStorage — aislado por agente+tenant
  useEffect(() => {
    guardarHistorial(mensajes, tenantId, agentEmail);
  }, [mensajes, tenantId, agentEmail]);

  // ── Enviar mensaje ────────────────────────────────────────────
  const enviar = useCallback(async () => {
    const texto = input.trim();
    if (!texto || cargando) return;

    setInput("");
    const nuevosMensajes = [...mensajes, { role: "user", content: texto }];
    setMensajes(nuevosMensajes);
    setCargando(true);

    // Placeholder del asistente que iremos llenando con el stream
    const idxAsistente = nuevosMensajes.length;
    setMensajes(prev => [...prev, { role: "assistant", content: "" }]);

    try {
      abortRef.current = new AbortController();

      const res = await fetch(`${base}/api/chat`, {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        signal:  abortRef.current.signal,
        body: JSON.stringify({
          mensaje:    texto,
          tenantId:   tenantId || null,
          agentEmail: agentEmail || "",
          agentRole:  agentRole  || "agente",
          historial:  mensajes.map(m => ({ role: m.role, content: m.content })),
          contexto:   contexto, // null la primera vez → el backend lo construye
        }),
      });

      if (!res.ok) {
        if (res.status === 403) {
          throw new Error("__MODULO_DESHABILITADO__");
        }
        throw new Error(`HTTP ${res.status}`);
      }

      const reader  = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let textoAcumulado = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop(); // última línea puede estar incompleta

        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          try {
            const evt = JSON.parse(line.slice(6));

            if (evt.type === "context" && evt.contexto) {
              // Cachear contexto para no re-querear en el mismo hilo
              setContexto(evt.contexto);
            }

            if (evt.type === "delta" && evt.text) {
              textoAcumulado += evt.text;
              setMensajes(prev => {
                const copia = [...prev];
                copia[idxAsistente] = { role: "assistant", content: textoAcumulado };
                return copia;
              });
            }

            if (evt.type === "error") {
              throw new Error(evt.message || "Error en el stream");
            }

            if (evt.type === "done") {
              // Al terminar el stream, verificar si la respuesta contiene una acción JSON
              const accion = extraerAccion(textoAcumulado);
              if (accion) {
                setAccionPendiente(accion);
                setConfirmMsg(null);
              }
            }
          } catch (parseErr) {
            // línea malformada, ignorar
          }
        }
      }

    } catch (err) {
      if (err.name === "AbortError") {
        // cancelado por el usuario — no hacer nada
      } else {
        const esDeshabilitado = err.message === "__MODULO_DESHABILITADO__";
        setMensajes(prev => {
          const copia = [...prev];
          copia[idxAsistente] = {
            role:    "assistant",
            content: esDeshabilitado
              ? "Este servicio no está disponible para tu cuenta en este momento. Si creés que debería estarlo, comunicate con el administrador de tu inmobiliaria."
              : `⚠️ Error al conectar con el agente. Verificá tu conexión.\n_Detalle: ${err.message}_`,
          };
          return copia;
        });
      }
    } finally {
      setCargando(false);
      abortRef.current = null;
    }
  }, [input, cargando, mensajes, contexto, base, tenantId, agentEmail]);

  // Enter para enviar (Shift+Enter para nueva línea)
  const onKeyDown = (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      enviar();
    }
  };

  const limpiarChat = () => {
    setMensajes([]);
    setContexto(null);
    setAccionPendiente(null);
    setConfirmMsg(null);
    try { sessionStorage.removeItem(storageKey(tenantId, agentEmail)); } catch {}
  };

  // ── Confirmar creación de recordatorio ────────────────────────
  const confirmarRecordatorio = useCallback(async () => {
    if (!accionPendiente || confirmando) return;
    setConfirmando(true);
    try {
      const res = await fetch(`${base}/api/recordatorios`, {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tenantId:       tenantId || null,
          agentEmail:     agentEmail || "",
          agentNombre:    agentNombre || agentEmail || "",
          agentRole:      agentRole  || "agente",
          agentTgId:      null,
          asunto:         accionPendiente.asunto,
          mensaje:        accionPendiente.mensaje || null,
          fecha_envio:    accionPendiente.fecha_envio,
          destino_nombre: accionPendiente.destino_nombre,
          destino_email:  accionPendiente.destino_email  || null,
          destino_tel:    accionPendiente.destino_tel    || null,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data.ok) {
        setConfirmMsg({ ok: true, texto: `✅ Recordatorio agendado (id #${data.id})` });
        // Agregar confirmación al historial del chat
        setMensajes(prev => [...prev, {
          role: "assistant",
          content: `✅ Listo, agendé el recordatorio "${accionPendiente.asunto}" para el ${formatearFecha(accionPendiente.fecha_envio)}. Lo vas a ver en tu panel de Agenda 🗓`,
        }]);
        guardarHistorial([...mensajes, {
          role: "assistant",
          content: `✅ Recordatorio "${accionPendiente.asunto}" agendado.`,
        }], tenantId, agentEmail);
        setAccionPendiente(null);
      } else {
        throw new Error(data.error || "Error desconocido");
      }
    } catch (e) {
      setConfirmMsg({ ok: false, texto: `⚠️ No se pudo agendar: ${e.message}` });
    } finally {
      setConfirmando(false);
    }
  }, [accionPendiente, confirmando, base, tenantId, agentEmail, agentNombre, mensajes]);

  // ── Render: botón flotante ────────────────────────────────────
  if (!abierto) {
    return (
      <button
        onClick={() => setAbierto(true)}
        title="Abrir asistente IA"
        style={{
          position:     "fixed",
          bottom:       24,
          right:        24,
          width:        52,
          height:       52,
          borderRadius: "50%",
          background:   "#790202",
          border:       "none",
          cursor:       "pointer",
          display:      "flex",
          alignItems:   "center",
          justifyContent: "center",
          boxShadow:    "0 4px 16px rgba(121,2,2,0.35)",
          zIndex:       9999,
          transition:   "transform 0.15s, box-shadow 0.15s",
        }}
        onMouseEnter={e => { e.currentTarget.style.transform = "scale(1.08)"; e.currentTarget.style.boxShadow = "0 6px 20px rgba(121,2,2,0.45)"; }}
        onMouseLeave={e => { e.currentTarget.style.transform = "scale(1)";    e.currentTarget.style.boxShadow = "0 4px 16px rgba(121,2,2,0.35)"; }}
      >
        {/* Ícono de chat */}
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
        </svg>
        {/* Badge si hay mensajes */}
        {mensajes.length > 0 && (
          <span style={{
            position:     "absolute",
            top:          4,
            right:        4,
            width:        10,
            height:       10,
            borderRadius: "50%",
            background:   "#ffd700",
            border:       "2px solid #790202",
          }} />
        )}
      </button>
    );
  }

  // ── Render: panel de chat ─────────────────────────────────────
  return (
    <div style={{
      position:      "fixed",
      bottom:        24,
      right:         24,
      width:         360,
      maxHeight:     minimizado ? 52 : 540,
      borderRadius:  16,
      background:    "white",
      boxShadow:     "0 8px 40px rgba(0,0,0,0.18)",
      display:       "flex",
      flexDirection: "column",
      overflow:      "hidden",
      zIndex:        9999,
      transition:    "max-height 0.25s ease",
      border:        "1px solid #e8a0a0",
    }}>

      {/* Header */}
      <div style={{
        background:     "#790202",
        padding:        "12px 14px",
        display:        "flex",
        alignItems:     "center",
        justifyContent: "space-between",
        cursor:         "pointer",
        flexShrink:     0,
      }}
        onClick={() => setMinimizado(m => !m)}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
          </svg>
          <span style={{ color: "white", fontWeight: 700, fontSize: 14 }}>Asistente IA</span>
          {cargando && (
            <span style={{ width: 8, height: 8, borderRadius: "50%", background: "#ffd700", animation: "pulse 1s infinite" }} />
          )}
        </div>
        <div style={{ display: "flex", gap: 6 }} onClick={e => e.stopPropagation()}>
          {/* Limpiar */}
          {mensajes.length > 0 && !cargando && (
            <button
              onClick={limpiarChat}
              title="Limpiar chat"
              style={{ background: "transparent", border: "none", cursor: "pointer", padding: "2px 4px", color: "rgba(255,255,255,0.7)", fontSize: 11 }}
            >
              🗑
            </button>
          )}
          {/* Minimizar */}
          <button
            onClick={() => setMinimizado(m => !m)}
            title={minimizado ? "Expandir" : "Minimizar"}
            style={{ background: "transparent", border: "none", cursor: "pointer", padding: "2px 4px", color: "white", fontSize: 14, lineHeight: 1 }}
          >
            {minimizado ? "▲" : "▼"}
          </button>
          {/* Cerrar */}
          <button
            onClick={() => { setAbierto(false); abortRef.current?.abort(); }}
            title="Cerrar"
            style={{ background: "transparent", border: "none", cursor: "pointer", padding: "2px 4px", color: "white", fontSize: 16, lineHeight: 1 }}
          >
            ×
          </button>
        </div>
      </div>

      {/* Cuerpo — visible solo si no está minimizado */}
      {!minimizado && (
        <>
          {/* Lista de mensajes */}
          <div style={{
            flex:      1,
            overflowY: "auto",
            padding:   "12px 14px",
            display:   "flex",
            flexDirection: "column",
            gap:       10,
            background: "#fdfafa",
          }}>

            {mensajes.length === 0 && (
              <div style={{ textAlign: "center", color: "#bbb", fontSize: 12, marginTop: 24, lineHeight: 1.6 }}>
                <div style={{ fontSize: 28, marginBottom: 8 }}>🏠</div>
                <div>Hola, soy tu asistente inmobiliario.</div>
                <div>Consultame sobre contratos, pagos o vencimientos.</div>
              </div>
            )}

            {mensajes.map((msg, i) => (
              <MensajeChat key={i} msg={msg} />
            ))}

            {/* Indicador de escritura */}
            {cargando && mensajes[mensajes.length - 1]?.role === "assistant" && mensajes[mensajes.length - 1]?.content === "" && (
              <div style={{ display: "flex", gap: 4, padding: "8px 12px", background: "#f0f0f0", borderRadius: 12, alignSelf: "flex-start", width: "fit-content" }}>
                {[0, 1, 2].map(i => (
                  <span key={i} style={{
                    width: 6, height: 6, borderRadius: "50%", background: "#aaa",
                    animation: `bounce 1.2s ${i * 0.2}s infinite`,
                  }} />
                ))}
              </div>
            )}

            <div ref={bottomRef} />
          </div>

          {/* Card de confirmación de recordatorio */}
          {accionPendiente && (
            <div style={{
              margin: "0 12px 8px",
              padding: "12px 14px",
              background: "#fffbeb",
              border: "1.5px solid #f59e0b",
              borderRadius: 10,
              flexShrink: 0,
            }}>
              <div style={{ fontWeight: 700, fontSize: 12, color: "#92400e", marginBottom: 6 }}>
                🔔 Confirmar recordatorio
              </div>
              <div style={{ fontSize: 12, color: "#444", marginBottom: 3 }}>
                <strong>Asunto:</strong> {accionPendiente.asunto}
              </div>
              <div style={{ fontSize: 12, color: "#444", marginBottom: 3 }}>
                <strong>Para:</strong> {accionPendiente.destino_nombre}
              </div>
              <div style={{ fontSize: 12, color: "#444", marginBottom: 10 }}>
                <strong>Fecha:</strong> {formatearFecha(accionPendiente.fecha_envio)}
              </div>
              {confirmMsg && (
                <div style={{ fontSize: 12, color: confirmMsg.ok ? "#065f46" : "#991b1b", marginBottom: 8, fontWeight: 600 }}>
                  {confirmMsg.texto}
                </div>
              )}
              {!confirmMsg && (
                <div style={{ display: "flex", gap: 8 }}>
                  <button
                    onClick={confirmarRecordatorio}
                    disabled={confirmando}
                    style={{
                      flex: 1, padding: "7px 0", background: "#790202", color: "white",
                      border: "none", borderRadius: 7, fontSize: 12, fontWeight: 700,
                      cursor: confirmando ? "not-allowed" : "pointer", opacity: confirmando ? 0.7 : 1,
                    }}
                  >
                    {confirmando ? "Agendando…" : "✅ Confirmar"}
                  </button>
                  <button
                    onClick={() => { setAccionPendiente(null); setConfirmMsg(null); }}
                    style={{
                      padding: "7px 14px", background: "white", color: "#6b7280",
                      border: "1px solid #e5e7eb", borderRadius: 7, fontSize: 12,
                      cursor: "pointer",
                    }}
                  >
                    Cancelar
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Input */}
          <div style={{
            padding:    "10px 12px",
            borderTop:  "1px solid #f0e0e0",
            background: "white",
            display:    "flex",
            gap:        8,
            alignItems: "flex-end",
            flexShrink: 0,
          }}>
            <textarea
              ref={inputRef}
              value={input}
              onChange={e => setInput(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder="Escribí tu consulta…"
              rows={1}
              style={{
                flex:       1,
                border:     "1px solid #e8a0a0",
                borderRadius: 8,
                padding:    "8px 10px",
                fontSize:   13,
                resize:     "none",
                outline:    "none",
                fontFamily: "inherit",
                lineHeight: 1.4,
                maxHeight:  80,
                overflowY:  "auto",
              }}
            />
            <button
              onClick={cargando ? () => abortRef.current?.abort() : enviar}
              disabled={!cargando && !input.trim()}
              title={cargando ? "Cancelar" : "Enviar"}
              style={{
                background:   cargando ? "#555" : "#790202",
                color:        "white",
                border:       "none",
                borderRadius: 8,
                padding:      "8px 12px",
                cursor:       cargando || input.trim() ? "pointer" : "not-allowed",
                fontSize:     13,
                fontWeight:   600,
                flexShrink:   0,
                transition:   "background 0.15s",
              }}
            >
              {cargando ? "✕" : "↑"}
            </button>
          </div>
        </>
      )}

      {/* Estilos de animación inline */}
      <style>{`
        @keyframes bounce {
          0%, 100% { transform: translateY(0); opacity: 0.4; }
          50%       { transform: translateY(-4px); opacity: 1; }
        }
        @keyframes pulse {
          0%, 100% { opacity: 1; }
          50%       { opacity: 0.3; }
        }
      `}</style>
    </div>
  );
}

// ── Sub-componente: burbuja de mensaje ────────────────────────
function MensajeChat({ msg }) {
  const esUser = msg.role === "user";

  return (
    <div style={{
      display:       "flex",
      justifyContent: esUser ? "flex-end" : "flex-start",
    }}>
      <div style={{
        maxWidth:     "80%",
        padding:      "8px 12px",
        borderRadius: esUser ? "12px 12px 2px 12px" : "12px 12px 12px 2px",
        background:   esUser ? "#790202" : "#f0f0f0",
        color:        esUser ? "white"   : "#222",
        fontSize:     13,
        lineHeight:   1.5,
        whiteSpace:   "pre-wrap",
        wordBreak:    "break-word",
      }}>
        {msg.content || <span style={{ opacity: 0.4 }}>…</span>}
      </div>
    </div>
  );
}
