<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `get_connector_setup_url` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Workshop architecture
- Keep workshop business types, readiness calculation and demo reducer in `src/lib/workshop.ts`; shared rules must stay testable independently of the interface.
- Cloud writes use role-checked atomic PostgreSQL RPCs; never grant direct task/status writes or derive live SMS readiness solely in the browser.
- Demo mode is a compile-time constant (`DEMO_BUILD`, `src/lib/demo.ts`), only available in local development; it must never be reachable in production. Authenticated real records are stored in Supabase under RLS.
- Keep roles in `user_roles`, never editable profile metadata; new signups get no workshop role automatically.
- Private documents use the `dossiers` bucket with case-scoped access and short-lived signed URLs.
- Shared navigation and workshop state are in `src/components`; each main section has a TanStack file route, and filters use URL search parameters.

- Keep customer/vehicle schemas and demo registry rules in `src/lib/registry.ts`, and shared registry state in `src/components/registry-provider.tsx`, so navigation preserves ephemeral demo edits.
- Registry records are office-only, written through role-checked RPCs; case links are explicit and never rewrite historical reception fields.
- Quote/invoice rules, rates and legal mentions live in `src/lib/quotes.ts` (PDF in `src/lib/quote-pdf.ts`); Cloud writes go through the `quote_action` and `invoice_draft_action` RPCs only; invoices are immutable snapshots with chronological numbering, created by issuing an editable `invoice_drafts` row (from an accepted quote or directly from a case, `quote_id` nullable) so numbers are never consumed by drafts.
- Brand visuals: the real logo is the CDN asset `src/assets/logo-carrosserie-vendeville.png.asset.json`, shown unframed on dark zones whose colour matches its background; accent blue = `--primary`, taupe = `--border`/`--secondary`; status colours stay semantic.
- AI quote review (`src/lib/quote-review.functions.ts`) is advisory only; invoicing requires an explicit human confirmation checkbox in the quote detail.
- Every route is private by default: the root `beforeLoad` (`src/routes/__root.tsx`) checks session and role on the server; public paths are listed in `src/lib/auth/access.ts`. Every business server function uses `requireStaff`. Import the client from `@/lib/supabase` (cookie session), never `@/integrations/supabase/client`.
- Server functions receive the user session through `src/lib/supabase-auth-attacher.ts`, which must pass the bearer token as request `headers` (not `sendContext`); otherwise every `requireSupabaseAuth` call fails as unauthorized.
- The technician role renders `src/components/technician-workspace.tsx` on `/` and `/interventions` with a reduced menu; keep it limited to tasks where the user is main technician or helper, and to the `task_action` / `add_task_comment` RPCs.
- Service prices live in the `service_rates` table as append-only dated versions (written only through the `save_service_rate` RPC); resolution rules stay in `src/lib/rates.ts` and quote lines copy the price, so rate changes never touch saved quotes or invoices.
- Quote and invoice lists are paged and filtered by Lovable Cloud inside `src/components/quotes-page.tsx`; `QuotesProvider` only holds demo lists, company settings and rates, so no screen loads every quote.
- Planning rules (slots, conflicts, occupancy, timer display) live in `src/lib/planning.ts`; scheduling writes go through the `plan_task` RPC, and work timers are kept by the database (`tasks_timer` trigger + `task_timer` RPC) so time keeps running when the app is closed and one person never has two running timers.
- Purchasing and stock rules live in `src/lib/parts.ts`; writes use role-checked RPCs, stock is derived from idempotent movements, technicians never read purchase prices, and purchase documents stay in the private `achats` bucket.
- Profitability/objectives rules live in `src/lib/profitability.ts`; real figures come from the responsable-only `profitability_report` RPC mirroring `buildReport`; costs, payments and objectives are append-only RPC writes and never alter invoices.
- Quote/invoice lines carry their own `vat_rate` (fallback: the document rate); per-rate totals come from `totals()` in `src/lib/quotes.ts` and SQL `document_ttc`, which must stay identical.
- Sent quotes and issued invoices are archived as original PDFs in the private office-only `archives` bucket (insert/read only, never replaced or deleted).
- Vehicle return requires a conforming quality check by a lead (chef d’atelier or admin) through `quality_check`, reset when a task reopens, and a signed restitution inspection (`sign_inspection`) unless an admin override exists. `caseStatus` and `search_cases` must stay in step and mirrored in the demo reducer.
- Quote assistants (mécanique, carrosserie, pare-brise) only build lines through pure functions in `src/lib/quote-builders.ts`; lines stay editable, discounts are `Remise` lines with a negative price, and insurance cover lowers the customer balance, never the document total.
- Commercial document writes (quote save/accept/refuse/send/invoice, archive upload) are responsable-only in the RPCs and in `canWrite`; accueil keeps read access.
- Expertise import rules (missing/uncertain data, expert vs internal rates, report comparison) live in `src/lib/expertise.ts`; the AI reading (`expertise.server.ts`) is a proposal only, never fills a missing amount, and reports are saved through the admin-only `save_expertise_report` RPC with files under `<case>/expertises/` in `dossiers`.
- PDF model (mécanique / carrosserie / pare-brise) is the stored `template` or derived by `documentModel`; sections come from `documentSections` in `src/lib/quotes.ts`, so totals never depend on the model.
- Roles: seven values in `app_role`, one row per account in `user_roles` (`disabled_at` = account disabled). Database checks go through `has_role` (super_admin includes responsable; technicien includes carrossier and peintre), `is_office`, `is_lead`, `is_supervisor`; the UI mirrors them only through `src/lib/roles.ts`, never by comparing role strings.
- États des lieux (`/etats-des-lieux`, supervisors only): rules in `src/lib/inspections.ts` are mirrored by `sign_inspection` in SQL, which is the authority. Tables are read-only for every API role; all writes go through RPCs. A signed record, its photos and signatures are locked by triggers; a correction is a new version (`revise_inspection`). Signing a restitution goes through `case_action('return')`. The PDF is generated and attached once by the server (`inspection.server.ts`), files live in the private `etats-des-lieux` bucket, and the vehicle shapes in `src/lib/vehicle-silhouettes.ts` feed both the screen and the PDF.
- Account management: `/utilisateurs`, RPCs `set_staff_role`, `set_staff_active`, `rename_staff`, `list_staff`; server functions in `src/lib/users.functions.ts` must call `check_staff_action` with the caller token before using `accountAdmin()` (service_role, server only). Log in `role_changes`; a trigger protects the last active super_admin.
- Workshop management (migration 0026): stored task statuses never change; the seven displayed states come from `taskState` in `src/lib/pilotage.ts`. `tasks.assignee_id` is the main technician, `task_members` the helpers (use `workersOf`), `cases.manager_id` / `case_members` the vehicle team. Writes go only through `save_task`, `task_action`, `save_case_followup`, `add_task_comment`, `correct_task_time`, `authorize_return`; `task_time_log` holds time per person and `tasks.worked_seconds` is its total, maintained by the database.
- Planning conflicts and overload are warnings, never a refusal. Finishing tasks never notifies the customer. Only the `checkQuality` server function sends the automatic "vehicle ready" e-mail, once per case (`claim_ready_email`); never add another automatic trigger.
- Skills (`staff_skills`) only order people in assignment lists (`suggestPeople`); permissions come from roles. `/aide` screenshots live in `public/aide-images` and must show fictional data only.
- Signed inspections are read by technicians only through `case_reception` (damages and photos, no signature or identity data); nothing in workshop management may write to `inspection*` tables.
- A vehicle is physically received only on an accepted quote of its own case (migration 0034, `docs/vehicle-reception-process.md`). `reception_check` is the single definition; triggers `guard_case_reception`, `guard_quote` and `guard_task_start` apply it to every role, service_role included. Never add an override, never infer acceptance from sending or from the reception. `case_status` (SQL) and `caseStatus` (TS) must stay identical; « à l’atelier » means `isPresent`.
- Online quote signature (migration 0035, `docs/electronic-signature.md`) goes through `src/lib/documenso.server.ts` and `src/lib/signature.server.ts`, server only. A webhook is only a signal: the state is always read back from Documenso, and only `signature_accept` turns a signature into an accepted quote. Never write `signature_requests` directly, never auto-receive the vehicle, never log a webhook body or a signing link.
- Accepted quotes are frozen: changes go through `quote_action('revise')` before reception and a complementary quote after it. Extra work carries `tasks.needs_quote` until its quote line exists and is accepted (`quote_hold`).
- Data quality (migrations 0037 and 0038, `docs/data-quality/`): `data_rules` is the single rule list and `gate_issues` the only definition used to block a step; `src/lib/quality.ts` mirrors the formats and shares its examples with the database tests. The score never unlocks anything, exceptions never apply to the accepted quote or its proof, and missing historical values stay empty.
