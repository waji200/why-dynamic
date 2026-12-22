# why-dynamic

**Find the exact line that makes each Next.js page render on every request.**

`next build` marks a page with `ƒ` when it can't be prebuilt. It doesn't tell you why. The reason is often one `cookies()` call in a helper, used by a layout, that quietly turned the whole site off.

<img src="assets/demo.svg" alt="why-dynamic explains that one cookies() call in app/layout.jsx makes five pages dynamic, and that fixing it makes three of them static" width="824">

Run it in the folder that holds your `next.config` file. There is nothing to set up, and it doesn't run your code:

```bash
npx github:waji200/why-dynamic
```

## What you get

- **The line, not just the page.** It follows imports, barrels, wrappers, `next/dynamic` and monorepo packages until it reaches the call that reads the request.
- **What to fix first.** Causes are sorted by how many pages each one holds back on its own.
- **The path to it.** Ask about one page and see every step:

  ```
  $ npx github:waji200/why-dynamic /pricing

    ƒ /pricing is rendered on every request · read from source

    1  cookies()
         app/layout.jsx:5  RootLayout calls getTheme
       └ lib/theme.js:4    getTheme uses cookies()
  ```

- **A guard for CI.** Fail the build when a page that should be static stops being static:

  ```bash
  npx github:waji200/why-dynamic --expect-static "/" --expect-static "/blog/**"
  ```

Dynamic is not a bug. A dashboard behind a login should be dynamic. A pricing page usually shouldn't be: the page in the picture went from `private, no-cache, no-store` to a CDN-cacheable response after one line changed.

## What it looks for

| Cause | Where |
| --- | --- |
| `cookies()`, `headers()`, `connection()`, `unstable_noStore()` | pages, layouts, templates, loading and not-found files, `generateMetadata`, parallel routes |
| `searchParams` | read or passed on by a page |
| `fetch` with `cache: 'no-store'` or `revalidate: 0` | anywhere the page reaches |
| `dynamic`, `revalidate`, `fetchCache`, `runtime = 'edge'` | pages and layouts |
| `[param]` folders without `generateStaticParams` | the page and its layouts |
| `auth()` and friends from Auth.js, Clerk, Auth0, Kinde and WorkOS | anywhere the page reaches |
| `getServerSideProps`, `getInitialProps` | the Pages Router |

It also knows what does **not** count: Server Actions passed to a form, code inside `unstable_cache` or `'use cache'`, `after()`, helpers that are imported but never called, and `draftMode().isEnabled`.

## Can you trust it?

There are 78 small routes in [`test/fixtures`](test/fixtures), each testing one rule. Every one is built with a real Next.js 14, 15 and 16, and CI checks that why-dynamic reaches the same verdict from the source alone.

If there is a fresh `.next` folder, it uses the verdicts from your build and only explains them. If the build says a page is dynamic and nothing in your code explains it, it says so and lists the packages that page uses.

Known limits:

- It reads code, it doesn't run it. A `cookies()` call inside an `if` is reported as "depends on a condition" until you run `next build`.
- It doesn't look inside packages from npm, apart from the auth libraries above.
- With `cacheComponents` on, it shows which pages have a part that waits for the request (`◐`), not which part of the screen it is.

## Options

```
why-dynamic [route]            explain the app in this folder, or one route of it

--dir <folder>                 the folder with your next.config file
--all                          list every route
--expect-static <pattern>      exit with 1 if a matching page is not static (repeatable)
--no-build                     ignore .next and read only the source
--json                         print the result as JSON
```

Needs Node.js 20.11 or newer.

## Contributing

Found a page it gets wrong? Open an issue with the smallest page that shows it. A new rule starts as a route in `test/fixtures`; `npm run ground-truth -- <folder with next installed>` records what Next.js really does, and then the test has to pass.

```bash
npm install
npm test
```

Want someone to make your Next.js app faster? [Hire me on Upwork](https://www.upwork.com/freelancers/~01bb8851350d60c242).

## Licence

MIT © [Wajahat Baig](https://github.com/waji200)
