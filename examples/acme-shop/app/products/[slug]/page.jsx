import { findProduct } from '../../../lib/products'

export default async function Product({ params }) {
  const product = await findProduct((await params).slug)
  return <h1>{product?.name ?? 'Not found'}</h1>
}
