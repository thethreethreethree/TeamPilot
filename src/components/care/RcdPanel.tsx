"use client";

/**
 * RcdPanel — Raw Conversation Data at the bottom of the C.A.R.E app (founder build 2026-07-26).
 * Spec: docs/feature-specs/RCD-RAW-CONVERSATION-DATA.md.
 *
 * A collapsible bottom drawer that lists the conversations the C.A.R.E extension captured from
 * third-party channels (WhatsApp, Gmail, …) and, on open, shows the FULL raw content: every
 * message with its sender/role (attribution carried from the source — A39) and its media
 * (images as thumbnails, files/audio/video as links). Media is streamed from the private bucket
 * via short-lived signed URLs the detail route returns — never a public URL (PII).
 *
 * Renders in BOTH Standard and Expert mode (not gated) — the founder's requirement. Self-contained:
 * fetches its own data, so it can be mounted at the bottom of the web console or the mobile surface.
 * Degrades to an empty state when 0194 isn't applied yet (the read routes return []).
 */

import { useEffect, useRef, useState } from "react";
import { channelLabel, roleLabel, useRcd } from "@/components/care/rcd/useRcd";

/**
 * One captured image thumbnail with a load-failure fallback. A metadata-only image (row exists, bytes
 * never uploaded — a common outcome now that byte capture needs an opt-in host permission the user may
 * decline) yields either url:null (route already degrades to the placeholder) OR, if the signer signs a
 * path whose object is missing, a non-null signed URL that 404s. onError covers that second case so a
 * missing object shows the same "couldn't load" chip as url:null, never a broken-image icon (honest
 * degrade, not fabrication).
 */
function RcdImageThumb({ url, label, filename }: { url: string; label: string; filename: string }) {
  const [broken, setBroken] = useState(false);
  if (broken) {
    return (
      <span
        className="inline-flex items-center gap-1 rounded border border-default px-2 py-1 text-xs text-muted"
        title="Image couldn't be loaded (not yet synced)"
      >
        📎 {filename}
      </span>
    );
  }
  return (
    <a href={url} target="_blank" rel="noreferrer" title="Open full size">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={url}
        alt={label}
        onError={() => setBroken(true)}
        className="max-h-40 max-w-full rounded border border-default object-contain hover:opacity-90"
      />
    </a>
  );
}

