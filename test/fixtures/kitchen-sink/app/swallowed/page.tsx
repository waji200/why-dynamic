import { cookies } from 'next/headers'
export default async function Page() {
  let theme = 'light'
  try { theme = (await cookies()).get('theme')?.value ?? theme } catch {}
  return <p>{theme}</p>
}
