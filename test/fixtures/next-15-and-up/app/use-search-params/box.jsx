'use client'
import { useSearchParams } from 'next/navigation'
export default function Box() { return <p>{useSearchParams().get('q')}</p> }
