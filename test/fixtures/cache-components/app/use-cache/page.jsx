async function getData() {
  'use cache'
  const r = await fetch('data:application/json,{}')
  return r.status
}
export default async function Page() { return <p>{await getData()}</p> }
