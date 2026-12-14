"use client";

import { cn } from "@/lib/utils";
import React, { useId } from "react";

/**
 * Shared form primitives (audit Tier 3 #24).
 *
 * <Field>      — label + control wrapper with consistent spacing
 * <Input>      — text input with consistent styling
 * <Textarea>   — auto-sized text area
 * <Select>     — native select with chevron styling
 *
 * These replace the duplicated `<style jsx global>` `.form-input` blocks that
 * were sitting in Tasks, Problems, Settings, and Team pages.
 */

/** When a Field wraps an Input/Textarea/Select, we want a real
 *  htmlFor↔id association so tapping the label focuses the
 *  control (matters most on mobile, where labels are common tap
 *  targets). We clone the only ReactElement child and inject an
 *  id IF it doesn't already have one. */
export function Field({
  label,
  required,
  hint,
  error,
  children,
}: {
  label: string;
  required?: boolean;
  hint?: string;
  error?: string;
  children: React.ReactNode;
}) {
  const generatedId = useId();
  const fieldId = `field-${generatedId}`;
  let injectedChildren = children;
  if (React.isValidElement(children)) {
    const childProps = (children.props ?? {}) as { id?: string };
    if (!childProps.id) {
      injectedChildren = React.cloneElement(
        children as React.ReactElement<{ id?: string }>,
        { id: fieldId },
      );
    }
  }
  const labelHtmlFor =
    React.isValidElement(children) &&
    ((children.props as { id?: string }).id ?? fieldId);
  return (
    <div className="space-y-1.5">
      <label
        htmlFor={labelHtmlFor || undefined}
        className="flex items-center gap-1 text-xs font-medium text-secondary"
      >
        {label}
        {required && (
          <span className="text-red-400" aria-label="required">
            *
          </span>
        )}
      </label>
      {injectedChildren}
      {hint && !error && <p className="text-[10px] text-muted">{hint}</p>}
      {error && <p role="alert" className="text-[10px] text-red-400">{error}</p>}
    </div>
  );
}

// Theme-aware: bg-surface flips per mode; the muted placeholder uses the
// same `text-muted` CSS variable as the rest of the page; focus ring is
// the crimson brand (mode-agnostic).
const inputBase =
  "w-full bg-surface border border-default rounded-lg px-3.5 py-2.5 text-sm text-primary placeholder:text-muted " +
  "focus:outline-none focus:border-ember-400/50 focus:ring-1 focus:ring-ember-400/30 transition-colors " +
  "disabled:opacity-60 disabled:cursor-not-allowed";

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  function Input({ className, ...rest }, ref) {
    return <input ref={ref} className={cn(inputBase, className)} {...rest} />;
  }
);

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(function Textarea({ className, rows = 4, ...rest }, ref) {
  return (
    <textarea
      ref={ref}
      rows={rows}
      className={cn(inputBase, "resize-none leading-relaxed", className)}
      {...rest}
    />
  );
});

export const Select = React.forwardRef<
  HTMLSelectElement,
  React.SelectHTMLAttributes<HTMLSelectElement>
>(function Select({ className, children, ...rest }, ref) {
  return (
    <select
      ref={ref}
      className={cn(inputBase, "appearance-none pr-8", className)}
      {...rest}
    >
      {children}
    </select>
  );
});
