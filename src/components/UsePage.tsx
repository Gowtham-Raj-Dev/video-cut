import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { JsonLd } from "@/components/JsonLd";
import { homeJsonLd } from "@/lib/seo";
import { OG_IMAGE } from "@/lib/site";
import { getUsePage, USE_PAGES } from "@/lib/use-pages";

export function usePageMeta(slug: string): Metadata {
  const { title, description } = getUsePage(slug);
  const url = `/${slug}/`;
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: url },
    openGraph: {
      type: "website",
      url,
      title,
      description,
      images: [{ url: OG_IMAGE.url, width: OG_IMAGE.width, height: OG_IMAGE.height, alt: OG_IMAGE.alt }],
    },
    twitter: { card: "summary_large_image", title, description, images: [{ url: OG_IMAGE.url, alt: OG_IMAGE.alt }] },
  };
}

const h2Cls = "font-display text-[22px] sm:text-[26px] font-bold tracking-tight text-[color:var(--fg)]";
const pCls = "text-[15px] leading-relaxed text-[color:var(--muted)]";

/** One search-phrase page: the job, exact steps in /cutter/, honest limits and an FAQ. */
export function UsePage({ slug }: { slug: string }) {
  const page = getUsePage(slug);
  return (
    <article className="site-chrome mx-auto w-full max-w-3xl py-12 sm:py-20">
      <JsonLd
        data={homeJsonLd({ pageName: page.h1, pageDescription: page.description, path: `/${slug}/`, breadcrumbName: page.label, faqs: page.faqs })}
      />
      <nav aria-label="Breadcrumb" className="text-xs text-[color:var(--muted)]">
        <Link href="/" className="hover:text-[color:var(--fg)]">
          Video Cut
        </Link>
        <span className="mx-1.5">/</span>
        <span>{page.label}</span>
      </nav>
      <h1 className="mt-4 font-display text-[32px] sm:text-5xl font-bold leading-[1.1] tracking-[-0.03em] text-[color:var(--fg)]">{page.h1}</h1>
      <p className="mt-5 text-base sm:text-lg leading-relaxed text-[color:var(--muted)]">{page.intro}</p>
      <Link
        href="/cutter/"
        className="mt-7 h-12 px-7 rounded-2xl bg-[#0f172a] hover:bg-[#1e293b] text-white text-[15px] font-semibold inline-flex items-center justify-center gap-2 transition-colors"
      >
        Open Video Cut <ArrowRight className="w-4 h-4" />
      </Link>

      <section className="mt-14">
        <h2 className={h2Cls}>How to do it</h2>
        <ol className="mt-5 list-decimal space-y-3 pl-5">
          {page.steps.map((s) => (
            <li key={s} className={`${pCls} pl-1`}>
              {s}
            </li>
          ))}
        </ol>
      </section>

      {page.sections.map((s) => (
        <section key={s.h2} className="mt-12">
          <h2 className={h2Cls}>{s.h2}</h2>
          {s.p.map((p) => (
            <p key={p} className={`mt-3 ${pCls}`}>
              {p}
            </p>
          ))}
        </section>
      ))}

      <section className="mt-12">
        <h2 className={h2Cls}>Questions</h2>
        <dl className="mt-5 divide-y divide-[color:var(--border)] border-y border-[color:var(--border)]">
          {page.faqs.map((f) => (
            <div key={f.q} className="py-5">
              <dt className="font-display text-[16px] font-semibold text-[color:var(--fg)]">{f.q}</dt>
              <dd className={`mt-2 ${pCls}`}>{f.a}</dd>
            </div>
          ))}
        </dl>
      </section>

      <nav aria-label="Related" className="mt-12">
        <h2 className={h2Cls}>Related</h2>
        <ul className="mt-4 flex flex-wrap gap-2.5">
          {page.related.map((r) => (
            <li key={r}>
              <Link href={`/${r}/`} className="chip hover:text-[color:var(--fg)]">
                {getUsePage(r).label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </article>
  );
}

/** Home page links to every use page. */
export function PopularUses() {
  return (
    <section id="popular" className="relative z-10 py-16 sm:py-20 border-t border-[color:var(--border)]">
      <h2 className="text-center font-display text-3xl sm:text-4xl font-bold tracking-tight text-[color:var(--fg)]">Popular uses</h2>
      <ul className="mx-auto mt-8 grid max-w-5xl gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {USE_PAGES.map((p) => (
          <li key={p.slug}>
            <Link
              href={`/${p.slug}/`}
              className="flex h-full items-center justify-between gap-2 rounded-2xl border border-[color:var(--border)] bg-white px-4 py-3.5 text-[14px] font-semibold text-[#0f172a] transition-colors hover:border-[#cbd5e1] hover:bg-[#f8fafc]"
            >
              {p.label}
              <ArrowRight className="w-4 h-4 shrink-0 text-[#64748b]" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
