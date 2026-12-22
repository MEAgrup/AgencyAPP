/**
 * HTTP helpers for the API route handlers: typed error → status mapping and a
 * `handle()` wrapper so every route funnels through one place. Validation errors
 * carry the exact Bahasa Indonesia `[...]` message from the domain layer; this
 * module never invents or translates messages (CLAUDE.md §5).
 *
 * Framework-free (uses only the Web `Response`), so it is unit-testable without
 * Next.
 */
import type { statemachine } from '@cdps/core';

/** 401 — no/invalid credentials. */
export class UnauthorizedError extends Error {
  constructor(message = 'unauthorized') {
    super(message);
    this.name = 'UnauthorizedError';
  }
}

/** 400 — malformed request body. */
export class BadRequestError extends Error {
  constructor(message = 'bad request') {
    super(message);
    this.name = 'BadRequestError';
  }
}

/**
 * Best-effort client IP from Vercel's `x-forwarded-for` (left-most entry is
 * the original client — see Vercel's proxy docs). Falls back to a fixed
 * sentinel so a request with no header still lands in a (shared,
 * conservative) rate-limit bucket rather than bypassing the limiter
 * entirely. Used by the login rate limiter (M15-C2 §5.2 OQ-5); reusable for
 * the complaint-form limiter when that surface is built.
 */
export function clientIp(request: Request): string {
  const xff = request.headers.get('x-forwarded-for');
  const first = xff?.split(',')[0]?.trim();
  return first && first !== '' ? first : 'unknown';
}

/** JSON response helper. */
export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

/** An error body always shaped `{ error: <message> }`. */
export function errorJson(message: string, status: number): Response {
  return json({ error: message }, status);
}

/**
 * mapError turns a thrown error into a Response. Domain errors map to their
 * canonical status; the message is passed through verbatim (BI `[...]` for
 * validation). Unknown errors become an opaque 500 (never leak internals).
 *
 * Dispatch is by `Error.name`, not `instanceof`, so this module never imports
 * `@cdps/domain` — importing the barrel (29 modules) here pulled all of it
 * into every route's lambda bundle, just for this `instanceof` chain (P1,
 * `docs/backlog/REVISI_CDPS_SALES_CREATIVE_PERFORMA.md` Bagian 4). Every
 * domain error class already sets a module-qualified `this.name` (e.g.
 * `'SalesForbiddenError'`), so name lookup is exact — no two classes with
 * different statuses share a name (verified against every `packages/domain/src`
 * error class at the time this table was generated; `apps/api/src/lib/
 * http.test.ts` pins the full matrix). `auth.NotFoundError` and demo's bare
 * `NotFoundError` DO share the literal name `'NotFoundError'`, but
 * `auth.NotFoundError` is always caught inline by its two callers (`/me`,
 * `/vendor/me`) before it would ever reach `mapError` — see those route files.
 */
