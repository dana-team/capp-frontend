import * as React from "react"

import { cn } from "@/lib/utils"

export interface InputProps extends React.ComponentProps<"input"> {
  label?: string
  error?: string
  /** Advice that doesn't block submitting. Replaces the hint; an error replaces it. */
  warning?: string
  hint?: string
  /** Shown right after the label, e.g. an InfoTip. */
  labelAddon?: React.ReactNode
}

const Input = ({ className, type, label, error, warning, hint, labelAddon, required, id, ref, ...props }: InputProps) => {
  const inputId = id ?? label?.toLowerCase().replace(/\s+/g, '-')
  const messageId = React.useId()
  const message = error || warning || hint

  const inputEl = (
    <input
      type={type}
      id={inputId}
      className={cn(
        "flex h-9 w-full rounded border bg-card px-3 text-sm text-text placeholder:text-text-muted",
        "transition-colors duration-150 outline-none",
        "focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary",
        "disabled:cursor-not-allowed disabled:opacity-50",
        error ? "border-danger focus:border-danger focus:ring-danger" : "border-border hover:border-text/40",
        className
      )}
      ref={ref}
      required={required}
      aria-invalid={error ? true : undefined}
      aria-describedby={message ? messageId : undefined}
      {...props}
    />
  )

  if (!label && !message) {
    return inputEl
  }

  const labelEl = label && (
    <label
      htmlFor={inputId}
      className="font-sans text-sm font-medium text-text-secondary"
    >
      {label}
      {required && <span className="text-danger ml-1">*</span>}
    </label>
  )

  return (
    <div className="flex flex-col gap-1.5">
      {labelEl && labelAddon ? (
        <div className="flex items-center gap-1.5">
          {labelEl}
          {labelAddon}
        </div>
      ) : labelEl}
      {inputEl}
      {message && (
        <p id={messageId} className={cn("text-xs", error ? "text-danger" : warning ? "text-warning" : "text-text-muted")}>
          {message}
        </p>
      )}
    </div>
  )
}

export { Input }
