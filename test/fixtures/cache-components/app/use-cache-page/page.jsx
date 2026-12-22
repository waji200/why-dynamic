'use cache'
export default async function Page() {
  const r = await fetch('data:application/json,{}')
  return <p>{r.status}</p>
}