const STATUS_BY_ERROR_NAME: Record<string, number> = {
  // 400
  AccountValidationError: 400, // account.ValidationError
  ActivityIncompleteError: 400, // activity.IncompleteError
  AdminValidationError: 400, // admin.ValidationError
  AdsValidationError: 400, // ads.ValidationError
  AllocationTotalError: 400, // sales.AllocationTotalError
  AuthPasswordPolicyError: 400, // auth.PasswordPolicyError
  BadCommissionRuleError: 400, // sales.BadCommissionRuleError
  BoardValidationError: 400, // board.ValidationError
  BrandDeckValidationError: 400, // branddeck.ValidationError (M22)
  CampaignValidationError: 400, // campaign.ValidationError
  ClientIncompleteError: 400, // client.IncompleteError
  ClientPlatformInvalidError: 400, // client.PlatformInvalidError (G1-00 kosakata platform)
  ClientPortalValidationError: 400, // clientPortal.PortalValidationError
  CreativeValidationError: 400, // creative.ValidationError
  DailyActivityIncompleteError: 400, // dailyactivity.IncompleteError (F-6)
  DailyOpsValidationError: 400, // dailyops.ValidationError (M19)
  CustomTermRequiresNegotiationError: 400, // sales.CustomTermRequiresNegotiationError
  FinanceIncompleteError: 400, // finance.IncompleteError
  IncompleteError: 400, // demo.IncompleteError
  GrokTaskValidationError: 400, // grokbot.ValidationError
  InternalTaskValidationError: 400, // internaltask.ValidationError
  KolValidationError: 400, // kol.ValidationError
  LeadIncompleteError: 400, // leads.IncompleteError
  LeadTooManyProspectsError: 400, // leads.TooManyProspectsError
  LiveStreamIncompleteError: 400, // livestream.IncompleteError
  LiveStreamValidationError: 400, // livestream.ValidationError
  MarketingValidationError: 400, // marketing.ValidationError
  MilestoneValidationError: 400, // milestone.ValidationError
  MslIncompleteError: 400, // msl.IncompleteError
  OutstandingTotalError: 400, // finance.OutstandingTotalError
  OverVerificationError: 400, // finance.OverVerificationError
  PageCursorError: 400, // core page.PageCursorError — a cursor this server did not mint
  PaymentHistoryValidationError: 400, // paymenthistory (Payment History, 2026-11-28)
  RefundValidationError: 400, // refund (Refund layanan, 2026-12-11)
  KontrakValidationError: 400, // kontrak (Draft Kontrak Otomatis, 2026-12-15)
  MasterDeckValidationError: 400, // masterdeck.ValidationError (M23)
  PdtValidationError: 400, // pdt.ValidationError (G1-09)
  PerformanceValidationError: 400, // performance.ValidationError
  ProductExchangeValidationError: 400, // productexchange.ValidationError (PX-M2a)
  ReqValidationError: 400, // req.ValidationError
  SalesClosingScheduleTotalError: 400, // sales.ClosingScheduleTotalError (F-3, 2026-09-14)
  SalesIncompleteError: 400, // sales.IncompleteError
  SalesPerfValidationError: 400, // salesperf.ValidationError
  SalesTooManyServicesError: 400, // sales.TooManyServicesError
  SalesValidationError: 400, // sales.ValidationError (F-3, 2026-09-14 — field present but wrong)
  ScheduleTotalError: 400, // finance.ScheduleTotalError
  ScsValidationError: 400, // scs.ValidationError (M19 separuh SCS)
  StageValidationError: 400, // stage.ValidationError
  BriefIntakeValidationError: 400, // briefIntake.ValidationError
  StoreOpsValidationError: 400, // storeops.ValidationError
  TaskValidationError: 400, // task.ValidationError
  TooManySalespeopleError: 400, // sales.TooManySalespeopleError
  WebsiteLeadValidationError: 400, // websiteLead.ValidationError (payload mea.website_lead.v1)
  TutupBukuValidationError: 400, // tutupbuku.ValidationError
  ValidationError: 400, // notification.ValidationError
  // 401 — OldPasswordError is 401 like Go's handleChangePassword: the request
  // was well-formed, the CURRENT password just did not match.
  AuthOldPasswordError: 401, // auth.OldPasswordError
  // 403
  AccountForbiddenError: 403, // account.ForbiddenError
  AdminForbiddenError: 403, // admin.ForbiddenError
  AdsForbiddenError: 403, // ads.ForbiddenError
  AuthForbiddenError: 403, // auth.ForbiddenError
  BoardForbiddenError: 403, // board.ForbiddenError
  BrandDeckForbiddenError: 403, // branddeck.ForbiddenError (M22)
  CampaignForbiddenError: 403, // campaign.ForbiddenError
  ClientForbiddenError: 403, // client.ForbiddenError
  ClientPortalForbiddenError: 403, // clientPortal.PortalForbiddenError
  CreativeForbiddenError: 403, // creative.ForbiddenError
  DailyOpsForbiddenError: 403, // dailyops.ForbiddenError (M19)
  DirectoryForbiddenError: 403, // directory.ForbiddenError
  FinanceForbiddenError: 403, // finance.ForbiddenError
  ForbiddenError: 403, // demo.ForbiddenError
  HealthForbiddenError: 403, // health.ForbiddenError
  GrokTaskForbiddenError: 403, // grokbot.ForbiddenError
  InternalTaskForbiddenError: 403, // internaltask.ForbiddenError
  KolForbiddenError: 403, // kol.ForbiddenError
  LeadForbiddenError: 403, // leads.ForbiddenError
  LiveStreamForbiddenError: 403, // livestream.ForbiddenError
  MarketingForbiddenError: 403, // marketing.ForbiddenError
  MilestoneForbiddenError: 403, // milestone.ForbiddenError
  MslForbiddenError: 403, // msl.ForbiddenError
  PdtForbiddenError: 403, // pdt.ForbiddenError (G1-09)
  PerformanceForbiddenError: 403, // performance.ForbiddenError
  PortalForbiddenError: 403, // portal.ForbiddenError
  ProductExchangeForbiddenError: 403, // productexchange.ForbiddenError (PX-M2a)
  ReqForbiddenError: 403, // req.ForbiddenError
  PaymentHistoryForbiddenError: 403, // paymenthistory (Payment History, 2026-11-28)
  RefundForbiddenError: 403, // refund (Refund layanan, 2026-12-11)
  KontrakForbiddenError: 403, // kontrak (Draft Kontrak Otomatis, 2026-12-15)
  MasterDeckForbiddenError: 403, // masterdeck.ForbiddenError (M23)
  SalesForbiddenError: 403, // sales.ForbiddenError
  SalesPerfForbiddenError: 403, // salesperf.ForbiddenError
  ScsForbiddenError: 403, // scs.ForbiddenError (M19 separuh SCS)
  StageForbiddenError: 403, // stage.ForbiddenError
  BriefIntakeForbiddenError: 403, // briefIntake.ForbiddenError
  ClientLogForbiddenError: 403, // clientLog.ForbiddenError
  StoreOpsForbiddenError: 403, // storeops.ForbiddenError
  TaskForbiddenError: 403, // task.ForbiddenError
  TutupBukuForbiddenError: 403, // tutupbuku.ForbiddenError
  // 404
  AccountNotFoundError: 404, // account.NotFoundError
  AdminNotFoundError: 404, // admin.NotFoundError
  AdsNotFoundError: 404, // ads.NotFoundError
  AuthEmployeeNotFoundError: 404, // auth.EmployeeNotFoundError
  BoardNotFoundError: 404, // board.NotFoundError
  BrandDeckNotFoundError: 404, // branddeck.NotFoundError (M22)
  CampaignNotFoundError: 404, // campaign.NotFoundError
  ClientNotFoundError: 404, // client.NotFoundError
  ClientPortalNotFoundError: 404, // clientPortal.PortalNotFoundError
  CreativeNotFoundError: 404, // creative.NotFoundError
  DailyActivityNotFoundError: 404, // dailyactivity.NotFoundError (F-6b koreksi berantai)
  DailyOpsNotFoundError: 404, // dailyops.NotFoundError (M19)
  FinanceNotFoundError: 404, // finance.NotFoundError
  HealthNotFoundError: 404, // health.NotFoundError
  GrokTaskNotFoundError: 404, // grokbot.NotFoundError
  InternalTaskNotFoundError: 404, // internaltask.NotFoundError
  KolNotFoundError: 404, // kol.NotFoundError
  LeadNotFoundError: 404, // leads.NotFoundError
  LiveStreamNotFoundError: 404, // livestream.NotFoundError
  MarketingNotFoundError: 404, // marketing.NotFoundError
  MilestoneNotFoundError: 404, // milestone.NotFoundError
  NotFoundError: 404, // demo.NotFoundError (see auth.NotFoundError note above)
  PdtNotFoundError: 404, // pdt.NotFoundError (G1-09)
  PerformanceNotFoundError: 404, // performance.NotFoundError
  ProductExchangeNotFoundError: 404, // productexchange.NotFoundError (PX-M2a)
  ReqNotFoundError: 404, // req.NotFoundError
  PaymentHistoryNotFoundError: 404, // paymenthistory (Payment History, 2026-11-28)
  RefundNotFoundError: 404, // refund (Refund layanan, 2026-12-11)
  KontrakNotFoundError: 404, // kontrak (Draft Kontrak Otomatis, 2026-12-15)
  MasterDeckNotFoundError: 404, // masterdeck.NotFoundError (M23)
  SalesNotFoundError: 404, // sales.NotFoundError
  ServiceNotFoundError: 404, // msl.ServiceNotFoundError
  ScsNotFoundError: 404, // scs.NotFoundError (M19 separuh SCS)
  StageNotFoundError: 404, // stage.NotFoundError
  BriefIntakeNotFoundError: 404, // briefIntake.NotFoundError
  ClientLogNotFoundError: 404, // clientLog.NotFoundError
  StoreOpsNotFoundError: 404, // storeops.NotFoundError
  TaskNotFoundError: 404, // task.NotFoundError
  TutupBukuNotFoundError: 404, // tutupbuku.NotFoundError
  // 409 — lifecycle conflicts: a dedup block, an un-closable attempt, a lead
  // whose win was already resolved, or a full-verification blocked on a
  // missing contract. 409 with the verbatim message where BI applies.
  AccountConflictError: 409, // account.ConflictError
  ActivityStageError: 409, // activity.StageError
  AdminConflictError: 409, // admin.ConflictError
  AdsConflictError: 409, // ads.ConflictError
  BoardConflictError: 409, // board.ConflictError
  BrandDeckConflictError: 409, // branddeck.ConflictError (M22)
  ChangeDecidedError: 409, // finance.ChangeDecidedError
  ChangePendingError: 409, // finance.ChangePendingError
  ClientPlatformDuplicateError: 409, // client.PlatformDuplicateError (PX-M2a §4b)
  CreativeConflictError: 409, // creative.ConflictError
  DailyActivityConflictError: 409, // dailyactivity.ConflictError (F-6b — sudah dikoreksi)
  DailyOpsConflictError: 409, // dailyops.ConflictError (M19)
  IntentLockedError: 409, // client.IntentLockedError
  GrokTaskConflictError: 409, // grokbot.ConflictError
  GrokRunInactiveError: 409, // grokbot.RunInactiveError (MCP)
  PaymentHistoryConflictError: 409, // paymenthistory (Payment History, 2026-11-28)
  RefundConflictError: 409, // refund (Refund layanan, 2026-12-11)
  KontrakConflictError: 409, // kontrak (Draft Kontrak Otomatis, 2026-12-15)
  MasterDeckConflictError: 409, // masterdeck.ConflictError (M23) — deck sudah ada / revisi basi
  InternalTaskConflictError: 409, // internaltask.ConflictError
  KolConflictError: 409, // kol.ConflictError
  LeadAlreadyResolvedError: 409, // leads.AlreadyResolvedError
  LeadBlockedError: 409, // leads.BlockedError
  LiveStreamConflictError: 409, // livestream.ConflictError
  LockedFieldError: 409, // client.LockedFieldError
  MarketingDuplicateError: 409, // marketing.DuplicateError
  MilestoneConflictError: 409, // milestone.ConflictError
  NoOutstandingError: 409, // finance.NoOutstandingError
  NotClosableError: 409, // sales.NotClosableError
  PdtConflictError: 409, // pdt.ConflictError (M20 Gelombang C — sudah terbit/belum terbit)
  ProductExchangeConflictError: 409, // productexchange.ConflictError (PX-M2a, dicadangkan PX-M2b)
  ReqConflictError: 409, // req.ConflictError
  ScheduleExistsError: 409, // finance.ScheduleExistsError
  SchemeLockedError: 409, // finance.SchemeLockedError
  SchemeNoScheduleError: 409, // finance.SchemeNoScheduleError
  ScsConflictError: 409, // scs.ConflictError (M19 separuh SCS)
  // 409 dan BUKAN 404: "katalog menarik layanan ini" adalah konflik keadaan,
  // sedangkan 404 berarti "tidak ada layanan begitu" — dua perbaikan berbeda
  // bagi orang yang membacanya, dan menyatukannya membuat penarikan yang sah
  // terbaca seperti bug data.
  ServiceArchivedError: 409, // msl.ServiceArchivedError
  ServiceInUseError: 409, // msl.ServiceInUseError (hapus ditolak, arsipkan saja)
  ServiceStateError: 409, // client.ServiceStateError
  StageConflictError: 409, // stage.ConflictError
  BriefIntakeConflictError: 409, // briefIntake.ConflictError
  StoreOpsConflictError: 409, // storeops.ConflictError
  TaskConflictError: 409, // task.ConflictError
  TutupBukuConflictError: 409, // tutupbuku.ConflictError
  // 422 — PX-M3-04, deviasi SADAR dari konvensi HTTP repo di atas (validasi
  // lain semuanya 400): PRD M3 §4 Flow C langkah 4/§7 eksplisit meminta 422
  // untuk kontrak payload bridge coverage MCN→CDPS.
  ProductExchangeContractError: 422, // productexchange.ContractError (PX-M3-B)
  // 429 — the two app-level throttles: login (all realms) and the Client
  // Portal complaint form (spec §5.2). Both carry a BI `[...]` message.
  AuthRateLimitedError: 429, // auth.RateLimitedError
  ClientPortalRateLimitedError: 429, // clientPortal.PortalRateLimitedError
  // 503 — penyimpanan dokumen kontrak (bucket `kontrak-draft`) belum dikonfigurasi
  // di environment ini; pesan BI dari `lib/kontrak-storage.ts`.
  KontrakPenyimpananError: 503,
  // M23 §4.4 — isian narasi AI. 502: model tidak menghasilkan keluaran yang bisa dipakai
  // (ditolak, terpotong, galat penyedia); 503: fitur belum diaktifkan di environment ini.
  MasterDeckGalatLlm: 502, // masterdeck.GalatLlm
  MasterDeckAiMatiError: 503, // lib/masterdeck-llm.ts
};

