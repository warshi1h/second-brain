import Link from "next/link";
import { RecoveryHashRedirect } from "@/features/auth/components/recovery-hash-redirect";

const PILLARS = [
  {
    title: "Capture",
    description:
      "Save fleeting thoughts, structured notes, and reference material in one calm workspace.",
  },
  {
    title: "Organize",
    description:
      "Connect ideas flexibly across topics without fighting rigid folder trees.",
  },
  {
    title: "Synthesize",
    description:
      "Surface relevant context and ask natural-language questions across your personal library.",
  },
] as const;

export default function Home() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-zinc-950 px-6 py-16 text-zinc-100">
      <RecoveryHashRedirect />
      <div className="w-full max-w-3xl space-y-10">
        <header className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="inline-flex items-center rounded-full border border-zinc-800 bg-zinc-900 px-3 py-1 text-xs font-medium tracking-wide text-zinc-400">
              Personal AI Knowledge Management
            </p>
            <nav aria-label="Account navigation" className="flex items-center gap-2">
              <Link
                href="/login"
                className="rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-300 transition-colors hover:border-zinc-700 hover:text-zinc-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
              >
                Sign in
              </Link>
              <Link
                href="/signup"
                className="rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-300 transition-colors hover:border-zinc-700 hover:text-zinc-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
              >
                Create account
              </Link>
              <Link
                href="/dashboard"
                className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-indigo-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
              >
                Dashboard
              </Link>
            </nav>
          </div>
          <h1 className="text-4xl font-semibold tracking-tight text-zinc-50 sm:text-5xl">
            Second Brain
          </h1>
          <p className="max-w-2xl text-base leading-relaxed text-zinc-400 sm:text-lg">
            A focused workspace to capture, organize, and query your personal
            knowledge with AI-assisted retrieval and synthesis.
          </p>
        </header>

        <section
          aria-label="Core capabilities"
          className="grid gap-4 sm:grid-cols-3"
        >
          {PILLARS.map((pillar) => (
            <div
              key={pillar.title}
              className="rounded-xl border border-zinc-800/80 bg-zinc-900/60 p-5"
            >
              <h2 className="text-sm font-semibold text-zinc-100">
                {pillar.title}
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-zinc-400">
                {pillar.description}
              </p>
            </div>
          ))}
        </section>

        <footer className="border-t border-zinc-800/80 pt-6 text-xs text-zinc-500">
          Private PDF storage, Markdown notes, pgvector semantic search, and citation-backed AI chat.
        </footer>
      </div>
    </main>
  );
}
