import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
try {
 const page=await browser.newPage({viewport:{width:390,height:844}})
 const units=[
  {id:'00000000-0000-0000-0000-000000000001',product_id:'river-stones',product_name:'אבני נחל – בינונית',description:'',size_label:'בינוני',material:'smooth',artwork_name:'כמה כחול הערב',price_ils:120,photo_path:'a.webp'},
  {id:'00000000-0000-0000-0000-000000000002',product_id:'river-stones',product_name:'אבני נחל – גדולה',description:'',size_label:'גדול',material:'smooth',artwork_name:'כמה כחול הערב',price_ils:185,photo_path:'b.webp'},
  {id:'00000000-0000-0000-0000-000000000003',product_id:'shay-bowl',product_name:'קערת שי',description:'',size_label:'קוטר 14',material:'smooth',artwork_name:'כמה כחול הערב',price_ils:78,photo_path:'c.webp'},
  {id:'00000000-0000-0000-0000-000000000004',product_id:'shay-bowl',product_name:'קערת שי',description:'',size_label:'קוטר 18',material:'smooth',artwork_name:'מים מתוקים',price_ils:88,photo_path:'d.webp'},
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
 assert.equal(await page.locator('.product-open').count(),3,'bowls share one card, river sizes stay separate')
 assert.equal(await page.locator('.product-open').filter({hasText:'78–88 ₪ · 2 במלאי'}).count(),1,'bowl card shows a size price range')

 // Bowl: one card, size chosen inside the product page, then the exact piece.
 await page.getByRole('button',{name:'לצפייה בקערת שי'}).click()
 const sizeSelect=page.locator('.size-choice select')
 await sizeSelect.waitFor()
 assert.deepEqual(await sizeSelect.locator('option').allTextContents(),['קוטר 14 · 78 ₪ · 1 במלאי','קוטר 18 · 88 ₪ · 1 במלאי'],'available sizes with per-size price and stock')
 assert.equal(await sizeSelect.inputValue(),'קוטר 14','smallest size is the default')
 await page.getByRole('button',{name:'הוספה לעגלה'}).waitFor()
 await sizeSelect.selectOption('קוטר 18')
 await page.locator('.product-detail').getByText('מים מתוקים').waitFor()
 await page.getByRole('button',{name:'הוספה לעגלה'}).click()
 assert.equal(await page.getByRole('button',{name:'בעגלה'}).isDisabled(),true)

 // River plate: separate product, exact pieces with no size step.
 await page.getByRole('button',{name:'לצפייה באבני נחל – בינונית'}).click()
 assert.equal(await page.locator('.size-choice').count(),0,'single-size product skips the size step')
 await page.getByRole('button',{name:'הוספה לעגלה'}).click()
 assert.equal(await page.getByRole('button',{name:'בעגלה'}).isDisabled(),true)
 await page.locator('#cart').getByLabel('שם').fill('Test')
 await page.locator('#cart').getByLabel('טלפון').fill('0529990001')
 assert.equal(await page.locator('#cart input[type=radio]').count(),2)
 assert.equal(await page.locator('.artwork-add').count(),0)
 await page.getByRole('button',{name:'שריון ושליחת בקשה בוואטסאפ'}).click()
 await page.getByText('בקשה 1234 נקלטה והפריטים שוריינו.').waitFor()
 assert.equal(requests,1)
 assert.deepEqual(payload.p_payload.items,[{unit_id:'00000000-0000-0000-0000-000000000004'},{unit_id:'00000000-0000-0000-0000-000000000001'}])
 assert.equal(payload.p_payload.delivery_type,'binyamina')
 await page.getByRole('button',{name:'לצפייה באבני נחל – בינונית'}).waitFor({state:'detached'})
 console.log('PASS: grouped stock with in-product size choice, exact unit selection, duplicate cart prevention, pickup-only, reservation request and sold out removal')
} finally {await browser.close()}
