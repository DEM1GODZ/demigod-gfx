import { NextResponse } from "next/server"
import { isEmail, buildAcknowledgement, sendClientAcknowledgement } from "@/lib/client-ack"
import { buildAlertEdit, buildAlertMessage, shortId, STATUS_LABELS } from "@/lib/commission-alert"
import { COMMISSION_REQUEST_COLUMNS, type CommissionRequest } from "@/lib/commission-triage"
import { discordConfig, editAlertMessage, verifyDiscordSignature } from "@/lib/discord"
import { createAdminClient } from "@/lib/supabase-admin"

export const runtime = "nodejs"

const INTERACTION_PING = 1
const INTERACTION_MESSAGE_COMPONENT = 3
const RESPONSE_PONG = 1
const RESPONSE_CHANNEL_MESSAGE = 4
const RESPONSE_UPDATE_MESSAGE = 7
const EPHEMERAL = 64

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const COMPONENT_ACTIONS = new Set([
  "read",
  "replied",
  "decline",
  "ack",
  "confirm-replied",
  "confirm-decline",
  "confirm-ack",
  "mark-ack",
  "cancel",
])

type ComponentAction =
  | "read"
  | "replied"
  | "decline"
  | "ack"
  | "confirm-replied"
  | "confirm-decline"
  | "confirm-ack"
  | "mark-ack"
  | "cancel"

interface DiscordInteraction {
  type: number
  guild_id?: string
  member?: { user?: { id?: string; username?: string }; roles?: string[] }
  data?: { custom_id?: string }
}

function parseCustomId(customId: string) {
  const [namespace, action, requestId] = customId.split(":")
  if (namespace !== "commission" || !action || !COMPONENT_ACTIONS.has(action) || !UUID_PATTERN.test(requestId ?? "")) {
    return null
  }
  return { action: action as ComponentAction, requestId }
}

function ephemeral(content: string) {
  return NextResponse.json({ type: RESPONSE_CHANNEL_MESSAGE, data: { content, flags: EPHEMERAL } })
}

function updateEphemeral(content: string, extraComponents?: unknown[]) {
  return NextResponse.json({
    type: RESPONSE_UPDATE_MESSAGE,
    data: { content, components: extraComponents ?? [] },
  })
}

function confirmationPrompt(question: string, confirmId: string, cancelId: string) {
  return NextResponse.json({
    type: RESPONSE_CHANNEL_MESSAGE,
    data: {
      content: question,
      flags: EPHEMERAL,
      components: [
        {
          type: 1,
          components: [
            { type: 2, style: 3, label: "Confirm", custom_id: confirmId },
            { type: 2, style: 2, label: "Cancel", custom_id: cancelId },
          ],
        },
      ],
    },
  })
}

export async function POST(request: Request) {
  const publicKey = process.env.DISCORD_PUBLIC_KEY?.trim()
  if (!publicKey) {
    return NextResponse.json({ error: "DISCORD_PUBLIC_KEY is not configured" }, { status: 503 })
  }

  const signature = request.headers.get("x-signature-ed25519")
  const timestamp = request.headers.get("x-signature-timestamp")
  const body = await request.text()

  if (!signature || !timestamp || !verifyDiscordSignature(signature, timestamp, body, publicKey)) {
    return NextResponse.json({ error: "Invalid request signature" }, { status: 401 })
  }

  let interaction: DiscordInteraction
  try {
    interaction = JSON.parse(body) as DiscordInteraction
  } catch {
    return NextResponse.json({ error: "Invalid interaction payload" }, { status: 400 })
  }

  if (interaction.type === INTERACTION_PING) {
    return NextResponse.json({ type: RESPONSE_PONG })
  }

  if (interaction.type !== INTERACTION_MESSAGE_COMPONENT) {
    return NextResponse.json({ error: "Unsupported interaction type" }, { status: 400 })
  }

  return handleButton(interaction)
}

