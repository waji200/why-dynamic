// Works out, for every route, what stops Next.js from rendering it ahead of time.
import { directivesOf, literalExport, literalValue, unwrap } from './modules.js'
import { fetchOption, isCacheDirective, isFunction, usageOf } from './refs.js'

/**
 * @typedef {import('./modules.js').Module} Module
 * @typedef {import('./routes.js').Route} Route
 * @typedef {import('./routes.js').RouteFile} RouteFile
 * @typedef {{ file: string, line: number, label: string }} Step
 * @typedef {{
 *   kind: string,             // 'cookies', 'fetch', 'config', 'params', ...
 *   what: string,             // short text for the report: "cookies()"
 *   file: string, line: number,
 *   role: RouteFile['role'], depth: number,
 *   chain: Step[],            // how the route reaches that line, first step in the route file
 *   conditional: boolean,     // only runs on some code paths
 *   likely?: boolean,         // comes from a library whose behaviour depends on how it is set up
 * }} Cause
 * @typedef {'static' | 'isr' | 'dynamic' | 'partial' | 'maybe'} Verdict
 * @typedef {{ route: Route, verdict: Verdict, causes: Cause[], externals: string[], forcedStatic: { file: string, line: number } | null }} RouteResult
 */

/** Request-time APIs, by the module they come from. */
/** @type {Record<string, Record<string, string>>} */
const REQUEST_APIS = {
  'next/headers': { cookies: 'cookies()', headers: 'headers()' },
  'next/server': { connection: 'connection()' },
  'next/cache': { unstable_noStore: 'unstable_noStore()' },
}

/** Library calls that read the request for you. */
/** @type {Record<string, Record<string, string>>} */
const LIBRARY_APIS = {
  '@clerk/nextjs/server': { auth: 'Clerk auth()', currentUser: 'Clerk currentUser()' },
  'next-auth': { getServerSession: 'getServerSession()' },
  'next-auth/next': { getServerSession: 'getServerSession()' },
  '@auth0/nextjs-auth0': { getSession: 'Auth0 getSession()' },
  '@kinde-oss/kinde-auth-nextjs/server': { getKindeServerSession: 'getKindeServerSession()' },
  '@workos-inc/authkit-nextjs': { withAuth: 'WorkOS withAuth()' },
}

/** @param {import('./project.js').Project} project @param {Route[]} routes @returns {RouteResult[]} */
export function analyze(project, routes) {
  const tracer = new Tracer(project)
  return routes.map((route) => (route.router === 'pages' ? pagesRoute(project, tracer, route) : appRoute(project, tracer, route)))
}

/** @param {import('./project.js').Project} project @param {Tracer} tracer @param {Route} route @returns {RouteResult} */
function appRoute(project, tracer, route) {
  const { graph, cacheComponents } = project
  if (route.kind === 'handler') return handlerRoute(project, tracer, route)

  /** @type {Cause[]} */
  const causes = []
  const externals = new Set()
  let forceDynamic = false
  /** @type {RouteResult['forcedStatic']} */
  let forcedStatic = null
  let isr = false
  /** @type {Cause | null} */
  let edge = null

  for (const part of route.files) {
    const mod = graph.load(part.file)
    if (!mod) continue
    /** @param {string} kind @param {string} what @param {number} line @returns {Cause} */
    const config = (kind, what, line) => ({
      kind, what, file: part.file, line, role: part.role, depth: part.depth, conditional: false,
      chain: [{ file: part.file, line, label: what }],
    })

    // Segment config only counts in layouts and pages, and Cache Components removed it.
    if (!cacheComponents && (part.role === 'layout' || part.role === 'page')) {
      const dynamic = literalExport(mod, 'dynamic')
      if (dynamic?.value === 'force-dynamic') {
        forceDynamic = true
        causes.push(config('force-dynamic', "dynamic = 'force-dynamic'", dynamic.line))
      } else if (dynamic?.value === 'force-static' || dynamic?.value === 'error') {
        forcedStatic = { file: part.file, line: dynamic.line }
      } else if (dynamic?.value === 'auto') forcedStatic = null
      const revalidate = literalExport(mod, 'revalidate')
      if (revalidate?.value === 0) causes.push(config('revalidate', 'revalidate = 0', revalidate.line))
      else if (typeof revalidate?.value === 'number') isr = true
      const runtime = literalExport(mod, 'runtime')
      if (runtime) {
        const isEdge = runtime.value === 'edge' || runtime.value === 'experimental-edge'
        edge = isEdge ? config('edge', "runtime = 'edge'", runtime.line) : null
      }
      const fetchCache = literalExport(mod, 'fetchCache')
      if (fetchCache && /^(force|only)-no-store$/.test(String(fetchCache.value))) {
        causes.push(config('fetchCache', `fetchCache = '${fetchCache.value}'`, fetchCache.line))
      }
    }

    const entries = part.role === 'layout' || part.role === 'page' ? ['default', 'generateMetadata', 'generateViewport'] : ['default']
    for (const name of entries) {
      const found = tracer.trace(part.file, name, part.role === 'page')
      causes.push(...found.causes.map((c) => ({ ...c, role: part.role, depth: part.depth })))
      for (const e of found.externals) externals.add(e)
    }
  }
  if (edge) causes.push(edge)

  const missing = missingStaticParams(project, route)
  if (missing && !forcedStatic) causes.push(missing)

  const unique = dedupe(causes)
  const firm = unique.filter((c) => !c.conditional && !c.likely)
  /** @type {Verdict} */
  let verdict
  if (forcedStatic && !forceDynamic && !edge) verdict = 'static'
  else if (firm.length) verdict = cacheComponents ? 'partial' : 'dynamic'
  else if (unique.length) verdict = 'maybe'
  else verdict = isr ? 'isr' : 'static'
  return { route, verdict, causes: verdict === 'static' ? [] : unique, externals: [...externals].sort(), forcedStatic }
}

