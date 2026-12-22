import { headers } from 'next/headers'
export default async function Template({ children }: any) { return <div data-h={(await headers()).get('host')}>{children}</div> }
