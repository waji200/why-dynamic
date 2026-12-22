import { cookies } from 'next/headers'
const PERSONALISE = false
export default async function Page() {
  if (PERSONALISE) return <p>{(await cookies()).get('a')?.value}</p>
  return <p>never reads the cookie</p>
}
