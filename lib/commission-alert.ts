import { CATEGORY_LABELS, type CommissionRequest, type CommissionTriage } from "@/lib/commission-triage"

export const STATUS_LABELS: Record<string, string> = {
  new: "New · waiting on you",
  read: "Read · reply pending",
  replied: "Replied",
  declined: "Declined",
}

const VERDICT_STYLES = {
  accept: { label: "Looks good — accept", color: 0x39d98a },
  negotiate: { label: "Worth negotiating", color: 0xf5b942 },
  decline: { label: "Decline", color: 0xf2556b },
} as const

type ButtonStyle = 1 | 2 | 3 | 4

export function formatOffer(request: Pick<CommissionRequest, "offered_price" | "currency">) {
  return request.currency === "usd" ? `$${request.offered_price} USD` : `${request.offered_price} R$`
}

export function truncate(value: string, max: number) {
  return value.length <= max ? value : `${value.slice(0, max - 1)}…`
}

export function shortId(id: string) {
  return id.slice(0, 8)
}

function button(customId: string, label: string, style: ButtonStyle, disabled = false) {
  return { type: 2, style, label, custom_id: customId, disabled }
}

function buildAlertActions(request: CommissionRequest) {
  return [
    {
      type: 1,
      components: [
        button(`commission:read:${request.id}`, "Mark read", 2, request.status !== "new"),
        button(`commission:replied:${request.id}`, "Mark replied", 3, request.status === "replied"),
        button(
          `commission:ack:${request.id}`,
          "Acknowledge client",
          1,
          Boolean(request.acknowledged_at)
        ),
        button(`commission:decline:${request.id}`, "Decline", 4, request.status === "declined"),
      ],
    },
  ]
}

interface AlertOptions {
  ping: boolean
  withActions: boolean
}

export function buildAlertMessage(
  request: CommissionRequest,
  triage: CommissionTriage | null,
  roleId: string | null,
  options: AlertOptions
) {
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

  const footerParts = [
    request.acknowledged_at ? "Client acknowledged" : null,
    STATUS_LABELS[request.status] ?? request.status,
    triage ? `AI verdict: ${VERDICT_STYLES[triage.verdict].label} (${Math.round(triage.confidence * 100)}%)` : null,
    `request ${shortId(request.id)}`,
  ].filter(Boolean)

  const payload: Record<string, unknown> = {
    // Only the configured alerts role can ever be mentioned; client-supplied text cannot ping anyone.
    allowed_mentions: { parse: [], roles: roleId ? [roleId] : [] },
    embeds: [
      {
        title: `Commission offer · ${formatOffer(request)} · ${piece}`,
        description: triage ? truncate(`**${triage.reasoning}**\n${triage.summary}`, 4000) : undefined,
        color: triage
          ? request.status === "declined"
            ? VERDICT_STYLES.decline.color
            : VERDICT_STYLES[triage.verdict].color
          : 0x8b8b8b,
        fields,
        footer: { text: footerParts.join(" · ") },
        timestamp: request.created_at,
      },
    ],
  }

  if (options.ping && roleId) {
    payload.content = `<@&${roleId}> new commission request`
  }

  if (options.withActions) {
    payload.components = buildAlertActions(request)
  }

  return payload
}

// Edits leave the original ping untouched, so the message content is deliberately not resent.
export function buildAlertEdit(payload: Record<string, unknown>) {
  return { embeds: payload.embeds, components: payload.components }
}
