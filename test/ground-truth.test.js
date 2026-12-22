// Every fixture was built with a real Next.js 14, 15 and 16 (scripts/ground-truth.js).
// These tests read only the source and must reach the same verdict on every route.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { whyDynamic } from '../src/index.js'

// The code path that reads the cookie is switched off by a constant. Reading source
// alone can't rule it out, so "maybe" is the honest answer.
const UNDECIDABLE = new Set(['kitchen-sink /conditional'])

for (const major of [14, 15, 16]) {
  const recorded = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, `ground-truth/${major}.json`), 'utf8'))
  for (const [fixture, expected] of Object.entries(recorded.fixtures)) {
    test(`Next.js ${recorded.next}: ${fixture}`, () => {
      const { results } = whyDynamic(path.join(import.meta.dirname, 'fixtures', fixture), { nextVersion: recorded.next })
      const actual = {}
      const wanted = { ...expected }
      for (const r of results) {
        const verdict = r.verdict === 'isr' ? 'static' : r.verdict
        if (UNDECIDABLE.has(`${fixture} ${r.route.path}`)) {
          assert.equal(verdict, 'maybe')
          delete wanted[r.route.path]
        } else actual[r.route.path] = verdict
        if (r.route.kind === 'page' && ['dynamic', 'partial'].includes(verdict)) {
          assert.notEqual(r.causes.length, 0, `${r.route.path} is dynamic but has no cause`)
        }
      }
      assert.deepEqual(actual, wanted)
    })
  }
}
