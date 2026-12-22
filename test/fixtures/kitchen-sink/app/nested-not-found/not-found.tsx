import { headers } from 'next/headers'
export default async function NotFound() { return <p>{(await headers()).get('host')}</p> }
