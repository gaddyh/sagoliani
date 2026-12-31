import type { Material } from './products'
export interface StockUnit {
  id: string
  product_id: string
  product_name: string
  description: string | null
  size_label: string
  material: Material
  artwork_name: string
  price_ils: number
  photo_path: string
  photo_paths?: string[]
}
export interface StockGroup {
  id: string
  name: string
  description: string | null
  items: StockUnit[]
  sizes: string[]
  minPrice: number
  maxPrice: number
}
const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
export function stockPhoto(path: string) {
  return `${url}/storage/v1/object/public/stock-photos/${path.split('/').map(encodeURIComponent).join('/')}`
}
export async function fetchStock(): Promise<StockUnit[]> {
  if (!url || !key) throw new Error('המלאי אינו מחובר כרגע.')
  const res = await fetch(`${url}/rest/v1/storefront_stock?select=*&order=product_id,size_label,id`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` }, cache: 'no-store',
  })
  if (!res.ok) throw new Error('לא הצלחנו לעדכן את המלאי. נסו שוב.')
  const units: StockUnit[] = await res.json()
  // Gallery discovery is optional; a temporary photo API outage must not block checkout.
  const extras = new Map<string, string[]>()
  try {
    const photos = await fetch(`${url}/rest/v1/storefront_stock_photos?select=unit_id,photo_path&order=photo_path`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` }, cache: 'no-store',
    })
    if (photos.ok) {
      const rows: {unit_id: string; photo_path: string}[] = await photos.json()
      for (const row of rows) extras.set(row.unit_id, [...(extras.get(row.unit_id) ?? []), row.photo_path])
    }
  } catch { /* keep the primary photo usable */ }
  return units.map(unit => ({ ...unit, price_ils: Number(unit.price_ils),
    photo_paths: [...new Set(extras.get(unit.id)?.length ? extras.get(unit.id)! : [unit.photo_path])] }))
}
// One card per bowl model, with the size chosen inside the product page; the
// two river-stones plate sizes are distinct products, exactly as listed.
export function groupStock(units: StockUnit[]): StockGroup[] {
  const groups = new Map<string, StockUnit[]>()
  for (const unit of units) {
    const id = unit.product_id === 'river-stones' ? `${unit.product_id}:${unit.size_label}` : unit.product_id
    groups.set(id, [...(groups.get(id) ?? []), unit])
  }
  return [...groups.entries()].map(([id, items]) => {
    const first = items[0]
    const prices = items.map((item) => item.price_ils)
    return {
      id,
      items,
      name: first.product_name,
      description: first.description,
      sizes: [...new Set(items.map((item) => item.size_label))],
      minPrice: Math.min(...prices),
      maxPrice: Math.max(...prices),
    }
  })
}
