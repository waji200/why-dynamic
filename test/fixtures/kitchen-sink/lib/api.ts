import { headers } from 'next/headers'
export const api = {
  version: async () => 'v1',
  async host() { return (await headers()).get('host') },
}
