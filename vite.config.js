import { defineConfig } from 'vite'

export default defineConfig({
  build: {
    rollupOptions: {
      input: { demo: 'demo/index.html' },
    },
  },
})
