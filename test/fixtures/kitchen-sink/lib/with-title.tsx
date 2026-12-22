export function withTitle(Inner: any) { return function Wrapped(props: any) { return <Inner {...props} /> } }
