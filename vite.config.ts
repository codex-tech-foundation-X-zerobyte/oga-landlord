import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

// Adds a strict Content-Security-Policy to production builds only
// (the dev server needs inline scripts for hot reload).
const csp = (): Plugin => ({
  name: "csp",
  apply: "build",
  transformIndexHtml(html) {
    const policy = [
      "default-src 'self'",
      "script-src 'self' https://challenges.cloudflare.com",
      "style-src 'self'",
      "font-src 'self'",
      "img-src 'self' data: blob: https://*.supabase.co",
      "media-src 'self' blob: https://*.supabase.co",
      "connect-src 'self' https://*.supabase.co https://adith-id.onrender.com https://challenges.cloudflare.com",
      "frame-src https://challenges.cloudflare.com",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join("; ");
    return html.replace(
      "<!--CSP-->",
      `<meta http-equiv="Content-Security-Policy" content="${policy}">`,
    );
  },
});

export default defineConfig({ plugins: [react(), csp()] });
