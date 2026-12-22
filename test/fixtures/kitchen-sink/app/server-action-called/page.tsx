import { readTheme } from './data'
export default async function Page() { return <p>{await readTheme()}</p> }
