"use client";

import { useState, type KeyboardEvent } from "react";
import { CloseIcon, TagIcon } from "@/components/ui/icons";
import {
  NOTE_MAX_TAGS,
  NOTE_TAG_MAX_LENGTH,
} from "@/lib/notes/constants";
import { validateNoteTags } from "@/lib/notes/validation";

interface NoteTagsInputProps {
  readonly tags: readonly string[];
  readonly disabled?: boolean;
  readonly onChangeTags: (nextTags: readonly string[]) => void;
}

export function NoteTagsInput({
  tags,
  disabled = false,
  onChangeTags,
}: NoteTagsInputProps) {
  const [inputValue, setInputValue] = useState("");
  const [tagError, setTagError] = useState<string | null>(null);

  const commitPendingTag = () => {
    const trimmed = inputValue.trim();
    if (trimmed.length === 0) {
      setInputValue("");
      setTagError(null);
      return;
    }

    const candidateTags = trimmed
      .split(",")
      .map((item) => item.trim())
      .filter((item) => item.length > 0);

    const validated = validateNoteTags([...tags, ...candidateTags], {
      allowDefaultEmpty: false,
    });

    if (!validated.ok) {
      setTagError(validated.error);
      return;
    }

    setTagError(null);
    setInputValue("");
    onChangeTags(validated.data);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" || event.key === ",") {
      event.preventDefault();
      commitPendingTag();
      return;
    }

    if (event.key === "Backspace" && inputValue.length === 0 && tags.length > 0) {
      event.preventDefault();
      setTagError(null);
      onChangeTags(tags.slice(0, -1));
    }
  };

  const removeTag = (target: string) => {
    setTagError(null);
    onChangeTags(tags.filter((tag) => tag !== target));
  };

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-[var(--text-subtle)]">
          <TagIcon className="h-3.5 w-3.5" />
          <span>Tags</span>
        </span>

        {tags.map((tag) => (
          <span
            key={tag}
            className="inline-flex items-center gap-1 rounded border border-[var(--status-info-border)] bg-[var(--bg-periwinkle)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--accent-cobalt-ink)]"
          >
            <span>#{tag}</span>
            <button
              type="button"
              disabled={disabled}
              onClick={() => removeTag(tag)}
              aria-label={`Remove tag ${tag}`}
              className="rounded p-0.5 opacity-75 transition-opacity hover:opacity-100 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]"
            >
              <CloseIcon className="h-2.5 w-2.5" />
            </button>
          </span>
        ))}

        {tags.length < NOTE_MAX_TAGS ? (
          <div className="inline-flex items-center gap-1">
            <label htmlFor="note-tag-input" className="sr-only">
              Add note tag
            </label>
            <input
              id="note-tag-input"
              type="text"
              value={inputValue}
              disabled={disabled}
              maxLength={NOTE_TAG_MAX_LENGTH * NOTE_MAX_TAGS}
              onChange={(event) => {
                setInputValue(event.target.value);
                if (tagError) {
                  setTagError(null);
                }
              }}
              onKeyDown={handleKeyDown}
              onBlur={() => {
                if (inputValue.trim().length > 0) {
                  commitPendingTag();
                }
              }}
              placeholder="Add tag + Enter..."
              className="w-36 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-ink)] placeholder:text-[var(--text-subtle)] focus:border-[var(--accent-cobalt)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-cobalt)]/25 disabled:opacity-50"
            />
          </div>
        ) : (
          <span className="font-mono text-[11px] text-[var(--text-subtle)]">
            Max {NOTE_MAX_TAGS} tags
          </span>
        )}
      </div>

      {tagError ? (
        <p
          role="alert"
          className="text-[11px] font-medium text-[var(--status-error-text)]"
        >
          {tagError}
        </p>
      ) : null}
    </div>
  );
}
