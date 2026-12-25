import os from 'node:os'
import path from 'node:path'
import { paraglideVitePlugin } from '@inlang/paraglide-js'
import tailwindcss from '@tailwindcss/vite'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import viteReact from '@vitejs/plugin-react'
import browserslistToEsbuild from 'browserslist-to-esbuild'
import { searchForWorkspaceRoot } from 'vite'
import { defineConfig } from 'vitest/config'

// `cargo run -- serve` in the repository root.
const api = process.env.API_URL ?? 'http://127.0.0.1:8080'

export default defineConfig({
  plugins: [
    paraglideVitePlugin({
      project: './project.inlang',
      outdir: './src/paraglide',
      strategy: ['localStorage', 'preferredLanguage', 'baseLocale'],
    }),
    // One page: a second file would only add a round trip before the first question.
    tanstackRouter({ autoCodeSplitting: false }),
    viteReact({ compiler: true }),
    tailwindcss(),
  ],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
  build: { target: browserslistToEsbuild(), sourcemap: true },
  server: {
    port: 5180,
    proxy: { '/api': api, '/mcp': api },
    fs: {
      // Bun's global store lives outside the project folder.
      allow: [
        searchForWorkspaceRoot(process.cwd()),
        path.join(os.homedir(), '.bun/install/cache/links'),
      ],
    },
  },
  test: { environment: 'node' },
})
