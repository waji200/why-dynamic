const fresh = { cache: 'no-store' } as const
export default async function Page() { await fetch('data:application/json,{}', fresh); return <p>x</p> }