export default function RcdPanel({ defaultOpen = false }: { defaultOpen?: boolean } = {}) {
  const { conversations, listLoaded, listError, loadList, selectedId, messages, detailLoading, detailError, openConversation, back } =
    useRcd();
  // defaultOpen=true on the dedicated /dashboard/care/rcd page (the panel IS the page there, so it
  // shouldn't start collapsed); defaults false so the legacy footer usage is unchanged.
  const [open, setOpen] = useState(defaultOpen);

  // Auto-reveal when captures exist so they're visible without hunting — but only ONCE PER SESSION, not
  // on every care-section entry (CareShell remounts each time), which would be intrusive for regular use.
  // The prominent count badge carries discoverability after that.
  const autoRevealed = useRef(false);
  useEffect(() => {
    if (listLoaded && !autoRevealed.current && conversations.length > 0) {
      autoRevealed.current = true;
      try {
        if (sessionStorage.getItem("rcd-revealed") !== "1") {
          sessionStorage.setItem("rcd-revealed", "1");
          setOpen(true);
        }
      } catch {
        setOpen(true); // sessionStorage unavailable → still reveal
      }
    }
  }, [listLoaded, conversations.length]);

  const hasData = listLoaded && conversations.length > 0;

  return (
    <div className={`border-t bg-base ${hasData ? "border-strong" : "border-default"}`}>
      {/* Collapsed bar — the "bottom part" handle. Prominent when captures exist so it's unmissable. */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between px-4 py-2.5 text-left hover:bg-surface focus:outline-none"
        aria-expanded={open}
      >
        <span
          className={`text-[11px] uppercase tracking-widest font-semibold ${
            hasData ? "text-primary" : "text-secondary"
          }`}
        >
          Raw Conversation Data
          {hasData ? (
            <span className="ml-2 inline-flex items-center justify-center rounded-full border border-strong px-1.5 text-[10px] normal-case tracking-normal text-primary">
              {conversations.length}
            </span>
          ) : null}
        </span>
        <span className={`text-xs ${hasData ? "text-primary" : "text-muted"}`} aria-hidden>
          {open ? "▾" : "▴"}
        </span>
      </button>

      {open && (
        <div className="max-h-[45vh] overflow-y-auto border-t border-default">
          <div className="flex justify-end px-3 py-1.5 border-b border-default">
            <button
              type="button"
              onClick={() => {
                back();
                void loadList(); // re-fetch directly (the mount effect only runs once)
              }}
              className="text-[11px] text-secondary hover:text-primary"
            >
              ↻ Refresh
            </button>
          </div>
          {!listLoaded ? (
            <p className="px-4 py-6 text-sm text-muted">Loading captured conversations…</p>
          ) : listError ? (
            <div role="alert" className="px-4 py-6 text-sm text-muted">
              <p>
                Couldn&apos;t load your captures — this is a temporary error (your session may have expired),
                not a sign they&apos;re missing. Your captured conversations are safe.
              </p>
              <button
                type="button"
                onClick={() => void loadList()}
                className="mt-2 inline-block text-secondary underline hover:text-primary"
              >
                Try again
              </button>
            </div>
          ) : conversations.length === 0 ? (
            <div className="px-4 py-6 text-sm text-muted">
              <p>
                No captured conversations yet. Use the C.A.R.E browser extension on a supported channel
                (WhatsApp, Gmail, …) and choose “Capture conversation” to bring the full thread —
                text and media — here.
              </p>
              <a
                href="/extension/download"
                className="mt-2 inline-block text-secondary underline hover:text-primary"
              >
                Get the browser extension →
              </a>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-[minmax(0,15rem)_1fr]">
              {/* Capture list */}
              <ul className="border-b md:border-b-0 md:border-r border-default divide-y divide-default">
                {conversations.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => openConversation(c.id)}
                      className={`w-full text-left px-4 py-2.5 hover:bg-surface focus:outline-none ${
                        selectedId === c.id ? "bg-surface" : ""
                      }`}
                    >
                      <span className="block text-sm text-primary font-medium">
                        {channelLabel(c.channel)}
                      </span>
                      <span className="block text-[11px] text-muted">
                        {c.message_count} message{c.message_count === 1 ? "" : "s"} ·{" "}
                        {new Date(c.captured_at).toLocaleString()}
                      </span>
                      {c.preview ? (
                        <span className="block text-[11px] text-secondary truncate mt-0.5">{c.preview}</span>
                      ) : null}
                    </button>
                  </li>
                ))}
              </ul>

              {/* Selected conversation detail */}
              <div className="min-w-0 px-4 py-3">
                {!selectedId ? (
                  <p className="text-sm text-muted">Select a capture to see its raw content.</p>
                ) : detailLoading ? (
                  <p className="text-sm text-muted">Loading…</p>
                ) : detailError ? (
                  <div role="alert" className="text-sm text-muted">
                    <p>Couldn&apos;t load this capture — a temporary error, not empty content.</p>
                    <button
                      type="button"
                      onClick={() => selectedId && openConversation(selectedId)}
                      className="mt-2 inline-block text-secondary underline hover:text-primary"
                    >
                      Try again
                    </button>
                  </div>
                ) : messages && messages.length > 0 ? (
                  <ol className="space-y-3">
                    {messages.map((m) => (
                      <li key={m.id} className="min-w-0">
                        <div className="text-[10px] uppercase tracking-widest text-muted mb-0.5">
                          {roleLabel(m.role)}
                          {m.sender ? <span className="normal-case tracking-normal text-secondary"> · {m.sender}</span> : null}
                        </div>
                        {m.body ? (
                          <p className="text-sm text-primary whitespace-pre-wrap break-words">{m.body}</p>
                        ) : null}
                        {m.media.length > 0 ? (
                          <div className="mt-1.5 flex flex-wrap gap-2">
                            {m.media.map((media) =>
                              media.type === "image" && media.url ? (
                                <RcdImageThumb
                                  key={media.id}
                                  url={media.url}
                                  label={media.alt ?? media.filename ?? "captured image"}
                                  filename={media.filename ?? "image"}
                                />
                              ) : media.url ? (
                                <a
                                  key={media.id}
                                  href={media.url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 rounded border border-default bg-surface px-2 py-1 text-xs text-secondary hover:text-primary"
                                >
                                  {media.type === "video" ? "🎬" : media.type === "audio" ? "🎧" : "📎"}{" "}
                                  {media.filename ?? media.type}
                                </a>
                              ) : (
                                <span
                                  key={media.id}
                                  className="inline-flex items-center gap-1 rounded border border-default px-2 py-1 text-xs text-muted"
                                  title="Media couldn't be loaded"
                                >
                                  📎 {media.filename ?? media.type}
                                </span>
                              )
                            )}
                          </div>
                        ) : null}
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="text-sm text-muted">This capture has no readable content.</p>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