/** Route Handlers. @param {import('./project.js').Project} project @param {Tracer} tracer @param {Route} route @returns {RouteResult} */
function handlerRoute(project, tracer, route) {
  const file = route.files[0].file
  const mod = project.graph.load(file)
  const base = { route, externals: [], forcedStatic: null }
  if (!mod || !mod.exports.has('GET')) return { ...base, verdict: 'dynamic', causes: [] }
  const mutating = ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'].some((m) => mod.exports.has(m))
  const forced = literalExport(mod, 'dynamic')?.value
  if (forced === 'force-static') return { ...base, verdict: 'static', causes: [] }
  // Before Next.js 15 a plain GET handler was cached by default.
  if (project.major >= 15 || mutating || forced === 'force-dynamic') return { ...base, verdict: 'dynamic', causes: [] }
  const usesRequest = readsRequest(project, file)
  const causes = tracer.trace(file, 'GET', false).causes
  return { ...base, verdict: usesRequest || causes.length || missingStaticParams(project, route) ? 'dynamic' : 'static', causes: [] }
}

/** @param {import('./project.js').Project} project @param {string} file */
function readsRequest(project, file) {
  const found = project.graph.findExport(file, 'GET')
  if (!found || 'external' in found) return false
  const fn = unwrap(found.node)
  return isFunction(fn) && fn.params[0]?.type === 'Identifier' && !fn.params[0].name.startsWith('_')
}

/** @param {import('./project.js').Project} project @param {Tracer} tracer @param {Route} route @returns {RouteResult} */
function pagesRoute(project, tracer, route) {
  const file = route.files[0].file
  const mod = project.graph.load(file)
  /** @type {RouteResult} */
  const result = { route, verdict: 'static', causes: [], externals: [], forcedStatic: null }
  if (!mod) return result
  if (route.kind === 'handler') return { ...result, verdict: 'dynamic' }
  /** @param {string} at @param {number} line @param {string} what @param {RouteFile['role']} role @returns {Cause} */
  const cause = (at, line, what, role) => ({
    kind: what.startsWith('getServer') ? 'getServerSideProps' : 'getInitialProps',
    what, file: at, line, role, depth: 0, conditional: false, chain: [{ file: at, line, label: what }],
  })
  const lineOf = (/** @type {Module} */ m, /** @type {string} */ name) => {
    const target = m.exports.get(name)
    return target && 'local' in target ? (m.bindings.get(target.local)?.line ?? 1) : 1
  }
  if (mod.exports.has('getServerSideProps')) {
    return { ...result, verdict: 'dynamic', causes: [cause(file, lineOf(mod, 'getServerSideProps'), 'getServerSideProps', 'page')] }
  }
  if (mod.exports.has('getStaticProps')) return result
  const own = initialPropsLine(mod)
  if (own) return { ...result, verdict: 'dynamic', causes: [cause(file, own, 'getInitialProps', 'page')] }
  for (const ext of project.pageExtensions) {
    const appFile = `${project.pagesDir}/_app.${ext}`
    const app = project.graph.load(appFile)
    const line = app && initialPropsLine(app)
    if (line) return { ...result, verdict: 'dynamic', causes: [cause(appFile, line, 'getInitialProps', 'layout')] }
  }
  return result
}

/** Finds `Something.getInitialProps = ...` or a static class method. @param {Module} mod @returns {number | null} */
function initialPropsLine(mod) {
  for (const node of mod.ast.program.body) {
    const left = node.type === 'ExpressionStatement' && node.expression.type === 'AssignmentExpression' ? node.expression.left : null
    if (left?.type === 'MemberExpression' && left.property.name === 'getInitialProps') return left.loc.start.line
    const cls = node.type === 'ExportDefaultDeclaration' ? node.declaration : node
    if (cls.type === 'ClassDeclaration') {
      const method = cls.body.body.find((/** @type {any} */ m) => m.static && m.key?.name === 'getInitialProps')
      if (method) return method.loc.start.line
    }
  }
  return null
}

