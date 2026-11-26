import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The backend runs on port 8000 by default. If that port is taken, start uvicorn on another
// port and run the frontend with BACKEND_URL, e.g. BACKEND_URL=http://127.0.0.1:8001 npm run dev
const backend = process.env.BACKEND_URL ?? 'http://127.0.0.1:8000'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: { '/api': { target: backend, changeOrigin: true } },
  },
})
