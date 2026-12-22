import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  base: './', // relative, so it also works under a subpath such as GitHub Pages
  plugins: [react()], build: { chunkSizeWarningLimit: 1500 },
})
