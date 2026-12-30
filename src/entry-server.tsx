import { StrictMode } from 'react'
import { renderToString } from 'react-dom/server'
import App from './App'
import { artists } from './data/products'

export function render(): string {
  return renderToString(<StrictMode><App /></StrictMode>)
}

export function structuredData(siteUrl: string): object {
  return {
    '@context': 'https://schema.org',
    '@type': 'Store',
    name: 'ART IN CLAY',
    description: 'כשמכחול פוגש את החומר — קדרות, קרמיקה בעבודת יד וציורי מים מקוריים של עירית סגול ואפרת ליאני.',
    url: siteUrl,
    image: `${siteUrl}assets/gallery/gallery-13.webp`,
    telephone: artists.map((artist) => `+${artist.whatsapp}`),
    founder: artists.map((artist) => ({ '@type': 'Person', name: artist.name })),
  }
}
