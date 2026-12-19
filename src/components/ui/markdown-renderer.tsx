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
    <div className="my-3 overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950">
      <div className="flex items-center justify-between gap-2 border-b border-zinc-800/80 bg-zinc-900/70 px-3 py-1.5">
        <span className="text-[11px] font-medium tracking-wide text-zinc-400">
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
          className="rounded border border-zinc-700/80 bg-zinc-950 px-2 py-0.5 text-[11px] font-medium text-zinc-300 transition-colors hover:border-zinc-600 hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
        >
          {copyStatus === "copied"
            ? "Copied"
            : copyStatus === "failed"
              ? "Copy failed"
              : "Copy"}
        </button>
      </div>

      <pre className="overflow-x-auto p-3.5 font-mono text-xs leading-relaxed text-zinc-100 [&_code]:rounded-none [&_code]:border-0 [&_code]:bg-transparent [&_code]:p-0 [&_code]:font-mono [&_code]:text-inherit">
        {children}
      </pre>
    </div>
  );
}

const MARKDOWN_COMPONENTS: Components = {
  h1: ({ children }) => (
    <h1 className="mt-4 mb-2 text-base font-semibold tracking-tight text-zinc-50 first:mt-0 sm:text-lg">
      {children}
    </h1>
  ),
  h2: ({ children }) => (
    <h2 className="mt-3.5 mb-2 text-sm font-semibold tracking-tight text-zinc-100 first:mt-0 sm:text-base">
      {children}
    </h2>
  ),
  h3: ({ children }) => (
    <h3 className="mt-3 mb-1.5 text-xs font-semibold text-zinc-100 first:mt-0 sm:text-sm">
      {children}
    </h3>
  ),
  h4: ({ children }) => (
    <h4 className="mt-2.5 mb-1 text-xs font-semibold text-zinc-200 first:mt-0 sm:text-sm">
      {children}
    </h4>
  ),
  p: ({ children }) => (
    <p className="my-2 leading-relaxed first:mt-0 last:mb-0">{children}</p>
  ),
  strong: ({ children }) => (
    <strong className="font-semibold text-zinc-50">{children}</strong>
  ),
  em: ({ children }) => <em className="italic text-zinc-200">{children}</em>,
  ul: ({ children }) => (
    <ul className="my-2 list-disc space-y-1 pl-5 first:mt-0 last:mb-0 [&_ol]:my-1 [&_ul]:my-1">
      {children}
    </ul>
  ),
  ol: ({ children }) => (
    <ol className="my-2 list-decimal space-y-1 pl-5 first:mt-0 last:mb-0 [&_ol]:my-1 [&_ul]:my-1">
      {children}
    </ol>
  ),
  li: ({ children }) => <li className="leading-relaxed">{children}</li>,
  blockquote: ({ children }) => (
    <blockquote className="my-2.5 border-l-2 border-indigo-500/60 bg-zinc-900/40 py-1 pl-3.5 pr-2 text-zinc-300 first:mt-0 last:mb-0">
      {children}
    </blockquote>
  ),
  hr: () => <hr className="my-3.5 border-zinc-800" />,
  table: ({ children }) => (
    <div className="my-3 w-full overflow-x-auto rounded-lg border border-zinc-800 bg-zinc-950/70">
      <table className="w-full border-collapse text-left text-xs sm:text-sm">
        {children}
      </table>
    </div>
  ),
  thead: ({ children }) => (
    <thead className="border-b border-zinc-800 bg-zinc-900/80 text-zinc-100">
      {children}
    </thead>
  ),
  tbody: ({ children }) => (
    <tbody className="divide-y divide-zinc-800/70">{children}</tbody>
  ),
  tr: ({ children }) => (
    <tr className="transition-colors hover:bg-zinc-900/40">{children}</tr>
  ),
  th: ({ children }) => (
    <th className="whitespace-nowrap px-3 py-2 text-xs font-semibold text-zinc-100">
      {children}
    </th>
  ),
  td: ({ children }) => (
    <td className="px-3 py-2 align-top text-xs text-zinc-300">{children}</td>
  ),
  pre: ({ children }) => <FencedCodeBlock>{children}</FencedCodeBlock>,
  code: ({ className, children }) => (
    <code
      className={`rounded border border-zinc-800 bg-zinc-900/90 px-1.5 py-0.5 font-mono text-[0.9em] text-indigo-200 ${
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
        <span className="text-zinc-300 underline decoration-zinc-600/80 decoration-dotted underline-offset-2">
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
        className="font-medium text-indigo-300 underline decoration-indigo-400/50 underline-offset-2 transition-colors hover:text-indigo-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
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

  if (normalizedContent.trim().length === 0) {
    return null;
  }

  return (
    <div
      className={`markdown-prose chat-markdown min-w-0 break-words text-xs leading-relaxed text-zinc-200 sm:text-sm ${className}`}
    >
      <ReactMarkdown
        skipHtml
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[
          [rehypeKatex, { strict: false }],
          [rehypeHighlight, { detect: false }],
        ]}
        urlTransform={(url) => sanitizeMarkdownLinkHref(url) ?? ""}
        components={MARKDOWN_COMPONENTS}
      >
        {normalizedContent}
      </ReactMarkdown>
    </div>
  );
}
