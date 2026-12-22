import { Suspense } from 'react'
async function Results({ query }) { return <p>{(await query).q}</p> }
export default function Page({ searchParams }) { return <Suspense fallback={<i>...</i>}><Results query={searchParams} /></Suspense> }
