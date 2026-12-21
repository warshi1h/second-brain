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
        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-400">
          <TagIcon className="h-3.5 w-3.5 text-zinc-500" />
          <span>Tags</span>
        </span>

        {tags.map((tag) => (
          <span
            key={tag}
            className="inline-flex items-center gap-1 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-0.5 text-[11px] font-medium text-indigo-200"
          >
            <span>#{tag}</span>
            <button
              type="button"
              disabled={disabled}
              onClick={() => removeTag(tag)}
              aria-label={`Remove tag ${tag}`}
              className="rounded-full p-0.5 text-indigo-300/80 transition-colors hover:bg-indigo-500/20 hover:text-white disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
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
              className="w-36 rounded-md border border-zinc-800 bg-zinc-950 px-2 py-0.5 text-[11px] text-zinc-200 placeholder:text-zinc-500 focus:border-indigo-500/60 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 disabled:opacity-50"
            />
          </div>
        ) : (
          <span className="text-[11px] text-zinc-500">
            Max {NOTE_MAX_TAGS} tags
          </span>
        )}
      </div>

      {tagError ? (
        <p role="alert" className="text-[11px] text-rose-300">
          {tagError}
        </p>
      ) : null}
    </div>
  );
}
