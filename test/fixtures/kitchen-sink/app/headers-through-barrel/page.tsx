import { currentViewer } from '@/lib'
export default async function Page() { return <p>{await currentViewer()}</p> }
