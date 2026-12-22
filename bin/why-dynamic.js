#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { UsageError, whyDynamic } from '../src/index.js'
import { palette, renderReport, renderRoute, toJson } from '../src/report.js'

const HELP = `
  why-dynamic [route]            explain the app in this folder, or one route of it

  --dir <folder>                 the folder with your next.config file
  --all                          list every route
  --expect-static <pattern>      exit with 1 if a matching page is not static (repeatable)
  --no-build                     ignore .next and read only the source
  --json                         print the result as JSON
  --help, --version

  why-dynamic
  why-dynamic /blog/[slug]
  why-dynamic --expect-static "/" --expect-static "/blog/**"
`

try {
  process.exitCode = main()
} catch (error) {
  const known = error instanceof UsageError || /** @type {any} */ (error)?.code?.startsWith?.('ERR_PARSE_ARGS')
  if (!known) throw error
  console.error(`\n  ${/** @type {Error} */ (error).message}\n`)
  process.exitCode = 2
}

function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      dir: { type: 'string', default: '.' },
      all: { type: 'boolean', default: false },
      'expect-static': { type: 'string', multiple: true, default: [] },
      'no-build': { type: 'boolean', default: false },
      json: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
      version: { type: 'boolean', short: 'v', default: false },
    },
  })
  if (values.help) return print(HELP)
  if (values.version) {
    return print(JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../package.json'), 'utf8')).version)
  }

  const color = process.env.NO_COLOR ? false : Boolean(process.env.FORCE_COLOR) || (process.stdout.isTTY ?? false)
  const width = Math.min(process.stdout.columns ?? 88, 100)
  const report = whyDynamic(values.dir, { useBuild: !values['no-build'] })

  if (values['expect-static'].length) return checkStatic(report, values['expect-static'], color)
  if (values.json) return print(JSON.stringify(toJson(report), null, 2))
  if (positionals[0]) {
    const text = renderRoute(report, normalise(positionals[0]), { color, width })
    if (text === null) throw new UsageError(`No route ${positionals[0]}. Run why-dynamic --all to see them.`)
    return print(text)
  }
  return print(renderReport(report, { color, width, all: values.all }))
}

/** @param {import('../src/index.js').Report} report @param {string[]} patterns @param {boolean} color */
function checkStatic(report, patterns, color) {
  const c = palette(color)
  let failed = false
  for (const pattern of patterns) {
    const matches = report.results.filter((r) => r.route.kind === 'page' && toRegExp(pattern).test(r.route.path))
    if (matches.length === 0) throw new UsageError(`No page matches ${pattern}`)
    for (const r of matches) {
      const ok = r.verdict === 'static' || r.verdict === 'isr'
      if (ok) console.log(`${c.green('✓')} ${r.route.path}`)
      else {
        failed = true
        console.log(`${c.red('✗')} ${r.route.path} is no longer static`)
        console.log(renderRoute(report, r.route.path, { color })?.split('\n').slice(3).join('\n'))
      }
    }
  }
  return failed ? 1 : 0
}

/** `*` matches one segment, `**` any number. @param {string} pattern */
function toRegExp(pattern) {
  const source = normalise(pattern)
    .replace(/[.+^${}()|[\]\\?]/g, '\\$&')
    .replace(/\/\*\*/g, '(?:/.*)?')
    .replace(/(?<!\.)\*/g, '[^/]*')
  return new RegExp(`^${source}$`)
}

/** Git Bash on Windows turns /blog into C:/Program Files/Git/blog; "blog" works there. @param {string} route */
function normalise(route) {
  const clean = route.startsWith('/') ? route : `/${route}`
  return clean.length > 1 ? clean.replace(/\/$/, '') : clean
}

/** @param {string} text */
function print(text) {
  console.log(text)
  return 0
}
