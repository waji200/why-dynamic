import { getTheme } from '../lib/theme'
import { SiteHeader } from '../components/site-header'

export default async function RootLayout({ children }) {
  const theme = await getTheme()
  return (
    <html lang="en" className={theme}>
      <body>
        <SiteHeader />
        {children}
      </body>
    </html>
  )
}
