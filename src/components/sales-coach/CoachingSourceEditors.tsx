"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, BookOpen, CheckCircle2, Save, Package } from "lucide-react";
import { useToast } from "@/components/ui/toast";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { LearningHint } from "@/components/learning/LearningHint";
import { LoadingButton } from "@/components/sales-coach/ui/LoadingButton";
import { DocUploadButton } from "@/components/sales-coach/DocUploadButton";
import { errorText } from "@/lib/http/errorText";

/**
 * What the coach knows about how the company sells: the methodology corpus and the product details. Every score,
 * review, dissect and live cue reads them. Moved out of Sales Coach → Settings unchanged (2026-12-24) so Remote Sales →
 * Settings carries the same editors: a Remote-Sales-only account cannot open Sales Coach, and its calls were scored
 * without the client's product (supervisor 2026-12-24).
 */

type CorpusData = {
  content: string;
  isCustom: boolean;
  updatedAt: string | null;
  updatedByName: string | null;
  effectiveSource: "custom" | "books" | "starter";
};

const SOURCE_LABEL: Record<CorpusData["effectiveSource"], string> = {
  custom: "your team's own corpus",
  books: "the built-in books (SPIN, Challenger, Voss, Navigate 2.0)",
  starter: "the built-in starter methodology",
};

/**
 * Editable methodology corpus (migration 0074). An admin writes/saves a
 * company-specific methodology the post-call REVIEW coach reasons from,
 * overriding the built-in books/starter (§5). Append-only: each save is a
 * new version (§3.1). Honest about which source is ACTUALLY in use (§3.4).
 */
