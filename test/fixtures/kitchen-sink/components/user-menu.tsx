import { getUser } from '../lib/cached'
export async function UserMenu() {
  const user = await getUser()
  return <span>{user.id}</span>
}
