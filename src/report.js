// Turns a report into text for the terminal.
import path from 'node:path'
import { adviceFor } from './advice.js'

/** @typedef {import('./index.js').Report} Report */

/** @param {boolean} on */
export function palette(on) {
  const wrap = (/** @type {number} */ open, /** @type {number} */ close) => (/** @type {string} */ s) => (on ? `\x1b[${open}m${s}\x1b[${close}m` : s)
  return { bold: wrap(1, 22), dim: wrap(2, 22), red: wrap(31, 39), green: wrap(32, 39), yellow: wrap(33, 39), cyan: wrap(36, 39) }
}

const SIGN = /** @type {const} */ ({ static: '○', isr: '○', dynamic: 'ƒ', partial: '◐', maybe: '?' })

/** @param {Report} report @param {{ color: boolean, width?: number, all?: boolean }} options */
export function renderReport(report, { color, width = 80, all = false }) {
  const c = palette(color)
  const { project, results, groups } = report
  const pages = results.filter((r) => r.route.kind === 'page')
  const slow = pages.filter((r) => r.verdict === 'dynamic' || r.verdict === 'partial')
  const maybe = pages.filter((r) => r.verdict === 'maybe')
  const out = ['']

  out.push(`  ${c.bold(project.name)} ${c.dim(`· Next.js ${project.version ?? '(version not found)'} · ${sourceNote(report)}`)}`, '')
  if (project.staticExport) out.push(c.dim("  output: 'export' is on, so next build fails on any request-time page."), '')

  if (slow.length === 0 && maybe.length === 0) {
    out.push(`  ${c.green('✓')} ${pages.length === 1 ? 'The only page is' : `All ${pages.length} pages are`} prerendered.`, '')
  } else {
    const verb = project.cacheComponents ? 'wait for the request in at least one part' : 'are rendered on every request'
    out.push(`  ${c.bold(`${slow.length} of ${pages.length} pages`)} ${verb}.`)
    if (maybe.length) out.push(`  ${maybe.length} more ${maybe.length === 1 ? 'depends' : 'depend'} on a condition. Run next build first for a firm answer.`)
    out.push('')
  }

  const shown = all ? groups : groups.slice(0, 8)
  shown.forEach((group, i) => {
    const { cause, routes, unlocks } = group
    const inShell = cause.role !== 'page' && cause.role !== 'default'
    const n = String(i + 1).padStart(3)
    const count = `${routes.length} ${routes.length === 1 ? 'page' : 'pages'}`
    out.push(`${c.dim(n)}  ${c.bold(cause.what)}  ${c.cyan(where(project.root, inShell ? cause.chain[0] : cause))}`)
    if (inShell && cause.chain.length > 1) out.push(`     ${c.dim(`through ${where(project.root, cause)}`)}`)
    const names = listRoutes(routes, width - 7 - count.length)
    out.push(`     ${c.yellow(count)} ${names}`)
    if (unlocks.length && !project.cacheComponents) {
      const which = routes.length === 1 ? 'the page becomes' : unlocks.length === routes.length ? `all ${routes.length} pages become` : unlocks.length === 1 ? '1 page becomes' : `${unlocks.length} pages become`
      out.push(`     ${c.green('→')} Fix this and ${which} static.`)
    }
    for (const line of wrapText(adviceFor(cause, project), width - 7)) out.push(`     ${c.dim(line)}`)
    out.push('')
  })

  if (groups.length > shown.length) out.push(`  ${groups.length - shown.length} smaller causes not shown. Add --all to see them.`, '')

  const unexplained = slow.filter((r) => r.causes.length === 0)
  if (unexplained.length) {
    out.push(`  ${c.yellow('!')} next build says these are dynamic, but nothing in your own code explains it:`)
    for (const r of unexplained) {
      out.push(`     ${r.route.path}${r.externals.length ? c.dim(`  uses ${r.externals.slice(0, 6).join(', ')}`) : ''}`)
    }
    out.push(`     ${c.dim('A package it uses probably reads the request.')}`, '')
  }

  if (all) out.push(...routeTable(report, c), '')
  const handlers = results.filter((r) => r.route.kind === 'handler').length
  if (handlers) out.push(c.dim(`  Plus ${handlers} API ${handlers === 1 ? 'route' : 'routes'}, which normally run on every request.`))
  if (slow.length + maybe.length > 0) out.push(c.dim(`  Follow one page step by step: why-dynamic ${(slow[0] ?? maybe[0]).route.path}`))
  return out.join('\n').trimEnd() + '\n'
}

