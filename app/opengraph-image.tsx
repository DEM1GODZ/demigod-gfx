import { ImageResponse } from "next/og"
import { readFile } from "node:fs/promises"
import { join } from "node:path"

export const alt = "Demigod_GFX — graphic design commissions for PFPs, wallpapers, thumbnails and posters"
export const size = { width: 1200, height: 630 }
export const contentType = "image/png"

export default async function Image() {
  const artwork = await readFile(join(process.cwd(), "public/gallery/demigod-anime-one.jpg"))
  const artworkSrc = `data:image/jpeg;base64,${artwork.toString("base64")}`

  return new ImageResponse(
    (
      <div
        style={{
          position: "relative",
          display: "flex",
          width: "100%",
          height: "100%",
          backgroundColor: "#08080a",
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={artworkSrc}
          alt=""
          width={1200}
          height={630}
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            width: "100%",
            height: "100%",
            objectFit: "cover",
            opacity: 0.7,
          }}
        />
        <div
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            width: "100%",
            height: "100%",
            display: "flex",
            backgroundImage:
              "linear-gradient(100deg, #08080a 18%, rgba(8,8,10,0.92) 46%, rgba(8,8,10,0.45) 78%, rgba(8,8,10,0.25) 100%)",
          }}
        />
        <div
          style={{
            position: "relative",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            width: "100%",
            height: "100%",
            padding: "64px 68px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                border: "1px solid rgba(255,255,255,0.22)",
                borderRadius: 999,
                padding: "9px 18px",
                fontSize: 20,
                letterSpacing: 3,
                color: "rgba(255,255,255,0.75)",
              }}
            >
              COMMISSIONS OPEN
            </div>
            <div
              style={{
                display: "flex",
                width: 10,
                height: 10,
                borderRadius: 999,
                backgroundColor: "#4f7bff",
              }}
            />
          </div>

          <div style={{ display: "flex", flexDirection: "column" }}>
            <div
              style={{
                display: "flex",
                fontSize: 104,
                lineHeight: 1,
                letterSpacing: -4,
                color: "#ffffff",
              }}
            >
              DEMIGOD_GFX
            </div>
            <div
              style={{
                display: "flex",
                marginTop: 22,
                fontSize: 32,
                lineHeight: 1.35,
                color: "rgba(255,255,255,0.66)",
                maxWidth: 620,
              }}
            >
              PFPs, wallpapers, thumbnails and posters — designed to order.
            </div>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 18,
                marginTop: 34,
                fontSize: 24,
                color: "rgba(255,255,255,0.5)",
              }}
            >
              <span style={{ display: "flex", color: "#7d9bff" }}>from 80 R$</span>
              <span style={{ display: "flex" }}>·</span>
              <span style={{ display: "flex" }}>@demigod_gfx</span>
            </div>
          </div>
        </div>
      </div>
    ),
    size
  )
}
