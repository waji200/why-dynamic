import { getSession } from '@/lib/session'
export default async function AccountLayout({ children }: any) {
  const session = await getSession()
  return <div data-session={session}>{children}</div>
}
