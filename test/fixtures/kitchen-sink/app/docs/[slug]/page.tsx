export function generateStaticParams() { return [{ slug: 'a' }, { slug: 'b' }] }
export default async function Page({ params }: any) { return <p>{(await params).slug}</p> }
