'use client'
import { use } from 'react'
export default function Page({ searchParams }: any) {
  const sp: any = typeof searchParams.then === 'function' ? use(searchParams) : searchParams
  return <p>{sp.q}</p>
}
