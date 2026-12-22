import { cookies } from 'next/headers'
export async function getSession() {
  const jar = await cookies()
  return jar.get('session')?.value ?? null
}
export function formatName(name: string) { return name.toUpperCase() }
