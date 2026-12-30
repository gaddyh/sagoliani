import { useEffect, useRef, useState } from 'react'
import Ornament from './components/Ornament'
import { artists } from './data/products'
import { galleryArtworks } from './data/gallery'
import { fetchStock, groupStock, stockPhoto, type StockGroup, type StockUnit } from './data/stock'
import { captureOrderRequest } from './data/orderRequest'

const EFRAT = artists.find((artist) => artist.name.startsWith('אפרת'))!
const materialName = { smooth: 'חלק', speckled: 'מנוקד' }
const deliveryLabel = { binyamina: 'איסוף עצמי מבנימינה', 'sde-nehemia': 'איסוף עצמי משדה נחמיה' }
type Delivery = keyof typeof deliveryLabel
const priceRange = (group: StockGroup) => group.minPrice === group.maxPrice ? `${group.minPrice} ₪` : `${group.minPrice}–${group.maxPrice} ₪`

function App() {
  const [stock, setStock] = useState<StockUnit[]>([])
  const [loading, setLoading] = useState(true)
  const [stockError, setStockError] = useState('')
  const [product, setProduct] = useState<string | null>(null)
  const [sizeLabel, setSizeLabel] = useState('')
  const [cart, setCart] = useState<StockUnit[]>([])
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [delivery, setDelivery] = useState<Delivery>('binyamina')
  const [notes, setNotes] = useState('')
  const [sending, setSending] = useState(false)
  const [sendFailed, setSendFailed] = useState('')
  const [success, setSuccess] = useState('')
  const attempt = useRef<{ payload: string; key: string } | null>(null)
  const groups = groupStock(stock)
  const selected = groups.find(group => group.id === product)
  const selectedSize = selected ? (selected.sizes.includes(sizeLabel) ? sizeLabel : selected.sizes[0]) : ''
  const pieces = selected ? selected.items.filter(unit => unit.size_label === selectedSize) : []
  const itemCount = cart.length
  const total = cart.reduce((sum, item) => sum + item.price_ils, 0)
  const orderForm = useRef<HTMLFormElement>(null)
  const productSection = useRef<HTMLElement>(null)

  async function refresh() {
    try { setStock(await fetchStock()); setStockError('') }
    catch (error) { setStockError(error instanceof Error ? error.message : 'שגיאה בטעינת המלאי'); setStock([]) }
    finally { setLoading(false) }
  }
  useEffect(() => {
    void refresh()
    const timer = window.setInterval(refresh, 30000)
    return () => window.clearInterval(timer)
  }, [])
  function clearCart() { setCart([]); setSendFailed('') }
  function openProduct(id: string) {
    setProduct(id)
    setSizeLabel('')
    requestAnimationFrame(() => productSection.current?.scrollIntoView({ behavior: 'smooth' }))
  }
  function add(unit: StockUnit) {
    setCart(items => items.some(item => item.id === unit.id) ? items : [...items, unit])
    setSuccess('')
  }
  async function sendRequest() {
    if (sending || !cart.length || !orderForm.current?.reportValidity()) return
    setSending(true); setSendFailed(''); setSuccess('')
    const payload = { name: name.trim(), phone: phone.trim(), delivery_type: delivery, notes: notes.trim(), items: cart.map(item => ({ unit_id: item.id })) }
    const serialized = JSON.stringify(payload)
    if (attempt.current?.payload !== serialized) attempt.current = { payload: serialized, key: crypto.randomUUID() }
    const popup = window.open('', '_blank')
    try {
      const result = await captureOrderRequest(payload, attempt.current.key)
      const message = [
        'שלום, אשמח לאשר הזמנה מ-ART IN CLAY.',
        'מספר הזמנה: ' + result.number,
        'שם: ' + name, 'טלפון: ' + phone,
        ...cart.map(unit => unit.product_name + ' | ' + unit.size_label + ' | ' + materialName[unit.material] + ' | ' + unit.artwork_name + ' | ' + unit.price_ils + ' ₪'),
        'סכום: ' + total + ' ₪', deliveryLabel[delivery], notes,
      ].join('\n')
      const link = 'https://wa.me/' + EFRAT.whatsapp + '?text=' + encodeURIComponent(message)
      if (popup) popup.location.href = link
      else window.open(link, '_blank', 'noopener')
      setCart([]); attempt.current = null
      setSuccess('בקשה ' + result.number + ' נקלטה והפריטים שוריינו. ממתינים לאישור הסטודיו.')
    } catch (error) {
      popup?.close()
      setSendFailed(error instanceof Error ? error.message : 'הבקשה לא נשמרה.')
    } finally { setSending(false); void refresh() }
  }

  return (
    <div className="site-shell">
      <header className="site-header">
        <div className="header-inner">
          <a className="brand" href="#top" aria-label="ART IN CLAY, לראש העמוד">
            <span className="brand-name" dir="ltr">ART IN CLAY</span>
            <span className="brand-rule" />
            <span className="brand-caption">כשמכחול פוגש את החומר</span>
          </a>
          <nav className="site-nav" aria-label="ניווט ראשי">
            <a href="#collection">הקולקציה</a>
            <a href="#gallery">הגלריה</a>
            <a href="#before-ordering">לפני שמזמינים</a>
            <a href="#contact">צרו קשר</a>
          </nav>
          <div className="cart-tools">
            <a className="cart-link" href="#cart" aria-label={`עגלת קניות, ${itemCount} פריטים`}>עגלה <span aria-hidden="true">({itemCount})</span></a>
            {itemCount > 0 && <button type="button" className="clear-cart" onClick={clearCart} disabled={sending}>פינוי העגלה</button>}
          </div>
        </div>
      </header>

      <main id="top">
        <section className="hero page-content">
          <div className="hero-text">
            <img className="hero-logo" src="/assets/logo.webp" alt="לוגו ART IN CLAY" />
            <h1 className="hero-title" dir="ltr">ART IN CLAY</h1>
            <p className="hero-tagline">כשמכחול פוגש את החומר</p>
            <p className="hero-names">עירית סגול ואפרת ליאני</p>
            <Ornament />
            <p className="hero-copy">קולקציה ייחודית המחברת בין  קדרות ועבודות יד בקרמיקה לציורי מים מקוריים. בחרו את הפריט המדויק מתוך צילומי המלאי המוגמר.</p>
          </div>
          <div className="hero-visual">
            <div className="hero-image"><div className="hero-pair">
              <img src="/assets/hero-stock-a.webp" alt="צלחת הגשה ״אבני נחל״ מזוגגת בעבודת יד — מהמלאי הזמין" />
              <img src="/assets/hero-stock-b.webp" alt="קערת שי בקדרות מזוגגת בעבודת יד — מהמלאי הזמין" />
            </div></div>
            <div className="hero-actions"><a className="primary-link" href="#collection">לקולקציית הכלים</a><a className="secondary-link" href="#gallery">לגלריית הציורים</a></div>
          </div>
          <img className="hero-sprig" src="/assets/brochure/sprig.webp" alt="" aria-hidden="true" />
        </section>

        <section className="story page-content" aria-labelledby="story-title">
          <h2 id="story-title" className="sr-only">רגע של חיבור</h2>
          <img className="story-art" src="/assets/story.webp" alt="רגע של חיבור: חברות שיצרה אומנות משותפת. קולקציה ייחודית המחברת בין  קדרות ועבודות יד בקרמיקה לציורי מים מקוריים. כל פריט הוא One of a Kind. ייתכנו הבדלים במידות, בצורה, בגוונים ובעיטור בין הפריטים." />
        </section>

        <section id="collection" className="collection page-content" aria-labelledby="collection-title">
          <h2 id="collection-title" className="section-title">הקולקציה</h2><Ornament />
          {loading ? <p role="status">טוענים מלאי…</p> : stockError ? <p role="alert">{stockError} <button className="secondary-link" onClick={refresh}>רענון</button></p> : groups.length ? <div className="collection-grid">
            {groups.map(group => <article className="product-card" key={group.id}>
              <button className="product-open" onClick={() => openProduct(group.id)} aria-label={`לצפייה ב${group.name}`}>
                <span className="product-photo"><img src={stockPhoto(group.items[0].photo_path)} alt={group.name} loading="lazy" /></span>
                <span className="product-label"><strong>{group.name}</strong><span>{priceRange(group)} · {group.items.length} במלאי</span></span>
              </button>
            </article>)}
          </div> : <p className="catalog-empty" role="status">הקולקציה מתעדכנת. בקרוב יופיעו פריטים חדשים.</p>}
          <p className="catalog-note">התמונות הן של הפריטים עצמם. כל כלי יחיד במינו.</p>
        </section>
        {selected && <section ref={productSection} className="product-detail page-content" aria-labelledby="product-title">
          <h2 id="product-title" className="section-title">{selected.name}</h2>
          <p className="section-lead">{selected.description} · בחרו את הפריט המדויק שתרצו לקבל</p>
          {selected.sizes.length > 1 && <label className="size-choice">מידה
            <select value={selectedSize} onChange={event => setSizeLabel(event.target.value)} aria-label="בחירת מידה">
              {selected.sizes.map(size => {
                const sizeItems = selected.items.filter(unit => unit.size_label === size)
                return <option key={size} value={size}>{size} · {Math.min(...sizeItems.map(unit => unit.price_ils))} ₪ · {sizeItems.length} במלאי</option>
              })}
            </select>
          </label>}
          <div className="collection-grid">{pieces.map(unit => <article className="product-card" key={unit.id}>
            <span className="product-photo"><img src={stockPhoto(unit.photo_path)} alt={`${selected.name} עם הציור ${unit.artwork_name}`} /></span>
            <div className="product-label"><strong>{unit.artwork_name}</strong><span>{selected.sizes.length > 1 ? `${unit.size_label} · ` : ''}{materialName[unit.material]} · {unit.price_ils} ₪</span>
              <button className="primary-link" disabled={cart.some(item => item.id === unit.id) || sending} onClick={() => add(unit)}>{cart.some(item => item.id === unit.id) ? 'בעגלה' : 'הוספה לעגלה'}</button>
            </div>
          </article>)}
          </div>
          <button className="back-link" onClick={() => { setProduct(null); document.getElementById('cart')?.scrollIntoView({behavior:'smooth'}) }}>לעגלה</button>
        </section>}
        <section id="gallery" className="gallery page-content" aria-labelledby="gallery-title">
          <h2 id="gallery-title" className="section-title">הגלריה</h2>
          <Ornament />
          <p className="section-lead">זה המקום לעצור לרגע, לנשום עמוק, להריח פרחים, לשאוב השראה, <strong>לחוש את רוח היצירה</strong> והחיבור המיוחד בין ציורי המים לעבודת הקדרות.<br />אנו מזמינות אתכם לשוטט בין הציורים ולהכיר את היצירות שמעטרות את הכלים המוגמרים שבמלאי.<br />בחרנו להעניק לכל אחד מהציורים שם בהשראת שיריו של <strong>מאיר אריאל ז״ל</strong>, מתוך אהבה למילותיו, לעושר שפתו ולדרך המיוחדת שבה ידע לחבר בין הטבע לנפש האדם.</p>
          <div className="gallery-grid">{galleryArtworks.map(artwork => <figure className="gallery-item" key={artwork.id}><span className="gallery-photo"><img loading="lazy" src={artwork.image} alt={artwork.name} draggable={false} onContextMenu={event => event.preventDefault()} /></span><figcaption className="gallery-caption">{artwork.name}</figcaption></figure>)}</div>
          <div className="gallery-intro">
            <div className="gallery-poem">
              <p>״זרעי קיץ</p>
              <p>נישאים ברוח</p>
              <p>מעוררים ערגונות</p>
              <p>זרעי קיץ</p>
              <p>באים בנחיריים</p>
              <p>ורומזים איזה קיץ</p>
              <p>הולך להיות״</p>
              <p className="gallery-poem-credit">זרעי קיץ / מאיר אריאל</p>
            </div>
            <figure className="gallery-video">
              <video controls playsInline preload="metadata" src="/assets/gallery/irit-is-painting.mp4" aria-label="עירית מציירת ציור פרחים"></video>
            </figure>
          </div>
        </section>
        <section id="cart" className="cart-section page-content" aria-labelledby="cart-title">
          <h2 id="cart-title" className="section-title">העגלה שלכם</h2><Ornament />
          {success && <p role="status">{success}</p>}
          {cart.length ? <>
            <ul className="cart-items">{cart.map(unit => <li key={unit.id}><img src={stockPhoto(unit.photo_path)} alt="" /><div><strong>{unit.product_name}</strong><span>{unit.size_label} · {materialName[unit.material]} · {unit.artwork_name}</span></div><strong>{unit.price_ils} ₪</strong><button className="remove-item" disabled={sending} onClick={() => setCart(items => items.filter(item => item.id !== unit.id))}>הסרה</button></li>)}</ul>
            <p className="cart-total">סכום מוצרים: <strong>{total} ₪</strong></p>
            <p className="cart-caution">איסוף עצמי בלבד. הפריטים משוריינים בעת שליחת הבקשה, והתשלום לאחר אישור הסטודיו.</p>
            <form ref={orderForm} className="cart-form" onSubmit={event => { event.preventDefault(); void sendRequest() }}>
              <fieldset disabled={sending} style={{border:0,padding:0}}>
              <div className="cart-fields"><label>שם <input required autoComplete="name" maxLength={60} value={name} onChange={event => setName(event.target.value)} /></label><label>טלפון <input required type="tel" autoComplete="tel" maxLength={25} value={phone} onChange={event => setPhone(event.target.value)} /></label></div>
              <fieldset className="delivery-choices"><legend>אופן קבלה</legend>{(Object.keys(deliveryLabel) as Delivery[]).map(option => <label key={option}><input type="radio" name="delivery" checked={delivery === option} onChange={() => setDelivery(option)} />{deliveryLabel[option]}</label>)}</fieldset>
              <label>הערות (רשות) <textarea rows={3} maxLength={500} value={notes} onChange={event => setNotes(event.target.value)} /></label>
              <button type="submit" className="primary-link">{sending ? 'שולחים…' : 'שריון ושליחת בקשה בוואטסאפ'}</button>
              </fieldset>
            </form>
            {sendFailed && <p className="capture-error" role="alert">{sendFailed} אפשר לנסות שוב או להסיר פריטים שאינם זמינים.</p>}
          </> : <p className="catalog-empty">העגלה עדיין ריקה. בחרו פריט מהקולקציה.</p>}
        </section>
        <section id="before-ordering" className="before-ordering page-content" aria-labelledby="before-title">
          <h2 id="before-title" className="section-title">כדאי לדעת לפני הזמנה</h2><Ornament />
          <div className="info-grid"><div className="info-card"><h3>פריט יחיד במינו</h3><p>כל פריט מתועד בתמונה אמיתית שלו — זה בדיוק מה שתקבלו.</p></div><div className="info-card"><h3>מלאי מוגבל</h3><p>הפריטים משוריינים בעת שליחת הבקשה, עד לאישור ההזמנה.</p></div><div className="info-card"><h3>חשוב לדעת</h3><p>כל פריט נוצר בעבודת יד ולכן ייתכנו הבדלים בין הפריטים.</p></div></div>
        </section>
        <section id="care" className="care page-content" aria-labelledby="care-title">
          <h2 id="care-title" className="section-title">תתחדשו!</h2>
          <Ornament />
          <p className="care-headline">הכלים שבידכם נוצרו בעבודת יד ובאהבה גדולה ❤️</p>
          <p className="care-intro">כדי שתוכלו ליהנות מהם לאורך זמן, הנה כמה דברים שכדאי לדעת:</p>
          <div className="info-grid">
            <div className="info-card"><h3>טיפול יומיומי</h3><p>הכלים מתאימים לשטיפה ידנית רגילה וגם למדיח כלים.</p></div>
            <div className="info-card"><h3>חום התנור</h3><p>ניתן לאפייה בתנור עד 170°.</p></div>
            <div className="info-card"><h3>מיקרוגל</h3><p>ניתן לחימום קצר.</p></div>
          </div>
          <p className="care-signoff">מאחלות לכם הנאה גדולה וכיף!</p>
        </section>

        <section id="contact" className="contact page-content" aria-labelledby="contact-title">
          <div><img className="contact-logo" src="/assets/logo.webp" alt="לוגו ART IN CLAY" /><p className="one-of-a-kind" dir="ltr">One of a Kind</p><Ornament /><h2 id="contact-title" className="section-title">לפרטים</h2><ul className="contact-list">{artists.map((artist) => <li key={artist.phone}><strong>{artist.name}</strong><a href={`tel:+${artist.whatsapp}`} dir="ltr">{artist.phone}</a><a href={`https://wa.me/${artist.whatsapp}`} target="_blank" rel="noopener noreferrer">וואטסאפ ↗</a></li>)}</ul></div>
        </section>
      </main>
      <footer className="site-footer"><span dir="ltr">ART IN CLAY ©</span><span>כשמכחול פוגש את החומר</span><span>מוצרים בעבודת יד</span></footer>
    </div>
  )
}

export default App
