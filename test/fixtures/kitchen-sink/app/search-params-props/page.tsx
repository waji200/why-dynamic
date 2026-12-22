export default async function Page(props: any) {
  const sp = await props.searchParams
  return <p>{sp.q}</p>
}
