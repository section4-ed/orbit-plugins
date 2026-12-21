import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  plugins: [react(), {
    name: 'orbit-view',
    enforce: 'post',
    generateBundle(_, bundle) {
      const entry = bundle['view.js']
      if (entry?.type !== 'chunk' || entry.imports.length || entry.dynamicImports.length) {
        this.error('Expected one self-contained Orbit view')
      }
      for (const path of Object.keys(entry.modules)) {
        if (/\/(preview|tests)\/|^node:|\/src\/(main|preload)\//.test(path)) this.error('Invalid guest dependency ' + path)
      }
      const css = bundle['view.css']
      if (css?.type !== 'asset' || typeof css.source !== 'string') this.error('Missing view styles')
      entry.code = 'document.head.append(Object.assign(document.createElement("style"), {textContent:'
        + JSON.stringify(css.source) + '}));\n' + entry.code
      delete bundle['view.css']
    },
  }],
  build: {
    lib: {entry:'src/orbit/main.tsx', formats:['iife'], name:'OrbitMissionControl', fileName:() => 'view.js', cssFileName:'view'},
    license: true,
  },
})
