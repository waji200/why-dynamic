// Walks one function and lists what it reads (request-time APIs) and what it
// leads to (other functions and components), without entering those yet.
import { directivesOf, patternNames, unwrap } from './modules.js'

/**
 * @typedef {{ name: string, member: string | null, line: number, called: boolean, conditional: boolean, source?: string }} Ref
 *   `source` is set for import('./x'), where `name` is the export being used.
 * @typedef {{ line: number, option: string, conditional: boolean, resolve?: string }} FetchCall
 * @typedef {{ refs: Ref[], fetches: FetchCall[], searchParams: { line: number, conditional: boolean } | null }} Usage
 */

const SKIP_KEYS = new Set([
  'loc', 'start', 'end', 'extra', 'leadingComments', 'trailingComments', 'innerComments', 'directives',
  'typeAnnotation', 'typeParameters', 'typeArguments', 'returnType', 'superTypeParameters', 'implements', 'predicate',
])
const TS_WRAPPERS = new Set(['TSAsExpression', 'TSSatisfiesExpression', 'TSNonNullExpression', 'TSTypeAssertion', 'TSInstantiationExpression'])
const FUNCTIONS = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression', 'ObjectMethod', 'ClassMethod', 'ClassPrivateMethod'])

/** Calls whose callback does not run while the page renders. */
const DEFERRED_CALLS = new Set(['after', 'unstable_after', 'unstable_cache'])

/** @param {any} node */
export const isFunction = (node) => Boolean(node) && FUNCTIONS.has(node.type)