/**
 * Backstop SQLSTATE 22003 (numeric value out of range) untuk SEMUA route.
 *
 * Angka yang tumpah dari kolom `numeric(p,s)` hampir selalu masukan pengguna
 * yang kelebihan nol (insiden Cross Sell 2026-10-26: Rp 12 jt diketik di
 * kolom QTY ⇒ subtotal 7,2×10¹³). Penjaga utamanya tetap di domain
 * (`pastikanMuatKolomUang`) dengan label field-nya; ini hanya jaring terakhir
 * supaya kolom yang belum dijaga membalas 400 berpesan BI, bukan 500 buta.
 * Galat aslinya tetap dicatat di log server.
 */
export const MSG_ANGKA_TERLALU_BESAR =
  '[ada nilai angka yang terlalu besar untuk disimpan, data tidak tersimpan — periksa kembali jumlah/nominal yang diisi]';

function isNumericOutOfRange(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === '22003';
}

export function mapError(err: unknown): Response {
  if (err instanceof UnauthorizedError) {
    return errorJson(err.message, 401);
  }
  if (err instanceof BadRequestError) {
    return errorJson(err.message, 400);
  }
  if (err instanceof Error) {
    const status = STATUS_BY_ERROR_NAME[err.name];
    if (status !== undefined) {
      return errorJson(err.message, status);
    }
  }
  if (isNumericOutOfRange(err)) {
    console.warn('[api] SQLSTATE 22003 →400:', err);
    return errorJson(MSG_ANGKA_TERLALU_BESAR, 400);
  }
  // Unmapped throw → 500. Log the real error server-side (never in the client
  // body) so production 500s are diagnosable in the platform logs.
  console.error('[api] unhandled error →500:', err);
  return errorJson('internal server error', 500);
}

