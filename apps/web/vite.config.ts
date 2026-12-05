import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";
import { defineConfig, loadEnv } from "vite";

// https://vite.dev/config/
export default defineConfig(({ command, mode, isPreview }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  if (command === "serve" && !isPreview && !env.VITE_SUPABASE_URL) {
    throw new Error("Définir VITE_SUPABASE_URL dans apps/web/.env.local (URL du projet Passage, voir Docker).");
  }
  const target = new URL(env.VITE_SUPABASE_URL || "http://127.0.0.1:54321");
  if (!["http:", "https:"].includes(target.protocol) || target.username || target.password || target.pathname !== "/" || target.search || target.hash) {
    throw new Error("VITE_SUPABASE_URL doit être une origine HTTP(S) sans identifiants ni chemin.");
  }
  const api = target.origin;
  // Même politique dans l'artefact compilé, indépendamment du serveur statique.
  const csp = `default-src 'self'; script-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: ${api}; connect-src 'self' ${api} ${api.replace(/^http/, 'ws')}; worker-src 'self' blob:; font-src 'self'; manifest-src 'self';`;
  return {
  plugins: [
    {name:'passage-build-csp',apply:'build',transformIndexHtml(){return [{tag:'meta',attrs:{'http-equiv':'Content-Security-Policy',content:csp},injectTo:'head-prepend'}]}},
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "prompt",
      manifest: {
        name: "Passage",
        short_name: "Passage",
        lang: "fr",
        theme_color: "#171D27",
        background_color: "#F0F2F5",
        display: "standalone",
        icons: [
          {
            src: "/passage.svg",
            sizes: "any",
            type: "image/svg+xml",
            purpose: "any",
          },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,woff2,svg,png,webp,ico}"],
        clientsClaim: true,
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        navigateFallbackDenylist: [/^\/(?:rest|auth|functions|storage|realtime)(?:\/|$)/],
      },
      devOptions: {
        enabled: env.VITE_PASSAGE_PWA_DEV === undefined || env.VITE_PASSAGE_PWA_DEV === '1',
        type: "module",
      },
    }),
  ],
  preview: {
    host: env.VITE_PASSAGE_LAN === '1' ? '0.0.0.0' : '127.0.0.1',
    port: 3000,
    strictPort: true,
    allowedHosts: [".trycloudflare.com", ".ngrok-free.app", ".ngrok-free.dev", ".ngrok.app", ".ngrok.io"],
    proxy: { '/auth':api, '/rest':api, '/functions':api, '/storage':api, '/realtime':{target:api.replace(/^http/,'ws'),ws:true} },
    headers: {
      'Content-Security-Policy': csp + " frame-ancestors 'none';",
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
    },
  },
  server: {
    host: env.VITE_PASSAGE_LAN === '1' ? '0.0.0.0' : '127.0.0.1',
    port: 3000,
    strictPort: true,
    allowedHosts: [".trycloudflare.com", ".ngrok-free.app", ".ngrok-free.dev", ".ngrok.app", ".ngrok.io"],
    proxy: {
      "/auth": api,
      "/rest": api,
      "/functions": api,
      "/storage": api,
      "/realtime": { target: api.replace(/^http/, "ws"), ws: true },
    },
  },
  };
});
