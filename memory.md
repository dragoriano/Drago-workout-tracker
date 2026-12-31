# Dragoriano Workout Tracker

Last reviewed on 2026-12-31. Read [AGENTS.md](AGENTS.md) for working conventions and [CHANGELOG.md](CHANGELOG.md) for release details.

## Where to resume

**On 2026-12-31**, [PR 10](https://github.com/dragoriano/Drago-workout-tracker/pull/10) merged v2.12.1 (floating timer and sync reliability, `907e946`) and v2.13.0 (offline Smart Coach v4, `84525e0`) to main at `212ce3e`. CI passed. The separate GitHub Pages job failed. Check the owner's Hostinger upload independently. Each version has a separate `tmp/website-v<version>/` and `tmp/Dragoriano-PWA-v<version>.zip`.

**v2.13.1** on `codex/bug-reports` adds bug reporting. See [setup](README.md#bug-reporting-setup). The repository queue secret is configured. The owner chose public issues with **private screenshots** and a scheduled GitHub Actions publisher. Do not expose screenshots or owner details in issues. Deployment needs the main workflow and the complete Hostinger upload including PHP. Verify the scheduled job and private directory access after upload.

**The 2.11.0 website release is finished:** merged, live and tested with the owner's account. Version 2.12.0 has been live since 2026-12-31. On the owner's Galaxy S24 Ultra, rest alerts are sent on time and reach the notification shade, but they don't pop up over other apps, even with "Show as pop-up" on. The cause is unknown. Version 2.12.0 adds a floating timer window instead, and the owner confirmed that it works on that phone.

**PWA only since 2026-12-31:** the owner dropped the Android app. Do not propose Android work. [Pull request 3](https://github.com/dragoriano/Drago-workout-tracker/pull/3) removed the Android project, Capacitor packages and APK workflow. The code remains in Git history up to `eb0acc4`.

State on 2026-12-31. Check `git status -sb`, `git branch -a` and the pull request before relying on it.

| Branch | Contents | Status |
| --- | --- | --- |
| `main` | 2.13.0 (`212ce3e`) | Includes 2.12.1 and Smart Coach v4 |
| `release/v2.11.0`, `docs/release-notes-2.11.0`, `chore/security-updates` | Merged into `main` | Finished. Do not add commits |
| `chore/pwa-only` | Android removal | Merged into `main` as `7ea5b85` |
| `fix/phone-alerts` | 2.11.1, alerts and reminders on phones | Merged into `main` as `d740027` |
| `fix/alert-diagnostics` | 2.11.2, alert test and cache rule | Merged into `main` as `9ee1aa3` |
| `fix/rest-alert-wording` | 2.11.3, alerts name the next set | Merged into `main` as `04a638f` |
| `feat/floating-rest-timer` | 2.12.0, floating rest timer | Merged into `main` as `5d79d94` |
| `feat/android-google-sign-in` | Google sign-in for Android (`2b05ec0`) | Abandoned. Do not merge |

The local `main` branch is still at v2.9.0 (`f6a3e92`). Fetch before starting new work and check whether the local release branch has merged.

The live website runs the 2.12.0 build from `5d79d94`, kept in `tmp/website-v2.12.0`. Give every upload its own version.

**Verification limits.** Two isolated Chrome origins exercise the sync protocol against a simulated cloud row. A live sync between physical devices and the updated picture-in-picture window on the owner's phone remain unverified.

The ignored `android/` folder on this PC holds only old build output.

**Local setup:** the Android branch is checked out as a git worktree in `tmp/security-updates`. Old test APKs are in `tmp/apk`. Git ignores `tmp/`.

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
| 2.11.1 | Show alerts with the service worker registration, because Chrome on Android blocks `new Notification()`. The countdown hands its alert over when it finishes. Reminders are rescheduled at startup. A phone can still pause a background app, so alerts may be late or missing without a push server. | [Alerts](src/utils/nativeHardware.ts), [reminder](src/features/workouts/components/WorkoutReminder.tsx), [tap handler](public/notification-click.js) |
| 2.12.0 | Draw the countdown on a canvas and float it as a picture-in-picture video, because a web app cannot force a notification pop-up. Browsers only open the window from a tap, so it stays open between rests. | [Floating timer](src/utils/floatingTimer.ts), [rest timer](src/features/workouts/components/SessionRestTimer.tsx) |

**Smart Coach v4** uses [progression profiles](src/utils/progressionProfile.ts) and [workout coaching](src/utils/workoutCoach.ts). The original `Set.coachTarget` is optional and uses the logged set's weight unit. Keep it when a user edits a suggestion, converts units, saves, restores or syncs. Older lifts inform progression without counting as accepted suggestions. Profiles are computed on demand from three to eight comparable sessions.

**Backup privacy** matters because exported JSON can include progress photos, recorded videos and readiness check-ins. Photos and form reviews stay out of cloud sync. Active drafts stay on the device. Restoring a backup preserves unrelated records and rejects the entire import if the merged library would exceed 15 video clips.

**Rolling back** needs care. Version 2.9.0 cannot open a database upgraded to IndexedDB v10. From reading its code, it can merge the newer cloud backup, but it does not understand converted weight units or durable deletion records.

## Hosting and GitHub

- The website is lbw-motion.com/dragotracker/. It changes only when the owner uploads the built files. Before 2.11.2, the host's CDN could serve an old `sw.js` for up to a week, for some browsers only. The `.htaccess` rule now stops it from caching the update files. After the 2.11.3 upload, every browser type got the new `sw.js`, and the owner had been asked not to clear the cache. Still check each `Accept-Encoding` after an upload. The host recompresses the two PNG icons, so those never match byte for byte.
- GitHub Pages is not enabled, so the "Deploy Live PWA" workflow fails on every push to `main`. Merging does not update a website.
- `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are repository secrets since 2026-12-31. Use only the anon key, because it ships inside the app.
- Row-level security is on for the Supabase `user_backups` table, confirmed on 2026-12-31. Its insert, update and select policies all require `auth.uid() = user_id`. There is no delete policy, so the app cannot delete a cloud backup. The repository has no SQL for this setup.

## Verification and packaging

1. Run `npm run lint` for TypeScript and React hook order, then `npm test`. Keep regression tests beside the affected code.
2. For UI or workflow changes, run `npm run build` before `npm run test:e2e`. The [mobile smoke suite](scripts/e2e-smoke.mjs) uses Chrome or Chromium against `dist/`. Check Beginner and Pro layouts in light and dark themes.
3. Run `npm run build:pwa` last when handing off web assets. Check the configured `VITE_BASE_PATH`, manifest and service worker before publishing. The last PWA used `/dragotracker/`. [Vite](vite.config.ts) derives the cache ID from [package.json](package.json).

**Last verified on 2026-12-31:**

- **Release branch:** lint, 297 tests, web and Android asset builds, mobile smoke checks, offline launch with an expired sign-in, GitHub checks and a debug APK build passed.
- **Android removal:** lint, 299 tests, the PWA build, mobile smoke checks and offline launch passed.
- **2.11.1:** lint, 304 tests, the PWA build, smoke checks and offline launch passed. A browser with `new Notification()` blocked showed rest alerts and a reminder after a restart.
- **2.11.2:** the same checks passed with 305 tests. On the owner's phone, the test alert appeared and a background rest was sent on time.
- **2.11.3:** the same checks passed with 308 tests. The browser check for a paused app failed once on the final build, then passed five times on the same files. The cause is unknown. The new wording is not yet tested on a phone.
- **2.12.0:** the same checks passed with 312 tests. In desktop Chrome, the floating window kept counting while the app was hidden. The light theme was not checked by eye.
- **2.12.1 local build** passed lint, 317 tests, the production build, mobile smoke tests and offline launch. The timer test checks captured video frames while Chrome is in the background and simulates the operating system window.
- **2.13.0 local build** passed lint, 341 tests, the production build, mobile smoke tests and offline launch with a personalized squat target. Both ZIPs were checked against their production files.
- **Dependencies:** no known vulnerabilities in production packages. Four moderate ones remain in the PWA build tools.
- **Live website:** every file except the two icons matches the `57add7d` build. A clean browser opened it online and offline.
- **Real account:** the owner signed in on the PC and reported that all their data was there.
- **Unverified:** sync between two devices.
