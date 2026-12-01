import React from "react";
import { cn } from "@/lib/utils";

type BadgeVariant = "neutral" | "teal" | "green" | "amber" | "red" | "blue";

export function Badge({
  children,
  variant = "neutral",
  className,
}: {
  children: React.ReactNode;
  variant?: BadgeVariant;
  className?: string;
}) {
  const styles: Record<BadgeVariant, string> = {
    neutral:
      "border-[var(--border-primary)] bg-[var(--bg-secondary)] text-[var(--text-secondary)]",
    teal: "border-[#14B8A6]/30 bg-[#14B8A6]/10 text-[#0F766E] dark:text-[#2DD4BF]",
    green: "border-[#22C55E]/30 bg-[#22C55E]/10 text-[#15803D] dark:text-[#4ADE80]",
    amber: "border-[#F59E0B]/30 bg-[#F59E0B]/10 text-[#B45309] dark:text-[#FBBF24]",
    red: "border-[#EF4444]/30 bg-[#EF4444]/10 text-[#B91C1C] dark:text-[#F87171]",
    blue: "border-[#3B82F6]/30 bg-[#3B82F6]/10 text-[#1D4ED8] dark:text-[#60A5FA]",
  };

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-medium leading-none whitespace-nowrap",
        styles[variant],
        className
      )}
    >
      {children}
    </span>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "animate-pulse rounded bg-[var(--bg-secondary)]",
        className
      )}
    />
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-md border border-dashed border-[var(--border-primary)] bg-[var(--bg-secondary)]/40 px-6 py-10 text-center">
      {icon && (
        <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-md border border-[var(--border-primary)] bg-[var(--bg-primary)] text-[var(--text-secondary)]">
          {icon}
        </div>
      )}
      <h3 className="text-[14px] font-medium text-[var(--text-primary)]">{title}</h3>
      <p className="mt-1 max-w-md text-[13px] text-[var(--text-secondary)]">
        {description}
      </p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