export function CorpusEditor() {
  const toast = useToast();
  const [data, setData] = useState<CorpusData | null>(null);
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // The saved text could not be read (2026-12-24). The editor stays hidden until it is: an empty box that looked like
  // "nothing saved yet" invited typing afresh, and Save then replaced what was saved without it ever being seen.
  const [loadFailed, setLoadFailed] = useState(false);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/coach/sales-session/corpus").catch(
        () => null
      );
      const d = res && res.ok ? ((await res.json().catch(() => null)) as CorpusData | null) : null;
      if (d) {
        setData(d);
        setText(d.content ?? "");
      }
      setLoadFailed(!d);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const dirty = data
    ? text.trim() !== (data.content ?? "").trim()
    : text.trim().length > 0;

  const save = async () => {
    if (!text.trim() || saving) return;
    setSaving(true);
    try {
      const res = await fetch("/api/coach/sales-session/corpus", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: text }),
      });
      const b = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(b?.error ?? "failed");
      }
      if (b?.truncated) {
        // §3.4 honesty: the corpus was capped to keep the coach from starving to empty — tell the admin so
        // they trim what matters rather than silently losing the tail.
        toast.info(
          "Saved — trimmed to fit",
          `Your corpus was ${Number(b.originalChars).toLocaleString()} characters; the coach uses the first ${Number(b.storedChars).toLocaleString()}. Trim it so nothing important is dropped.`
        );
      } else {
        toast.success("Methodology saved", "Future reviews will use it.");
      }
      await load();
    } catch (e) {
      toast.error("Couldn't save", errorText(e, "Please try again."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="rounded-2xl border border-default bg-surface backdrop-blur-sm p-4 space-y-3">
      <LearningHint
        as="block"
        category="Sales Coach · Corpus"
        title="Coaching methodology"
        whatItIs="Your team's own sales methodology — the principles, moves, and language you want the post-call review coach to reason from."
        why="Without it, the coach reasons from the built-in books (SPIN, Challenger, Voss, Navigate 2.0) — good, but generic. Saving your own corpus overrides those so the coach critiques calls against how YOUR team actually sells."
        how="Paste or write your methodology in the box below and save. It shapes the post-call review — not the live in-call cues."
        principle="The corpus is the coach's per-company personality; feed it yours or it stays generic.">
        <div className="flex items-center gap-1.5">
          <BookOpen className="w-3.5 h-3.5 text-brand" aria-hidden />
          <h2 className="text-sm font-semibold text-primary">
            Coaching methodology
          </h2>
        </div>
      </LearningHint>

      {loading ? (
        <div className="flex items-center gap-2 text-xs text-muted py-4">
          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden />
          Loading…
        </div>
      ) : loadFailed && !data ? (
        <LoadFailedLine onRetry={load} className="text-xs text-muted py-2">
          Couldn&apos;t load the saved methodology, so it can&apos;t be edited yet.
        </LoadFailedLine>
      ) : (
        <>
          <LearningHint
            as="block"
            category="Sales Coach · Corpus"
            title="Active source"
            whatItIs="An honest read-out of which methodology the coach is ACTUALLY using right now: your custom corpus, the built-in books, or the starter."
            why="It would be easy to imply your corpus is live the moment you open this page. This line refuses that — it tells you the real source, so you're never coached against a methodology you think you replaced but didn't."
            how="Check it after saving. Once it reads 'your team's own corpus,' your methodology is what reviews reason from."
            principle="Honesty about what's actually running beats a reassuring label that isn't true.">
            <p className="inline-flex items-center gap-1.5 text-xs text-secondary">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-300" aria-hidden />
              Reviews currently use{" "}
              {SOURCE_LABEL[data?.effectiveSource ?? "starter"]}.
            </p>
          </LearningHint>
          {data?.isCustom && data.updatedAt && (
            <p className="text-[11px] text-muted">
              Last saved {new Date(data.updatedAt).toLocaleString()}
              {data.updatedByName ? ` by ${data.updatedByName}` : ""}.
            </p>
          )}

          {/* Upload → fill the draft for review, then Save (founder 2026-07-30).
              Non-destructive: replaces the editor draft, not the saved version. */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <p className="text-[11px] text-muted">
              Have it in a document? Upload a file to fill the editor, then review below.
            </p>
            <DocUploadButton onExtracted={setText} targetLabel="the methodology" />
          </div>

          <LearningHint
            as="block"
            category="Sales Coach · Corpus"
            title="Methodology editor"
            whatItIs="The free-text box where you write or paste the methodology itself — the actual content the coach reads."
            why="This is the raw material of your custom coach. Everything the review coach says about a call is traced back through the words you put here, so specificity here becomes specificity in the coaching."
            how="Write in plain language: the principles you believe in, the moves you want reps making, the phrasing you want them using. Save when it reflects your team."
            principle="Vague input, vague coaching — the corpus is only as sharp as what you write into it.">
            <textarea aria-label="Paste or write your team's sales methodology — the principles, moves, and language you want the post-call coach to reason from. Saving it overrides the built-in methodology for your team."
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={14}
              placeholder="Paste or write your team's sales methodology — the principles, moves, and language you want the post-call coach to reason from. Saving it overrides the built-in methodology for your team."
              className="w-full bg-surface border border-default rounded-lg px-3 py-2.5 text-xs text-primary placeholder:text-muted font-mono leading-relaxed focus:outline-none focus:border-ember-400/50 focus:ring-1 focus:ring-ember-400/30 transition-colors resize-y"
            />
          </LearningHint>

          {/* §3.4: advertise the 100k cap up front, not on rejection. */}
          <LearningHint
            as="block"
            category="Sales Coach · Corpus"
            title="Character count"
            whatItIs="A live count of how much you've written against the 100,000-character limit, shown up front rather than sprung on you when you save."
            why="A save that fails at the limit after you've written thousands of words is a bad surprise. Showing the cap the whole time means you never hit a wall you couldn't see coming."
            how="Keep an eye on it as you write. It turns amber when you cross the limit — trim before saving if it does."
            principle="Tell the user the constraint up front, not at the moment of rejection.">
            <p
              className={`text-[10px] text-right ${
                text.length > 100000 ? "text-brand" : "text-muted"
              }`}
            >
              {text.length.toLocaleString()} / 100,000 characters
            </p>
          </LearningHint>

          <div className="flex items-center justify-between gap-3">
            <p className="text-[11px] text-muted">
              {data?.effectiveSource === "custom"
                ? "Saving appends a new version (history is kept). Shapes the post-call review, not live cues."
                : "Saving your own corpus overrides the built-in. Shapes the post-call review, not live cues."}
            </p>
            <LoadingButton
              pending={saving}
              onClick={() => void save()}
              disabled={!text.trim() || !dirty || text.length > 100000}
              icon={<Save className="w-3.5 h-3.5" aria-hidden />}
              pendingLabel="Saving…"
              className="inline-flex items-center gap-1.5 shrink-0 bg-gradient-to-br from-ember-300 via-ember-400 to-ember-500 hover:shadow-[0_0_26px_-6px_rgba(250,204,21,0.65)] disabled:opacity-50 disabled:cursor-not-allowed text-[#09090B] text-xs font-semibold px-3 py-2 rounded-lg transition-colors"
            >
              Save methodology
            </LoadingButton>
          </div>
        </>
      )}
    </section>
  );
}

type ProductData = {
  content: string;
  isSet: boolean;
  updatedAt: string | null;
  updatedByName: string | null;
};

/**
 * Editable PRODUCT / brand details (migration 0078). An admin describes what
 * the team sells; this is the coach's product source for Prep Time +
 * product-aware coaching (wired in build 2). Append-only versions
 * (§3.1), mirroring the methodology
 * editor above (§A21 — same store, second kind).
 */
export function ProductEditor() {
  const toast = useToast();
  const [data, setData] = useState<ProductData | null>(null);
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // The saved text could not be read (2026-12-24). The editor stays hidden until it is: an empty box that looked like
  // "nothing saved yet" invited typing afresh, and Save then replaced what was saved without it ever being seen.
  const [loadFailed, setLoadFailed] = useState(false);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/coach/sales-session/product").catch(
        () => null
      );
      const d = res && res.ok ? ((await res.json().catch(() => null)) as ProductData | null) : null;
      if (d) {
        setData(d);
        setText(d.content ?? "");
      }
      setLoadFailed(!d);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const dirty = data
    ? text.trim() !== (data.content ?? "").trim()
    : text.trim().length > 0;

  const save = async () => {
    if (!text.trim() || saving) return;
    setSaving(true);
    try {
      const res = await fetch("/api/coach/sales-session/product", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: text }),
      });
      const b = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(b?.error ?? "failed");
      }
      if (b?.truncated) {
        // §3.4 honesty (same as the methodology corpus): capped to avoid starving the coach — tell the admin.
        toast.info(
          "Saved — trimmed to fit",
          `Your product details were ${Number(b.originalChars).toLocaleString()} characters; the coach uses the first ${Number(b.storedChars).toLocaleString()}. Trim so nothing important is dropped.`
        );
      } else {
        toast.success(
          "Product details saved",
          "The coach uses these now — in pre-call prep, live cues, and the post-call review. History is kept."
        );
      }
      await load();
    } catch (e) {
      toast.error("Couldn't save", errorText(e, "Please try again."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="rounded-2xl border border-default bg-surface backdrop-blur-sm p-4 space-y-3">
      <div className="flex items-center gap-1.5">
        <Package className="w-3.5 h-3.5 text-brand" aria-hidden />
        <h2 className="text-sm font-semibold text-primary">
          Product &amp; brand details
        </h2>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-xs text-muted py-4">
          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden />
          Loading…
        </div>
      ) : loadFailed && !data ? (
        <LoadFailedLine onRetry={load} className="text-xs text-muted py-2">
          Couldn&apos;t load the saved product details, so it can&apos;t be edited yet.
        </LoadFailedLine>
      ) : (
        <>
          <p className="text-xs text-secondary leading-relaxed">
            What your team sells — the offer, pricing, key benefits, common
            objections, and anything a rep should have at their fingertips. The
            coach grounds itself in this everywhere: pre-call prep, live in-call
            cues, and the post-call review — so it critiques against what
            you&apos;re actually selling, never an invented product.
          </p>
          {data?.isSet && data.updatedAt && (
            <p className="text-[11px] text-muted">
              Last saved {new Date(data.updatedAt).toLocaleString()}
              {data.updatedByName ? ` by ${data.updatedByName}` : ""}.
            </p>
          )}

          {/* Upload → fill the product draft for review, then Save (founder 2026-07-30). */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <p className="text-[11px] text-muted">
              Have a product sheet or brand doc? Upload it to fill the editor, then review.
            </p>
            <DocUploadButton onExtracted={setText} targetLabel="the product details" />
          </div>

          <LearningHint
            as="block"
            category="Sales Coach · Product"
            title="Product & brand details"
            whatItIs="A free-text field for what your team sells — the offer, pricing, key benefits, and common objections — everything a rep should have at their fingertips."
            why="Out of the box the coach doesn't know your product; it can only coach delivery. This is what lets it prep a rep on what they're actually selling and answer 'what am I selling?' accurately — grounded in this text, never invented (§3.4)."
            how="Write it like a briefing: what it is, who it's for, pricing, the strongest benefits, and the objections you hear most. Saving appends a new version — history is kept."
            principle="A coach that doesn't know the product can only coach the delivery, not the substance."
          >
            <textarea aria-label="Describe the product/offer: what it is, who it's for, pricing, the strongest benefits, and the objections you hear most. The coach uses this to prep the rep on what they're selling."
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={12}
              placeholder="Describe the product/offer: what it is, who it's for, pricing, the strongest benefits, and the objections you hear most. The coach uses this to prep the rep on what they're selling."
              className="w-full bg-surface border border-default rounded-lg px-3 py-2.5 text-xs text-primary placeholder:text-muted font-mono leading-relaxed focus:outline-none focus:border-ember-400/50 focus:ring-1 focus:ring-ember-400/30 transition-colors resize-y"
            />
          </LearningHint>

          <p
            className={`text-[10px] text-right ${
              text.length > 100000 ? "text-brand" : "text-muted"
            }`}
          >
            {text.length.toLocaleString()} / 100,000 characters
          </p>

          <div className="flex items-center justify-between gap-3">
            <p className="text-[11px] text-muted">
              Saving appends a new version (history is kept).
            </p>
            <LearningHint
              as="inline-block"
              category="Sales Coach · Product"
              title="Save product details"
              whatItIs="Saves your product/brand text as a new versioned entry the coach reads."
              why="Product knowledge is append-only here — each save is a new version, so an earlier description is never lost. Disabled until there's a change under the 100k cap."
              how="Edit the text, then save. The coach picks up the latest version for prep and product questions."
              principle="Keep the product truth current; the coach is only as accurate as what you last saved."
            >
              <LoadingButton
                pending={saving}
                onClick={() => void save()}
                disabled={!text.trim() || !dirty || text.length > 100000}
                icon={<Save className="w-3.5 h-3.5" aria-hidden />}
                pendingLabel="Saving…"
                className="inline-flex items-center gap-1.5 shrink-0 bg-gradient-to-br from-ember-300 via-ember-400 to-ember-500 hover:shadow-[0_0_26px_-6px_rgba(250,204,21,0.65)] disabled:opacity-50 disabled:cursor-not-allowed text-[#09090B] text-xs font-semibold px-3 py-2 rounded-lg transition-colors"
              >
                Save details
              </LoadingButton>
            </LearningHint>
          </div>
        </>
      )}
    </section>
  );
}

