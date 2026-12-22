import { headers } from 'next/headers'
export default async function NotFound() { return <p>No page at {(await headers()).get('host')}</p> }
