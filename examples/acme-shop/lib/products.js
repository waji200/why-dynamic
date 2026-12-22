const products = [
  { slug: 'mug', name: 'Enamel mug', price: 14 },
  { slug: 'lamp', name: 'Desk lamp', price: 60 },
]

export const listProducts = async () => products
export const findProduct = async (slug) => products.find((p) => p.slug === slug)
