import * as path from 'path'
import { defineConfig, type Plugin } from 'vite'
import { replaced } from './stand-ins.ts'

const root = path.resolve(import.meta.dirname, '../..')
const stubs = path.resolve(import.meta.dirname, 'stubs')

// video-tools.service.ts imports a few modules that need Electron or the wallpaper library. They are swapped for the stand-ins in stubs/ (the list is
// in stand-ins.ts, a test keeps it complete), everything else of the service and shared/video-tools.ts goes into the bundle as it is.

function standIns(): Plugin {
  return {
    name: 'video-tools-stand-ins',
    enforce: 'pre',
    resolveId(source, importer) {
      if (source === 'electron') return path.join(stubs, 'electron.ts')
      if (!importer || !source.startsWith('.')) return null
      const resolved = path.relative(root, path.resolve(path.dirname(importer), source)).replace(/\.ts$/, '')
      const stub = replaced[resolved]
      return stub ? path.join(stubs, stub) : null
    }
  }
}

export default defineConfig({
  root,
  plugins: [standIns()],
  resolve: { alias: { '@shared': path.join(root, 'src/shared') } },
  build: {
    ssr: path.join(import.meta.dirname, 'cli.ts'),
    outDir: path.join(root, 'out/cli'),
    emptyOutDir: true,
    minify: false,
    target: 'node20',
    rollupOptions: { output: { format: 'es', entryFileNames: 'video-optimize-cli.mjs' } }
  },
  ssr: { noExternal: true }
})
