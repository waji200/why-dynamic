// Builds every fixture with a real Next.js and records what Next.js decided.
//   node scripts/ground-truth.js <folder with next installed> [--check]
// Without --check it writes test/ground-truth/<major>.json; with it, it compares.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { readBuild } from '../src/build.js'

const [host, flag] = process.argv.slice(2)
if (!host) throw new Error('Pass a folder that has next, react and react-dom installed.')
const here = path.dirname(import.meta.dirname)
const version = JSON.parse(fs.readFileSync(path.join(host, 'node_modules/next/package.json'), 'utf8')).version
const major = Number(version.split('.')[0])
/** @type {Record<string, number>} */
const ONLY_FROM = { 'next-15-and-up': 15, 'cache-components': 16 }

const fixtures = fs.readdirSync(path.join(here, 'test/fixtures')).filter((f) => major >= (ONLY_FROM[f] ?? 0))
const truth = Object.fromEntries(await Promise.all(fixtures.map(async (name) => [name, await build(name)])))
const out = path.join(here, `test/ground-truth/${major}.json`)

if (flag === '--check') {
  const recorded = JSON.parse(fs.readFileSync(out, 'utf8'))
  let wrong = 0
  for (const [name, routes] of Object.entries(truth)) {
    for (const [route, verdict] of Object.entries(routes)) {
      if (recorded.fixtures[name]?.[route] === verdict) continue
      wrong++
      console.error(`${name} ${route}: Next.js ${version} says ${verdict}, recorded ${recorded.fixtures[name]?.[route]}`)
    }
  }
  console.log(wrong ? `${wrong} routes differ` : `Next.js ${version} agrees with the recorded results`)
  process.exitCode = wrong ? 1 : 0
} else {
  fs.mkdirSync(path.dirname(out), { recursive: true })
  fs.writeFileSync(out, JSON.stringify({ next: version, fixtures: truth }, null, 2) + '\n')
  console.log(`Recorded Next.js ${version} in ${path.relative(process.cwd(), out)}`)
}

/** @param {string} name */
async function build(name) {
  const dir = path.join(host, 'apps', name)
  fs.rmSync(dir, { recursive: true, force: true })
  fs.cpSync(path.join(here, 'test/fixtures', name), dir, { recursive: true })
  await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(host, 'node_modules/next/dist/bin/next'), 'build'], {
      cwd: dir,
      env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1' },
    })
    let output = ''
    child.stdout.on('data', (d) => (output += d))
    child.stderr.on('data', (d) => (output += d))
    child.on('exit', (code) => (code ? reject(new Error(`${name} did not build:\n${output}`)) : resolve(output)))
  })
  // Prerendered once and prerendered on a timer are the same thing for this test.
  const verdicts = [...(readBuild(path.join(dir, '.next'))?.verdicts ?? [])]
  return Object.fromEntries(verdicts.map(([r, v]) => [r, v === 'isr' ? 'static' : v]).filter(([r]) => !r.startsWith('/_') && !['/404', '/500'].includes(r)).sort(([a], [b]) => a.localeCompare(b)))
}
