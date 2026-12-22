import { cookies } from 'next/headers'
export const dynamic = 'force-static'
export default async function Page() { return <p>{(await cookies()).get('a')?.value}</p> }
