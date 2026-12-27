"use client";

import {
  Children,
  isValidElement,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import {
  normalizeMathDelimiters,
  sanitizeMarkdownLinkHref,
} from "@/lib/chat/markdown";

interface MarkdownRendererProps {
  readonly content: string;
  readonly className?: string;
}

const LANGUAGE_CLASS_REGEX = /\blanguage-([a-z0-9_+-]+)\b/i;

function extractTextFromReactNode(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") {
    return String(node);
  }

  if (Array.isArray(node)) {
    return node.map(extractTextFromReactNode).join("");
  }

  if (isValidElement<{ readonly children?: ReactNode }>(node)) {
    return extractTextFromReactNode(node.props.children);
  }

  return "";
}

function extractCodeLanguage(children: ReactNode): string | null {
  const childArray = Children.toArray(children);
  for (const child of childArray) {
    if (isValidElement<{ readonly className?: unknown }>(child)) {
      const className = child.props.className;
      if (typeof className === "string") {
        const match = LANGUAGE_CLASS_REGEX.exec(className);
        if (match && match[1]) {
          const lang = match[1].toLowerCase();
          return lang === "math" ? null : lang;
        }
      }
    }
  }
  return null;
}

function FencedCodeBlock({ children }: { readonly children: ReactNode }) {
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "failed">(
    "idle",
  );
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (resetTimerRef.current !== null) {
        clearTimeout(resetTimerRef.current);
      }
    };
  }, []);

  const codeText = extractTextFromReactNode(children).replace(/\n$/, "");
  const language = extractCodeLanguage(children);

  const handleCopyCode = async () => {
    if (!codeText) {
      return;
    }

    if (resetTimerRef.current !== null) {
      clearTimeout(resetTimerRef.current);
    }

    try {
      await navigator.clipboard.writeText(codeText);
      setCopyStatus("copied");
    } catch {
      setCopyStatus("failed");
    }

    resetTimerRef.current = setTimeout(() => {
      setCopyStatus("idle");
      resetTimerRef.current = null;
    }, 2_000);
  };

  return (
    <div className="my-3.5 overflow-hidden rounded-md border border-[var(--code-frame-border)] bg-[var(--code-frame-bg)]">
      <div className="flex items-center justify-between gap-2 border-b border-[var(--code-frame-border)] bg-[var(--code-frame-bar)] px-3 py-1.5">
        <span className="font-mono text-[11px] font-medium uppercase tracking-wider text-[#C2CAD8]">
          {language ?? "code"}
        </span>

        <button
          type="button"
          disabled={!codeText}
          onClick={() => void handleCopyCode()}
          aria-label={
            copyStatus === "copied"
              ? "Code copied to clipboard"
              : copyStatus === "failed"
                ? "Failed to copy code"
                : "Copy code to clipboard"
          }
          className="rounded border border-[#374E75] bg-[#121D30] px-2 py-0.5 font-mono text-[11px] font-medium text-[#F6F2E9] transition-colors hover:border-[#DCEB85] hover:text-[#DCEB85] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5778F8]"
        >
          {copyStatus === "copied"
            ? "Copied"
            : copyStatus === "failed"
              ? "Copy failed"
              : "Copy"}
        </button>
      </div>

      <pre className="overflow-x-auto p-3.5 font-mono text-xs leading-relaxed text-[var(--code-frame-text)] [&_code]:rounded-none [&_code]:border-0 [&_code]:bg-transparent [&_code]:p-0 [&_code]:font-mono [&_code]:text-inherit">
        {children}
      </pre>
    </div>
  );
}

