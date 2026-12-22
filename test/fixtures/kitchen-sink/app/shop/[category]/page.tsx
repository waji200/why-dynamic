export default async function Page({ params }: any) { return <p>{(await params).category}</p> }
