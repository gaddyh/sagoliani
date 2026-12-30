import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAutoRefresh } from '../lib/useAutoRefresh'
import { fetchCatalog, stageName, type Catalog } from '../lib/catalog'
import { downloadCsv } from '../lib/csv'
import {
  lifecycleLabel, materialLabel, qualityLabel, type Material, type UnitLifecycle, type UnitRow,
} from '../lib/types'

interface AllocationBadge { orderId: string; orderNumber: string }

export default function InventoryPage() {
  const [searchParams] = useSearchParams()
  const [catalog, setCatalog] = useState<Catalog | null>(null)
  const [units, setUnits] = useState<UnitRow[]>([])
  const [allocations, setAllocations] = useState<Map<string, AllocationBadge>>(new Map())
  const [loading, setLoading] = useState(true)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)

  const [filterProduct, setFilterProduct] = useState('')
  const [filterStage, setFilterStage] = useState(searchParams.get('stage') ?? '')
  const [filterLifecycle, setFilterLifecycle] = useState<UnitLifecycle>('active')
  const [showCreate, setShowCreate] = useState(false)
  const [selectedUnits, setSelectedUnits] = useState<Set<string>>(new Set())

  useEffect(() => { void load() }, [])
  useAutoRefresh(load)

  async function load() {
    setLoading(true)
    const [catalogData, unitRows, allocationRows] = await Promise.all([
      fetchCatalog(),
      supabase.from('ceramic_units').select('*').order('created_at', { ascending: false }),
      supabase.from('order_item_allocations')
        .select('ceramic_unit_id, order_items(orders(id, number))')
        .is('released_at', null),
    ])
    setCatalog(catalogData)
    setUnits(unitRows.data ?? [])
    const map = new Map<string, AllocationBadge>()
    for (const row of allocationRows.data ?? []) {
      const order = (row.order_items as unknown as { orders: { id: string; number: string } | null })?.orders
      if (order) map.set(row.ceramic_unit_id, { orderId: order.id, orderNumber: order.number })
    }
    setAllocations(map)
    setLoading(false)
    setReady(true)
  }

  async function run(action: () => PromiseLike<{ error: { message: string } | null }>, successNotice: string) {
    if (busy) return
    setBusy(true)
    setError('')
    setNotice('')
    const { error: actionError } = await action()
    if (actionError) setError(actionError.message)
    else {
      setNotice(successNotice)
      await load()
    }
    setBusy(false)
  }

  async function publishUnit(unit: UnitRow, file: File, size: string) {
    if (busy) return
    setBusy(true); setError(''); setNotice('')
    try {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 10000000) throw new Error('יש לבחור תמונת JPEG, PNG או WebP עד 10MB.')
      const extension = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[file.type]
      const path = `${unit.id}/${crypto.randomUUID()}.${extension}`
      const uploaded = await supabase.storage.from('stock-photos').upload(path, file)
      if (uploaded.error) throw uploaded.error
      const result = await supabase.rpc('set_stock_listing', { p_unit_id: unit.id, p_photo_path: path, p_size_label: size })
      if (result.error) throw result.error
      setNotice('התמונה שויכה והפריט פורסם בחנות.'); await load()
    } catch (err) { setError(err instanceof Error ? err.message : String((err as { message?: string }).message ?? err)) }
    finally { setBusy(false) }
  }

  function exportCsv() {
    const rows: unknown[][] = [[
      'מוצר', 'מידה', 'חומר', 'שלב', 'איכות', 'מצב', 'ציור מוחל', 'מוקצה להזמנה', 'תאריך יצירה', 'הערות',
    ]]
    for (const unit of filtered) {
      const product = catalog?.products.find((entry) => entry.id === unit.product_id)
      const allocation = allocations.get(unit.id)
      rows.push([
        product?.name ?? unit.product_id,
        unit.size_label,
        materialLabel[unit.material],
        catalog ? stageName(catalog, unit.stage_id) : unit.stage_id,
        qualityLabel[unit.quality],
        lifecycleLabel[unit.lifecycle],
        unit.applied_artwork_id ? catalog?.artworks.find((entry) => entry.id === unit.applied_artwork_id)?.name ?? '' : '',
        allocation?.orderNumber ?? '',
        new Date(unit.created_at).toLocaleDateString('he-IL'),
        unit.notes ?? '',
      ])
    }
    downloadCsv(`inventory-${new Date().toISOString().slice(0, 10)}.csv`, rows)
  }

  const filtered = useMemo(() => units.filter((unit) =>
    (!filterProduct || unit.product_id === filterProduct)
    && (!filterStage || String(unit.stage_id) === filterStage)
    && unit.lifecycle === filterLifecycle,
  ), [units, filterProduct, filterStage, filterLifecycle])

  const stageCounts = useMemo(() => {
    const counts = new Map<number, number>()
    for (const unit of units) {
      if (unit.lifecycle !== 'active' || unit.quality === 'attention') continue
      counts.set(unit.stage_id, (counts.get(unit.stage_id) ?? 0) + 1)
    }
    return counts
  }, [units])

  const availableByProduct = useMemo(() => {
    const counts = new Map<string, number>()
    for (const unit of units) {
      if (unit.lifecycle !== 'active' || allocations.has(unit.id)) continue
      counts.set(unit.product_id, (counts.get(unit.product_id) ?? 0) + 1)
    }
    return counts
  }, [units, allocations])

  if (loading && !catalog) return <p className="sa-loading">טוען…</p>

  return (
    <section>
      <div className="sa-page-head">
        <h1 className="sa-page-title">מלאי קרמיקה</h1>
        <div className="sa-wa-actions">
          <button type="button" className="sa-secondary" onClick={exportCsv} disabled={filtered.length === 0}>⇓ ייצוא CSV</button>
          <button type="button" className="sa-primary" onClick={() => setShowCreate((open) => !open)}>
            {showCreate ? 'סגירת הטופס' : '+ הוספת יחידות'}
          </button>
        </div>
      </div>

      {error && <p className="sa-error" role="alert">{error}</p>}
      {notice && <p className="sa-notice" role="status">{notice}</p>}

      <div className="sa-card-grid">
        {[1, 2, 3, 4, 5, 6, 7, 8].map((stage) => (
          <button
            type="button"
            key={stage}
            className={`sa-card sa-card-action ${filterStage === String(stage) ? 'sa-card-hot' : stageCounts.get(stage) ? '' : 'sa-card-muted'}`}
            onClick={() => setFilterStage(filterStage === String(stage) ? '' : String(stage))}
          >
            <span className="sa-card-count">{stageCounts.get(stage) ?? 0}</span>
            <span className="sa-card-label">{catalog ? stageName(catalog, stage) : stage}</span>
          </button>
        ))}
      </div>

      {showCreate && catalog && <BulkCreateForm catalog={catalog} onDone={async (message) => { await load(); setNotice(message) }} onError={setError} />}

      <div className="sa-card sa-card-wide">
        <h2 className="sa-card-title">מלאי מינימלי להתראה</h2>
        <p className="sa-hint">כשהמלאי הפנוי של מוצר יורד מתחת למינימום, הוא יופיע בלוח הבקרה. פנוי = יחידות פעילות שאינן מוקצות להזמנה.</p>
        <ul className="sa-item-rows">
          {catalog?.products.map((product) => (
            <li key={product.id} className="sa-item-row">
              <span className="sa-combo-text"><strong>{product.name}</strong></span>
              <span className={`sa-chip ${(availableByProduct.get(product.id) ?? 0) < product.min_desired_inventory ? 'sa-chip-print-pending_mapping' : 'sa-chip-print-printed'}`}>
                פנוי: {availableByProduct.get(product.id) ?? 0}
              </span>
              <label>מינימום
                <input
                  className="sa-qty"
                  type="number" min={0} max={500}
                  defaultValue={product.min_desired_inventory}
                  onBlur={(event) => {
                    const next = Number(event.target.value) || 0
                    if (next !== product.min_desired_inventory) {
                      void run(() => supabase.rpc('set_product_min_inventory', { p_product_id: product.id, p_minimum: next }), 'המינימום עודכן.')
                    }
                  }}
                />
              </label>
            </li>
          ))}
        </ul>
      </div>

      <div className="sa-card sa-card-wide">
        <div className="sa-filters">
          <select aria-label="מוצר" value={filterProduct} onChange={(event) => setFilterProduct(event.target.value)}>
            <option value="">כל המוצרים</option>
            {catalog?.products.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}
          </select>
          <select aria-label="שלב" value={filterStage} onChange={(event) => setFilterStage(event.target.value)}>
            <option value="">כל השלבים</option>
            {catalog?.stages.map((stage) => <option key={stage.id} value={String(stage.id)}>{stage.name_he}</option>)}
          </select>
          <div className="sa-tabs" role="group" aria-label="מצב יחידה">
            {(['active', 'scrapped', 'delivered'] as UnitLifecycle[]).map((option) => (
              <button key={option} type="button" className={filterLifecycle === option ? 'active' : ''} onClick={() => setFilterLifecycle(option)}>
                {lifecycleLabel[option]}
              </button>
            ))}
          </div>
        </div>

        {selectedUnits.size > 0 && (
          <div className="sa-select-bar" role="toolbar" aria-label="פעולות על היחידות הנבחרות">
            <span className="sa-select-count">נבחרו {selectedUnits.size} יחידות</span>
            <button type="button" className="sa-primary" disabled={busy} onClick={() => run(() => supabase.rpc('advance_units_stage', { p_unit_ids: [...selectedUnits], p_result: 'completed' }), 'השלב הושלם לכל היחידות שנבחרו.')}>השלמת שלב לנבחרות</button>
            <button type="button" className="sa-secondary" disabled={busy} onClick={() => run(() => supabase.rpc('advance_units_stage', { p_unit_ids: [...selectedUnits], p_result: 'rework' }), 'היחידות שנבחרו הוחזרו שלב אחד לתיקון.')}>החזרה לתיקון</button>
            <button type="button" className="sa-secondary" onClick={() => setSelectedUnits(new Set())}>ניקוי בחירה</button>
          </div>
        )}
        {(loading && !ready) ? <p className="sa-loading">טוען…</p> : filtered.length === 0 ? <p className="sa-hint">אין יחידות מתאימות.</p> : (
          <ul className="sa-unit-list">
            {filtered.map((unit) => {
              const product = catalog?.products.find((entry) => entry.id === unit.product_id)
              const allocation = allocations.get(unit.id)
              return (
                <li key={unit.id} className={`sa-unit-row ${unit.lifecycle === 'scrapped' ? 'sa-unit-scrapped' : ''}`}>
                  <input
                    type="checkbox"
                    className="sa-order-check"
                    checked={selectedUnits.has(unit.id)}
                    onChange={() => setSelectedUnits((current) => {
                      const next = new Set(current)
                      if (next.has(unit.id)) next.delete(unit.id)
                      else next.add(unit.id)
                      return next
                    })}
                    aria-label={`בחירת יחידה ${unit.id.slice(0, 8)}`}
                  />
                  <img
                    className="sa-unit-thumb"
                    src={unit.stock_photo_path ? supabase.storage.from('stock-photos').getPublicUrl(unit.stock_photo_path).data.publicUrl : product ? productThumb(catalog!, unit.product_id) : ''}
                    alt=""
                    loading="lazy"
                  />
                  <div className="sa-unit-info">
                    <strong>{product?.name ?? unit.product_id}</strong>
                    <span>{unit.size_label} · {materialLabel[unit.material]}</span>
                    <span className="sa-unit-stage">{catalog ? stageName(catalog, unit.stage_id) : unit.stage_id}</span>
                  </div>
                  <div className="sa-unit-meta">
                    <span className={`sa-chip sa-chip-quality-${unit.quality}`}>{qualityLabel[unit.quality]}</span>
                    {unit.lifecycle !== 'active' && <span className="sa-chip">{lifecycleLabel[unit.lifecycle]}</span>}
                    {allocation && <Link className="sa-chip sa-chip-allocated" to={`/admin/orders/${allocation.orderId}`}>מוקצה ל{allocation.orderNumber}</Link>}
                    {unit.notes && <span className="sa-unit-notes" title={unit.notes}>{unit.notes}</span>}
                  </div>
                  {unit.lifecycle === 'active' && (
                    <span className="sa-unit-actions">
                      {unit.stage_id < 8 && unit.stage_id !== 5 && (
                        <button type="button" className="sa-mini" disabled={busy} onClick={() => run(() => supabase.rpc('advance_units_stage', { p_unit_ids: [unit.id], p_result: 'completed' }), 'השלב הושלם.')}>השלמת שלב</button>
                      )}
                      {unit.stage_id === 5 && <span className="sa-chip">ממתין ליישום ציור</span>}
                      {unit.quality === 'attention' && (
                        <button type="button" className="sa-mini" disabled={busy} onClick={() => run(() => supabase.rpc('advance_units_stage', { p_unit_ids: [unit.id], p_result: 'completed' }), 'סומן כתקין — המשך התהליך.')}>טופל — המשך</button>
                      )}
                      {unit.stage_id > 1 && unit.stage_id < 8 && (
                        <button type="button" className="sa-mini" disabled={busy} onClick={() => run(() => supabase.rpc('advance_units_stage', { p_unit_ids: [unit.id], p_result: 'rework' }), 'הוחזר שלב אחורה לתיקון.')}>החזרה לתיקון</button>
                      )}
                      {unit.stage_id === 8 && unit.quality === 'passed' && !allocation && catalog && (
                        <StockPublish unit={unit} sizes={catalog.sizes.filter(size => size.product_id === unit.product_id).map(size => size.label)} busy={busy} onPublish={publishUnit} />
                      )}
                      {unit.stock_photo_path && <button className="sa-mini" disabled={busy} onClick={() => run(() => supabase.rpc('set_stock_listing', {p_unit_id:unit.id,p_photo_path:null}), 'הפריט הוסר מהחנות.')}>הסרה מהחנות</button>}
                      <button type="button" className="sa-mini sa-mini-danger" disabled={busy} onClick={() => run(() => supabase.rpc('reject_unit', { p_unit_id: unit.id, p_notes: null }), 'היחידה סומנה כפסולה.')}>פסילה</button>
                      <button type="button" className="sa-mini" disabled={busy} onClick={() => {
                        const next = window.prompt('הערות על היחידה:', unit.notes ?? '') ?? unit.notes
                        if (next !== unit.notes) void run(() => supabase.rpc('set_unit_notes', { p_unit_id: unit.id, p_notes: next }), 'ההערות עודכנו.')
                      }}>הערות</button>
                    </span>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </section>
  )
}

function StockPublish({unit,sizes,busy,onPublish}: {unit:UnitRow; sizes:string[]; busy:boolean; onPublish:(unit:UnitRow,file:File,size:string)=>Promise<void>}) {
  const [size,setSize] = useState(unit.size_label)
  const [file,setFile] = useState<File|null>(null)
  return <details><summary>{unit.stock_photo_path ? 'עדכון צילום בחנות' : 'פרסום פריט בחנות'}</summary>
    <label>מידה שנמדדה בפועל <select value={size} onChange={e=>setSize(e.target.value)}>{sizes.map(s=><option key={s}>{s}</option>)}</select></label>
    <label>צילום אמיתי של הפריט <input type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>setFile(e.target.files?.[0]??null)} /></label>
    <button type="button" className="sa-mini" disabled={busy||!file} onClick={()=>{if(file) void onPublish(unit,file,size)}}>אישור ופרסום</button>
  </details>
}

function productThumb(catalog: Catalog, productId: string): string {
  const variant = catalog.variants.find((entry) => entry.product_id === productId)
  return variant?.images?.[0] ?? '/assets/hero.webp'
}

function BulkCreateForm({ catalog, onDone, onError }: {
  catalog: Catalog
  onDone: (message: string) => void
  onError: (message: string) => void
}) {
  const [productId, setProductId] = useState(catalog.products[0]?.id ?? '')
  const [sizeLabel, setSizeLabel] = useState(catalog.sizes.find((size) => size.product_id === catalog.products[0]?.id)?.label ?? '')
  const [material, setMaterial] = useState<Material>('smooth')
  const [quantity, setQuantity] = useState(5)
  const [stage, setStage] = useState(1)
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)

  const sizes = catalog.sizes.filter((size) => size.product_id === productId)

  useEffect(() => {
    const nextSizes = catalog.sizes.filter((size) => size.product_id === productId)
    if (!nextSizes.some((size) => size.label === sizeLabel)) setSizeLabel(nextSizes[0]?.label ?? '')
  }, [productId]) // eslint-disable-line react-hooks/exhaustive-deps

  async function submit() {
    if (busy || !productId || !sizeLabel) return
    setBusy(true)
    const { error } = await supabase.rpc('create_units', {
      p_product_id: productId, p_size_label: sizeLabel, p_material: material,
      p_quantity: quantity, p_stage_id: stage, p_notes: notes.trim() || null,
    })
    if (error) onError(error.message)
    else {
      onDone(`${quantity} יחידות נוספו למלאי.`)
      setQuantity(5)
      setNotes('')
    }
    setBusy(false)
  }

  return (
    <div className="sa-card sa-card-wide">
      <h2 className="sa-card-title">הוספת יחידות זהות למלאי</h2>
      <div className="sa-form-grid">
        <label>מוצר
          <select value={productId} onChange={(event) => setProductId(event.target.value)}>
            {catalog.products.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}
          </select>
        </label>
        {sizes.length > 1 && (
          <label>מידה
            <select value={sizeLabel} onChange={(event) => setSizeLabel(event.target.value)}>
              {sizes.map((size) => <option key={size.label} value={size.label}>{size.label}</option>)}
            </select>
          </label>
        )}
        <label>חומר
          <select value={material} onChange={(event) => setMaterial(event.target.value as Material)}>
            <option value="smooth">{materialLabel.smooth}</option>
            <option value="speckled">{materialLabel.speckled}</option>
          </select>
        </label>
        <label>כמות
          <input className="sa-qty" type="number" min={1} max={50} value={quantity}
            onChange={(event) => setQuantity(Math.max(1, Math.min(50, Number(event.target.value) || 1)))} />
        </label>
        <label>שלב התחלתי
          <select value={stage} onChange={(event) => setStage(Number(event.target.value))}>
            {catalog.stages.filter((entry) => entry.id <= 5).map((entry) => (
              <option key={entry.id} value={entry.id}>{entry.name_he}</option>
            ))}
          </select>
        </label>
      </div>
      <label>הערות (רשות) <input value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="למשל: נוצרו היום בסטודיו" /></label>
      <button type="button" className="sa-primary" disabled={busy || !sizeLabel} onClick={submit}>
        {busy ? 'מוסיף…' : `הוספת ${quantity} יחידות`}
      </button>
    </div>
  )
}
