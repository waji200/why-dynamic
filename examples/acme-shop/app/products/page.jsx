import { listProducts } from '../../lib/products'

export default async function Products({ searchParams }) {
  const { sort } = await searchParams
  const products = await listProducts()
  if (sort === 'price') products.sort((a, b) => a.price - b.price)
  return <ul>{products.map((p) => <li key={p.slug}>{p.name}</li>)}</ul>
}
