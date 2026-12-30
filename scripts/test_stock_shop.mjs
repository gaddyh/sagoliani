import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
try {
 const page=await browser.newPage({viewport:{width:390,height:844}})
 const units=[
  {id:'00000000-0000-0000-0000-000000000001',product_id:'river-stones',product_name:'אבני נחל – בינונית',description:'',size_label:'בינוני',material:'smooth',artwork_name:'כמה כחול הערב',price_ils:120,photo_path:'a.webp'},
  {id:'00000000-0000-0000-0000-000000000002',product_id:'river-stones',product_name:'אבני נחל – גדולה',description:'',size_label:'גדול',material:'smooth',artwork_name:'כמה כחול הערב',price_ils:185,photo_path:'b.webp'},
 ]
 let payload, requests=0
 await page.route('**/rest/v1/storefront_stock?**',route=>route.fulfill({json:units,headers:{'access-control-allow-origin':'*'}}))
 await page.route('**/storage/v1/object/public/stock-photos/**',route=>route.fulfill({path:'public/assets/products/river-stones/smooth/wild-magic-01.webp',contentType:'image/webp'}))
 await page.route('**/rest/v1/rpc/submit_order_request',async route=>{
   if(route.request().method()==='OPTIONS') return route.fulfill({status:200,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'POST,OPTIONS'}})
   payload=route.request().postDataJSON();requests++
   units.splice(0,1)
   await route.fulfill({json:{number:'1234',order_id:'uuid',replayed:false},headers:{'access-control-allow-origin':'*'}})
 })
 await page.addInitScript(()=>{window.open=()=>({location:{href:''},close(){}})})
 await page.goto('http://127.0.0.1:5173')
 await page.getByRole('button',{name:'לצפייה באבני נחל – בינונית'}).waitFor()
 assert.equal(await page.locator('.product-open').count(),2)
 await page.getByRole('button',{name:'לצפייה באבני נחל – בינונית'}).click()
 await page.getByRole('button',{name:'הוספה לעגלה'}).click()
 assert.equal(await page.getByRole('button',{name:'בעגלה'}).isDisabled(),true)
 await page.locator('#cart').getByLabel('שם').fill('Test')
 await page.locator('#cart').getByLabel('טלפון').fill('0529990001')
 assert.equal(await page.locator('#cart input[type=radio]').count(),2)
 assert.equal(await page.locator('.artwork-add').count(),0)
 await page.getByRole('button',{name:'שריון ושליחת בקשה בוואטסאפ'}).click()
 await page.getByText('בקשה 1234 נקלטה והפריטים שוריינו.').waitFor()
 assert.equal(requests,1)
 assert.deepEqual(payload.p_payload.items,[{unit_id:'00000000-0000-0000-0000-000000000001'}])
 assert.equal(payload.p_payload.delivery_type,'binyamina')
 await page.getByRole('button',{name:'לצפייה באבני נחל – בינונית'}).waitFor({state:'detached'})
 console.log('PASS: grouped stock, exact unit selection, duplicate cart prevention, pickup-only, reservation request and sold out removal')
} finally {await browser.close()}
