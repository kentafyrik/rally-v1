import { defineConfig } from 'vite'

export default defineConfig({
  base: '/rally-v1/',
  build: {
    target: ['es2020', 'safari15'],
    rollupOptions: { output: { manualChunks: {
      physics: ['@dimforge/rapier3d-compat'], graphics: ['three']
    } } }
  }
})
