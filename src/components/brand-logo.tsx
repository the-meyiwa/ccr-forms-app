import React from "react";
import { cn } from "@/lib/utils";

interface BrandLogoProps {
  size?: "xs" | "sm" | "md" | "lg";
  className?: string;
  showFormsLabel?: boolean;
}

const HEIGHT_CLASS: Record<NonNullable<BrandLogoProps["size"]>, string> = {
  xs: "h-4",
  sm: "h-5",
  md: "h-6",
  lg: "h-7",
};

export function BrandLogo({
  size = "md",
  className,
  showFormsLabel = false,
}: BrandLogoProps) {
  const hClass = HEIGHT_CLASS[size];
  return (
    <span className={cn("inline-flex items-center gap-1.5 select-none", className)}>
      {/* Light mode: near-black (#111111) mark on transparent */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/brand/ccr-logo-light.png"
        alt="CCR Forms"
        className={cn(hClass, "w-auto object-contain block dark:hidden")}
      />
      {/* Dark mode: crisp white (#FFFFFF) mark on transparent */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/brand/ccr-logo-dark.png"
        alt="CCR Forms"
        className={cn(hClass, "w-auto object-contain hidden dark:block")}
      />
      {showFormsLabel && (
        <span className="text-[12px] font-medium tracking-tight text-[var(--text-secondary)]">
          Forms
        </span>
      )}
    </span>
  );
}
