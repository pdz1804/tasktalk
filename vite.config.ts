import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The web app is served on 4311 in development and proxies /api to the API on 4310. In production
// one Node process serves the built files, so there is no proxy.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 4311,
    strictPort: true,
    proxy: { '/api': 'http://127.0.0.1:4310' },
  },
  preview: { port: 4311, strictPort: true },
})