const MARKDOWN_COMPONENTS: Components = {
  h1: ({ children }) => (
    <h1 className="mt-5 mb-2.5 font-serif text-lg font-semibold tracking-tight text-[var(--text-ink)] first:mt-0 sm:text-xl">
      {children}
    </h1>
  ),
  h2: ({ children }) => (
    <h2 className="mt-4 mb-2 font-serif text-base font-semibold tracking-tight text-[var(--text-ink)] first:mt-0 sm:text-lg">
      {children}
    </h2>
  ),
  h3: ({ children }) => (
    <h3 className="mt-3.5 mb-1.5 text-sm font-semibold text-[var(--text-ink)] first:mt-0">
      {children}
    </h3>
  ),
  h4: ({ children }) => (
    <h4 className="mt-3 mb-1 text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)] first:mt-0 sm:text-sm">
      {children}
    </h4>
  ),
  p: ({ children }) => (
    <p className="my-2.5 leading-relaxed text-[var(--text-ink)] first:mt-0 last:mb-0">
      {children}
    </p>
  ),
  strong: ({ children }) => (
    <strong className="font-semibold text-[var(--text-ink)]">{children}</strong>
  ),
  em: ({ children }) => (
    <em className="italic text-[var(--text-muted)]">{children}</em>
  ),
  ul: ({ children }) => (
    <ul className="my-2.5 list-disc space-y-1.5 pl-5 text-[var(--text-ink)] first:mt-0 last:mb-0 [&_ol]:my-1 [&_ul]:my-1">
      {children}
    </ul>
  ),
  ol: ({ children }) => (
    <ol className="my-2.5 list-decimal space-y-1.5 pl-5 text-[var(--text-ink)] first:mt-0 last:mb-0 [&_ol]:my-1 [&_ul]:my-1">
      {children}
    </ol>
  ),
  li: ({ children }) => <li className="leading-relaxed">{children}</li>,
  blockquote: ({ children }) => (
    <blockquote className="my-3 border-l-2 border-[var(--accent-cobalt)] bg-[var(--bg-surface-muted)] py-1.5 pl-3.5 pr-3 text-[var(--text-muted)] first:mt-0 last:mb-0">
      {children}
    </blockquote>
  ),
  hr: () => <hr className="my-4 border-[var(--border-hairline)]" />,
  table: ({ children }) => (
    <div className="my-3.5 w-full overflow-x-auto rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
      <table className="w-full border-collapse text-left text-xs sm:text-sm">
        {children}
      </table>
    </div>
  ),
  thead: ({ children }) => (
    <thead className="border-b border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--text-ink)]">
      {children}
    </thead>
  ),
  tbody: ({ children }) => (
    <tbody className="divide-y divide-[var(--border-hairline)]">{children}</tbody>
  ),
  tr: ({ children }) => (
    <tr className="transition-colors hover:bg-[var(--bg-surface-muted)]/60">
      {children}
    </tr>
  ),
  th: ({ children }) => (
    <th className="whitespace-nowrap px-3 py-2 text-xs font-semibold text-[var(--text-ink)]">
      {children}
    </th>
  ),
  td: ({ children }) => (
    <td className="px-3 py-2 align-top text-xs text-[var(--text-muted)]">
      {children}
    </td>
  ),
  pre: ({ children }) => <FencedCodeBlock>{children}</FencedCodeBlock>,
  code: ({ className, children }) => (
    <code
      className={`rounded border border-[var(--inline-code-border)] bg-[var(--inline-code-bg)] px-1.5 py-0.5 font-mono text-[0.88em] text-[var(--inline-code-text)] ${
        className ?? ""
      }`}
    >
      {children}
    </code>
  ),
  a: ({ href, children }) => {
    const safeHref = sanitizeMarkdownLinkHref(href);
    if (!safeHref) {
      return (
        <span className="text-[var(--text-muted)] underline decoration-[var(--border-strong)] decoration-dotted underline-offset-2">
          {children}
        </span>
      );
    }

    const isExternal =
      safeHref.startsWith("http://") || safeHref.startsWith("https://");

    return (
      <a
        href={safeHref}
        target={isExternal ? "_blank" : undefined}
        rel={isExternal ? "noopener noreferrer nofollow" : undefined}
        className="font-medium text-[var(--accent-cobalt-ink)] underline decoration-[var(--accent-cobalt)]/45 underline-offset-2 transition-colors hover:decoration-[var(--accent-cobalt)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]"
      >
        {children}
      </a>
    );
  },
};

export function MarkdownRenderer({
  content,
  className = "",
}: MarkdownRendererProps) {
  const normalizedContent = useMemo(
    () => normalizeMathDelimiters(content),
    [content],
  );

  return (
    <div
      className={`markdown-prose chat-markdown min-w-0 max-w-full overflow-x-hidden break-words text-sm leading-relaxed text-[var(--text-ink)] ${className}`}
    >
      <ReactMarkdown
        skipHtml
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[
          rehypeKatex,
          [rehypeHighlight, { ignoreMissing: true }],
        ]}
        components={MARKDOWN_COMPONENTS}
      >
        {normalizedContent}
      </ReactMarkdown>
    </div>
  );
}
