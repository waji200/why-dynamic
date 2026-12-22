// Reads what `next build` decided. When a build is around, it has the last word
// on which routes are dynamic, and the source analysis only explains why.
import fs from 'node:fs'
import path from 'node:path'
import { readJson } from './modules.js'

/** @typedef {{ verdicts: Map<string, 'static' | 'isr' | 'dynamic' | 'partial'>, builtAt: number }} Build */

/** @param {string} distDir @returns {Build | null} */
export function readBuild(distDir) {
  const stamp = fs.statSync(path.join(distDir, 'BUILD_ID'), { throwIfNoEntry: false })
  const prerender = readJson(path.join(distDir, 'prerender-manifest.json'))
  if (!stamp || !prerender) return null

  /** @type {Build['verdicts']} */
  const verdicts = new Map()
  /** @param {string} route @param {any} entry @param {string} [file] */
  const verdictOf = (route, entry, file = route) => {
    if (entry.compute) {
      if (entry.compute === 'resuming') return 'partial'
    } else if (readJson(path.join(distDir, 'server/app', `${file === '/' ? '/index' : file}.meta`))?.postponed) return 'partial'
    return typeof entry.initialRevalidateSeconds === 'number' ? 'isr' : 'static'
  }

  const appRoutes = readJson(path.join(distDir, 'app-path-routes-manifest.json')) ?? {}
  for (const route of Object.values(appRoutes)) verdicts.set(route, 'dynamic')
  const pages = readJson(path.join(distDir, 'server/pages-manifest.json')) ?? {}
  for (const [route, file] of Object.entries(pages)) {
    if (['/_app', '/_document', '/_error'].includes(route) || verdicts.has(route)) continue
    verdicts.set(route, String(file).endsWith('.html') ? 'static' : 'dynamic')
  }
  for (const [route, entry] of Object.entries(prerender.dynamicRoutes ?? {})) verdicts.set(route, verdictOf(route, entry))
  for (const [url, entry] of Object.entries(prerender.routes ?? {})) {
    const route = entry.srcRoute ?? url
    if (verdicts.get(route) !== 'partial') verdicts.set(route, verdictOf(route, entry, url))
  }
  return { verdicts, builtAt: stamp.mtimeMs }
}

/** Is any source file newer than the build? @param {Build} build @param {string[]} folders */
export function isStale(build, folders) {
  /** @param {string} dir @returns {boolean} */
  const newer = (dir) =>
    fs.readdirSync(dir, { withFileTypes: true }).some((entry) => {
      if (entry.name === 'node_modules' || entry.name.startsWith('.')) return false
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) return newer(full)
      return /\.[cm]?[jt]sx?$/.test(entry.name) && fs.statSync(full).mtimeMs > build.builtAt
    })
  return folders.some((f) => fs.existsSync(f) && newer(f))
}
