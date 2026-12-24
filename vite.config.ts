import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'

export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    rolldownOptions: {
      input: {
        main: resolve(process.cwd(), 'index.html'),
        tray: resolve(process.cwd(), 'tray.html'),
      },
    },
  },
})
