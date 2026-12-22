export default async function Page({ params }: { params: Promise<{}>; searchParams: Promise<{}> }) {
  await params
  return <p>static</p>
}
