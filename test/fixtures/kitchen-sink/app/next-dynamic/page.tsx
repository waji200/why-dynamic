import dynamic from 'next/dynamic'
const Menu = dynamic(() => import('@/components/user-menu').then((m) => m.UserMenu))
export default function Page() { return <Menu /> }
