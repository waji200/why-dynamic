export async function generateStaticParams() { return [] }
export default async function Page({ params }: any) { return <p>{(await params).id}</p> }
