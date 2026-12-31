// Upload only the exact photos of already-published units from the owner-provided ZIP.
// Dry-run by default; service credentials stay in the caller's environment.
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { basename } from 'node:path'
const zip = process.argv[2]
const apply = process.argv.includes('--apply')
if (!zip || !existsSync(zip)) throw new Error('Usage: node scripts/upload_stock_angles.mjs <inventory.zip> [--apply]')
const mappings = {
  'gaddy.webp': ['צלחת גדי (1).jpg','צלחת גדי (2).jpg','צלחת גדי (3).jpg'],
  'omer-small.webp': ['עומר מנוקד קטן (1).jpg','עומר מנוקד קטן (2).jpg','עומר מנוקד קטן (3).jpg'],
  'river-medium-a.webp': ['נחל בינוני (3).jpg','נחל בינוני (2).jpg'],
  'river-medium-b.webp': ['נחל בינוני (4).jpg'],
  'river-large.webp': ['נחל גדול (1).jpg','נחל גדול (2).jpg','נחל גדול (3).jpg'],
  'shay-14-blue.webp': ['שי חלק קטן (7).jpg','שי חלק קטן (1).jpg','שי חלק קטן (8).jpg'],
  'shay-14-sweet.webp': ['שי חלק קטן (4).jpg','שי חלק קטן (5).jpg','שי חלק קטן (6).jpg'],
  'shay-18-blue.webp': ['שי חלק גדול (4).jpg','שי חלק גדול (3).jpg','שי חלק גדול (2).jpg'],
  'shay-18-sweet.webp': ['שי חלק גדול (5).jpg','שי חלק גדול (1).jpg','שי חלק גדול (6).jpg'],
  'shay-20.webp': ['שי חלק 20 חדש (1).jpg','שי חלק 20 חדש (2).jpg','שי חלק 20 חדש (3).jpg'],
}
const archive = execFileSync('unzip',['-Z1',zip],{encoding:'utf8'}).split(/\r?\n/)
const files = Object.values(mappings).flat()
if (new Set(files).size !== files.length) throw Error('Duplicate photo association')
for (const file of files) if (archive.filter(name=>name===file).length!==1) throw Error('Missing/duplicate file: '+file)
console.log('Validated',files.length,'individual photos for',Object.keys(mappings).length,'physical pieces. Group photo and unpublished pieces excluded.')
if (!apply) { console.log('Dry run: no uploads performed.'); process.exit(0) }
const url=process.env.SUPABASE_URL?.replace(/\/$/,'')
const key=process.env.SUPABASE_SERVICE_KEY
if (url!=='https://gnypjioqsupymxrymsef.supabase.co'||!key) throw Error('Set the authorized production SUPABASE_URL and SUPABASE_SERVICE_KEY locally. Never place secrets in the repository.')
const headers={apikey:key,Authorization:`Bearer ${key}`}
const res=await fetch(url+'/rest/v1/storefront_stock?select=id,photo_path',{headers})
if(!res.ok)throw Error('Could not read current published inventory: '+res.status)
const units=await res.json()
const found=new Set()
for(const unit of units){
  const name=basename(unit.photo_path)
  const sources=mappings[name]
  if(!sources)continue
  if(found.has(name)||!unit.photo_path.startsWith(unit.id+'/'))throw Error('Ambiguous physical match '+name)
  found.add(name)
  for(const [i,source] of sources.entries()){
    const raw=execFileSync('unzip',['-p',zip,source],{maxBuffer:20*1024*1024})
    const bytes=execFileSync('convert',['-','-auto-orient','-resize','1200x1200>','-strip','-quality','82','webp:-'],{input:raw,maxBuffer:20*1024*1024})
    const path=unit.id+'/angle-'+String(i+1).padStart(2,'0')+'.webp'
    const upload=await fetch(url+'/storage/v1/object/stock-photos/'+path,{method:'POST',headers:{...headers,'Content-Type':'image/webp','x-upsert':'true'},body:bytes})
    if(!upload.ok)throw Error('Upload failed '+path+': '+upload.status+' '+await upload.text())
    console.log('Uploaded',name,'angle',i+1)
  }
}
console.log('Uploaded angles only for currently available pieces:',found.size)
const verify=await fetch(url+'/rest/v1/storefront_stock_photos?select=unit_id,photo_path',{headers})
if(!verify.ok)throw Error('Gallery verification failed: '+verify.status)
console.log('Visible additional photos:',(await verify.json()).length)