/** A [param] with no generateStaticParams is rendered when someone asks for it.
 * @param {import('./project.js').Project} project @param {Route} route @returns {Cause | null} */
function missingStaticParams(project, route) {
  let last = -1
  route.segments.forEach((s, i) => /\[.+\]/.test(s) && (last = i))
  if (last < 0) return null
  const covered = route.files.some(
    (f) => ['layout', 'page', 'route'].includes(f.role) && !f.slot && f.depth > last && project.graph.load(f.file)?.exports.has('generateStaticParams'),
  )
  if (covered) return null
  const page = route.files.at(-1)
  if (!page) return null
  const what = `${route.segments[last]} without generateStaticParams`
  return { kind: 'params', what, file: page.file, line: 1, role: 'page', depth: page.depth, conditional: false, chain: [{ file: page.file, line: 1, label: what }] }
}

/**
 * A layout is where a shared cause gets fixed, so those are identified by the line in
 * the layout. For pages it is the line that reads the request, even in a shared helper.
 * @param {Cause} c
 */
export function keyOf(c) {
  const at = c.role === 'page' || c.role === 'default' ? c : c.chain[0]
  return `${at.file}:${at.line}:${c.kind}`
}

/** @param {Cause[]} causes */
function dedupe(causes) {
  /** @type {Map<string, Cause>} */
  const seen = new Map()
  for (const cause of causes) {
    const key = keyOf(cause)
    const before = seen.get(key)
    if (!before || (before.conditional && !cause.conditional)) seen.set(key, cause)
  }
  return [...seen.values()]
}

class Tracer {
  /** @param {import('./project.js').Project} project */
  constructor(project) {
    this.project = project
    this.graph = project.graph
    /** @type {Map<string, { causes: Cause[], externals: string[] }>} */
    this.done = new Map()
    /** @type {WeakMap<any, import('./refs.js').Usage>} */
    this.usages = new WeakMap()
  }

  /**
   * Walks outward from one exported function, nearest code first, so each cause
   * comes with the shortest path to it.
   * @param {string} file @param {string} exportName @param {boolean} isPage
   */
  trace(file, exportName, isPage) {
    const cacheKey = `${file}\0${exportName}\0${isPage}`
    const hit = this.done.get(cacheKey)
    if (hit) return hit
    /** @type {{ causes: Cause[], externals: string[] }} */
    const result = { causes: [], externals: [] }
    this.done.set(cacheKey, result)

    const start = this.graph.findExport(file, exportName)
    if (!start || 'external' in start) return result
    const entryName = exportName === 'default' ? (start.node?.id?.name ?? (start.name === 'default' ? 'default export' : start.name)) : exportName
    /** @type {{ mod: Module, node: any, chain: Step[], conditional: boolean, entry: boolean, name: string }[]} */
    const queue = [{ mod: start.mod, node: start.node, chain: [], conditional: false, entry: isPage, name: entryName }]
    const seen = new Map()
    const externals = new Set()

    for (let i = 0; i < queue.length; i++) {
      const { mod, node, chain, conditional, entry, name } = queue[i]
      const before = seen.get(node)
      if (before === false || (before === true && conditional)) continue
      seen.set(node, conditional)

      // A page can itself be a Client Component; its searchParams still count.
      const isClient = mod.directives.includes('use client')
      if (isClient && !entry) continue
      if (mod.directives.some(isCacheDirective)) continue
      const pageFn = entry ? this.#pageFunction(mod, node) : null
      const usage = this.#usage(node, pageFn)

      /** @param {string} kind @param {string} what @param {number} line @param {boolean} cond @param {boolean} [likely] */
      const add = (kind, what, line, cond, likely) => {
        result.causes.push({
          kind, what, file: mod.file, line, conditional: conditional || cond, role: 'page', depth: 0, likely,
          chain: [...chain, { file: mod.file, line, label: `${name} uses ${what}` }],
        })
      }

      if (usage.searchParams) add('searchParams', 'searchParams', usage.searchParams.line, usage.searchParams.conditional)
      if (isClient) continue
      for (const call of usage.fetches) {
        const option = call.resolve ? this.#fetchVariable(mod, call.resolve) : call.option
        if (option) add('fetch', option === 'uncached' ? 'fetch() without a cache' : `fetch(${option})`, call.line, call.conditional)
      }

      for (const ref of usage.refs) {
        const cond = conditional || ref.conditional
        if (ref.source) {
          const target = this.graph.resolve(mod.file, ref.source)
          const found = target ? this.graph.findExport(target, ref.name) : { external: ref.source, imported: ref.name }
          this.#push(queue, found, ref, chain, mod, name, cond, add, externals, null)
          continue
        }
        const binding = mod.bindings.get(ref.name)
        if (!binding) continue

        if (binding.kind === 'import' && binding.imported === '*') {
          const target = this.graph.resolve(mod.file, binding.source)
          if (!target) this.#external(binding.source, ref.member, ref, add, externals)
          else if (ref.member) this.#push(queue, this.graph.findExport(target, ref.member), ref, chain, mod, name, cond, add, externals, null)
          continue
        }
        this.#push(queue, this.graph.findBinding(mod, ref.name), ref, chain, mod, name, cond, add, externals, ref.member)
      }
    }
    result.externals = [...externals]
    return result
  }

