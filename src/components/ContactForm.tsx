"use client";

import { useRef, useState, type FormEvent } from "react";
import { CheckCircle2, Loader2, Send } from "lucide-react";
import { CONTACT_EMAIL } from "@/components/ContactLinks";

/**
 * Saves a message to contact/{id} in Firestore (project codelove-analytics). Visitors can only add one;
 * reading them needs the owner's login: admin.codelove.in → Inbox → Contact.
 */
const PROJECT = "codelove-analytics";
const API_KEY = "AIzaSyDxvgBOnJBPpUNgoYk_8Dpk85ahxMrqv5I";
const COMMIT_URL = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents:commit?key=${API_KEY}`;
const SITE_HOST = "videocut.codelove.in";

const TOPICS = ["Question", "Bug report", "Feature idea", "Business", "Other"] as const;
const MAX_MESSAGE = 3000;
// Same check as firestore.rules, so a bad address is caught here and not refused by the server.
const EMAIL_OK = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

type Errors = { name?: string; email?: string; message?: string; form?: string };

const inputCls =
  "mt-2 block w-full rounded-xl border bg-[color:var(--card)] px-3.5 py-2.5 text-base text-[color:var(--fg)] outline-none transition-colors placeholder:text-[color:var(--subtle)] focus:border-[color:var(--fg)] sm:text-sm";

export function ContactForm() {
  const [topic, setTopic] = useState<string>(TOPICS[0]);
  const [errors, setErrors] = useState<Errors>({});
  const [sending, setSending] = useState(false);
  const [sentTo, setSentTo] = useState("");
  const [length, setLength] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (sending) return;
    const data = new FormData(e.currentTarget);
    const read = (key: string) => String(data.get(key) ?? "").trim();
    const name = read("name");
    const email = read("email");
    const message = read("message");

    const found: Errors = {};
    if (!name) found.name = "Enter your name.";
    if (!EMAIL_OK.test(email)) found.email = "Enter a valid email so we can reply.";
    if (message.length < 5) found.message = "Write a short message.";
    setErrors(found);
    const firstBad = (["name", "email", "message"] as const).find((k) => found[k]);
    if (firstBad) {
      formRef.current?.querySelector<HTMLElement>(`[name="${firstBad}"]`)?.focus();
      return;
    }
    // Hidden field: people never see it, form-filling bots do.
    if (read("website")) {
      setSentTo(email);
      return;
    }

    setSending(true);
    try {
      const id = `c_${crypto.randomUUID().replace(/-/g, "")}`;
      const res = await fetch(COMMIT_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          writes: [
            {
              update: {
                name: `projects/${PROJECT}/databases/(default)/documents/contact/${id}`,
                fields: {
                  site: { stringValue: SITE_HOST },
                  name: { stringValue: name },
                  email: { stringValue: email },
                  topic: { stringValue: topic },
                  message: { stringValue: message },
                  status: { stringValue: "new" },
                },
              },
              currentDocument: { exists: false },
              updateTransforms: [{ fieldPath: "createdAt", setToServerValue: "REQUEST_TIME" }],
            },
          ],
        }),
      });
      if (!res.ok) throw new Error(String(res.status));
      setSentTo(email);
    } catch {
      setErrors({ form: `Your message was not sent. Try again, or email ${CONTACT_EMAIL}.` });
    } finally {
      setSending(false);
    }
  }

  if (sentTo) {
    return (
      <div className="panel p-6 sm:p-8" role="status">
        <CheckCircle2 className="h-9 w-9 text-emerald-500" />
        <h2 className="mt-4 font-display text-2xl font-bold tracking-tight text-[color:var(--fg)]">Message sent</h2>
        <p className="mt-2 text-sm leading-relaxed text-[color:var(--muted)]">
          Thanks for writing. The reply will come to <b className="break-all text-[color:var(--fg)]">{sentTo}</b>.
        </p>
        <button
          type="button"
          className="btn btn-secondary mt-6 h-10 px-4 text-sm"
          onClick={() => {
            setSentTo("");
            setErrors({});
            setLength(0);
          }}
        >
          Send another message
        </button>
      </div>
    );
  }

  const border = (bad?: string) => (bad ? "border-red-500" : "border-[color:var(--border-strong)]");
  const errorText = (id: string, text?: string) =>
    text ? (
      <p id={id} className="mt-1.5 text-sm text-red-600">
        {text}
      </p>
    ) : null;

  return (
    <form ref={formRef} onSubmit={handleSubmit} noValidate className="panel p-5 sm:p-8">
      <div className="grid gap-5 sm:grid-cols-2">
        <label className="block text-sm font-semibold text-[color:var(--fg)]">
          Name
          <input
            name="name"
            autoComplete="name"
            maxLength={60}
            className={`${inputCls} font-normal ${border(errors.name)}`}
            aria-invalid={!!errors.name}
            aria-describedby={errors.name ? "contact-name-error" : undefined}
          />
          {errorText("contact-name-error", errors.name)}
        </label>
        <label className="block text-sm font-semibold text-[color:var(--fg)]">
          Email
          <input
            name="email"
            type="email"
            autoComplete="email"
            maxLength={120}
            placeholder="you@example.com"
            className={`${inputCls} font-normal ${border(errors.email)}`}
            aria-invalid={!!errors.email}
            aria-describedby={errors.email ? "contact-email-error" : undefined}
          />
          {errorText("contact-email-error", errors.email)}
        </label>
      </div>

      <fieldset className="mt-6">
        <legend className="text-sm font-semibold text-[color:var(--fg)]">What is it about?</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {TOPICS.map((t) => (
            <label
              key={t}
              className={`cursor-pointer rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[color:var(--fg)] ${
                topic === t
                  ? "border-[#0f172a] bg-[#0f172a] text-white"
                  : "border-[color:var(--border-strong)] text-[color:var(--muted)] hover:text-[color:var(--fg)]"
              }`}
            >
              <input
                type="radio"
                name="topic"
                value={t}
                checked={topic === t}
                onChange={() => setTopic(t)}
                className="sr-only"
              />
              {t}
            </label>
          ))}
        </div>
      </fieldset>

      <label className="mt-6 block text-sm font-semibold text-[color:var(--fg)]">
        Message
        <textarea
          name="message"
          rows={7}
          maxLength={MAX_MESSAGE}
          onChange={(e) => setLength(e.target.value.length)}
          placeholder={
            topic === "Bug report" ? "What happened? Add your browser, device and video format (MP4, MKV, MOV…)." : "Write your message"
          }
          className={`${inputCls} resize-y font-normal leading-relaxed ${border(errors.message)}`}
          aria-invalid={!!errors.message}
          aria-describedby={errors.message ? "contact-message-error" : undefined}
        />
        {errorText("contact-message-error", errors.message)}
      </label>
      {length > MAX_MESSAGE - 300 ? (
        <p className="mt-1.5 text-right text-xs text-[color:var(--muted)]">
          {length} / {MAX_MESSAGE}
        </p>
      ) : null}

      <div className="hidden" aria-hidden="true">
        <input name="website" tabIndex={-1} autoComplete="off" />
      </div>

      {errors.form ? (
        <p role="alert" className="mt-5 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">
          {errors.form}
        </p>
      ) : null}

      <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-3">
        <button
          type="submit"
          disabled={sending}
          className="btn h-11 w-full bg-[#0f172a] px-6 text-sm text-white hover:bg-[#1e293b] sm:w-auto"
        >
          {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          {sending ? "Sending…" : "Send message"}
        </button>
        <p className="text-xs text-[color:var(--muted)]">Your email is used only to reply to you.</p>
      </div>
    </form>
  );
}
