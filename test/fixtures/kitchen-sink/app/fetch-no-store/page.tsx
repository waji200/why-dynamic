async function load() {
  const res = await fetch('data:application/json,{}', { cache: 'no-store' })
  return res.json()
}
export default async function Page() { await load(); return <p>data</p> }
