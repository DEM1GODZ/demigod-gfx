"use client"

import { useEffect, useState, type FormEvent, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { motion } from "framer-motion"
import { ArrowUpRight, Check, Loader2, X } from "lucide-react"

const categories = [
  { value: "pfp", label: "PFP" },
  { value: "wallpaper", label: "Wallpaper" },
  { value: "thumbnail", label: "Thumbnail" },
  { value: "poster", label: "Poster" },
  { value: "bundle", label: "Bundle" },
  { value: "other", label: "Other" },
]

const offerLimits = {
  robux: { min: 80, max: 100000, symbol: "R$", step: 10 },
  usd: { min: 3, max: 2000, symbol: "$", step: 1 },
} as const

type Currency = keyof typeof offerLimits

const inputClass =
  "w-full rounded-xl border border-white/12 bg-white/[0.04] px-4 py-3 text-sm text-white outline-none transition placeholder:text-white/25 focus:border-blue-300/60 focus:bg-white/[0.07]"

function Field({
  label,
  hint,
  group = false,
  children,
}: {
  label: string
  hint?: string
  group?: boolean
  children: ReactNode
}) {
  const caption = (
    <span className="flex items-baseline justify-between gap-3 font-mono text-[10px] uppercase tracking-[0.2em] text-white/45">
      {label}
      {hint && <span className="normal-case tracking-normal text-white/25">{hint}</span>}
    </span>
  )

  if (group) {
    return (
      <div className="flex flex-col gap-2" role="group" aria-label={label}>
        {caption}
        {children}
      </div>
    )
  }

  return (
    <label className="flex flex-col gap-2">
      {caption}
      {children}
    </label>
  )
}

interface CommissionFormProps {
  onClose: () => void
}

export function CommissionForm({ onClose }: CommissionFormProps) {
  const [currency, setCurrency] = useState<Currency>("robux")
  const [category, setCategory] = useState("pfp")
  const [price, setPrice] = useState(String(offerLimits.robux.min))
  const [status, setStatus] = useState<"idle" | "sending" | "sent">("idle")
  const [error, setError] = useState<string | null>(null)
  const [contact, setContact] = useState("")

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose()
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [onClose])

  const limits = offerLimits[currency]

  const switchCurrency = (next: Currency) => {
    setCurrency(next)
    setPrice(String(offerLimits[next].min))
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError(null)

    const form = new FormData(event.currentTarget)
    const payload = {
      name: String(form.get("name") ?? ""),
      contact: String(form.get("contact") ?? ""),
      category,
      brief: String(form.get("brief") ?? ""),
      deadline: String(form.get("deadline") ?? ""),
      reference: String(form.get("reference") ?? ""),
      currency,
      price: Number(form.get("price")),
      company: String(form.get("company") ?? ""),
    }

    setStatus("sending")
    try {
      const response = await fetch("/api/commission", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      })
      const result = (await response.json().catch(() => null)) as { error?: string } | null
      if (!response.ok) {
        setError(result?.error ?? "Something went wrong. Please try again.")
        setStatus("idle")
        return
      }
      setContact(payload.contact)
      setStatus("sent")
    } catch {
      setError("Network error. Check your connection and try again.")
      setStatus("idle")
    }
  }

  return createPortal(
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="commission-title"
      className="fixed inset-0 z-[70] flex items-start justify-center overflow-y-auto bg-black/85 p-4 pt-10 backdrop-blur-2xl sm:p-8"
    >
      <motion.div
        initial={{ opacity: 0, y: 20, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: "spring", stiffness: 260, damping: 26 }}
        className="relative my-auto w-full max-w-2xl overflow-hidden rounded-[1.75rem] border border-white/15 bg-[#0b0e14]/95 shadow-2xl shadow-black/60"
      >
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-blue-300/70 to-transparent" />
        <div className="pointer-events-none absolute -top-40 right-0 size-80 rounded-full bg-blue-500/25 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-40 left-0 size-72 rounded-full bg-amber-400/10 blur-3xl" />

        <button
          type="button"
          onClick={onClose}
          aria-label="Close custom offer form"
          className="absolute right-4 top-4 z-10 flex size-10 items-center justify-center rounded-full text-white/50 transition hover:bg-white/10 hover:text-white"
        >
          <X className="size-5" />
        </button>

        {status === "sent" ? (
          <div className="relative flex flex-col items-center px-6 py-14 text-center sm:px-12">
            <motion.div
              initial={{ scale: 0.7, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: "spring", stiffness: 300, damping: 18 }}
              className="flex size-16 items-center justify-center rounded-full border border-blue-300/40 bg-blue-400/15 text-blue-200"
            >
              <Check className="size-7" />
            </motion.div>
            <p className="mt-7 font-mono text-[10px] uppercase tracking-[0.3em] text-blue-300">Offer received</p>
            <h3 className="mt-3 text-3xl font-light tracking-tight text-white sm:text-4xl">Now it&apos;s in the queue</h3>
            <p className="mt-4 max-w-sm text-sm leading-6 text-white/50">
              I&apos;ll review the brief and reply at{" "}
              <span className="text-white/80">{contact}</span> within 48 hours. If accepted, the price gets locked in
              before any work starts.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="mt-9 rounded-full border border-white/20 bg-white/10 px-6 py-3 font-mono text-xs tracking-wider text-white transition hover:border-blue-200/50 hover:bg-white/20"
            >
              BACK TO PRICING
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="relative flex flex-col gap-5 p-6 sm:p-9">
            <header className="pr-10">
              <p className="font-mono text-[10px] uppercase tracking-[0.3em] text-blue-300">Custom offer · No fixed tier</p>
              <h3 id="commission-title" className="mt-3 text-3xl font-light leading-tight tracking-tight text-white sm:text-4xl">
                Tell me what you need
              </h3>
              <p className="mt-2 max-w-md text-sm leading-6 text-white/50">
                Describe the piece, name your budget, and I&apos;ll confirm whether it&apos;s doable.
              </p>
            </header>

            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="Name or handle">
                <input name="name" required minLength={2} maxLength={60} autoComplete="name" autoFocus placeholder="e.g. @your_handle" className={inputClass} />
              </Field>
              <Field label="Where to reply" hint="discord or email">
                <input name="contact" required minLength={3} maxLength={120} placeholder="Discord tag or email" className={inputClass} />
              </Field>
            </div>

            <fieldset>
              <legend className="mb-2 font-mono text-[10px] uppercase tracking-[0.2em] text-white/45">What kind of piece</legend>
              <div className="flex flex-wrap gap-2">
                {categories.map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    aria-pressed={category === item.value}
                    onClick={() => setCategory(item.value)}
                    className={`rounded-full border px-4 py-2 text-xs transition ${
                      category === item.value
                        ? "border-blue-200/60 bg-blue-400/20 text-white"
                        : "border-white/12 bg-white/[0.03] text-white/60 hover:border-white/25 hover:text-white"
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </fieldset>

            <Field label="The brief" hint="what should it show?">
              <textarea name="brief" required minLength={10} maxLength={1500} rows={4} placeholder="Mood, colors, characters, text to include — the more specific, the better." className={`${inputClass} resize-none leading-6`} />
            </Field>

            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="Your offer" hint={`min ${limits.symbol} ${limits.min}`} group>
                <div className="flex items-stretch gap-2">
                  <div className="flex shrink-0 items-center rounded-xl border border-white/12 bg-white/[0.04] p-1" role="group" aria-label="Currency">
                    {(["robux", "usd"] as Currency[]).map((code) => (
                      <button
                        key={code}
                        type="button"
                        aria-pressed={currency === code}
                        aria-label={code === "robux" ? "Price in Robux" : "Price in USD"}
                        onClick={() => switchCurrency(code)}
                        className={`rounded-lg px-3 py-2 font-mono text-[11px] transition ${
                          currency === code ? "bg-white text-black" : "text-white/55 hover:text-white"
                        }`}
                      >
                        {code === "robux" ? "R$" : "USD"}
                      </button>
                    ))}
                  </div>
                  <div className="relative flex-1">
                    <input
                      name="price"
                      type="number"
                      required
                      inputMode="numeric"
                      min={limits.min}
                      max={limits.max}
                      step={limits.step}
                      value={price}
                      onChange={(event) => setPrice(event.target.value)}
                      aria-label={`Your offer in ${currency === "robux" ? "Robux" : "USD"}`}
                      className={`${inputClass} pl-4 pr-12 font-mono text-base`}
                    />
                    <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 font-mono text-[11px] text-white/35">
                      {currency === "robux" ? "R$" : "USD"}
                    </span>
                  </div>
                </div>
              </Field>
              <Field label="Deadline" hint="optional">
                <input name="deadline" maxLength={60} placeholder="e.g. within 2 weeks" className={inputClass} />
              </Field>
            </div>

            <Field label="Reference link" hint="optional">
              <input name="reference" type="url" maxLength={500} placeholder="https://pinterest.com/…" className={inputClass} />
            </Field>

            <div className="hidden" aria-hidden="true">
              <label>
                Company
                <input name="company" tabIndex={-1} autoComplete="off" />
              </label>
            </div>

            {error && (
              <p role="alert" className="rounded-xl border border-red-400/25 bg-red-400/10 px-4 py-3 text-sm text-red-200">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={status === "sending"}
              className="group mt-1 flex w-full items-center justify-center gap-3 rounded-xl bg-white px-5 py-4 font-mono text-xs tracking-[0.15em] text-black transition hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {status === "sending" ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  SENDING
                </>
              ) : (
                <>
                  SEND THE OFFER
                  <ArrowUpRight className="size-4 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
                </>
              )}
            </button>

            <p className="text-center text-[11px] leading-5 text-white/35">
              No payment now. Offers below {limits.symbol} {limits.min} aren&apos;t accepted, and NSFW requests are ignored.
            </p>
          </form>
        )}
      </motion.div>
    </motion.div>,
    document.body
  )
}
