// Run only after physically matching each photographed piece to the existing
// studio inventory. No writes without --apply; one stable manifest ref per unit.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
const manifest = JSON.parse(readFileSync(new URL('../sagoliani_stock_2026-12-30.json', import.meta.url)))
const path = process.argv[2]
if (!path) {
  for (const item of manifest.items) console.log(item.ref, item.product_id, item.size_label, item.status, item.photos.length)
  console.log('Provide a reconciliation JSON: [{ref, unit_id, approved, photo_index}] (unit_id may be "new" only after checking physical inventory).')
  process.exit(0)
}
const choices = JSON.parse(readFileSync(path))
const refs = new Set(), units = new Set()
for (const choice of choices) {
  const item = manifest.items.find(item => item.ref === choice.ref)
  if (!item || refs.has(choice.ref)) throw Error('Invalid or duplicate manifest ref: ' + choice.ref)
  refs.add(choice.ref)
  if (choice.unit_id !== 'new' && (!/^[0-9a-f-]{36}$/i.test(choice.unit_id) || units.has(choice.unit_id))) throw Error('Invalid/duplicate physical unit')
  units.add(choice.unit_id)
  if (!choice.size_label && !item.size_label || !choice.material && !item.material) throw Error('Confirm actual size and material for ' + choice.ref)
  if (choice.approved && (!item.photos[choice.photo_index ?? 0] || !choice.confirmed_exact_photo)) throw Error('Approved unit requires explicit exact-photo confirmation: ' + choice.ref)
  if (choice.approved && (item.status.includes('hold') || item.status === 'confirm_exact') && !choice.confirmed_qc) throw Error('Confirm QC before approving held unit: ' + choice.ref)
  console.log(choice.ref, choice.unit_id, choice.approved ? 'publish after verification' : 'keep unlisted')
}
if (!process.argv.includes('--apply')) { console.log('Dry run only.'); process.exit(0) }
const BASE = process.env.SUPABASE_URL
const SERVICE = process.env.SUPABASE_SERVICE_KEY
if (!BASE || !SERVICE) throw Error('Set SUPABASE_URL and SUPABASE_SERVICE_KEY explicitly; no implicit production target.')
const headers = { apikey:SERVICE, Authorization:'Bearer '+SERVICE }
async function api(path, method='GET', body, extra={}) {
  const res = await fetch(BASE + path, { method, headers:{...headers,'Content-Type':'application/json',...extra}, ...(body === undefined ? {} : {body:JSON.stringify(body)}) })
  const data = await res.text()
  if (!res.ok) throw Error(path + ': ' + data)
  return data ? JSON.parse(data) : null
}
for (const choice of choices) {
  const item = manifest.items.find(item => item.ref === choice.ref)
  const size = choice.size_label ?? item.size_label
  const material = choice.material ?? item.material
  const fields = {product_id:item.product_id,size_label:size,material,applied_artwork_id:item.artwork_id}
  const existing = await api('/rest/v1/ceramic_units?import_ref=eq.'+encodeURIComponent(item.ref))
  let unit = existing[0]
  if (unit && choice.unit_id !== 'new' && unit.id !== choice.unit_id) throw Error('Manifest ref is already matched to a different unit')
  if (!unit && choice.unit_id !== 'new') {
    ;[unit] = await api('/rest/v1/ceramic_units?id=eq.'+choice.unit_id)
    if (!unit || unit.product_id !== item.product_id || unit.material !== material || unit.lifecycle !== 'active') throw Error('Check physical match: ' + item.ref)
    if (unit.applied_artwork_id && unit.applied_artwork_id !== item.artwork_id) throw Error('Existing artwork differs: ' + item.ref)
  }
  if (unit) {
    const allocations = await api('/rest/v1/order_item_allocations?ceramic_unit_id=eq.'+unit.id+'&released_at=is.null')
    if (allocations.length) throw Error('Allocated unit cannot be imported: '+item.ref)
    if (unit.product_id !== item.product_id || unit.material !== material || unit.lifecycle !== 'active') throw Error('Conflicting physical match')
    // Preserve older production import provenance; use a separate mapping file
    // for those units and don't overwrite their original import_ref.
    if (choice.approved && (unit.stage_id !== 8 || unit.quality !== 'passed')) throw Error('Existing unit needs studio QC before publication: '+item.ref)
  } else {
    ;[unit] = await api('/rest/v1/ceramic_units','POST',{...fields,import_ref:item.ref,stage_id:choice.approved?8:item.status.includes('kiln')?6:7,quality:choice.approved?'passed':'pending'}, {Prefer:'return=representation'})
  }
  const patch = {...fields}
  if (choice.approved) {
    const photo=item.photos[choice.photo_index??0]
    const objectPath=unit.id+'/'+item.ref.split(':')[1]+'.webp'
    const res=await fetch(BASE+'/storage/v1/object/stock-photos/'+objectPath,{method:'POST',headers:{...headers,'Content-Type':'image/webp','x-upsert':'true'},body:readFileSync(resolve(photo.file))})
    if(!res.ok) throw Error(await res.text())
    patch.stock_photo_path=objectPath
  } else patch.stock_photo_path=null
  await api('/rest/v1/ceramic_units?id=eq.'+unit.id,'PATCH',patch)
  console.log('Matched', item.ref, unit.id)
}
