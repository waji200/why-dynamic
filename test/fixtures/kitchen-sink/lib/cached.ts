import { cache } from 'react'
import { unstable_cache } from 'next/cache'
import { getSession } from './session'
export const getUser = cache(async () => ({ id: await getSession() }))
export const getPosts = unstable_cache(async () => [{ id: 1 }], ['posts'])
