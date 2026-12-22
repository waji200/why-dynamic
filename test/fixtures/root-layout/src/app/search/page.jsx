export default async function Search({ searchParams }) { return <p>{(await searchParams).q}</p> }
