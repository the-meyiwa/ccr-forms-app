"use client";

import React from "react";
import { cn } from "@/lib/utils";
import { Loader2 } from "lucide-react";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "outline" | "ghost" | "danger" | "ai";
  size?: "xs" | "sm" | "md" | "lg" | "icon";
  loading?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant = "primary",
      size = "md",
      loading = false,
      disabled,
      children,
      type = "button",
      ...props
    },
    ref
  ) => {
    const variants: Record<NonNullable<ButtonProps["variant"]>, string> = {
      primary:
        "bg-[var(--btn-primary-bg)] text-[var(--btn-primary-fg)] hover:bg-[var(--btn-primary-hover)] active:opacity-90 border border-transparent",
      secondary:
        "bg-[var(--bg-secondary)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] active:opacity-90 border border-[var(--border-primary)]",
      outline:
        "bg-transparent text-[var(--text-primary)] hover:bg-[var(--bg-secondary)] active:bg-[var(--bg-hover)] border border-[var(--border-primary)]",
      ghost:
        "bg-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] active:opacity-85 border border-transparent",
      danger:
        "bg-[#EF4444] text-white hover:bg-[#DC2626] active:opacity-90 border border-transparent",
      ai: "bg-[#14B8A6] text-[#090909] font-medium hover:bg-[#0D9488] hover:text-white active:opacity-90 border border-transparent",
    };

    const sizes: Record<NonNullable<ButtonProps["size"]>, string> = {
      xs: "h-7 min-h-[28px] px-2.5 text-[12px] gap-1.5 rounded",
      sm: "h-8 min-h-[34px] px-3 text-[13px] gap-1.5 rounded-md",
      md: "h-9 min-h-[38px] px-3.5 text-[13px] gap-2 rounded-md",
      lg: "h-10 min-h-[42px] px-4 text-[14px] gap-2 rounded-md",
      icon: "h-8 w-8 min-h-[34px] min-w-[34px] p-0 rounded-md",
    };

    return (
      <button
        ref={ref}
        type={type}
        disabled={disabled || loading}
        className={cn(
          "inline-flex items-center justify-center whitespace-nowrap font-medium transition-[background-color,color,border-color,opacity] duration-[110ms] ease-[cubic-bezier(0.16,1,0.3,1)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#14B8A6] disabled:pointer-events-none disabled:opacity-45 cursor-pointer select-none",
          variants[variant],
          sizes[size],
          className
        )}
        {...props}
      >
        {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
        {children}
      </button>
    );
  }
);
Button.displayName = "Button";
