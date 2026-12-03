import { bindings, defineConfig, defineWorker } from "cf/config";

export default defineConfig({
  worker: defineWorker({
    name: "ccr-forms-app",
    entrypoint: "vinext/server/fetch-handler",
    compatibilityDate: "2026-11-27",
    compatibilityFlags: ["nodejs_compat"],
    observability: {
      enabled: true,
      logs: {
        enabled: true,
      },
      traces: {
        enabled: true,
      },
    },
    assets: {
      htmlHandling: "none",
      notFoundHandling: "none",
      runWorkerFirst: [
        "/*",
        "!/_next/static/*",
        "!/*/_next/static/*",
        "!/brand/*",
        "!/icons/*",
        "!/manifest.webmanifest",
        "!/sw.js",
        "!/*.png",
        "!/*.svg",
        "!/*.ico",
      ],
    },
    env: {
      ASSETS: bindings.assets(),
      DB: bindings.d1({ name: "ccr-forms-db" }),
      UPLOADS: bindings.r2({ name: "ccr-forms-uploads" }),

      // Official CCR Forms AI Model Catalogue & Task Routing (non-secret).
      // Secrets GEMINI_API_KEY and OPENAI_API_KEY are configured via Worker Secrets only.
      GEMINI_PRIMARY_MODEL: bindings.text("gemini-4-neon"),
      GEMINI_ADVANCED_MODEL: bindings.text("gemini-4-carbon"),
      GEMINI_BASE_URL: bindings.text(
        "https://generativelanguage.googleapis.com/v1beta"
      ),
      OPENAI_PRIMARY_MODEL: bindings.text("gpt-6.2-sol"),
      OPENAI_ADVANCED_MODEL: bindings.text("gpt-6.2-astra"),
      OPENAI_BASE_URL: bindings.text("https://api.openai.com/v1"),

      AI_PROVIDER_INTERVIEW: bindings.text("gemini"),
      AI_PROVIDER_QUESTION_GEN: bindings.text("gemini"),
      AI_PROVIDER_CLARIFICATION: bindings.text("gemini"),
      AI_PROVIDER_CONTEXT: bindings.text("openai"),
      AI_PROVIDER_EXTRACTION: bindings.text("openai"),
      AI_PROVIDER_THEME_ANALYSIS: bindings.text("openai"),
      AI_PROVIDER_INSIGHT_GEN: bindings.text("openai"),
      AI_PROVIDER_ASSISTANT: bindings.text("openai"),
      AI_PROVIDER_COMPLEX_CONTEXT: bindings.text("gemini"),
      AI_PROVIDER_CROSS_RESPONDENT: bindings.text("openai"),
      AI_PROVIDER_REPORT_GEN: bindings.text("openai"),

      AI_FALLBACK_ENABLED: bindings.text("true"),
      AI_ESCALATION_ENABLED: bindings.text("true"),
      AI_CROSS_VALIDATE_ENABLED: bindings.text("false"),
      AI_TIMEOUT_MS: bindings.text("45000"),
      AI_MAX_RETRIES: bindings.text("2"),

      NEXT_PUBLIC_APP_VERSION: bindings.text("1.3.2"),
      NEXT_PUBLIC_BUILD_ID: bindings.text("ccr-20261203-v132"),
      NEXT_PUBLIC_DEPLOYED_AT: bindings.text("2026-12-03T17:50:00Z"),
      APP_RELEASE_NOTES: bindings.text(
        "Updated CCR wordmark logo across all variants (light, dark, white-on-black, square badge, and PWA icons) with centered mobile & auth placement|Smoothed 120Hz GPU-composited animations with double-rAF enter and guaranteed exit completion|Matched prompt box and send button heights (44px) and corner radii (8px) across Research Assistant and Conversational Interviews"
      ),

      NEXT_PUBLIC_APP_URL: bindings.text("https://ccrforms.com"),
      NEXT_PUBLIC_SUPABASE_URL: bindings.text(
        "https://aomvlergbdlvmphmnsru.supabase.co"
      ),
      NEXT_PUBLIC_SUPABASE_ANON_KEY: bindings.text(
        "sb_publishable_m8U1sOpmjVRtnYbwku8Arw_HwQaTXY6"
      ),
    },
  }),
});
