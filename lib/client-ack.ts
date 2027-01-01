import { CATEGORY_LABELS, type CommissionRequest } from "@/lib/commission-triage"

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function isEmail(value: string) {
  return EMAIL_PATTERN.test(value.trim())
}

export function buildAcknowledgement(request: CommissionRequest) {
  const firstName = request.name.trim().split(/\s+/)[0] || "there"
  const piece = CATEGORY_LABELS[request.category] ?? request.category
  const offer = request.currency === "usd" ? `$${request.offered_price} USD` : `${request.offered_price} R$`
  const deadline = request.deadline ? request.deadline : "not specified"

  const lines = [
    `Hi ${firstName},`,
    "",
    "Thanks for sending your commission request to DEMIGOD GFX. Here is what I have on file:",
    "",
    `Piece: ${piece}`,
    `Your offer: ${offer}`,
    `Deadline: ${deadline}`,
    "",
    "I'll review it and reply within 48 hours. If I take the job, the price gets locked in and work starts once the full payment is in.",
    "",
    "If you want to add anything, just reply to this email.",
    "",
    "- DEMIGOD GFX",
  ]

  return { subject: `Commission request received: ${piece}`, text: lines.join("\n") }
}

export interface AckResult {
  status: "sent" | "skipped" | "failed"
  detail: string
}

export async function sendClientAcknowledgement(request: CommissionRequest): Promise<AckResult> {
  const email = request.contact.trim()

  if (!isEmail(email)) {
    return {
      status: "skipped",
      detail: "Their contact is not an email address, so nothing was emailed. Send this yourself:",
    }
  }

  const apiKey = process.env.RESEND_API_KEY
  if (!apiKey) {
    return {
      status: "skipped",
      detail: "Email is not configured yet (RESEND_API_KEY is missing), so nothing was emailed. Send this yourself:",
    }
  }

  const from = process.env.COMMISSION_FROM_EMAIL?.trim() || "DEMIGOD GFX <onboarding@resend.dev>"
  const { subject, text } = buildAcknowledgement(request)

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: email, subject, text }),
    })

    if (response.ok) {
      return { status: "sent", detail: `Acknowledgement emailed to ${email}.` }
    }

    console.error("[v0] Resend rejected the acknowledgement:", response.status, await response.text().catch(() => ""))
    return {
      status: "failed",
      detail: `The email service rejected it (${response.status}), so nothing was emailed. Send this yourself:`,
    }
  } catch (error) {
    console.error("[v0] Resend request failed:", error)
    return { status: "failed", detail: "Could not reach the email service, so nothing was emailed. Send this yourself:" }
  }
}
