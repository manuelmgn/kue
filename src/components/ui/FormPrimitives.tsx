"use client";

import type {
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from "react";

interface FormFieldProps {
  label: string;
  htmlFor?: string;
  hint?: ReactNode;
  children: ReactNode;
  className?: string;
}

/**
 * Labeled form field wrapper with monospace uppercase label and optional right-aligned hint.
 */
export function FormField({ label, htmlFor, hint, children, className = "" }: FormFieldProps) {
  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      <div className="flex items-center justify-between gap-2 font-mono text-[0.68rem] uppercase tracking-[0.08em] text-ink-muted">
        {htmlFor ? <label htmlFor={htmlFor}>{label}</label> : <span>{label}</span>}
        {hint ? <span>{hint}</span> : null}
      </div>
      {children}
    </div>
  );
}

const INPUT_BASE_CLASS =
  "w-full min-w-0 border border-line bg-bg px-3 py-2 font-mono text-xs text-ink placeholder:text-ink-muted focus:border-acid focus:outline-none";

export function TextInput({ className = "", ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={`${INPUT_BASE_CLASS} ${className}`} />;
}

export function TextArea({
  className = "",
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      {...props}
      className={`min-h-[70px] w-full resize-y border border-line bg-surface p-3 font-serif text-[1.05rem] text-ink placeholder:text-ink-muted focus:border-acid focus:outline-none ${className}`}
    />
  );
}

export function SelectField({
  className = "",
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select {...props} className={`cursor-pointer ${INPUT_BASE_CLASS} ${className}`}>
      {children}
    </select>
  );
}
