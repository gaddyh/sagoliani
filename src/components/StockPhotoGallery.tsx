import { useState } from 'react'
import { stockPhoto, type StockUnit } from '../data/stock'

export default function StockPhotoGallery({ unit, compact = false }: { unit: StockUnit; compact?: boolean }) {
  const paths = [...new Set(unit.photo_paths?.length ? unit.photo_paths : [unit.photo_path])]
  const [active, setActive] = useState(0)
  const current = Math.min(active, paths.length - 1)
  const label = `${unit.product_name} – ${unit.artwork_name}`
  return <div className={`unit-photo-gallery${compact ? ' unit-photo-gallery--cart' : ''}`}>
    <div className="unit-photo-stage">
      <img src={stockPhoto(paths[current])} alt={`${label}, צילום ${current + 1} מתוך ${paths.length}`} />
    </div>
    {paths.length > 1 && <div className="unit-photo-thumbs" role="group" aria-label={`זוויות צילום: ${label}`}>
      {paths.map((path, index) => <button key={path} type="button"
        aria-label={`צילום ${index + 1} מתוך ${paths.length}`} aria-pressed={current === index}
        onClick={() => setActive(index)}>
        <img src={stockPhoto(path)} alt="" loading="lazy" />
      </button>)}
    </div>}
  </div>
}
