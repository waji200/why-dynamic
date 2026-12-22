import { cookies } from 'next/headers'
export default async function Page() { return <p>{(await cookies()).get('a')?.value}</p> }
