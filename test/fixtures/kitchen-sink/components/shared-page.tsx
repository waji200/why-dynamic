export const dynamic = 'auto'
export default async function SharedPage({ searchParams }: any) { return <p>{(await searchParams).q}</p> }
