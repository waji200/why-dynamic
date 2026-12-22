'use client'
import { use } from 'react'
export default function Results({ query }) { return <p>{use(query).q}</p> }
