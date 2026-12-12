import { ImageResponse } from "next/og"
import { OgSiteCard } from "@/components/og-site-card"

export const size = { width: 1200, height: 600 }
export const contentType = "image/png"
export const alt = "AI Atlas — Daily updates on AI signals and real-world use cases"

export default function Image() {
  return new ImageResponse(<OgSiteCard height={size.height} />, { ...size })
}
