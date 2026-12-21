-- Better Auth 1.7.2 → 1.7.31: `account."issuer"` and its unique index.
-- NOT YET APPLIED. Apply PHASE 1 before deploying a build that pins
-- better-auth 1.7.31; PHASE 2 once no 1.7.2 build serves traffic.
--
-- WHY. `better_auth_tables.sql` is 1.7.2 `auth generate` output, in which
-- `account."issuer"` is `text not null` with no default, plus a unique index on
-- ("issuer", "accountId"). From 1.7.5 Better Auth no longer declares or writes
-- that column, so every insert into `account` — every signup, every OAuth link —
-- fails the NOT NULL. Diffing `auth generate` from 1.7.2 and 1.7.31 against the
-- same config (packages/auth/src/server.ts, Stripe plugin mounted with
-- placeholder keys, empty `better_auth` schema, PostgreSQL 16) shows that column
-- and index as the ONLY difference; every other table, column and index is
-- byte-identical.
--
-- TWO PHASES, because the change is not one-way safe in one step: 1.7.2 still
-- WRITES `issuer`, 1.7.31 never does.
--   PHASE 1 relaxes the column. Both versions can then insert: 1.7.2 sets it,
--     1.7.31 leaves it NULL, and PostgreSQL treats NULLs as distinct in the
--     unique index, so new rows never collide on it. Safe to roll back across.
--   PHASE 2 removes the column and index, matching what 1.7.31's CLI emits for
--     a fresh schema. Run it only after the 1.7.31 deploy has settled: a 1.7.2
--     build fails against it on the missing column.
-- Both phases are idempotent.
-- SOT: packages/payload/migrations/better_auth_tables.sql · docs/dependency-catalog.md (better-auth)
-- SOT-KEYWORDS: better auth account issuer not null unique index 1.7.2 1.7.31 migration signup oauth

-- PHASE 1 — before the 1.7.31 deploy.
BEGIN;
ALTER TABLE "better_auth"."account" ALTER COLUMN "issuer" DROP NOT NULL;
COMMIT;

-- PHASE 2 — after the 1.7.31 deploy has settled. Uncomment to run.
-- BEGIN;
-- DROP INDEX IF EXISTS "better_auth"."account_issuer_accountId_uidx";
-- ALTER TABLE "better_auth"."account" DROP COLUMN IF EXISTS "issuer";
-- COMMIT;
