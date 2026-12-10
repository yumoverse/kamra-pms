import react from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite"
import { defineConfig } from "vite"

// Dev (`vite`): served at / on :5173, proxying /api to the Frappe bench.
// Build (`vite build`): emits into the Frappe app's public/ folder, which
// Frappe serves at /assets/kamra/frontend/. The served SPA mounts at /kamra
// (see the router basename in main.tsx and website_route_rules in hooks.py).
export default defineConfig(({ command }) => ({
  base: command === "build" ? "/assets/kamra/frontend/" : "/",
  plugins: [react(), tailwindcss()],
  build: {
    outDir: "../kamra/public/frontend",
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: {
      output: {
        // React and the router change far less often than app code: a
        // separate chunk stays cached in browsers across Kamra releases.
        manualChunks(id) {
          if (/node_modules\/(react|react-dom|react-router|react-router-dom|scheduler|cookie|set-cookie-parser)\//.test(id))
            return "vendor"
        },
      },
    },
  },
  server: {
    // Defaults preserved; override with env when the standard ports are taken
    // (e.g. KAMRA_DEV_PORT=5174 KAMRA_API_TARGET=http://localhost:8080).
    // Listen on IPv4 too. `sp.hostel` resolves to 127.0.0.1, while the
    // default Vite bind is IPv6 localhost only.
    host: true,
    port: Number(process.env.KAMRA_DEV_PORT) || 5173,
    // Local hostel name. Add `127.0.0.1 sp.hostel` to the hosts file, then
    // open http://sp.hostel:5173/ . `*.localhost` is allowed by Vite already.
    allowedHosts: ["sp.hostel"],
    proxy: {
      "/api": {
        target: process.env.KAMRA_API_TARGET || "http://localhost:8000",
        headers: { Host: "kamra.localhost" },
      },
      // Frappe file URLs (/files/..., /private/files/...) must hit the bench;
      // on :5173 alone they 404 and co-brand / property logos look blank.
      "/files": {
        target: process.env.KAMRA_API_TARGET || "http://localhost:8000",
        headers: { Host: "kamra.localhost" },
      },
      "/private": {
        target: process.env.KAMRA_API_TARGET || "http://localhost:8000",
        headers: { Host: "kamra.localhost" },
      },
    },
  },
}))