/** @param {any} root @param {{ pageProps?: boolean, plainFetchIsDynamic?: boolean }} [options] @returns {Usage} */
export function usageOf(root, options = {}) {
  /** @type {Usage} */
  const usage = { refs: [], fetches: [], searchParams: null }
  if (!root) return usage

  /** Names that hold the page's props object or its searchParams. */
  const propsNames = new Set()
  const searchParamNames = new Set()
  if (options.pageProps && isFunction(root)) {
    const first = root.params[0]
    if (first?.type === 'Identifier') propsNames.add(first.name)
    for (const { name, keys } of patternNames(first)) if (keys[0] === 'searchParams') searchParamNames.add(name)
  }
  const sawSearchParams = (/** @type {any} */ node, /** @type {boolean} */ conditional) => {
    if (!usage.searchParams || (usage.searchParams.conditional && !conditional)) {
      usage.searchParams = { line: node.loc.start.line, conditional }
    }
  }

  /** @type {Set<string>[]} */
  const scopes = []
  const isLocal = (/** @type {string} */ name) => scopes.some((s) => s.has(name))

  /** @param {any} node @param {{ member?: string | null, called?: boolean, conditional: boolean }} ctx */
  const reference = (node, { member = null, called = false, conditional }) => {
    if (searchParamNames.has(node.name)) return sawSearchParams(node, conditional)
    if (isLocal(node.name)) return
    usage.refs.push({ name: node.name, member, line: node.loc.start.line, called, conditional })
  }

  /** @param {any} call @param {string[]} names @param {boolean} conditional */
  const lazyReference = (call, names, conditional) => {
    for (const name of names) {
      usage.refs.push({ name, member: null, line: call.loc.start.line, called: true, conditional, source: lazyImport(call) ?? undefined })
    }
  }

  /** @param {any} node @param {boolean} cond */
  const visitChildren = (node, cond) => {
    for (const key of Object.keys(node)) {
      if (SKIP_KEYS.has(key)) continue
      const value = node[key]
      if (Array.isArray(value)) for (const child of value) child && typeof child.type === 'string' && visit(child, cond)
      else if (value && typeof value.type === 'string') visit(value, cond)
    }
  }

  /** @param {any} node @param {boolean} cond */
  const visit = (node, cond) => {
    if (!node) return
    if (node.type.startsWith('TS')) {
      if (TS_WRAPPERS.has(node.type)) visit(node.expression, cond)
      return
    }
    if (isFunction(node)) return visitFunction(node, cond)

    switch (node.type) {
      case 'Identifier':
        return reference(node, { conditional: cond })

      case 'MemberExpression':
      case 'OptionalMemberExpression': {
        const object = unwrap(node.object)
        if (node.computed) visit(node.property, cond)
        if (object.type !== 'Identifier') return visit(object, cond)
        const member = node.computed ? null : node.property.name
        if (propsNames.has(object.name) && member === 'searchParams') return sawSearchParams(node, cond)
        return reference(object, { member, conditional: cond })
      }

      case 'CallExpression':
      case 'OptionalCallExpression':
      case 'NewExpression': {
        const callee = unwrap(node.callee)
        if (lazyImport(node)) return lazyReference(node, ['default'], cond)
        // import('./menu').then((m) => m.Menu)
        if (callee.type === 'MemberExpression' && callee.property.name === 'then' && lazyImport(callee.object)) {
          const picked = unwrap(node.arguments[0]?.body)
          const name = picked?.type === 'MemberExpression' && !picked.computed ? picked.property.name : 'default'
          return lazyReference(callee.object, [name], cond)
        }
        const optional = node.type === 'OptionalCallExpression'
        if (callee.type === 'Identifier') {
          reference(callee, { called: true, conditional: cond })
          if (callee.name === 'fetch' && !isLocal('fetch')) readFetch(node, cond)
          if (DEFERRED_CALLS.has(callee.name)) return
        } else if (callee.type === 'MemberExpression' && !callee.computed && unwrap(callee.object).type === 'Identifier') {
          const object = unwrap(callee.object)
          if (propsNames.has(object.name) && callee.property.name === 'searchParams') sawSearchParams(callee, cond)
          else reference(object, { member: callee.property.name, called: true, conditional: cond || optional })
        } else visit(callee, cond)
        for (const arg of node.arguments) visit(arg, cond)
        return
      }

      case 'VariableDeclarator': {
        const init = unwrap(node.init)
        // const { searchParams } = props
        if (init?.type === 'Identifier' && propsNames.has(init.name)) {
          for (const { name, keys } of patternNames(node.id)) if (keys[0] === 'searchParams') searchParamNames.add(name)
        }
        visitPatternDefaults(node.id, cond)
        // const { getUser } = await import('./user')
        if (init?.type === 'AwaitExpression' && lazyImport(init.argument) && node.id.type === 'ObjectPattern') {
          return lazyReference(init.argument, patternNames(node.id).map((p) => p.keys[0]), cond)
        }
        return visit(node.init, cond)
      }

      case 'IfStatement':
      case 'ConditionalExpression':
        visit(node.test, cond)
        visit(node.consequent, true)
        return visit(node.alternate, true)
      case 'LogicalExpression':
        visit(node.left, cond)
        return visit(node.right, true)

      case 'BlockStatement':
      case 'StaticBlock':
        return inScope(lexicalNames(node.body), () => visitChildren(node, cond))
      case 'SwitchStatement':
        visit(node.discriminant, cond)
        return inScope(lexicalNames(node.cases.flatMap((/** @type {any} */ c) => c.consequent)), () => node.cases.forEach((/** @type {any} */ c) => visitChildren(c, true)))
      case 'ForStatement':
      case 'ForInStatement':
      case 'ForOfStatement':
        return inScope(lexicalNames([node.init ?? node.left].filter(Boolean)), () => visitChildren(node, cond))
      case 'CatchClause':
        return inScope(patternNames(node.param).map((p) => p.name), () => visit(node.body, true))

      case 'ObjectProperty':
        if (node.computed) visit(node.key, cond)
        return visit(node.value, cond)
      case 'ClassProperty':
      case 'ClassPrivateProperty':
        return visit(node.value, cond)
      case 'LabeledStatement':
        return visit(node.body, cond)
      case 'BreakStatement':
      case 'ContinueStatement':
        return

      case 'JSXOpeningElement': {
        jsxReference(node.name, cond)
        for (const attribute of node.attributes) visit(attribute, cond)
        return
      }
      case 'JSXClosingElement':
        return
      case 'JSXAttribute':
        return visit(node.value, cond)
    }
    visitChildren(node, cond)
  }

  /** <Header/>, <ui.Header/>; lower-case tags are plain HTML. @param {any} name @param {boolean} cond */
  const jsxReference = (name, cond) => {
    if (name.type === 'JSXIdentifier') {
      if (/^[^a-z]/.test(name.name)) reference(name, { called: true, conditional: cond })
      return
    }
    if (name.type !== 'JSXMemberExpression') return
    let object = name
    while (object.object.type === 'JSXMemberExpression') object = object.object
    reference(object.object, { member: object.property.name, called: true, conditional: cond })
  }

  /** @param {any} fn @param {boolean} cond */
  const visitFunction = (fn, cond) => {
    const directives = directivesOf(fn.body)
    // Server Actions run on submit. "use cache" scopes run ahead of the request.
    if (fn !== root && directives.includes('use server')) return
    if (directives.some(isCacheDirective)) return
    const names = [...fn.params.flatMap((/** @type {any} */ p) => patternNames(p).map((x) => x.name)), ...varNames(fn.body)]
    if (fn.type === 'FunctionExpression' && fn.id) names.push(fn.id.name)
    inScope(names, () => {
      for (const p of fn.params) visitPatternDefaults(p, cond)
      visit(fn.body, cond)
    })
  }

  /** @param {any} pattern @param {boolean} cond */
  const visitPatternDefaults = (pattern, cond) => {
    if (!pattern) return
    if (pattern.type === 'AssignmentPattern') {
      visit(pattern.right, cond)
      visitPatternDefaults(pattern.left, cond)
    } else if (pattern.type === 'ObjectPattern') {
      for (const p of pattern.properties) visitPatternDefaults(p.type === 'RestElement' ? p.argument : p.value, cond)
    } else if (pattern.type === 'ArrayPattern') for (const e of pattern.elements) visitPatternDefaults(e, cond)
  }

  /** @param {Iterable<string>} names @param {() => void} run */
  const inScope = (names, run) => {
    scopes.push(new Set(names))
    run()
    scopes.pop()
  }

  /** @param {any} call @param {boolean} conditional */
  const readFetch = (call, conditional) => {
    const line = call.loc.start.line
    const init = unwrap(call.arguments[1])
    if (init?.type === 'Identifier') {
      usage.fetches.push({ line, option: 'variable', conditional, resolve: init.name })
      return
    }
    const option = fetchOption(init)
    if (option) usage.fetches.push({ line, option, conditional })
    else if (options.plainFetchIsDynamic && !fetchOption(init, true)) usage.fetches.push({ line, option: 'uncached', conditional })
  }

  visit(root, false)
  return usage
}

