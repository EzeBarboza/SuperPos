// #region Imports
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
// #endregion

// #region Configuración
export default defineConfig({
  plugins: [
    react(),
    // PWA instalable: la caja abre y vende aunque no haya internet.
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["icon.svg"],
      manifest: {
        name: "MiniSúper POS",
        short_name: "MiniSúper",
        description: "Punto de venta para minisúper con factura electrónica",
        lang: "es-CR",
        display: "standalone",
        start_url: "/",
        background_color: "#f7f7f5",
        theme_color: "#166534",
        icons: [{ src: "icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any maskable" }],
      },
      workbox: {
        navigateFallback: "/index.html",
        navigateFallbackDenylist: [/^\/api\//],
        // La API nunca se cachea en el service worker: el modo offline usa IndexedDB.
        runtimeCaching: [],
      },
    }),
  ],
  server: {
    port: 5173,
    proxy: { "/api": "http://localhost:3000" },
  },
  build: { sourcemap: false },
});
// #endregion
