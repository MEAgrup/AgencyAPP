import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The @cdps/* packages are shipped as TypeScript source (no build step yet —
  // see packages/db/vitest.config.ts rationale). They are linked as npm
  // workspaces (repo-root package.json `workspaces`), so Next resolves them via
  // node_modules; `transpilePackages` has Next compile their TS source like a
  // normal monorepo workspace dependency.
  transpilePackages: ["@cdps/core", "@cdps/db", "@cdps/domain"],
  // Draft Kontrak Otomatis (2026-12-15): generator membaca template hukum dari
  // `docs/legal/templates/` saat runtime (teks kontrak TIDAK ditanam di kode).
  // Berkas .md itu tidak di-import, jadi file tracing Next tidak melihatnya —
  // sertakan eksplisit ke bundle setiap route yang bisa memicu generator.
  // (Akar tracing = akar monorepo, dideteksi Next dari lockfile — sama dengan
  // jalur `packages/*` yang sudah ikut ter-bundle.)
  //
  // Master Deck (2026-12-27): basis pengetahuan untuk isian narasi AI dibaca
  // dari `docs/masterdeck-kb/` saat runtime dengan alasan yang sama (isi KB
  // diperbarui lewat PR dokumen, bukan kode) — `lib/masterdeck-llm.ts`.
  outputFileTracingIncludes: {
    "/api/v1/**/*": ["../../docs/legal/templates/**/*.md", "../../docs/masterdeck-kb/*.md"],
  },
};

export default nextConfig;