/** The path inside import('...'), if that is what this is. @param {any} node @returns {string | null} */
function lazyImport(node) {
  const source = node?.type === 'CallExpression' && node.callee.type === 'Import' ? node.arguments[0] : node?.type === 'ImportExpression' ? node.source : null
  return source?.type === 'StringLiteral' ? source.value : null
}

/** Which option in a fetch init object turns caching off, if any.
 * @param {any} init @param {boolean} [wantCached] @returns {string | null} */
export function fetchOption(init, wantCached = false) {
  init = unwrap(init)
  if (init?.type !== 'ObjectExpression') return null
  for (const p of init.properties) {
    if (p.type !== 'ObjectProperty') continue
    const key = p.key.name ?? p.key.value
    const value = unwrap(p.value)
    if (key === 'cache' && value.type === 'StringLiteral') {
      if (wantCached) return value.value === 'force-cache' ? value.value : null
      if (value.value === 'no-store' || value.value === 'no-cache') return `cache: '${value.value}'`
    }
    if (key === 'next' && value.type === 'ObjectExpression' && !wantCached) {
      for (const q of value.properties) {
        if (q.type === 'ObjectProperty' && (q.key.name ?? q.key.value) === 'revalidate' && unwrap(q.value).value === 0) return 'revalidate: 0'
      }
    }
  }
  return null
}

/** @param {string} directive */
export const isCacheDirective = (directive) => directive === 'use cache' || directive.startsWith('use cache:')

/** let/const/class/function declared directly in a block. @param {any[]} statements */
function lexicalNames(statements) {
  /** @type {string[]} */
  const names = []
  for (const s of statements) {
    if (s.type === 'VariableDeclaration') for (const d of s.declarations) names.push(...patternNames(d.id).map((p) => p.name))
    else if ((s.type === 'FunctionDeclaration' || s.type === 'ClassDeclaration') && s.id) names.push(s.id.name)
  }
  return names
}

/** `var` is hoisted to the function, however deep it sits. @param {any} body */
function varNames(body) {
  /** @type {string[]} */
  const names = []
  const walk = (/** @type {any} */ node) => {
    if (!node || typeof node.type !== 'string' || (node !== body && isFunction(node))) return
    if (node.type === 'VariableDeclaration' && node.kind === 'var') names.push(...lexicalNames([node]))
    for (const key of Object.keys(node)) {
      if (SKIP_KEYS.has(key)) continue
      const value = node[key]
      if (Array.isArray(value)) value.forEach(walk)
      else if (value && typeof value === 'object') walk(value)
    }
  }
  walk(body)
  return names
}