async function handleButton(interaction: DiscordInteraction) {
  const parsed = parseCustomId(interaction.data?.custom_id ?? "")
  if (!parsed) return ephemeral("That button is out of date.")

  const { roleId } = discordConfig()
  const memberRoles = interaction.member?.roles ?? []

  // Fail closed: the click has to come from inside the server and from a member holding the alerts role.
  if (!roleId || !interaction.guild_id || !memberRoles.includes(roleId)) {
    return ephemeral("Only members with the commission alerts role can use these buttons.")
  }

  if (parsed.action === "cancel") {
    return updateEphemeral("Cancelled. Nothing changed.")
  }

  const supabase = createAdminClient()
  if (!supabase) return ephemeral("Commission storage is not configured.")

  const { data: found, error: readError } = await supabase
    .from("commission_requests")
    .select(COMMISSION_REQUEST_COLUMNS)
    .eq("id", parsed.requestId)
    .maybeSingle<CommissionRequest>()

  if (readError) {
    console.error("[v0] commission lookup failed:", readError.message)
    return ephemeral("Could not read that request — try again.")
  }
  if (!found) return ephemeral("That request is no longer available.")

  const actorId = interaction.member?.user?.id ?? "unknown"
  const label = `request ${shortId(found.id)} (${found.name})`

  // Anything that changes a request or contacts the client asks for confirmation first.
  if (parsed.action === "replied" || parsed.action === "decline" || parsed.action === "ack") {
    const confirmId = `commission:confirm-${parsed.action}:${found.id}`
    const cancelId = `commission:cancel:${found.id}`

    let question: string
    if (parsed.action === "replied") {
      question = `Mark ${label} as replied? This updates the alert in the channel.`
    } else if (parsed.action === "decline") {
      question = `Decline ${label}? The alert in the channel will show it as declined.`
    } else if (isEmail(found.contact)) {
      question = `Email ${found.name} at ${found.contact} to confirm their request arrived?`
    } else {
      question = `${found.name}'s contact is "${found.contact}", not an email, so nothing will be emailed. Show the acknowledgement so you can send it yourself?`
    }

    return confirmationPrompt(question, confirmId, cancelId)
  }

  if (parsed.action === "read") {
    return setStatus(found, "read", actorId, true)
  }
  if (parsed.action === "confirm-replied") {
    return setStatus(found, "replied", actorId, false)
  }
  if (parsed.action === "confirm-decline") {
    return setStatus(found, "declined", actorId, false)
  }
  if (parsed.action === "confirm-ack") {
    return acknowledgeClient(found, actorId)
  }
  if (parsed.action === "mark-ack") {
    return markAcknowledged(found, actorId)
  }

  return ephemeral("That button is out of date.")
}

async function setStatus(
  request: CommissionRequest,
  status: "read" | "replied" | "declined",
  actorId: string,
  fromChannelButton: boolean
) {
  const supabase = createAdminClient()
  if (!supabase) return ephemeral("Commission storage is not configured.")

  const { data: updated, error } = await supabase
    .from("commission_requests")
    .update({ status, handled_by: actorId, handled_at: new Date().toISOString() })
    .eq("id", request.id)
    .select(COMMISSION_REQUEST_COLUMNS)
    .maybeSingle<CommissionRequest>()

  if (error || !updated) {
    console.error("[v0] commission status update failed:", error?.message)
    return ephemeral("Could not update that request — try again.")
  }

  const { roleId } = discordConfig()
  const payload = buildAlertMessage(updated, updated.triage, roleId, { ping: true, withActions: true })

  // The "read" button sits on the channel alert itself, so the click re-renders that message with its new status.
  if (fromChannelButton) {
    return NextResponse.json({ type: RESPONSE_UPDATE_MESSAGE, data: payload })
  }

  await refreshAlert(updated)
  return updateEphemeral(`Request ${shortId(updated.id)} is now: ${STATUS_LABELS[status]}.`)
}

async function refreshAlert(request: CommissionRequest) {
  if (!request.discord_message_id) return
  const { roleId } = discordConfig()
  const payload = buildAlertMessage(request, request.triage, roleId, { ping: true, withActions: true })
  await editAlertMessage(request.discord_channel_id, request.discord_message_id, buildAlertEdit(payload))
}

async function acknowledgeClient(request: CommissionRequest, actorId: string) {
  const result = await sendClientAcknowledgement(request)

  if (result.status === "sent") {
    return markAcknowledged(request, actorId, result.detail)
  }

  const acknowledgement = buildAcknowledgement(request)
  const body = `### ${result.detail}\n\`\`\`\n${acknowledgement.text}\n\`\`\`\nSend to: ${request.contact}`

  return updateEphemeral(body.slice(0, 1900), [
    {
      type: 1,
      components: [
        { type: 2, style: 2, label: "I sent it — mark acknowledged", custom_id: `commission:mark-ack:${request.id}` },
      ],
    },
  ])
}

async function markAcknowledged(request: CommissionRequest, actorId: string, message?: string) {
  const supabase = createAdminClient()
  if (!supabase) return ephemeral("Commission storage is not configured.")

  const acknowledgedAt = new Date().toISOString()
  const { data: updated, error } = await supabase
    .from("commission_requests")
    .update({ acknowledged_at: acknowledgedAt, handled_by: actorId })
    .eq("id", request.id)
    .select(COMMISSION_REQUEST_COLUMNS)
    .maybeSingle<CommissionRequest>()

  if (error || !updated) {
    console.error("[v0] commission acknowledgement update failed:", error?.message)
    return ephemeral("Could not mark that request — try again.")
  }

  await refreshAlert(updated)
  return updateEphemeral(message ?? `Request ${shortId(updated.id)} is marked as acknowledged.`)
}
