export default async function Page() {
  await fetch('data:application/json,{}', { next: { revalidate: 60 } })
  return <p>data</p>
}
