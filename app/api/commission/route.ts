import { NextResponse } from "next/server"
import { createClient } from "@supabase/supabase-js"

const CATEGORIES = new Set(["pfp", "wallpaper", "thumbnail", "poster", "bundle", "other"])

const OFFER_LIMITS = {
  robux: { min: 80, max: 100000 },
  usd: { min: 3, max: 2000 },
} as const

type Currency = keyof typeof OFFER_LIMITS

const WINDOW_MS = 10 * 60 * 1000
const MAX_ATTEMPTS = 6
const attempts = new Map<string, number[]>()

function isRateLimited(ip: string) {
  const now = Date.now()
  const recent = (attempts.get(ip) ?? []).filter((time) => now - time < WINDOW_MS)
  recent.push(now)
  attempts.set(ip, recent)
  if (attempts.size > 5000) attempts.clear()
  return recent.length > MAX_ATTEMPTS
}

function readText(value: unknown, maxLength: number) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : ""
}

function badRequest(message: string) {
  return NextResponse.json({ error: message }, { status: 400 })
}

export async function POST(request: Request) {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown"
  if (isRateLimited(ip)) {
    return NextResponse.json({ error: "Too many requests. Please try again in a few minutes." }, { status: 429 })
  }

  let payload: unknown
  try {
    payload = await request.json()
  } catch {
    return badRequest("Invalid request body.")
  }

  if (typeof payload !== "object" || payload === null) {
    return badRequest("Invalid request body.")
  }

  const data = payload as Record<string, unknown>

  // Hidden honeypot field: real visitors never fill it, bots usually do.
  if (readText(data.company, 80) !== "") {
    return NextResponse.json({ ok: true }, { status: 201 })
  }

  const name = readText(data.name, 60)
  const contact = readText(data.contact, 120)
  const category = readText(data.category, 20)
  const brief = readText(data.brief, 1500)
  const deadline = readText(data.deadline, 60) || null
  const reference = readText(data.reference, 500) || null
  const currency: Currency = data.currency === "usd" ? "usd" : "robux"
  const price = Number(data.price)

  if (name.length < 2) return badRequest("Please add the name or handle I should call you.")
  if (contact.length < 3) return badRequest("Please add a way to reach you.")
  if (!CATEGORIES.has(category)) return badRequest("Pick what kind of piece you need.")
  if (brief.length < 10) return badRequest("Tell me a bit more about the idea.")
  if (reference && !/^https?:\/\/\S+$/i.test(reference)) {
    return badRequest("Reference links need to start with http:// or https://")
  }

  const limits = OFFER_LIMITS[currency]
  if (!Number.isInteger(price) || price < limits.min || price > limits.max) {
    return badRequest(
      currency === "robux"
        ? `Offers are accepted from ${limits.min} R$ up to ${limits.max} R$.`
        : `Offers are accepted from $${limits.min} up to $${limits.max}.`
    )
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!supabaseUrl || !supabaseKey) {
    console.error("[v0] missing Supabase environment variables")
    return NextResponse.json({ error: "Requests are temporarily unavailable. Please try again shortly." }, { status: 503 })
  }

  const supabase = createClient(supabaseUrl, supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const { error } = await supabase.from("commission_requests").insert({
    name,
    contact,
    category,
    brief,
    deadline,
    reference_url: reference,
    offered_price: price,
    currency,
  })

  if (error) {
    console.error("[v0] commission insert failed:", error.message)
    return NextResponse.json({ error: "Could not save your request. Please try again." }, { status: 500 })
  }

  return NextResponse.json({ ok: true }, { status: 201 })
}
