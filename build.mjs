import { chmod, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const root = path.dirname(fileURLToPath(import.meta.url))
const require = createRequire(import.meta.url)

function loadEsbuild() {
  for (const candidate of ['esbuild', path.resolve(root, '../ReaderWeb/node_modules/esbuild')]) {
    try {
      return require(candidate)
    } catch { /* try next */ }
  }
  throw new Error('Could not find esbuild. Run `npm install` first.')
}

const esbuild = loadEsbuild()

await mkdir(path.join(root, 'packages/sync-core/dist'), { recursive: true })
await mkdir(path.join(root, 'packages/cli/dist'), { recursive: true })

// 1. sync-core ESM library
await esbuild.build({
  entryPoints: [path.join(root, 'packages/sync-core/src/index.ts')],
  outfile: path.join(root, 'packages/sync-core/dist/index.js'),
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  target: 'es2022',
})

// 2. Obsidian Community Plugin bundle (CommonJS, external: obsidian, works Desktop + Mobile)
await esbuild.build({
  entryPoints: [path.join(root, 'packages/obsidian-leafread/src/main.ts')],
  outfile: path.join(root, 'packages/obsidian-leafread/main.js'),
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  target: 'es2020',
  external: ['obsidian', 'electron', '@codemirror/*'],
})

// 3. Logseq / SiYuan / Joplin / Local Markdown CLI + standalone Joplin adapter
await esbuild.build({
  entryPoints: [path.join(root, 'packages/cli/src/joplin.ts')],
  outfile: path.join(root, 'packages/cli/dist/joplin.js'),
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node18',
})
const cliOut = path.join(root, 'packages/cli/dist/cli.mjs')
await esbuild.build({
  entryPoints: [path.join(root, 'packages/cli/src/cli.ts')],
  outfile: cliOut,
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node18',
})
await chmod(cliOut, 0o755)

console.log('Built sync-core, obsidian-leafread/main.js, joplin adapter, and cli/dist/cli.mjs successfully.')
