import type { Metadata } from "next";
import { Mail, MessageCircle } from "lucide-react";
import { ContactForm } from "@/components/ContactForm";
import { CONTACT_EMAIL, WHATSAPP_URL } from "@/components/ContactLinks";
import { SITE } from "@/lib/site";

export const metadata: Metadata = {
  title: "Contact",
  description: "Contact Video Cut: send a message with the form, or use email or WhatsApp for questions, bug reports, feature ideas and business.",
  alternates: { canonical: "/contact/" },
};

const cardCls =
  "flex items-center gap-4 rounded-2xl border border-[color:var(--border)] bg-[color:var(--card)] p-4 transition-colors hover:border-[color:var(--border-strong)]";
const iconCls = "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl";

export default function ContactPage() {
  return (
    <div className="mx-auto w-full max-w-5xl py-12 sm:py-16">
      <h1 className="font-display text-4xl font-bold tracking-tight text-[color:var(--fg)] sm:text-5xl">Contact us</h1>
      <p className="mt-4 max-w-xl text-base leading-relaxed text-[color:var(--muted)]">
        Found a bug, need help or have an idea for {SITE.name}? Your message goes straight to {SITE.creator}, who makes it.
      </p>

      <div className="mt-10 grid items-start gap-8 lg:grid-cols-[1fr_320px]">
        <ContactForm />

        <aside aria-label="Other ways to reach us" className="space-y-3">
          <a href={`mailto:${CONTACT_EMAIL}`} className={cardCls}>
            <span className={`${iconCls} bg-[#0f172a] text-white`}>
              <Mail className="h-5 w-5" />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-[color:var(--fg)]">Email</span>
              <span className="block break-all text-sm text-[color:var(--muted)]">{CONTACT_EMAIL}</span>
            </span>
          </a>
          <a href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer" className={cardCls}>
            <span className={`${iconCls} bg-[#25D366] text-white`}>
              <MessageCircle className="h-5 w-5" />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-[color:var(--fg)]">WhatsApp</span>
              <span className="block text-sm text-[color:var(--muted)]">Chat with {SITE.creator}</span>
            </span>
          </a>
          <p className="px-1 pt-2 text-sm leading-relaxed text-[color:var(--muted)]">
            Reporting a bug? A screenshot helps, and you can send one by email or WhatsApp. Please don&apos;t send the video itself
            unless we ask.
          </p>
        </aside>
      </div>
    </div>
  );
}