  /** @param {any} node @param {any} pageFn */
  #usage(node, pageFn) {
    const options = { plainFetchIsDynamic: this.project.cacheComponents }
    let usage = pageFn ? null : this.usages.get(node)
    if (!usage) {
      usage = usageOf(node, options)
      if (pageFn) {
        const inner = usageOf(pageFn, { ...options, pageProps: true })
        usage = pageFn === node ? inner : { ...usage, searchParams: inner.searchParams }
      } else if (node) this.usages.set(node, usage)
    }
    return usage
  }

  /** Looks through wrappers such as withAuth(Page) and memo(Page). @param {Module} mod @param {any} node @param {number} [depth] @returns {any} */
  #pageFunction(mod, node, depth = 0) {
    node = unwrap(node)
    if (isFunction(node)) return node
    if (depth > 4 || !node) return null
    if (node.type === 'Identifier') {
      const found = this.graph.findBinding(mod, node.name)
      return found && !('external' in found) && found.mod === mod ? this.#pageFunction(mod, found.node, depth + 1) : null
    }
    if (node.type === 'CallExpression') {
      for (const arg of node.arguments) {
        const fn = this.#pageFunction(mod, arg, depth + 1)
        if (fn) return fn
      }
    }
    return null
  }

  /** @param {Module} mod @param {string} name */
  #fetchVariable(mod, name) {
    const found = this.graph.findBinding(mod, name)
    return found && !('external' in found) ? fetchOption(found.node) : null
  }

  /**
   * @param {any[]} queue @param {ReturnType<import('./modules.js').ModuleGraph['findExport']>} found
   * @param {import('./refs.js').Ref} ref @param {Step[]} chain @param {Module} mod @param {string} name
   * @param {boolean} conditional @param {any} add @param {Set<string>} externals @param {string | null} member
   */
  #push(queue, found, ref, chain, mod, name, conditional, add, externals, member) {
    if (!found) return
    if ('external' in found) return this.#external(found.external, found.imported, ref, add, externals)
    let node = unwrap(found.node)
    if (!node) return

    // export const { auth } = NextAuth(...)
    if (node.type === 'CallExpression' && found.path[0] === 'auth' && ref.called) {
      const callee = unwrap(node.callee)
      const origin = callee.type === 'Identifier' ? this.graph.findBinding(found.mod, callee.name) : null
      if (origin && 'external' in origin && origin.external === 'next-auth') return add('library', 'Auth.js auth()', ref.line, ref.conditional)
    }

    // api.version() should not be blamed for what api.host() does.
    if (member && node.type === 'ObjectExpression') {
      const property = node.properties.find((/** @type {any} */ p) => p.type !== 'SpreadElement' && !p.computed && (p.key.name ?? p.key.value) === member)
      if (property) node = property.type === 'ObjectMethod' ? property : unwrap(property.value)
    }

    // Handing a Server Action to a form is fine. Calling it while rendering runs it right there.
    const isAction = found.mod.directives.includes('use server') || (isFunction(node) && directivesOf(node.body).includes('use server'))
    if (isAction && !ref.called) return
    if (literalValue(node) !== undefined) return

    const label = `${name} ${ref.called ? 'calls' : 'uses'} ${member ? `${ref.name}.${member}` : ref.name}`
    queue.push({
      mod: found.mod, node, conditional, entry: false,
      name: member ?? (found.name === 'default' ? ref.name : found.name),
      chain: [...chain, { file: mod.file, line: ref.line, label }],
    })
  }

  /** @param {string} source @param {string | null} imported @param {import('./refs.js').Ref} ref @param {any} add @param {Set<string>} externals */
  #external(source, imported, ref, add, externals) {
    const api = imported && REQUEST_APIS[source]?.[imported]
    if (api) return add(imported, api, ref.line, ref.conditional)
    const library = imported && LIBRARY_APIS[source]?.[imported]
    if (library) return add('library', library, ref.line, ref.conditional)
    if (!/^(next|react|react-dom|node:.*)(\/|$)/.test(source)) externals.add(source)
  }
}
