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
    <main className="flex min-h-screen flex-col items-center justify-center px-6 py-16">
      <div className="w-full max-w-3xl space-y-10">
        <header className="space-y-4">
          <p className="inline-flex items-center rounded-full border border-zinc-200 bg-white px-3 py-1 text-xs font-medium tracking-wide text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
            Personal AI Knowledge Management
          </p>
          <h1 className="text-4xl font-semibold tracking-tight text-zinc-950 sm:text-5xl dark:text-zinc-50">
            Second Brain
          </h1>
          <p className="max-w-2xl text-base leading-relaxed text-zinc-600 sm:text-lg dark:text-zinc-400">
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
              className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900/60"
            >
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                {pillar.title}
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
                {pillar.description}
              </p>
            </div>
          ))}
        </section>

        <footer className="border-t border-zinc-200 pt-6 text-xs text-zinc-500 dark:border-zinc-800 dark:text-zinc-500">
          Foundation initialized. Core features will be built incrementally.
        </footer>
      </div>
    </main>
  );
}
