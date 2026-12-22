import { cookies } from 'next/headers'
export async function POST() { return Response.json({ a: (await cookies()).get('a')?.value }) }
