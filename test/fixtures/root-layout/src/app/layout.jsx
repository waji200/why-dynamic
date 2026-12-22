import { cookies } from 'next/headers'
export default async function RootLayout({ children }) {
  const theme = (await cookies()).get('theme')?.value ?? 'light'
  return <html lang="en" className={theme}><body>{children}</body></html>
}
