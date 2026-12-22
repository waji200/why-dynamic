/** One or two sentences on what to do about a cause.
 * @param {import('./analyze.js').Cause} cause @param {import('./project.js').Project} project */
export function adviceFor(cause, project) {
  const shared = cause.role === 'layout' || cause.role === 'template'
  switch (cause.kind) {
    case 'cookies':
    case 'headers':
    case 'library': {
      const thing = cause.kind === 'headers' ? 'the header' : cause.kind === 'cookies' ? 'the cookie' : 'the session'
      if (cause.role === 'not-found') return `Next.js renders the not-found page along with every page beside it. Read ${thing} in a Client Component instead.`
      if (cause.role === 'loading') return `A loading state should not wait for the request. Read ${thing} somewhere else.`
      if (shared) return `Fine if everything below this ${cause.role} is private. If not, read ${thing} only in the pages that need it, or in the browser from a Client Component.`
      if (project.cacheComponents) return `Keep this behind <Suspense>, so the rest of the page is still served straight away.`
      return `If the page is private, this is expected. If not, load the personal part from a Client Component and the rest can be static.`
    }
    case 'searchParams':
      return 'Read the query in a Client Component with useSearchParams() inside <Suspense>, and the page around it becomes static.'
    case 'fetch':
      if (project.cacheComponents) return "Move the request into a function marked 'use cache' if the answer can be shared between visitors."
      return 'If the data can be a minute old, use next: { revalidate: 60 }. The page is then prebuilt and refreshed in the background.'
    case 'force-dynamic':
      return 'Often left over from chasing another bug. Delete the line and run next build: it tells you if something really needs the request.'
    case 'revalidate':
      return 'Zero means never cache. Any number of seconds lets the page be prebuilt.'
    case 'fetchCache':
      return 'This turns caching off for every fetch below it. Set it on single requests instead.'
    case 'edge':
      return 'The edge runtime switches prerendering off. Remove the line to use the Node.js runtime.'
    case 'params':
      if (project.cacheComponents) return 'Export generateStaticParams with at least one value to prebuild these pages.'
      return 'Export generateStaticParams. Even returning [] is enough: each page is then built on its first visit and cached.'
    case 'connection':
    case 'unstable_noStore':
      return 'This call exists to ask for request-time rendering. Remove it if the page does not need a new value on every visit.'
    case 'getServerSideProps':
      return 'If the data can be a minute old, use getStaticProps with revalidate: 60.'
    case 'getInitialProps':
      return cause.role === 'layout'
        ? 'getInitialProps in _app switches static pages off everywhere. Move the data into the pages that use it.'
        : 'Use getStaticProps, or load the data in the browser.'
    default:
      return ''
  }
}
