import { timingSafeEqual } from "node:crypto"
import { NextResponse } from "next/server"
import { createClient } from "@supabase/supabase-js"
import {
  CATEGORY_LABELS,
  triageCommission,
  type CommissionRequest,
  type CommissionTriage,
} from "@/lib/commission-triage"

export const maxDuration = 60

const MAX_PER_RUN = 5
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DISCORD_ROLE_PATTERN = /^\d{17,20}$/

const REQUEST_COLUMNS =
  "id, created_at, name, contact, category, brief, deadline, reference_url, offered_price, currency, status, triage, triaged_at, notified_at"

const VERDICT_STYLES = {
  accept: { label: "Looks good — accept", color: 0x39d98a },
  negotiate: { label: "Worth negotiating", color: 0xf5b942 },
  decline: { label: "Decline", color: 0xf2556b },
} as const

function createAdminClient() {
  const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) return null
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
}

function bearerMatches(headerValue: string | null, secret: string) {
  if (!headerValue) return false
  const provided = Buffer.from(headerValue)
  const expected = Buffer.from(`Bearer ${secret}`)
  return provided.length === expected.length && timingSafeEqual(provided, expected)
}

function formatOffer(request: Pick<CommissionRequest, "offered_price" | "currency">) {
  return request.currency === "usd" ? `$${request.offered_price} USD` : `${request.offered_price} R$`
}

function truncate(value: string, max: number) {
  return value.length <= max ? value : `${value.slice(0, max - 1)}…`
}

function buildDiscordPayload(request: CommissionRequest, triage: CommissionTriage | null, roleId: string | null) {
  const piece = CATEGORY_LABELS[request.category] ?? request.category
  const fields: { name: string; value: string; inline?: boolean }[] = [
    { name: "Client", value: truncate(request.name, 1024) || "—", inline: true },
    { name: "Reach them at", value: truncate(request.contact, 1024) || "—", inline: true },
    { name: "Piece", value: truncate(piece, 1024), inline: true },
    { name: "Offer", value: formatOffer(request), inline: true },
    { name: "Deadline", value: request.deadline ? truncate(request.deadline, 1024) : "Not given", inline: true },
    { name: "Reference", value: request.reference_url ? truncate(request.reference_url, 1024) : "None", inline: true },
    { name: "Brief", value: truncate(request.brief, 1024) || "—" },
  ]

  if (triage) {
    if (triage.flags.length > 0) {
      fields.push({
        name: "Flags",
        value: truncate(
          triage.flags.map((flag) => `• ${flag}`).join("\n"),
          1024
        ),
        inline: true,
      })
    }
    fields.push({
      name: "Suggested reply",
      value: `\`\`\`\n${truncate(triage.suggestedReply.replace(/```/g, "'''"), 1000)}\n\`\`\``,
    })
  }

  return {
    // Only the configured alert role can ever be mentioned; client-supplied text cannot ping anyone.
    content: roleId ? `<@&${roleId}> new commission request` : undefined,
    allowed_mentions: { parse: [], roles: roleId ? [roleId] : [] },
    embeds: [
      {
        title: `New commission offer · ${formatOffer(request)} · ${piece}`,
        description: triage ? truncate(`**${triage.reasoning}**\n${triage.summary}`, 4000) : undefined,
        color: triage ? VERDICT_STYLES[triage.verdict].color : 0x8b8b8b,
        fields,
        footer: {
          text: triage
            ? `AI verdict: ${VERDICT_STYLES[triage.verdict].label} (${Math.round(triage.confidence * 100)}%) · request ${request.id.slice(0, 8)}`
            : `request ${request.id.slice(0, 8)}`,
        },
        timestamp: request.created_at,
      },
    ],
  }
}

async function postToDiscord(
  webhookUrl: string,
  request: CommissionRequest,
  triage: CommissionTriage | null,
  roleId: string | null
) {
  try {
    const response = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(buildDiscordPayload(request, triage, roleId)),
    })
    if (!response.ok) {
      console.error("[v0] discord webhook rejected the commission alert:", response.status)
    }
    return response.ok
  } catch (error) {
    console.error("[v0] discord webhook request failed:", error)
    return false
  }
}

async function handle(request: Request) {
  const cronSecret = process.env.CRON_SECRET
  const fromCron = Boolean(cronSecret) && bearerMatches(request.headers.get("authorization"), cronSecret as string)

  let requestId: string | null = null
  if (request.method === "POST") {
    const body = await request.json().catch(() => null)
    const candidate = body?.record?.id
    if (typeof candidate === "string" && UUID_PATTERN.test(candidate)) {
      requestId = candidate
    }
  }

  // The database trigger carries the (unguessable) row id; cron and manual runs must present the shared secret.
  if (!requestId && !fromCron) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const webhookUrl = process.env.DISCORD_WEBHOOK_URL
  if (!webhookUrl) {
    return NextResponse.json({ error: "DISCORD_WEBHOOK_URL is not configured" }, { status: 503 })
  }

  const rawRoleId = process.env.DISCORD_ROLE_ID?.trim()
  const roleId = rawRoleId && DISCORD_ROLE_PATTERN.test(rawRoleId) ? rawRoleId : null

  const supabase = createAdminClient()
  if (!supabase) {
    return NextResponse.json({ error: "Supabase service credentials are not configured" }, { status: 503 })
  }

  let query = supabase
    .from("commission_requests")
    .select(REQUEST_COLUMNS)
    .is("notified_at", null)
    .order("created_at", { ascending: true })
    .limit(MAX_PER_RUN)

  if (requestId) {
    query = query.eq("id", requestId)
  }

  const { data: rows, error } = await query.returns<CommissionRequest[]>()
  if (error) {
    console.error("[v0] commission notify query failed:", error.message)
    return NextResponse.json({ error: "Could not read pending requests." }, { status: 500 })
  }

  let notified = 0
  let failed = 0

  for (const row of rows ?? []) {
    // Claim the row first so the webhook and the cron backstop never double-post.
    const { data: claimed, error: claimError } = await supabase
      .from("commission_requests")
      .update({ notified_at: new Date().toISOString() })
      .eq("id", row.id)
      .is("notified_at", null)
      .select("id")
      .maybeSingle()

    if (claimError) {
      console.error("[v0] commission claim failed:", claimError.message)
      failed += 1
      continue
    }
    if (!claimed) continue

    let triage = row.triage
    if (!triage) {
      try {
        triage = await triageCommission(row)
      } catch (triageError) {
        console.error("[v0] commission triage failed:", triageError)
      }
    }

    const delivered = await postToDiscord(webhookUrl, row, triage, roleId)
    if (!delivered) {
      failed += 1
      await supabase.from("commission_requests").update({ notified_at: null }).eq("id", row.id)
      continue
    }

    notified += 1

    if (triage && triage !== row.triage) {
      await supabase
        .from("commission_requests")
        .update({ triage, triaged_at: new Date().toISOString() })
        .eq("id", row.id)
    }
  }

  return NextResponse.json(
    { ok: failed === 0, notified, failed },
    { status: failed === 0 ? 200 : 502 }
  )
}

export async function POST(request: Request) {
  return handle(request)
}

export async function GET(request: Request) {
  return handle(request)
}
