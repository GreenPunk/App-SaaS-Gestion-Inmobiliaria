# Álvarez Inmobiliaria — v2 (Arquitectura modular)

## Estructura de archivos

```
inmobiliaria-v2/
├── index.html                      ← Entry HTML (apunta a src/v2/index.jsx)
├── vite.config.js
├── package.json
├── vercel.json                     ← Rewrites para SPA
└── src/
    ├── App.jsx                     ← MONOLITO ORIGINAL — NO TOCAR (respaldo)
    └── v2/
        ├── index.jsx               ← Entry point React
        ├── AppShell.jsx            ← Login + Hub + router de módulos
        ├── shared/
        │   ├── supabase.js         ← SB_URL, SB_KEY, sbFetch, DB, DBAlq, rowsToObj
        │   ├── utils.js            ← fmtPesos, fmtDate, genId, share*, INIT_AGENTS, RenderBackend
        │   └── ui.jsx              ← C (paleta), iconos SVG, Logo, Badge, injectGlobalStyles
        └── modulos/
            ├── ModuloTasaciones.jsx  ← TasaAppInner + todas sus dependencias
            └── ModuloAlquileres.jsx  ← AlquileresApp + todas sus dependencias
```

## Reglas de arquitectura (Fase 1)

- **Cada módulo es autónomo**: tiene todo su código interno (funciones, subcomponentes, datos demo).
- **Solo importan de `shared/`**: nunca entre módulos entre sí.
- **AppShell es el coordinador**: recibe el agent logueado y lo pasa como prop a cada módulo.
- **Supabase es el mismo proyecto**: las credenciales en `shared/supabase.js` apuntan al mismo Supabase que el monolito.
- **Duplicaciones intencionales**: `fmtPesos`, `fmtDate`, `genId`, `DBAlq` aparecen tanto en `shared/utils.js` como redeclaradas localmente en `ModuloAlquileres.jsx`. Las declaraciones locales toman precedencia por scope de JS — no hay conflicto. En Fase 2 se limpian.

## Props de cada módulo

```jsx
// Contrato estándar de módulo
<ModuloTasaciones  agent={agent}  onExit={fn}  config={{ logoUrl, appName }} />
<ModuloAlquileres  agent={agent}  onExit={fn}  config={{ logoUrl, isAdmin, plantillas, ... }} />
```

---

## Cómo correr localmente (proyecto paralelo)

```bash
# 1. Copiar el monolito App.jsx a src/App.jsx como respaldo
cp /ruta/al/original/App.jsx src/App.jsx

# 2. Instalar dependencias
npm install

# 3. Correr en dev (apunta a v2 por defecto)
npm run dev
```

Para volver al monolito rápidamente, en `index.html` cambiá:
```
src="/src/v2/index.jsx"   →   src="/src/index.jsx"   (tu entry original)
```

---

## Deploy en Vercel como proyecto paralelo

### Opción A — Proyecto nuevo en Vercel (recomendado para probar en paralelo)

1. **Subir el código a GitHub**
   ```bash
   cd inmobiliaria-v2
   git init
   git add .
   git commit -m "feat: arquitectura modular v2 - Fase 1"
   git remote add origin https://github.com/TU-USUARIO/inmobiliaria-v2.git
   git push -u origin main
   ```

2. **Crear nuevo proyecto en Vercel**
   - Ir a vercel.com → "Add New Project"
   - Importar el repositorio `inmobiliaria-v2`
   - Framework Preset: **Vite**
   - Build Command: `npm run build`
   - Output Directory: `dist`
   - Install Command: `npm install`
   - Click "Deploy"

3. **Resultado**: vas a tener dos URLs de Vercel:
   - `inmobiliaria-produccion.vercel.app` → tu app actual (monolito, sin tocar)
   - `inmobiliaria-v2.vercel.app` → la nueva versión modular

4. **Mismo Supabase**: ambas versiones apuntan al mismo proyecto Supabase. No hay conflicto — leen y escriben las mismas tablas. Solo asegurate de que las RLS policies de Supabase no restrinjan por origen (si tenés CORS configurado, agregá el nuevo dominio de Vercel).

### Opción B — Branch preview en el mismo repo

Si ya tenés el monolito en Vercel, podés crear una rama `v2` en el mismo repo:
```bash
git checkout -b v2
# Reemplazar App.jsx con la nueva estructura
git push origin v2
```
Vercel creará automáticamente una preview URL para esa rama.

### Variables de entorno (opcional para Fase 2)

Si en el futuro querés mover las credenciales de Supabase a variables de entorno:

1. En Vercel → Settings → Environment Variables, agregar:
   ```
   VITE_SB_URL = https://fgrmovcnggewfxjnngvt.supabase.co
   VITE_SB_KEY = sb_publishable_tWlJ80EoYrh7-b9XA0J1Bw_f0NeVBJB
   ```

2. En `shared/supabase.js`:
   ```js
   export const SB_URL = import.meta.env.VITE_SB_URL;
   export const SB_KEY = import.meta.env.VITE_SB_KEY;
   ```

Por ahora las credenciales están hardcodeadas — igual que en el monolito — para no cambiar nada de comportamiento en Fase 1.

---

## Cómo agregar un módulo nuevo (Fase 3+)

1. Crear `src/v2/modulos/ModuloNuevo.jsx`
2. El componente raíz debe recibir `{ agent, onExit, config }` y no importar de otros módulos
3. En `AppShell.jsx`:
   - Agregar `import ModuloNuevo from "./modulos/ModuloNuevo.jsx"`
   - Agregar el botón en el hub
   - Agregar `if (modulo === "nuevo") return <ModuloNuevo .../>`
4. No se rompe nada existente.

---

## Checklist pre-deploy

- [ ] `npm run build` termina sin errores
- [ ] Login funciona con admin@tasaapp.com / admin123
- [ ] Tasaciones carga datos desde Supabase
- [ ] Alquileres carga contratos, pagos y propietarios
- [ ] Generar un documento Word desde Alquileres (prueba del backend Render)
- [ ] El botón "Salir" de cada módulo vuelve al hub
