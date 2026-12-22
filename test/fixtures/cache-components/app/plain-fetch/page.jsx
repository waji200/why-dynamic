import { Suspense } from 'react'
async function Data() { const r = await fetch('data:application/json,{}'); return <p>{r.status}</p> }
export default function Page() { return <Suspense fallback={<i>...</i>}><Data /></Suspense> }
