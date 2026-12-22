import { getPosts } from '@/lib/cached'
export default async function Page() { return <p>{(await getPosts()).length}</p> }
