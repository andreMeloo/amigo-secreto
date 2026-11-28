import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/**
 * Injects a strict Content-Security-Policy in production builds only
 * (the Vite dev server needs inline scripts for HMR).
 * GitHub Pages does not allow custom HTTP headers, so the policy is delivered
 * through a <meta> tag.
 */
function contentSecurityPolicy(supabaseUrl: string | undefined): Plugin {
  let connect = "'self' https://*.supabase.co wss://*.supabase.co";
  if (supabaseUrl) {
    try {
      const origin = new URL(supabaseUrl).origin;
      connect = `'self' ${origin} ${origin.replace(/^http/, 'ws')}`;
    } catch {
      // keep the generic policy when the URL is invalid
    }
  }
  const policy = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self' data:",
    `connect-src ${connect}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ');

  return {
    name: 'gift-exchange-csp',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace(
        '<!-- CSP -->',
        `<meta http-equiv="Content-Security-Policy" content="${policy}" />`,
      );
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  let base = env.VITE_BASE_PATH || '/';
  if (!base.startsWith('/')) base = `/${base}`;
  if (!base.endsWith('/')) base = `${base}/`;

  return {
    base,
    plugins: [react(), tailwindcss(), contentSecurityPolicy(env.VITE_SUPABASE_URL)],
    build: {
      sourcemap: false,
      target: 'es2022',
      chunkSizeWarningLimit: 700,
    },
    server: {
      port: 5173,
    },
  };
});
