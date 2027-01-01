"use client"

import { useState } from "react"
import { AnimatePresence, motion } from "framer-motion"
import { ArrowRight } from "lucide-react"
import { CommissionForm } from "./commission-form"

export function CustomOffer() {
  const [isOpen, setIsOpen] = useState(false)

  return (
    <>
      <motion.section
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.3, duration: 0.5 }}
        aria-labelledby="custom-offer-title"
        className="group relative mt-4 overflow-hidden rounded-2xl border border-white/12 bg-white/[0.02] backdrop-blur-xl sm:mt-5"
      >
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_150%_at_0%_0%,rgba(96,165,250,0.16),transparent_55%),radial-gradient(110%_140%_at_100%_100%,rgba(251,191,36,0.10),transparent_60%)]" />
        <div className="pointer-events-none absolute -left-24 top-1/2 size-64 -translate-y-1/2 rounded-full bg-blue-500/20 blur-3xl transition-opacity duration-500 group-hover:opacity-100 sm:opacity-60" />
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/25 to-transparent" />

        <div className="relative flex flex-col gap-5 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-7">
          <div className="min-w-0">
            <p className="flex items-center gap-2.5 font-mono text-[10px] uppercase tracking-[0.28em] text-blue-300/85">
              <span className="relative flex size-1.5">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-blue-300/70" />
                <span className="relative inline-flex size-1.5 rounded-full bg-blue-300" />
              </span>
              Custom work
            </p>
            <h3
              id="custom-offer-title"
              className="mt-3 text-[1.6rem] font-light leading-[1.1] tracking-[-0.03em] text-white sm:text-[1.9rem]"
            >
              Nothing here fits?{" "}
              <span className="bg-gradient-to-r from-white via-blue-100 to-blue-300/80 bg-clip-text text-transparent">
                Name your own price.
              </span>
            </h3>
            <p className="mt-2.5 max-w-lg text-xs leading-5 text-white/45 sm:text-sm">
              Send the brief, the budget and a reference. If the scope makes sense, it gets made.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setIsOpen(true)}
            className="inline-flex shrink-0 items-center justify-between gap-8 rounded-xl border border-white/20 bg-white/10 px-5 py-3.5 font-mono text-[11px] tracking-[0.15em] text-white transition hover:border-blue-200/50 hover:bg-white/[0.18]"
          >
            MAKE AN OFFER
            <ArrowRight className="size-4 text-blue-200 transition-transform duration-300 group-hover:translate-x-1" />
          </button>
        </div>
      </motion.section>

      <AnimatePresence>{isOpen && <CommissionForm onClose={() => setIsOpen(false)} />}</AnimatePresence>
    </>
  )
}
