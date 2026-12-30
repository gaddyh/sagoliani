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
  return (await res.json()).map((unit: StockUnit) => ({ ...unit, price_ils: Number(unit.price_ils) }))
}
export function groupStock(units: StockUnit[]) {
  const groups = new Map<string, StockUnit[]>()
  for (const unit of units) {
    const key = unit.product_id + ':' + unit.size_label
    groups.set(key, [...(groups.get(key) ?? []), unit])
  }
  return [...groups.entries()].map(([id, items]) => ({ id, items, name: items[0].product_id === 'river-stones' ? items[0].product_name : items[0].product_name + (['shay-bowl', 'omer-bowl'].includes(items[0].product_id) ? ' · ' + items[0].size_label : '') }))
}
