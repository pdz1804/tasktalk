import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The web app is served on 4311 in development and proxies /api to the API on 4310. In production
// one Node process serves the built files, so there is no proxy.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  // `scripts/check-bundle.ts` reads the manifest to add up what the first load fetches.
  build: { manifest: true },
  server: {
    port: 4311,
    strictPort: true,
    // The API compares `Origin` with `Host` to refuse other sites, so the proxy must not rewrite
    // `Host`, which the short string form of a proxy entry does.
    proxy: { '/api': { target: 'http://127.0.0.1:4310', changeOrigin: false } },
  },
  preview: { port: 4311, strictPort: true },
})
