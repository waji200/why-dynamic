export const dynamic = 'force-static'
export default async function Page({ params }: any) { return <p>{(await params).id}</p> }
