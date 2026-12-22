import { cookies } from 'next/headers'
export async function generateMetadata() { return { title: (await cookies()).get('t')?.value ?? 'x' } }
export default function Page() { return <p>meta</p> }
