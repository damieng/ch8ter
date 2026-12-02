import { defineConfig } from 'vitest/config'
import preact from '@preact/preset-vite'
import tailwindcss from '@tailwindcss/vite'
import pkg from './package.json' with { type: 'json' }

export default defineConfig({
  base: process.env.GITHUB_ACTIONS ? '/ch8ter/' : '/',
  plugins: [preact(), tailwindcss()],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  // Distinctive port so localStorage/cookies on localhost don't collide with
  // other projects' dev servers (they share an origin per port).
  server: { port: 4817, strictPort: true },
  test: {
    setupFiles: ['src/testSetup.ts'],
  },
})
