import { cookies } from 'next/headers'
import { logout } from './actions'
async function save(data: FormData) {
  'use server'
  ;(await cookies()).set('name', String(data.get('name')))
}
export default function Page() {
  return <><form action={save}><input name="name" /></form><form action={logout}><button>Out</button></form></>
}
