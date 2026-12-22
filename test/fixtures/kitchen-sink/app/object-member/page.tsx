import { api } from '@/lib/api'
export default async function Page() { return <p>{await api.version()}</p> }
