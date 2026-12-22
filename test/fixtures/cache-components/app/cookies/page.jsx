import { Suspense } from 'react'
import { cookies } from 'next/headers'
async function Theme() { return <p>{(await cookies()).get('theme')?.value}</p> }
export default function Page() { return <Suspense fallback={<i>...</i>}><Theme /></Suspense> }
