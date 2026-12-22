import { after } from 'next/server'
export default function Page() { after(() => { console.log('done') }); return <p>after</p> }
