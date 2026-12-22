import { cookies } from 'next/headers'
const readers = { theme: async () => (await cookies()).get('theme')?.value }
async function Show({ read }: any) { return <p>{await read()}</p> }
export default function Page() { return <Show read={readers.theme} /> }
