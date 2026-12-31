# Dragoriano Workout Tracker

Last reviewed on 2026-12-31. Read [AGENTS.md](AGENTS.md) for working conventions and [CHANGELOG.md](CHANGELOG.md) for release details.

## Where to resume

State on 2026-12-31. Check `git status -sb`, `git branch -a` and the pull request before relying on it.

| Branch | Contents | Status |
| --- | --- | --- |
| `main` | v2.9.0 (`f6a3e92`) | Unchanged on GitHub |
| `release/v2.11.0` | v2.9.1 to v2.11.0, offline sign-in fix, dependency updates (`aa0401a`) | [Pull request 1](https://github.com/dragoriano/Drago-workout-tracker/pull/1), checks passed, not merged |
| `feat/android-google-sign-in` | The release branch plus Google sign-in for Android (`2b05ec0`) | Pushed, no pull request |

The package version is still 2.11.0 and Android uses version code 23. The three later changes are under "Unreleased" in the changelog. If 2.11.0 has already been installed or uploaded anywhere, choose a new version before releasing.

**Next steps:**

1. The owner tests a real account on the PC. Export data from the current app first. Signing in syncs with the real cloud backup immediately.
2. The owner adds `com.dragoriano.workouttracker://auth-callback` to the redirect URLs in Supabase, then tests the APK on a phone.
3. After the owner approves, merge pull request 1. Add the Android branch to the release only if the phone test passes.
4. Build a fresh `dist/` and give it to the owner to upload to lbw-motion.com. The `dist/` in the project folder predates the dependency updates.

**Local setup:** the Android branch is checked out as a git worktree in `tmp/security-updates`. Test APKs are in `tmp/apk`. Git ignores `tmp/`. Run `npm install` in the project folder after stopping the local test server, because its packages predate the dependency updates.

[task_plan.md](task_plan.md), [progress.md](progress.md) and [findings.md](findings.md) contain earlier planning notes. Check the current code and changelog before resuming an older task.

## Data and workflow decisions

The app uses React 19, TypeScript, Vite, Zustand and IndexedDB. Workout logging must work offline with Supabase disabled. Check [types](src/types/index.ts), [store](src/store/useAppStore.ts) and [database](src/storage/db.ts) together when changing persisted data.

| Release | Behavior to preserve | Starting points |
| --- | --- | --- |
| 2.9.1 | Restore drafts after hydration and before autosave. Confirm replacement of a freestyle draft. Save the workout, program changes and form review links atomically. Keep the draft on failure. | [Draft hook](src/features/workouts/hooks/useWorkoutDraft.ts), [completion hook](src/features/workouts/hooks/useWorkoutCompletion.ts) |
| 2.9.2 | Keep local records and drafts separate by profile. Sync uses edit timestamps, deletion records and retries for concurrent updates. | [Account scope](src/storage/accountScope.ts), [sync](src/storage/supabaseSync.ts), [merge rules](src/utils/syncMerge.ts) |
| 2.10.0 | Preserve original weight units in storage. Convert for display. Each gym has separate kg and lb equipment. Changes to pending loads must leave completed sets intact. | [Unit conversion](src/utils/workoutUnits.ts), [gym inventory](src/utils/gymInventory.ts), [gym hook](src/features/workouts/hooks/useSessionGym.ts) |
| 2.10.1 | IndexedDB v10 stores compact workout snapshots. Rebuild prior exercise history from saved sessions. Validate and preview JSON imports before committing all changes in one transaction. | [History](src/utils/workoutHistory.ts), [backup format](src/utils/localBackup.ts), [import and export](src/storage/localBackup.ts) |
| 2.11.0 | Keep media reads out of startup. Fetch reviews by session and load photos on demand. Keep rest timer ticks independent of the workout form. | [Local media](src/store/useLocalMedia.ts), [coaching](src/features/workouts/hooks/useSessionCoaching.ts), [rest timer](src/features/workouts/components/SessionRestTimer.tsx) |
| Unreleased | Open the saved account's profile at startup without waiting for Supabase, even with an expired token. An empty session is a sign-out only when the saved account is gone too. | [Saved session](src/storage/savedSession.ts), [startup](src/main.tsx) |
| Unreleased, Android branch | Return from Google through a custom link and redeem its code with PKCE. Ignore links without a sign-in pending on this device. The link must match in code, the Android manifest and Supabase. | `src/storage/nativeAuth.ts` on that branch |

**Backup privacy** matters because exported JSON can include progress photos, recorded videos and readiness check-ins. Photos and form reviews stay out of cloud sync. Active drafts stay on the device. Restoring a backup preserves unrelated records and rejects the entire import if the merged library would exceed 15 video clips.

**Rolling back** needs care. Version 2.9.0 cannot open a database upgraded to IndexedDB v10. From reading its code, it can merge the newer cloud backup, but it does not understand converted weight units or durable deletion records.

## Hosting and GitHub

- The website is lbw-motion.com/dragotracker/. It changes only when the owner uploads `dist/`.
- GitHub Pages is not enabled, so the "Deploy Live PWA" workflow fails on every push to `main`. Merging does not update a website.
- `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are repository secrets since 2026-12-31. Use only the anon key, because it ships inside the app.
- This PC has no Android SDK. Build APKs with `gh workflow run android-release.yml --ref <branch>` and download the artifact. A manual run publishes no release. A `v*` tag does.
- No signing keystore is configured, so builds use a temporary debug key. Expect Android to require uninstalling the previous app, which deletes its local data. Set up a permanent key before regular Android releases.
- Nobody has confirmed row-level security on the Supabase `user_backups` table. The repository has no SQL for it.

## Verification and packaging

1. Run `npm run lint` for TypeScript and React hook order, then `npm test`. Keep regression tests beside the affected code.
2. For UI or workflow changes, run `npm run build` before `npm run test:e2e`. The [mobile smoke suite](scripts/e2e-smoke.mjs) uses Chrome or Chromium against `dist/`. Check Beginner and Pro layouts in light and dark themes.
3. For Android changes, run `npm run build:android` after web checks. This rebuilds `dist/` and runs Capacitor sync. Creating a signed APK or AAB requires a separate native build.
4. Run `npm run build:pwa` last when handing off web assets. Check the configured `VITE_BASE_PATH`, manifest and service worker before publishing. The last PWA used `/dragotracker/`. [Vite](vite.config.ts) derives the cache ID from [package.json](package.json).

**Last verified on 2026-12-31:**

- **Release branch:** lint, 297 tests, web and Android asset builds, mobile smoke checks, offline launch with an expired sign-in, GitHub checks and a debug APK build passed.
- **Android branch:** lint, 302 tests, the same browser checks and a simulated Android sign-in passed. Its debug APK (run 35) built and contains the correct Supabase settings and return link.
- **Dependencies:** no known vulnerabilities in production packages. Nine remain in build tools without a safe fix.
- **Unverified:** sync with a real Supabase account, Google sign-in on a phone and installation on an Android device.
