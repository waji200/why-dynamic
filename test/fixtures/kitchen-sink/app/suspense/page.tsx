import { Suspense } from 'react'
import { UserMenu } from '@/components/user-menu'
export default function Page() { return <Suspense fallback={<i>...</i>}><UserMenu /></Suspense> }
