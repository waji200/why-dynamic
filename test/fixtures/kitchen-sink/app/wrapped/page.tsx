import { withTitle } from '@/lib/with-title'
import { getSession } from '@/lib/session'
async function Page() { return <p>{await getSession()}</p> }
export default withTitle(Page)
