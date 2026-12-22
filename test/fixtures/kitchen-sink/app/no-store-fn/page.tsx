import { unstable_noStore as noStore } from 'next/cache'
export default function Page() { noStore(); return <p>{Date.now()}</p> }
