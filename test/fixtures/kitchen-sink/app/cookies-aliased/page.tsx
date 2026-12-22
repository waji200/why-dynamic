import * as nh from 'next/headers'
export default async function Page() {
  return <p>{(await nh.cookies()).get('theme')?.value}</p>
}
