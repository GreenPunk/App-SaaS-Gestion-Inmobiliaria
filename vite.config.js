import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // Entry point apunta a la carpeta v2
  root: ".",
  build: {
    outDir: "dist",
  },
});
