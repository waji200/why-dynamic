import path from 'node:path'
import { analyze, keyOf } from './analyze.js'
import { isStale, readBuild } from './build.js'
import { loadProject } from './project.js'
import { findRoutes } from './routes.js'

export { UsageError } from './project.js'

/**
 * @typedef {import('./analyze.js').Cause} Cause
 * @typedef {import('./analyze.js').RouteResult & { source: 'build' | 'code' }} FinalResult
 * @typedef {{ cause: Cause, routes: string[], unlocks: string[] }} CauseGroup
 * @typedef {{
 *   project: import('./project.js').Project,
 *   results: FinalResult[],
 *   groups: CauseGroup[],
 *   build: 'used' | 'stale' | 'none',
 * }} Report
 */

/**
 * Explains every route of the Next.js app in `root`.
 * @param {string} root @param {{ useBuild?: boolean, nextVersion?: string }} [options] @returns {Report}
 */
export function whyDynamic(root, { useBuild = true, nextVersion } = {}) {
  const project = loadProject(root, { nextVersion })
  const results = analyze(project, findRoutes(project))

  const build = useBuild ? readBuild(project.distDir) : null
  const sources = ['app', 'pages', 'src', 'lib', 'components', 'utils'].map((d) => path.join(project.root, d))
  const stale = build ? isStale(build, sources) : false
  const known = build && !stale ? build.verdicts : null

  /** @type {FinalResult[]} */
  const final = results.map((r) => {
    const verdict = known?.get(r.route.path)
    if (!verdict) return { ...r, source: 'code' }
    const runsPerRequest = verdict === 'dynamic' || verdict === 'partial'
    return { ...r, verdict, causes: runsPerRequest ? r.causes : [], source: 'build' }
  })
  return { project, results: final, groups: groupCauses(final), build: known ? 'used' : stale ? 'stale' : 'none' }
}

/** Puts the same line together across routes and works out which pages it alone holds back.
 * @param {FinalResult[]} results @returns {CauseGroup[]} */
function groupCauses(results) {
  /** @type {Map<string, CauseGroup>} */
  const groups = new Map()
  for (const { route, causes } of results) {
    if (route.kind !== 'page') continue
    const lines = new Set(causes.map(keyOf))
    for (const cause of causes) {
      const key = keyOf(cause)
      let group = groups.get(key)
      if (!group) groups.set(key, (group = { cause, routes: [], unlocks: [] }))
      if (!group.routes.includes(route.path)) group.routes.push(route.path)
      if (lines.size === 1 && !group.unlocks.includes(route.path)) group.unlocks.push(route.path)
    }
  }
  return [...groups.values()].sort(
    (a, b) => b.unlocks.length - a.unlocks.length || b.routes.length - a.routes.length || keyOf(a.cause).localeCompare(keyOf(b.cause)),
  )
}
