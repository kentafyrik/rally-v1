import { defineConfig } from 'vite'
import { readFileSync } from 'node:fs'

const base = '/rally-v1/'
const decoders = ['draco_decoder.wasm', 'draco_wasm_wrapper.js', 'draco_decoder.js']
const readDecoder = name => readFileSync('node_modules/three/examples/jsm/libs/draco/gltf/' + name)

export default defineConfig({
  base,
  plugins: [{
    name: 'local-draco',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const name = decoders.find(file => req.url === base + 'draco/' + file)
        if (!name) return next()
        res.setHeader('Content-Type', name.endsWith('.wasm') ? 'application/wasm' : 'text/javascript')
        res.end(readDecoder(name))
      })
    },
    generateBundle() {
      for (const name of decoders) {
        this.emitFile({ type: 'asset', fileName: 'draco/' + name, source: readDecoder(name) })
      }
    }
  }],
  build: {
    target: ['es2020', 'safari15'],
    rollupOptions: { output: { manualChunks: {
      physics: ['@dimforge/rapier3d-compat'], graphics: ['three']
    } } }
  }
})
