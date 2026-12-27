import Link from "next/link";
import { BrandLogo } from "@/components/ui/brand-mark";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { RecoveryHashRedirect } from "@/features/auth/components/recovery-hash-redirect";

const FOLIO_INDEX = [
  {
    code: "01",
    tag: "PDF Archive",
    accent:
      "bg-[var(--bg-periwinkle)] text-[var(--accent-cobalt-ink)]",
    title: "Private storage & page extraction",
    meta: "Signed URLs · unpdf · 768d embeddings",
  },
  {
    code: "02",
    tag: "Notes Studio",
    accent:
      "bg-[var(--accent-citrus)] text-[#17243A]",
    title: "Markdown, KaTeX & optimistic autosave",
    meta: "Write / Split / Preview · tags · pinning",
  },
  {
    code: "03",
    tag: "Grounded RAG",
    accent:
      "bg-[var(--accent-vermilion-soft)] text-[var(--accent-vermilion-ink)]",
    title: "Semantic retrieval with page citations",
    meta: "pgvector HNSW · RLS isolated · source links",
  },
] as const;

const PILLARS = [
  {
    numeral: "I.",
    title: "Capture",
    description:
      "Save fleeting thoughts, structured Markdown notes, and private PDFs in one calm research workspace.",
  },
  {
    numeral: "II.",
    title: "Organize",
    description:
      "Tag, pin, and index knowledge flexibly across topics without fighting rigid folder hierarchies.",
  },
  {
    numeral: "III.",
    title: "Synthesize",
    description:
      "Run vector search across sources and ask natural-language questions backed by exact page and note citations.",
  },
] as const;

export default function Home() {
  return (
    <main className="flex min-h-screen flex-col bg-[var(--bg-canvas)] text-[var(--text-ink)]">
      <RecoveryHashRedirect />

      {/* Masthead */}
      <div className="mx-auto w-full max-w-5xl px-5 pt-7 sm:px-8 sm:pt-10">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-hairline)] pb-6">
          <Link
            href="/"
            aria-label="Second Brain home"
            className="rounded-md px-1 py-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-canvas)]"
          >
            <BrandLogo size="md" subtitle="research archive" />
          </Link>

          <nav
            aria-label="Account navigation"
            className="flex flex-wrap items-center gap-2 sm:gap-3"
          >
            <ThemeToggle compact />
            <Link
              href="/login"
              className="rounded-md px-3 py-1.5 text-xs font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-surface-muted)] hover:text-[var(--text-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]"
            >
              Sign in
            </Link>
            <Link
              href="/signup"
              className="rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-ink)] transition-colors hover:border-[var(--accent-cobalt)] hover:bg-[var(--bg-periwinkle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]"
            >
              Create account
            </Link>
            <Link
              href="/dashboard"
              className="rounded-md bg-[var(--accent-cobalt)] px-3.5 py-1.5 text-xs font-medium text-[#FDFBF7] transition-colors hover:bg-[var(--accent-cobalt-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-canvas)]"
            >
              Dashboard
            </Link>
          </nav>
        </header>
      </div>

      {/* Editorial Hero on Warm Paper */}
      <section className="mx-auto grid w-full max-w-5xl flex-1 items-center gap-12 px-5 py-12 sm:px-8 sm:py-16 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)] lg:gap-16 lg:py-20">
        <div className="space-y-7">
          <p className="inline-flex items-center gap-2 font-mono text-[11px] font-medium uppercase tracking-[0.16em] text-[var(--text-muted)]">
            <span
              aria-hidden="true"
              className="inline-block h-1.5 w-1.5 rounded-full bg-[var(--accent-vermilion)]"
            />
            <span>Personal AI Knowledge Management</span>
          </p>

          <h1 className="font-serif text-4xl font-medium leading-[1.05] tracking-tight text-[var(--text-ink)] sm:text-5xl lg:text-[3.6rem]">
            Second Brain
            <span className="mt-3 block font-serif text-2xl font-normal italic leading-[1.25] text-[var(--text-muted)] sm:text-[1.95rem]">
              An editorial archive for PDFs, notes, and grounded synthesis.
            </span>
          </h1>

          <p className="max-w-lg text-base leading-relaxed text-[var(--text-muted)] sm:text-[17px]">
            Capture research notes in Markdown, preserve private PDFs page by
            page, retrieve ideas by meaning, and query your own archive with
            verifiable citations.
          </p>

          <div className="flex flex-wrap items-center gap-4 pt-2">
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-2.5 rounded-md bg-[var(--accent-cobalt)] px-5 py-3 text-sm font-medium text-[#FDFBF7] transition-colors hover:bg-[var(--accent-cobalt-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-canvas)]"
            >
              <span>Open workspace</span>
              <span aria-hidden="true">→</span>
            </Link>
            <Link
              href="/signup"
              className="inline-flex items-center px-1 py-2 text-sm font-medium text-[var(--text-ink)] underline decoration-[var(--border-strong)] underline-offset-4 transition-colors hover:text-[var(--accent-cobalt-ink)] hover:decoration-[var(--accent-cobalt)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]"
            >
              Create free archive
            </Link>
          </div>
        </div>

        {/* Minimal Archival Index Ledger (no heavy enclosing border clutter) */}
        <div className="border-t-2 border-[var(--text-ink)] bg-[var(--bg-surface)] px-6 py-5">
          <div className="flex items-center justify-between pb-4">
            <span className="font-mono text-[10px] font-medium uppercase tracking-[0.16em] text-[var(--text-subtle)]">
              Workspace Index
            </span>
            <span className="rounded bg-[var(--accent-citrus)] px-2 py-0.5 font-mono text-[10px] font-medium text-[#17243A]">
              RLS Verified
            </span>
          </div>

          <ol className="divide-y divide-[var(--border-hairline)]">
            {FOLIO_INDEX.map((entry) => (
              <li key={entry.code} className="space-y-1.5 py-4 first:pt-2 last:pb-1">
                <div className="flex items-center justify-between gap-3">
                  <span className="font-mono text-[11px] font-medium text-[var(--text-subtle)]">
                    {entry.code}
                  </span>
                  <span
                    className={`rounded px-2 py-0.5 font-mono text-[10px] font-medium ${entry.accent}`}
                  >
                    {entry.tag}
                  </span>
                </div>
                <p className="font-serif text-base font-medium text-[var(--text-ink)]">
                  {entry.title}
                </p>
                <p className="font-mono text-[11px] text-[var(--text-subtle)]">
                  {entry.meta}
                </p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Subtle Tonal Contrast Band (Linen) for Core Capabilities */}
      <section
        aria-label="Core capabilities"
        className="border-y border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] py-10 sm:py-12"
      >
        <div className="mx-auto grid w-full max-w-5xl gap-8 px-5 sm:grid-cols-3 sm:px-8">
          {PILLARS.map((pillar) => (
            <div key={pillar.title} className="space-y-2">
              <div className="flex items-baseline gap-2">
                <span className="font-serif text-sm italic text-[var(--accent-cobalt)]">
                  {pillar.numeral}
                </span>
                <h2 className="font-serif text-lg font-medium text-[var(--text-ink)]">
                  {pillar.title}
                </h2>
              </div>
              <p className="text-sm leading-relaxed text-[var(--text-muted)]">
                {pillar.description}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Quiet Footer */}
      <footer className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-2 px-5 py-6 font-mono text-[11px] text-[var(--text-subtle)] sm:px-8">
        <span>
          Private PDF storage · Markdown notes · pgvector search · Citation-backed RAG
        </span>
        <span>PostgreSQL RLS &amp; Gemini</span>
      </footer>
    </main>
  );
}
