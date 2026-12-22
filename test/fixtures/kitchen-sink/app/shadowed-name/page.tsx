import { cookies } from 'next/headers'
function list(cookies: string[]) { return cookies.map((c) => c.length) }
export default function Page() { return <p>{list(['oat', 'ginger'])}</p> }
export async function neverCalled() { return (await cookies()).toString() }
