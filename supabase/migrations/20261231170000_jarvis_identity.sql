-- 20261231170000_jarvis_identity.sql
-- Jarvis/HRIS identity link for employee accounts (login + "connected" status).
--
-- Scope: employees only. Client contacts and vendors are separate realms and
-- keep local login — no columns added there.
--
-- jarvis_id   : the person's stable Jarvis id. Its PRESENCE means "connected":
--               a connected employee signs in via Jarvis (HRIS password); the
--               local GoTrue password is ignored. NULL = local account
--               (e.g. Yohan/Nerissa, service accounts).
-- office_email: company office email, accepted as a login identifier alongside
--               the app email.
--
-- Deactivation on HRIS off-boarding keeps using the existing
-- set_employee_banned() path (see packages/domain/src/employees.ts); nothing
-- about that changes here. No data is backfilled.

alter table public.employees
  add column if not exists jarvis_id text,
  add column if not exists office_email text;

create unique index if not exists uq_employees_jarvis_id
  on public.employees (jarvis_id)
  where jarvis_id is not null;

create unique index if not exists uq_employees_office_email
  on public.employees (lower(office_email))
  where office_email is not null;

comment on column public.employees.jarvis_id is
  'Jarvis/HRIS person id. Not null = connected: login via Jarvis (HRIS password), local password ignored.';
comment on column public.employees.office_email is
  'Company office email from HRIS; accepted as a login identifier alongside the app email.';
