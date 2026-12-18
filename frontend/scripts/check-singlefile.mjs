// Fails when dist-single/index.html would not run in a browser.
// Guards against a vite / vite-plugin-singlefile mismatch that left an unreplaced preload
// placeholder (`void 0<32 hex chars>`) in the bundle: a syntax error, so the page stayed blank.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const file = resolve(fileURLToPath(new URL('..', import.meta.url)), 'dist-single/index.html')
const html = readFileSync(file, 'utf8')
const problems = []

const placeholder = html.match(/void 0[0-9a-f]{32}/)
if (placeholder) problems.push(`unreplaced build placeholder in the bundle: "${placeholder[0]}"`)

// Syntax-check every inline module script (node --check parses .mjs as an ES module).
const scripts = [...html.matchAll(/<script\b[^>]*type="module"[^>]*>([\s\S]*?)<\/script>/g)]
if (scripts.length === 0) problems.push('no inline module script found')
const dir = mkdtempSync(join(tmpdir(), 'singlefile-check-'))
try {
  scripts.forEach((m, i) => {
    const p = join(dir, `script${i}.mjs`)
    writeFileSync(p, m[1])
    try {
      execFileSync(process.execPath, ['--check', p], { stdio: 'pipe' })
    } catch (e) {
      const msg = String(e.stderr).split('\n').find((l) => /Error/.test(l)) ?? 'unknown syntax error'
      problems.push(`inline script ${i} does not parse: ${msg.slice(0, 200)}`)
    }
  })
} finally {
  rmSync(dir, { recursive: true, force: true })
}

if (problems.length) {
  console.error(`check-singlefile FAILED for ${file}:\n- ${problems.join('\n- ')}`)
  process.exit(1)
}
console.log(`check-singlefile ok: ${scripts.length} inline script(s) parse, no build placeholders`)
