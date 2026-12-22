export default async function Page() {
  await fetch('data:application/json,{}')
  return <p>data</p>
}
