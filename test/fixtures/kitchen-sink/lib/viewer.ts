import { headers } from 'next/headers'
export const getViewer = async () => {
  const h = await headers()
  return h.get('x-viewer')
}
