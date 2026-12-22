import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { whyDynamic } from '../src/index.js'

const here = import.meta.dirname
const shop = path.join(here, '../examples/acme-shop')
const run = (...args) => {
  const r = spawnSync(process.execPath, [path.join(here, '../bin/why-dynamic.js'), ...args], { encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } })
  return { code: r.status, out: r.stdout, err: r.stderr }
}

/** Writes files to a temporary app. */
function app(t, files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'why-dynamic-'))
  t.after(() => fs.rmSync(dir, { recursive: true }))
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true })
    fs.writeFileSync(path.join(dir, name), text)
  }
  return dir
}

test('the line that affects most pages comes first, with how many it frees', () => {
  const { groups } = whyDynamic(shop)
  assert.equal(groups[0].cause.kind, 'cookies')
  assert.equal(groups[0].routes.length, 5)
  assert.deepEqual(groups[0].unlocks, ['/', '/about', '/pricing'])
})

test('one route shows every step from the page to the API', () => {
  const { out, code } = run('--dir', shop, '/about')
  assert.equal(code, 0)
  assert.match(out, /app\/layout\.jsx:5\s+RootLayout calls getTheme/)
  assert.match(out, /lib\/theme\.js:4\s+getTheme uses cookies\(\)/)
})

test('--expect-static fails when a page is dynamic and passes when it is not', () => {
  const rootLayout = path.join(here, 'fixtures/root-layout')
  assert.equal(run('--dir', rootLayout, '--expect-static', '/legal').code, 0)
  const failed = run('--dir', rootLayout, '--expect-static', '/**')
  assert.equal(failed.code, 1)
  assert.match(failed.out, /✗ \/about is no longer static/)
})

test('--json is valid and has paths relative to the project', () => {
  const data = JSON.parse(run('--dir', shop, '--json').out)
  assert.equal(data.fixes[0].at, 'lib/theme.js:4')
  assert.equal(data.routes.length, 5)
})

test('mistakes get a plain message and exit code 2', (t) => {
  assert.match(run('--dir', app(t, { 'package.json': '{}' })).err, /No app\/ or pages\/ folder/)
  assert.match(run('--dir', shop, '/nope').err, /No route \/nope/)
  assert.match(run('--dir', shop, '--expect-static', '/nope').err, /No page matches/)
  assert.equal(run('--wat').code, 2)
})

test('a build has the last word, until the code is newer than it', (t) => {
  const dir = app(t, {
    'package.json': '{"name":"built"}',
    'app/page.jsx': "import { track } from 'some-package'\nexport default async function Page() { await track(); return null }",
    '.next/BUILD_ID': 'x',
    '.next/prerender-manifest.json': '{"routes":{},"dynamicRoutes":{}}',
    '.next/app-path-routes-manifest.json': '{"/page":"/"}',
  })
  const later = new Date(Date.now() + 60_000)
  fs.utimesSync(path.join(dir, '.next/BUILD_ID'), later, later)
  const used = whyDynamic(dir)
  assert.equal(used.build, 'used')
  assert.equal(used.results[0].verdict, 'dynamic')
  assert.deepEqual(used.results[0].externals, ['some-package'])
  assert.match(run('--dir', dir).out, /nothing in your own code explains it/)

  fs.utimesSync(path.join(dir, 'app/page.jsx'), new Date(Date.now() + 120_000), new Date(Date.now() + 120_000))
  const stale = whyDynamic(dir)
  assert.equal(stale.build, 'stale')
  assert.equal(stale.results[0].verdict, 'static')
})

test('packages in the same monorepo are followed', (t) => {
  const dir = app(t, {
    'packages/auth/package.json': '{"name":"@acme/auth","exports":{".":"./src/index.ts"}}',
    'packages/auth/src/index.ts': "import { cookies } from 'next/headers'\nexport const user = async () => (await cookies()).get('u')",
    'apps/web/package.json': '{"name":"web"}',
    'apps/web/app/page.tsx': "import { user } from '@acme/auth'\nexport default async function Page() { return <p>{String(await user())}</p> }",
    'node_modules/.keep': '',
  })
  fs.mkdirSync(path.join(dir, 'node_modules/@acme'))
  fs.symlinkSync(path.join(dir, 'packages/auth'), path.join(dir, 'node_modules/@acme/auth'), 'junction')
  assert.equal(whyDynamic(path.join(dir, 'apps/web')).results[0].causes[0].kind, 'cookies')
})

test('known auth libraries are recognised', (t) => {
  const dir = app(t, {
    'package.json': '{}',
    'auth.ts': "import NextAuth from 'next-auth'\nexport const { handlers, auth } = NextAuth({ providers: [] })",
    'app/a/page.tsx': "import { auth } from '../../auth'\nexport default async function Page() { return <p>{(await auth())?.user?.name}</p> }",
    'app/b/page.tsx': "import { auth } from '@clerk/nextjs/server'\nexport default async function Page() { return <p>{(await auth()).userId}</p> }",
  })
  const { results } = whyDynamic(dir)
  assert.deepEqual(results.map((r) => r.causes[0]?.what), ['Auth.js auth()', 'Clerk auth()'])
})

test('a file that does not parse does not stop the rest', (t) => {
  const dir = app(t, {
    'package.json': '{}',
    'app/broken/page.tsx': 'export default function ((( {',
    'app/page.tsx': "export const dynamic = 'force-dynamic'\nexport default function Page() { return null }",
  })
  assert.equal(whyDynamic(dir).results.find((r) => r.route.path === '/').verdict, 'dynamic')
})
