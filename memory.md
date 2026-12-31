# Dragoriano Workout Tracker

Last reviewed on 2026-12-31. Read [AGENTS.md](AGENTS.md) for working conventions and [CHANGELOG.md](CHANGELOG.md) for release details.

## Roadmap to v3.0.0

**Keep the roadmap in this file.** Read it before planning the next release. Update it whenever priorities, scope or release status change. Mark a release live only after verifying the deployed PWA, then move **Next** to the first unfinished release. Record completed work in [CHANGELOG.md](CHANGELOG.md).

**Live — v3.3.1** shipped to [Hostinger](https://lbw-motion.com/dragotracker/) after [PR 16](https://github.com/dragoriano/Drago-workout-tracker/pull/16) merged at `d3a45e3`. Chrome preserved a synthetic draft when upgrading from v3.3.0. A fresh offline session counted the scheduled workout and excluded both an unrelated program and a different day of the same program.

| Version | Status | Focus | Planned work |
| --- | --- | --- | --- |
| v2.15.0 | Included in v3 | Advanced analytics | Stats compares muscle work, volume, measurements and strength over 7, 28 or 84 days. |
| v2.16.0 | Included in v3 | Personalized recommendations | Review weekly effort, reduced direct work and comparable exercise improvements with reasons for the next step. |
| v2.17.0 | Included in v3 | Adaptive program builder | Preview set changes, familiar swaps and adjustments to repeated weekday slots. Confirm to save a paused copy. |
| v2.18.0 | Included in v3 | Recovery intelligence | Review 24- and 48-hour estimates, personal recovery adjustments and deload signals. |
| v2.19.0 | Physical sync check open | Experience and reliability | Improved dashboard, backup safeguards and two-profile sync tests. Verify between two physical devices. |
| v2.20.0 | Included in v3 | Coaching integration | Open Training coach on Home for the weekly review, goals and explanations. |
| v3.0.0 | Shipped | Personal Training Intelligence | Connect today's workout, effort, progress, recovery and next week's plan in one offline experience. |

Keep core training available offline, preserve workout history and protect private data throughout. Use minor releases for features and patch releases for fixes informed by GitHub bug reports. Run the project checks before deployment.

## Roadmap after v3.0.0

| Version | Status | Focus | Scope |
| --- | --- | --- | --- |
| v3.0.1 | Included in v3.3 | Reliability | Recover from a failed IndexedDB open, protect edits during undo and filter misleading plateau alerts. |
| v3.1.0 | Included in v3.3 | Coaching feedback | Rate a completed lift on its summary. Keep the rating with the workout across offline use, unit changes, backup and sync. |
| v3.2.0 | Included in v3.3 | Personalized progression | Explain how a rating affects the next target. Detect repeated stalls and show the next outcome in Home → Training coach. |
| v3.3.0 | Shipped | Smart program generation | Workouts → Build a program. Choose goal, equipment, frequency, available minutes and experience. Preview and save a paused program. |
| v3.3.1 | **Live** | Stability and data integrity | Fixed the 15 audited issues. Only the scheduled workout from its own program counts on the scheduled local date. |
| v3.3.2 | Local build | Follow-up regression fixes | Protect drafts across tabs, pin gym-specific inputs, preserve ratings on restore and sync, and correct empty workouts, schedule rollover, timed holds, coaching and program sharing. |
| v3.4.0 | Proposed | Long-term trends | Analyze progress over longer training blocks and estimate future progress. |
| v4.0.0 | Proposed | Adaptive training coach | Coordinate training decisions over multiple blocks using outcomes and feedback. |

## Where to resume

**Next** — Publish v3.3.2 when requested and verify the upgraded PWA on Hostinger. Physical two-device sync and the signed-in bug reporting flow, including owner-only screenshot access, remain manual checks. v3.4.0 is the next proposed feature release.

**v3.3.2 verification** — Lint, 450 app tests, the production PWA build, the full Chrome suite with zero console or page errors, offline checks, PHP queue checks and nine publisher tests passed. Two tabs saved both sets once. IndexedDB rejected a separate duplicate save. Chrome confirmed the 80 kg to 35 kg gym switch, empty workout handling, midnight rollover, the 45-second hold and restored ratings after simulated sync.

**v3.3.2 compatibility** — Drafts now carry a stable session ID and gym. Older drafts without any automatic load markers preserve their existing inputs on gym changes. Completed workouts store exercise-level ratings separately from eligibility and retain the per-set representation for older clients. Schedule credit requires at least one completed set from the scheduled program and day on the assigned local date. Imported training blocks start on the import date.

**v3.3.1 data compatibility** — Ratings and clears carry `coachTarget.feedbackAt`. A rating-only save preserves the workout’s previous version in `workoutUpdatedAt`. Missing fields are supported for older backups. A stale workout can still be saved to history, but a changed or deleted program is left alone. Home can move an orphaned draft to a dedicated standalone slot after confirmation.

**v3.3.1 verification** — Lint, 426 app tests, the production PWA build, Chrome smoke tests, offline checks, PHP queue tests and nine publisher tests passed. Sync used two isolated profiles with a simulated remote row. [PR CI](https://github.com/dragoriano/Drago-workout-tracker/actions/runs/52987230421) and [main CI](https://github.com/dragoriano/Drago-workout-tracker/actions/runs/52987766268) passed. The separate Pages job failed at setup. Verified 72 ZIP entries, 61 live assets and the compressed entry files. Uploaded 45 new assets, index.html and sw.js. Confirmed the live screenshot preview, offline generation, ratings, plateau detection, exercise launch and weekly adherence.

**Feedback and progression** — One vote per coached exercise per session. `Set.coachTarget.feedback` is optional. Atomic edits check the stored workout timestamp and preserve source units. Existing backups and IndexedDB v10 remain compatible. Stats can flag a possible stall from three workouts. Smart Coach adapts after at least four matching exposures spanning ten days. Do not double-count an exercise, stack two adjustments or let a new prescription inherit a rating.

**Smart programs** — Generated routines are separate paused copies with fresh IDs, weekday pins and blank working weights. The app uses the Home duration estimate plus a setup and rest budget. Dumbbells require a bench. Fixed bars are only assumed for calisthenics and full gyms. Joint flags can limit the available movements.

**Physical sync check** — On a dedicated test account, use two physical devices with separate local profiles. Create a scheduled routine on one, a paused copy on the other and record different workouts offline. Reconnect, sync both ways and compare the workout IDs, units, schedule, active status and check-ins. Confirm local drafts and private media stay on their original devices. Delete a synthetic session, reconnect the second device and check it stays deleted. Use only test records.

**Coaching implementation** — All recommendations run locally using existing history. The only new draft field is optional `adjustmentHandled`. Keep it across reloads and unit changes. Program adaptations use up to three comparable exposures in 28 days and four complete weeks for pinned frequency. Recovery forecasts assume rest and use six weeks of check-ins. Extra time is a planning heuristic. No cloud schema or backup format change.

**On 2026-12-31**, [PR 10](https://github.com/dragoriano/Drago-workout-tracker/pull/10) merged v2.12.1 (floating timer and sync reliability, `907e946`) and v2.13.0 (offline Smart Coach v4, `84525e0`) to main at `212ce3e`. CI passed. The separate GitHub Pages job failed. Check the owner's Hostinger upload independently. Each version has a separate `tmp/website-v<version>/` and `tmp/Dragoriano-PWA-v<version>.zip`.

**v2.14.0** adds adaptive workout days to Home. When Smart Suggestions is enabled, local recovery and recent performance can trigger a choice of alternative days. **Compare** shows duration, working sets, exercises, readiness estimates and the reason for suggesting a change. Preview and restore leave the program and history intact. Completing an alternate advances the usual rotation from that day. To verify the live version, check [the service worker](https://lbw-motion.com/dragotracker/sw.js) and Settings → About.

**v2.13.1** deployed to [lbw-motion.com/dragotracker](https://lbw-motion.com/dragotracker/) after [PR 11](https://github.com/dragoriano/Drago-workout-tracker/pull/11) merged at `dbf8604`. The scheduled GitHub publisher uses a dedicated Actions secret. Screenshots stay private for 90 days and only the designated signed-in owner can open the link. See [setup](README.md#bug-reporting-setup). Keep the queue directory outside public_html and never include user information in issue tests.

**Phone testing history.** On the owner's Galaxy S24 Ultra, rest alerts reached the notification shade on time but did not pop up over other apps, even with "Show as pop-up" on. The cause is unknown. The owner confirmed the floating timer introduced in 2.12.0 worked on that phone.

**PWA only since 2026-12-31:** the owner dropped the Android app. Do not propose Android work. [Pull request 3](https://github.com/dragoriano/Drago-workout-tracker/pull/3) removed the Android project, Capacitor packages and APK workflow. The code remains in Git history up to `eb0acc4`.

State on 2026-12-31. Check `git status -sb`, `git branch -a` and the pull request before relying on it.

| Branch | Contents | Status |
| --- | --- | --- |
| `codex/stability-3.3.1` | v3.3.1 | Merged into `main` at `d3a45e3` and deployed to Hostinger |
| `codex/roadmap-3.3` | v3.0.1 through v3.3.0 | Merged into `main` at `8153d8c` and deployed to Hostinger |
| `codex/roadmap-3.0` | v2.15.0 through v3.0.0 | Merged into `main` at `6623a77` and deployed to Hostinger |
| `codex/adaptive-programming` | 2.14.0 | Merged into `main` at `3981ac4` and deployed to Hostinger |
| `codex/bug-reports` | 2.13.1 (`dbf8604`) | Merged with bug reporting and Smart Coach v4 |
| `release/v2.11.0`, `docs/release-notes-2.11.0`, `chore/security-updates` | Merged into `main` | Finished. Do not add commits |
| `chore/pwa-only` | Android removal | Merged into `main` as `7ea5b85` |
| `fix/phone-alerts` | 2.11.1, alerts and reminders on phones | Merged into `main` as `d740027` |
| `fix/alert-diagnostics` | 2.11.2, alert test and cache rule | Merged into `main` as `9ee1aa3` |
| `fix/rest-alert-wording` | 2.11.3, alerts name the next set | Merged into `main` as `04a638f` |
| `feat/floating-rest-timer` | 2.12.0, floating rest timer | Merged into `main` as `5d79d94` |
| `feat/android-google-sign-in` | Google sign-in for Android (`2b05ec0`) | Abandoned. Do not merge |

The v3.3.1 app was released from `main` at `d3a45e3`. Fetch before starting new work.

The v3.3.1 release files are in `tmp/website-v3.3.1` and `tmp/Dragoriano-PWA-v3.3.1.zip`. The rollback build is in `tmp/website-v3.3.0`. Give every upload its own version.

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

- Hostinger serves the tracker under `lbw-motion.com/dragotracker/`. Update only that subdirectory. The Hostinger file connector supports batched uploads. Upload new assets first, verify hashes, then update `index.html` and `sw.js`. Keep prior hashed assets available to old tabs. Preserve the `.htaccess` cache rules and recheck each `Accept-Encoding`. The host recompresses the two PNG icons.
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
- **2.14.0** passed lint, 357 tests, PHP and publisher tests, the production build and the mobile smoke suite. Comparison, preview and restore worked in both modes and themes. A separate offline check selected the second alternative from the comparison and started it.
- **Dependencies:** no known vulnerabilities in production packages. Four moderate ones remain in the PWA build tools.
- **Live website 2.13.1** passed checks of all 57 assets, compressed entry files, Chrome installation, screenshot preview and offline workout start. An existing 2.12.0 browser session upgraded on reload. A synthetic queue entry with a sample screenshot was verified on the server. The [publisher](https://github.com/dragoriano/Drago-workout-tracker/actions/runs/52970884642) created [test issue 12](https://github.com/dragoriano/Drago-workout-tracker/issues/12), now closed. Anonymous screenshot access was denied. The temporary test job and fixture script were removed. A real Google sign-in, form submission and owner image retrieval still need live verification.
- **Real account:** the owner signed in on the PC and reported that all their data was there.
- **v3.0.0** passed lint, 383 app tests, PHP queue tests, 9 publisher tests, both builds and mobile smoke tests. The mobile suite checked cancel and save of a paused copy, unchanged originals and no repeated recovery trim after reload. Both [PR CI](https://github.com/dragoriano/Drago-workout-tracker/actions/runs/52977032153) and [main CI](https://github.com/dragoriano/Drago-workout-tracker/actions/runs/52977381460) passed. The separate Pages workflow failed during site setup. All 71 ZIP entries and 60 live assets were verified. Only new hashed assets, index.html and sw.js were uploaded.
- **v3.3.0** passed lint, 403 app tests, PHP queue tests, 9 publisher tests, both builds and Chrome mobile smoke tests. The generator was checked across 12,096 combinations. [PR CI](https://github.com/dragoriano/Drago-workout-tracker/actions/runs/52982835929) and [main CI](https://github.com/dragoriano/Drago-workout-tracker/actions/runs/52983310940) passed. The separate Pages job failed at setup. Verified 72 ZIP entries and 61 live assets. A live offline check saved a paused plan and a “Too hard” rating, detected a four-session plateau and changed the next set from eight reps to seven.
- **Unverified:** sync between two physical devices.