/** handle wraps a route body so any thrown error is mapped consistently. */
export async function handle(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (err) {
    return mapError(err);
  }
}

/**
 * transitionResponse renders a state-machine result: a successful transition is
 * 200; a rejection maps to a status with the engine's exact BI message —
 * `role_denied` → 403, `blocked`/other → 409 (conflict on the lifecycle).
 */
export function transitionResponse(result: statemachine.TransitionResult): Response {
  if (result.ok) {
    return json(result, 200);
  }
  const status = result.code === 'role_denied' ? 403 : 409;
  return errorJson(result.message, status);
}

/** readJson parses a JSON request body, throwing BadRequestError on failure. */
export async function readJson<T = Record<string, unknown>>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new BadRequestError('invalid JSON body');
  }
}

/**
 * readOptionalJson — like readJson, but an EMPTY body is `{}` (for routes that
 * historically took no body and gained optional fields, e.g. the Ads launch/end
 * edges' `tanggal`). A non-empty body that is not JSON is still a 400.
 */
export async function readOptionalJson<T = Record<string, unknown>>(req: Request): Promise<T> {
  let text: string;
  try {
    text = await req.text();
  } catch {
    throw new BadRequestError('invalid JSON body');
  }
  if (text.trim() === '') {
    return {} as T;
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new BadRequestError('invalid JSON body');
  }
}
