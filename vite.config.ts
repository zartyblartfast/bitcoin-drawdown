import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Note: test config lives in vitest.config.ts (vitest picks it up automatically).
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, open: true },
})
