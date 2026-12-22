import { cookies } from 'next/headers'
export default async function Loading() { return <p>{(await cookies()).get('x')?.value}</p> }
