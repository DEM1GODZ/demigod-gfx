import { timingSafeEqual } from "node:crypto"
import { NextResponse } from "next/server"
import { buildAlertMessage, formatOffer, shortId } from "@/lib/commission-alert"
import {
  CATEGORY_LABELS,
  COMMISSION_REQUEST_COLUMNS,
  triageCommission,
  type CommissionRequest,
} from "@/lib/commission-triage"
import { discordConfig, sendAlertMessage } from "@/lib/discord"
import { createAdminClient } from "@/lib/supabase-admin"

export const maxDuration = 60

const MAX_PER_RUN = 5
const MAX_NUDGES = 10
const NUDGE_AFTER_MS = 24 * 60 * 60 * 1000
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function bearerMatches(headerValue: string | null, secret: string) {
  if (!headerValue) return false
  const provided = Buffer.from(headerValue)
  const expected = Buffer.from(`Bearer ${secret}`)
  return provided.length === expected.length && timingSafeEqual(provided, expected)
}

type StaleRow = Pick<CommissionRequest, "id" | "name" | "category" | "offered_price" | "currency" | "created_at">

async function nudgeUnanswered(supabase: NonNullable<ReturnType<typeof createAdminClient>>, roleId: string | null) {
  const cutoff = new Date(Date.now() - NUDGE_AFTER_MS).toISOString()

  const { data, error } = await supabase
    .from("commission_requests")
    .select("id, name, category, offered_price, currency, created_at")
    .not("notified_at", "is", null)
    .is("nudged_at", null)
    .eq("status", "new")
    .lt("created_at", cutoff)
    .order("created_at", { ascending: true })
    .limit(MAX_NUDGES)

  if (error) {
    console.error("[v0] commission nudge query failed:", error.message)
    return 0
  }

  const stale = (data ?? []) as StaleRow[]
  if (stale.length === 0) return 0

  const lines = stale.map(
    (item) => `• \`${shortId(item.id)}\` — ${item.name} · ${formatOffer(item)} · ${CATEGORY_LABELS[item.category] ?? item.category}`
  )
  const verb = stale.length === 1 ? "request is" : "requests are"

  const sent = await sendAlertMessage({
    content: roleId
      ? `<@&${roleId}> ${stale.length} commission ${verb} still unanswered after 24h`
      : `${stale.length} commission ${verb} still unanswered after 24h`,
    allowed_mentions: { parse: [], roles: roleId ? [roleId] : [] },
    embeds: [
      {
        title: "Still waiting on you",
        description: lines.join("\n").slice(0, 4000),
        color: 0xf5b942,
        footer: { text: "Mark a request read from the buttons on its alert to stop these nudges." },
      },
    ],
  })

  if (!sent) return 0

  const { error: nudgeError } = await supabase
    .from("commission_requests")
    .update({ nudged_at: new Date().toISOString() })
    .in(
      "id",
      stale.map((item) => item.id)
    )
  if (nudgeError) console.error("[v0] commission nudge bookkeeping failed:", nudgeError.message)

  return stale.length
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

  const { botToken, webhookUrl, roleId } = discordConfig()
  if (!botToken && !webhookUrl) {
    return NextResponse.json({ error: "No Discord delivery target is configured" }, { status: 503 })
  }

  // Buttons only work on messages posted by the bot application; a plain webhook cannot receive interactions.
  const withActions = Boolean(botToken)

  const supabase = createAdminClient()
  if (!supabase) {
    return NextResponse.json({ error: "Supabase service credentials are not configured" }, { status: 503 })
  }

  let query = supabase
    .from("commission_requests")
    .select(COMMISSION_REQUEST_COLUMNS)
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

    const payload = buildAlertMessage({ ...row, triage }, triage, roleId, {
      ping: Boolean(roleId),
      withActions,
    })
    const sent = await sendAlertMessage(payload)

    if (!sent) {
      failed += 1
      await supabase.from("commission_requests").update({ notified_at: null }).eq("id", row.id)
      continue
    }

    notified += 1

    const bookkeeping: Record<string, unknown> = {
      discord_message_id: sent.id || null,
      discord_channel_id: sent.channelId,
    }
    if (triage && triage !== row.triage) {
      bookkeeping.triage = triage
      bookkeeping.triaged_at = new Date().toISOString()
    }

    const { error: saveError } = await supabase.from("commission_requests").update(bookkeeping).eq("id", row.id)
    if (saveError) console.error("[v0] commission alert bookkeeping failed:", saveError.message)
  }

  // Nudges only run from the scheduled/manual pass, never from a single-request trigger.
  const nudged = fromCron && !requestId ? await nudgeUnanswered(supabase, roleId) : 0

  return NextResponse.json(
    { ok: failed === 0, notified, failed, nudged },
    { status: failed === 0 ? 200 : 502 }
  )
}

export async function POST(request: Request) {
  return handle(request)
}

export async function GET(request: Request) {
  return handle(request)
}
