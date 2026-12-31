# Dragoriano Workout Tracker

Last reviewed on 2026-12-31. Read [AGENTS.md](AGENTS.md) for working conventions and [CHANGELOG.md](CHANGELOG.md) for release details.

## Where to resume

- The working tree on `main` contains **v2.11.0**. Android uses version code 23. At this review, `HEAD` was `f6a3e92` and its package version was still 2.9.0. Run `git status --short` before editing. Preserve the modified and untracked files that make up the newer releases.
- The last requested milestones were v2.10.1 followed by v2.11.0. Both were built locally as separate PWAs. No deployment was performed in that session. No next release has been selected.
- [task_plan.md](task_plan.md), [progress.md](progress.md) and [findings.md](findings.md) contain earlier planning notes. Check the current code and changelog before resuming an older task.

## Data and workflow decisions

The app uses React 19, TypeScript, Vite, Zustand and IndexedDB. Workout logging must work offline with Supabase disabled. Check [types](src/types/index.ts), [store](src/store/useAppStore.ts) and [database](src/storage/db.ts) together when changing persisted data.

| Release | Behavior to preserve | Starting points |
| --- | --- | --- |
| 2.9.1 | Restore drafts after hydration and before autosave. Confirm replacement of a freestyle draft. Save the workout, program changes and form review links atomically. Keep the draft on failure. | [Draft hook](src/features/workouts/hooks/useWorkoutDraft.ts), [completion hook](src/features/workouts/hooks/useWorkoutCompletion.ts) |
| 2.9.2 | Keep local records and drafts separate by profile. Sync uses edit timestamps, deletion records and retries for concurrent updates. | [Account scope](src/storage/accountScope.ts), [sync](src/storage/supabaseSync.ts), [merge rules](src/utils/syncMerge.ts) |
| 2.10.0 | Preserve original weight units in storage. Convert for display. Each gym has separate kg and lb equipment. Changes to pending loads must leave completed sets intact. | [Unit conversion](src/utils/workoutUnits.ts), [gym inventory](src/utils/gymInventory.ts), [gym hook](src/features/workouts/hooks/useSessionGym.ts) |
| 2.10.1 | IndexedDB v10 stores compact workout snapshots. Rebuild prior exercise history from saved sessions. Validate and preview JSON imports before committing all changes in one transaction. | [History](src/utils/workoutHistory.ts), [backup format](src/utils/localBackup.ts), [import and export](src/storage/localBackup.ts) |
| 2.11.0 | Keep media reads out of startup. Fetch reviews by session and load photos on demand. Keep rest timer ticks independent of the workout form. | [Local media](src/store/useLocalMedia.ts), [coaching](src/features/workouts/hooks/useSessionCoaching.ts), [rest timer](src/features/workouts/components/SessionRestTimer.tsx) |

**Backup privacy** matters because exported JSON can include progress photos, recorded videos and readiness check-ins. Photos and form reviews stay out of cloud sync. Active drafts stay on the device. Restoring a backup preserves unrelated records and rejects the entire import if the merged library would exceed 15 video clips.

## Verification and packaging

1. Run `npm run lint` for TypeScript and React hook order, then `npm test`. Keep regression tests beside the affected code.
2. For UI or workflow changes, run `npm run build` before `npm run test:e2e`. The [mobile smoke suite](scripts/e2e-smoke.mjs) uses Chrome or Chromium against `dist/`. Check Beginner and Pro layouts in light and dark themes.
3. For Android changes, run `npm run build:android` after web checks. This rebuilds `dist/` and runs Capacitor sync. Creating a signed APK or AAB requires a separate native build.
4. Run `npm run build:pwa` last when handing off web assets. Check the configured `VITE_BASE_PATH`, manifest and service worker before publishing. The last PWA used `/dragotracker/`. [Vite](vite.config.ts) derives the cache ID from [package.json](package.json).

**Last verified on 2026-12-24** for v2.11.0. Lint, 291 tests, mobile smoke checks, offline launch, PWA installability, database migration, import rollback and Android asset sync passed. Live Supabase sync and installation on an Android device remain unverified.