/** @param {Report} report @param {string} routePath @param {{ color: boolean, width?: number }} options */
export function renderRoute(report, routePath, { color, width = 80 }) {
  const c = palette(color)
  const result = report.results.find((r) => r.route.path === routePath)
  if (!result) return null
  const root = report.project.root
  const words = { static: 'is prerendered', isr: 'is prerendered and refreshed on a timer', dynamic: 'is rendered on every request', partial: 'waits for the request in part', maybe: 'may be rendered on every request' }
  const mark = result.verdict === 'static' || result.verdict === 'isr' ? c.green(SIGN[result.verdict]) : c.yellow(SIGN[result.verdict])
  const out = ['', `  ${mark} ${c.bold(routePath)} ${words[result.verdict]} ${c.dim(`· ${sourceNote(report)}`)}`, '']
  if (result.route.kind === 'handler' && result.verdict === 'dynamic') out.push(c.dim('  It is an API route. Those run on every request unless you cache them.'), '')
  if (result.forcedStatic && result.verdict === 'static') {
    out.push(c.dim(`  ${where(root, result.forcedStatic)} forces it to be static, so cookies() and headers() come back empty.`), '')
  }
  result.causes.forEach((cause, i) => {
    out.push(`${c.dim(String(i + 1).padStart(3))}  ${c.bold(cause.what)}${cause.conditional ? c.dim('  only when a condition is met') : ''}`)
    const steps = cause.chain.map((s) => [where(root, s), s.label])
    const pad = Math.max(...steps.map(([w]) => w.length))
    steps.forEach(([w, label], j) => out.push(`     ${j ? c.dim('└ ') : '  '}${c.cyan(w.padEnd(pad))}  ${label}`))
    for (const line of wrapText(adviceFor(cause, report.project), width - 7)) out.push(`       ${c.dim(line)}`)
    out.push('')
  })
  if (!result.causes.length && ['dynamic', 'partial'].includes(result.verdict) && result.route.kind === 'page') {
    out.push('  Nothing in your own code explains it. A package it uses probably reads the request:')
    out.push(`  ${result.externals.join(', ') || 'none found'}`, '')
  }
  return out.join('\n').trimEnd() + '\n'
}

/** @param {Report} report @param {ReturnType<typeof palette>} c */
function routeTable({ results, project }, c) {
  const pad = Math.max(...results.map((r) => r.route.path.length))
  return results.map((r) => {
    const quick = r.verdict === 'static' || r.verdict === 'isr'
    const first = r.causes[0]
    const why = first ? `${first.what}  ${where(project.root, first)}${r.causes.length > 1 ? `  +${r.causes.length - 1}` : ''}` : r.route.kind === 'handler' ? 'API route' : ''
    return `  ${quick ? c.green(SIGN[r.verdict]) : c.yellow(SIGN[r.verdict])} ${r.route.path.padEnd(pad)}  ${c.dim(why)}`.trimEnd()
  })
}

/** @param {Report} report */
function sourceNote({ build }) {
  if (build === 'used') return 'checked against your last build'
  if (build === 'stale') return 'read from source (your last build is older than the code)'
  return 'read from source'
}

/** @param {string} root @param {{ file: string, line: number }} at */
export function where(root, at) {
  return `${path.relative(root, at.file).split(path.sep).join('/')}:${at.line}`
}

/** @param {string[]} routes @param {number} room */
function listRoutes(routes, room) {
  let text = ''
  for (const [i, route] of routes.entries()) {
    const rest = routes.length - i
    if (i > 0 && text.length + route.length + 6 > room) return `${text}  +${rest}`
    text += `${i ? '  ' : ''}${route}`
  }
  return text
}

/** @param {string} text @param {number} width */
function wrapText(text, width) {
  /** @type {string[]} */
  const lines = []
  let line = ''
  for (const word of text.split(' ').filter(Boolean)) {
    if (line && line.length + word.length + 1 > width) {
      lines.push(line)
      line = word
    } else line = line ? `${line} ${word}` : word
  }
  return line ? [...lines, line] : lines
}

/** @param {Report} report */
export function toJson({ project, results, groups, build }) {
  const at = (/** @type {{ file: string, line: number }} */ x) => where(project.root, x)
  return {
    project: project.name,
    next: project.version,
    build,
    routes: results.map((r) => ({
      path: r.route.path,
      kind: r.route.kind,
      verdict: r.verdict,
      causes: r.causes.map((x) => ({ kind: x.kind, what: x.what, at: at(x), conditional: x.conditional, chain: x.chain.map((s) => ({ at: at(s), step: s.label })) })),
    })),
    fixes: groups.map((g) => ({ what: g.cause.what, at: at(g.cause), pages: g.routes, enough_alone_for: g.unlocks, advice: adviceFor(g.cause, project) })),
  }
}
