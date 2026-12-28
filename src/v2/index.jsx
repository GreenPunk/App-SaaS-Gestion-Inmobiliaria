// ─── Entry point de la versión modular (v2) ────────────────────────────────────
// Este archivo reemplaza el import de App por AppShell.
// Para volver al monolito: cambiar la línea de import.

import React from "react";
import ReactDOM from "react-dom/client";
import AppShell from "./AppShell.jsx";
import PortalInquilinosPropietarios from "./modulos/PortalInquilinosPropietarios.jsx";

// Sin router: miramos la URL a mano para decidir qué mostrar.
// Los agentes/admins/superadmin siguen entrando por "/", sin cambios.
const esPortal = window.location.pathname.startsWith("/inquilinos-propietarios");
// /whatsapp: acceso directo al inbox de WhatsApp (mismo login, solo el panel de
// WhatsApp a pantalla completa). Está pensado para instalarlo en el celular.
const esWhatsapp = window.location.pathname.startsWith("/whatsapp");

// Solo en la ruta /whatsapp se declara la app instalable (manifest, ícono, colores).
// Se hace desde acá y no en index.html para que el resto del sitio no cambie en nada.
function prepararPwaWhatsapp() {
  const agregar = (tag, attrs) => {
    const el = document.createElement(tag);
    Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v));
    document.head.appendChild(el);
  };
  agregar("link", { rel: "manifest", href: "/manifest-whatsapp.webmanifest" });
  agregar("link", { rel: "apple-touch-icon", href: "/whatsapp-apple-touch-icon.png" });
  agregar("meta", { name: "theme-color", content: "#075E54" });
  agregar("meta", { name: "mobile-web-app-capable", content: "yes" });
  agregar("meta", { name: "apple-mobile-web-app-capable", content: "yes" });
  agregar("meta", { name: "apple-mobile-web-app-title", content: "WhatsApp" });
  agregar("meta", { name: "apple-mobile-web-app-status-bar-style", content: "default" });
  const favicon = document.querySelector('link[rel="icon"]');
  if (favicon) { favicon.setAttribute("type", "image/png"); favicon.setAttribute("href", "/whatsapp-icon-192.png"); }
  document.title = "WhatsApp";
}
if (esWhatsapp) prepararPwaWhatsapp();

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    {esPortal ? <PortalInquilinosPropietarios /> : <AppShell soloWhatsapp={esWhatsapp} />}
  </React.StrictMode>
);
