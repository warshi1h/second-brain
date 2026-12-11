const ALLOWED_PROTOCOLS = new Set(["http:", "https:", "mailto:"]);
const CONTROL_CHAR_REGEX = /[\u0000-\u001f\u007f]/;
const FENCE_OPEN_REGEX = /^[ ]{0,3}(`{3,}|~{3,})/;

interface FenceState {
  readonly char: "`" | "~";
  readonly length: number;
}

function findLineEnd(input: string, startIndex: number): number {
  const newlineIndex = input.indexOf("\n", startIndex);
  return newlineIndex === -1 ? input.length : newlineIndex + 1;
}

function parseFenceOpener(line: string): FenceState | null {
  const match = FENCE_OPEN_REGEX.exec(line);
  if (!match || !match[1]) {
    return null;
  }

  const marker = match[1];
  const char = marker[0] === "~" ? "~" : "`";

  // CommonMark: backtick info strings cannot contain backtick characters.
  if (char === "`") {
    const restOfLine = line.slice(match[0].length);
    if (restOfLine.includes("`")) {
      return null;
    }
  }

  return { char, length: marker.length };
}

function isFenceCloser(line: string, fence: FenceState): boolean {
  const trimmedEnd = line.replace(/\r?\n$/, "");
  const leadingMatch = /^[ ]{0,3}(`+|~+)[ \t]*$/.exec(trimmedEnd);
  if (!leadingMatch || !leadingMatch[1]) {
    return false;
  }

  const marker = leadingMatch[1];
  return marker[0] === fence.char && marker.length >= fence.length;
}

function findInlineCodeSpanEnd(
  input: string,
  openIndex: number,
  tickCount: number,
): number | null {
  let i = openIndex + tickCount;
  while (i < input.length) {
    if (input[i] === "`") {
      let run = 0;
      while (i + run < input.length && input[i + run] === "`") {
        run += 1;
      }
      if (run === tickCount) {
        return i + run;
      }
      i += run;
      continue;
    }
    i += 1;
  }

  return null;
}

function findClosingMathDelimiter(
  input: string,
  contentStart: number,
  closeChar: ")" | "]",
  allowBlankLines: boolean,
): number | null {
  let i = contentStart;

  while (i < input.length) {
    const ch = input[i];

    // Never scan past a fenced code block opener on a new line.
    if (
      (i === 0 || input[i - 1] === "\n") &&
      parseFenceOpener(input.slice(i, findLineEnd(input, i))) !== null
    ) {
      return null;
    }

    if (!allowBlankLines && ch === "\n" && input[i + 1] === "\n") {
      return null;
    }

    if (ch === "\\") {
      const next = input[i + 1];
      if (next === undefined) {
        return null;
      }
      if (next === "\\") {
        i += 2;
        continue;
      }
      if (next === (closeChar === ")" ? "(" : "[")) {
        return null;
      }
      if (next === closeChar) {
        return i;
      }
      i += 2;
      continue;
    }

    i += 1;
  }

  return null;
}

/**
 * Predictably converts LaTeX `\(...\)` and `\[...\]` delimiters to `$...$` and
 * `$$...$$` for `remark-math` while leaving fenced code blocks, inline code spans,
 * and escaped backslashes untouched.
 */
export function normalizeMathDelimiters(markdown: string): string {
  if (markdown.length === 0) {
    return markdown;
  }

  const parts: string[] = [];
  let fence: FenceState | null = null;
  let i = 0;

  while (i < markdown.length) {
    const atLineStart = i === 0 || markdown[i - 1] === "\n";

    if (atLineStart) {
      const lineEnd = findLineEnd(markdown, i);
      const line = markdown.slice(i, lineEnd);

      if (fence !== null) {
        parts.push(line);
        if (isFenceCloser(line, fence)) {
          fence = null;
        }
        i = lineEnd;
        continue;
      }

      const openedFence = parseFenceOpener(line);
      if (openedFence !== null) {
        fence = openedFence;
        parts.push(line);
        i = lineEnd;
        continue;
      }
    }

    const ch = markdown[i];

    // Preserve CommonMark inline code spans untouched.
    if (ch === "`") {
      let tickCount = 0;
      while (i + tickCount < markdown.length && markdown[i + tickCount] === "`") {
        tickCount += 1;
      }

      const closeEnd = findInlineCodeSpanEnd(markdown, i, tickCount);
      if (closeEnd !== null) {
        parts.push(markdown.slice(i, closeEnd));
        i = closeEnd;
        continue;
      }

      parts.push(markdown.slice(i, i + tickCount));
      i += tickCount;
      continue;
    }

    if (ch === "\\") {
      const next = markdown[i + 1];
      if (next === undefined) {
        parts.push("\\");
        i += 1;
        continue;
      }

      // Escaped literal backslash: do not interpret `\\(` or `\\[` as math.
      if (next === "\\") {
        parts.push("\\\\");
        i += 2;
        continue;
      }

      if (next === "(" || next === "[") {
        const isDisplay = next === "[";
        const closeChar = isDisplay ? "]" : ")";
        const closeIndex = findClosingMathDelimiter(
          markdown,
          i + 2,
          closeChar,
          isDisplay,
        );

        if (closeIndex !== null) {
          const inner = markdown.slice(i + 2, closeIndex);
          if (inner.trim().length > 0) {
            if (isDisplay) {
              parts.push(`$$${inner}$$`);
            } else {
              parts.push(`$${inner.trim()}$`);
            }
            i = closeIndex + 2;
            continue;
          }
        }
      }

      parts.push(markdown.slice(i, i + 2));
      i += 2;
      continue;
    }

    parts.push(ch!);
    i += 1;
  }

  return parts.join("");
}

/**
 * Validates and normalizes Markdown link targets against a strict safe-URL allowlist
 * (`http:`, `https:`, `mailto:`, fragment links `#...`, and root-relative `/...` paths).
 * Rejects dangerous schemes (`javascript:`, `data:`, `vbscript:`), protocol-relative
 * URLs (`//...`), and malformed URLs by returning `undefined`.
 */
export function sanitizeMarkdownLinkHref(
  href: string | undefined,
): string | undefined {
  if (typeof href !== "string") {
    return undefined;
  }

  const trimmed = href.trim();
  if (trimmed.length === 0 || CONTROL_CHAR_REGEX.test(trimmed)) {
    return undefined;
  }

  if (
    trimmed.startsWith("//") ||
    trimmed.startsWith("/\\") ||
    trimmed.startsWith("\\")
  ) {
    return undefined;
  }

  if (trimmed.startsWith("#")) {
    return trimmed;
  }

  if (trimmed.startsWith("/")) {
    try {
      const resolved = new URL(trimmed, "https://secondbrain.invalid");
      if (
        resolved.origin !== "https://secondbrain.invalid" ||
        !resolved.pathname.startsWith("/")
      ) {
        return undefined;
      }
      return trimmed;
    } catch {
      return undefined;
    }
  }

  try {
    const parsed = new URL(trimmed);
    if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) {
      return undefined;
    }

    if (parsed.protocol === "mailto:") {
      const recipient = parsed.pathname.trim();
      if (recipient.length === 0 || recipient.startsWith("/")) {
        return undefined;
      }
      return parsed.toString();
    }

    if (!parsed.hostname) {
      return undefined;
    }

    return parsed.toString();
  } catch {
    return undefined;
  }
}
