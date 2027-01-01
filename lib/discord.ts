import { createPublicKey, verify as verifySignature } from "node:crypto"

export const DISCORD_API = "https://discord.com/api/v10"

const SNOWFLAKE = /^\d{17,20}$/

export function discordConfig() {
  const botToken = process.env.DISCORD_BOT_TOKEN?.trim() || null
  const webhookUrl = process.env.DISCORD_WEBHOOK_URL?.trim() || null
  const rawRoleId = process.env.DISCORD_ROLE_ID?.trim()
  const roleId = rawRoleId && SNOWFLAKE.test(rawRoleId) ? rawRoleId : null
  return { botToken, webhookUrl, roleId }
}

export interface SentMessage {
  id: string
  channelId: string | null
}

let channelCache: { webhookUrl: string; channelId: string | null } | null = null

// The alert channel is either configured outright or read off the existing webhook.
export async function resolveAlertChannelId(): Promise<string | null> {
  const explicit = process.env.DISCORD_CHANNEL_ID?.trim()
  if (explicit && SNOWFLAKE.test(explicit)) return explicit

  const { webhookUrl } = discordConfig()
  if (!webhookUrl) return null
  if (channelCache?.webhookUrl === webhookUrl) return channelCache.channelId

  try {
    const response = await fetch(webhookUrl, { cache: "no-store" })
    if (response.ok) {
      const data = await response.json()
      const channelId =
        typeof data?.channel_id === "string" && SNOWFLAKE.test(data.channel_id) ? data.channel_id : null
      channelCache = { webhookUrl, channelId }
      return channelId
    }
  } catch (error) {
    console.error("[v0] could not resolve the Discord channel from the webhook:", error)
  }
  return null
}

export async function sendAlertMessage(payload: object): Promise<SentMessage | null> {
  const { botToken, webhookUrl } = discordConfig()

  if (botToken) {
    const channelId = await resolveAlertChannelId()
    if (channelId) {
      try {
        const response = await fetch(`${DISCORD_API}/channels/${channelId}/messages`, {
          method: "POST",
          headers: { Authorization: `Bot ${botToken}`, "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        })
        if (response.ok) {
          const message = await response.json()
          return { id: String(message.id), channelId: String(message.channel_id ?? channelId) }
        }
        console.error("[v0] Discord bot post rejected:", response.status)
      } catch (error) {
        console.error("[v0] Discord bot post failed:", error)
      }
    }
  }

  // Either no bot is configured or the bot post failed — the webhook still gets the alert out (without buttons).
  if (webhookUrl) {
    try {
      const response = await fetch(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      })
      if (response.ok) {
        const message = await response.json().catch(() => null)
        return {
          id: typeof message?.id === "string" ? message.id : "",
          channelId: typeof message?.channel_id === "string" ? message.channel_id : null,
        }
      }
      console.error("[v0] Discord webhook rejected the commission alert:", response.status)
    } catch (error) {
      console.error("[v0] Discord webhook request failed:", error)
    }
  }

  return null
}

export async function editAlertMessage(channelId: string | null, messageId: string | null, payload: object) {
  const { botToken } = discordConfig()
  if (!botToken || !channelId || !messageId) return false

  try {
    const response = await fetch(`${DISCORD_API}/channels/${channelId}/messages/${messageId}`, {
      method: "PATCH",
      headers: { Authorization: `Bot ${botToken}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    })
    if (!response.ok) {
      console.error("[v0] Discord alert edit rejected:", response.status)
    }
    return response.ok
  } catch (error) {
    console.error("[v0] Discord alert edit failed:", error)
    return false
  }
}

const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex")

export function verifyDiscordSignature(signature: string, timestamp: string, body: string, publicKeyHex: string) {
  try {
    const key = createPublicKey({
      key: Buffer.concat([ED25519_SPKI_PREFIX, Buffer.from(publicKeyHex, "hex")]),
      format: "der",
      type: "spki",
    })
    return verifySignature(null, Buffer.from(timestamp + body, "utf8"), key, Buffer.from(signature, "hex"))
  } catch {
    return false
  }
}
