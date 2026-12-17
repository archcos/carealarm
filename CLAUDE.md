# CareAlarm

## Supabase: run it, don't ask

The owner allows Claude to run SQL and other Supabase work (upgrade scripts, Edge Function deploys) on this project's live database without asking each time. Do it as part of the task; don't leave it for the owner to paste.

- Project: **CareAlarm**, ref `xprcsvwkxitcmltdlfgq` (the one in `.env.local`). The CLI login also sees other projects: never touch those. Always name the ref.
- Run a script: `npx supabase db query --remote=xprcsvwkxitcmltdlfgq --yes -f supabase/<script>.sql`
- Look only: the same with `--read-only` instead of `--yes`.
- Deploy a function: `npx supabase functions deploy <name> --project-ref xprcsvwkxitcmltdlfgq`
- This is production, with real patients. Before a change: run `npm run test:db`, then check the live database with `--read-only`. After it: check that it worked, and say what was run.
- Still ask first before anything that deletes or overwrites people's data, or cannot be undone (`drop table`, `delete`, `truncate`, dropping a column).
- A database change goes in both `supabase/schema.sql` (new databases) and a new `supabase/add-*.sql` (existing ones), with the upgrade step in README.md.
