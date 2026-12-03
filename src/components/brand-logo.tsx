import React from "react";
import { cn } from "@/lib/utils";

const ASSET_V = "v2";

export interface BrandLogoProps {
  size?: "xs" | "sm" | "md" | "lg";
  variant?:
    | "auto"
    | "light"
    | "dark"
    | "white-on-black"
    | "black-on-white"
    | "badge";
  className?: string;
  showFormsLabel?: boolean;
}

const WORDMARK_HEIGHT: Record<NonNullable<BrandLogoProps["size"]>, string> = {
  xs: "h-[14px]",
  sm: "h-[17px]",
  md: "h-[20px]",
  lg: "h-[24px]",
};

const BADGE_SIZE: Record<NonNullable<BrandLogoProps["size"]>, string> = {
  xs: "h-6 w-6 rounded",
  sm: "h-7 w-7 rounded-md",
  md: "h-8 w-8 rounded-md",
  lg: "h-10 w-10 rounded-lg",
};

const LOCKUP_HEIGHT: Record<NonNullable<BrandLogoProps["size"]>, string> = {
  xs: "h-6 rounded",
  sm: "h-7 rounded-md",
  md: "h-8 rounded-md",
  lg: "h-10 rounded-lg",
};

export function BrandLogo({
  size = "md",
  variant = "auto",
  className,
  showFormsLabel = false,
}: BrandLogoProps) {
  if (variant === "badge") {
    return (
      <span
        className={cn(
          "inline-flex items-center justify-center leading-none select-none shrink-0",
          className
        )}
      >
        {/* Crisp white-on-black square mark (with subtle border in dark mode for contrast) */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={`/brand/ccr-badge-dark.png?${ASSET_V}`}
          alt="CCR Forms"
          width={192}
          height={192}
          className={cn(
            BADGE_SIZE[size],
            "block object-cover border border-black/10 dark:border-white/15"
          )}
        />
      </span>
    );
  }

  if (variant === "white-on-black") {
    return (
      <span
        className={cn(
          "inline-flex items-center justify-center leading-none select-none shrink-0",
          className
        )}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={`/brand/ccr-logo-white-on-black.png?${ASSET_V}`}
          alt="CCR Forms"
          width={800}
          height={320}
          className={cn(
            LOCKUP_HEIGHT[size],
            "w-auto block object-contain border border-black/10 dark:border-white/15"
          )}
        />
      </span>
    );
  }

  if (variant === "black-on-white") {
    return (
      <span
        className={cn(
          "inline-flex items-center justify-center leading-none select-none shrink-0",
          className
        )}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={`/brand/ccr-logo-black-on-white.png?${ASSET_V}`}
          alt="CCR Forms"
          width={800}
          height={320}
          className={cn(
            LOCKUP_HEIGHT[size],
            "w-auto block object-contain border border-black/10"
          )}
        />
      </span>
    );
  }

  const hClass = WORDMARK_HEIGHT[size];

  return (
    <span
      className={cn(
        "inline-flex items-center justify-center gap-2 leading-none select-none shrink-0",
        className
      )}
    >
      {variant === "light" ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={`/brand/ccr-logo-light.png?${ASSET_V}`}
          alt="CCR Forms"
          width={683}
          height={176}
          className={cn(hClass, "w-auto block object-contain")}
        />
      ) : variant === "dark" ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={`/brand/ccr-logo-dark.png?${ASSET_V}`}
          alt="CCR Forms"
          width={683}
          height={176}
          className={cn(hClass, "w-auto block object-contain")}
        />
      ) : (
        <>
          {/* Light mode: crisp #111111 mark on transparent */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={`/brand/ccr-logo-light.png?${ASSET_V}`}
            alt="CCR Forms"
            width={683}
            height={176}
            className={cn(hClass, "w-auto object-contain block dark:hidden")}
          />
          {/* Dark mode: crisp #FFFFFF mark on transparent */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={`/brand/ccr-logo-dark.png?${ASSET_V}`}
            alt="CCR Forms"
            width={683}
            height={176}
            className={cn(hClass, "w-auto object-contain hidden dark:block")}
          />
        </>
      )}
      {showFormsLabel && (
        <span className="text-[12px] font-medium tracking-tight text-[var(--text-secondary)]">
          Forms
        </span>
      )}
    </span>
  );
}
