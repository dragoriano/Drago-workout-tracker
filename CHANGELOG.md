# Changelog

## [Unreleased]

## [3.3.2] - 2026-12-31

- A workout draft keeps one ID across tabs. A stale tab warns you before it can overwrite or finish a newer draft. A failed save keeps the workout available for retry.
- Switching gyms before logging a set refreshes automatic machine loads, the coach target and the history preview. Manual inputs are preserved. Once you log a set, resuming the workout keeps its gym even if the default changes.
- Finish requires a completed set. Empty historical workouts stay visible without advancing a program or counting toward weekly adherence. Home and the weekly card refresh at local midnight. Reminders ignore deleted day assignments.
- Restoring a backup preserves the chosen ratings and clears across subsequent syncs. Ratings survive set edits and equal-time workout conflicts resolve consistently. Saving history without changing its time keeps the original seconds.
- Working targets now use working sets even when a drop set comes first. A skipped exercise no longer hides a completed duplicate. Quick Workout uses the previous timed hold with suggestions off. Switching units preserves close comparisons between actual and target loads.
- Editing a generated hold preserves its duration through rest changes. Explicit zero rest skips the automatic countdown. Equipment checks account for the bar needed for hanging leg raises.
- Shared programs keep tempo and training block settings. Imports start a fresh block, omit workout history and reject malformed exercise lists.

## [3.3.1] - 2026-12-31

- Sync preserves logged weights and reps when another device rates an older copy. Rating changes and clears follow the exercise through edits. Stale summaries refresh before you retry a rating.
- Finishing a workout preserves newer program edits and deletions. If a program or day disappears, resume its draft as a standalone workout without replacing a separate Quick Workout draft.
- Weekly adherence counts only the matching workout from the scheduled program on the scheduled local date. Duplicated and shared programs keep valid weekday assignments, equipment and experience.
- The coach separates machine history by gym, ignores skipped lifts and late ratings when judging follow-up performance, and compares weights consistently across units. Extra reps go to the first ordinary working set. Analytics suppresses stale plateau alerts after high-rep work.
- The logger recognizes fixed-bar requirements at dumbbell-only gyms and honors generated hold durations on first start.

## [3.3.0] - 2026-12-31

- Build a program from Workouts or the Home coaching dashboard. Choose your goal, equipment, experience, training frequency and time per workout. Review the schedule, working sets, duration estimates and any gaps caused by joint flags before saving a separate paused program.
- The generator works offline. It leaves active routines, completed workouts and drafts untouched.

## [3.2.0] - 2026-12-31

- Smart Coach detects repeated work across at least four comparable sessions spanning ten days. It can suggest one extra rep on the first working set, a lighter session or a hold. Recovery checks and deloads take priority.
- Home shows lift progress and how the next logged workout compared with a rated target. A rating and a plateau adjustment never stack.

## [3.1.0] - 2026-12-31

- Rate eligible coached lifts on the workout summary. Ratings are optional, editable and stored with completed targets, preserving original weights across display-unit changes, backups and sync.
- The next workout explains how ratings and recorded performance informed the recommendation. Stale feedback writes cannot recreate deleted workouts.

## [3.0.1] - 2026-12-31

- Allow IndexedDB to retry after a failed open or closed connection. Expanded backup and sync regression checks.
- Count a repeated exercise only once per workout in plateau alerts. Exclude stale or incompatible sessions and recognize lower effort at a matching load. Undoing a plateau adjustment now keeps subsequent edits, completions and deletions.

## [3.0.0] - 2026-12-31

- Personal Training Intelligence brings the roadmap below into one offline PWA update. Open **Training coach** on Home for today's choice, effort, recovery, goal progress and a preview of next week's plan. Starting, changing and activating workouts remain explicit choices.
- Open workouts and deloads take priority. The daily recommendation considers the selected workout's muscles and linked exercise goals. The weekly review keeps progress visible when recovery takes priority.

## [2.20.0] - 2026-12-31

- Added an expandable coaching dashboard with the weekly review, active goals, reasons for recommendations and links to Stats and Goals. Detailed coaching loads on demand.

## [2.19.0] - 2026-12-31

- Home now respects paused programs, refreshes draft and daily summaries during long sessions, and shares the Stats calendar window. Reused history calculations across renders.
- Backup confirmation lists all collections, checks the selected profile and checks merged video capacity before writing. Prevented overlapping backup actions. Extended sync regression tests to include paused proposals, schedule IDs and readiness.

## [2.18.0] - 2026-12-31

- Added a two-day recovery forecast based on logged work, effort and post-training check-ins, with guidance for early or scheduled deloads.
- Prevented stacking fatigue and readiness changes, including after resuming a draft. Undoing a trim preserves subsequent set edits.

## [2.17.0] - 2026-12-31

- Added an adaptive program preview for volume, exercise selection and training frequency. Saving requires confirmation and creates a paused copy with new IDs and remapped weekdays.

## [2.16.0] - 2026-12-31

- Added weekly comparisons for workouts, sets, effort and comparable exercise performance. Suggestions explain reductions in direct muscle work and flag sparse evidence.

## [2.15.0] - 2026-12-31

- Stats compares muscle training, lifting volume, strength estimates and measurements over 7, 28 and 84 days. Fixed the seven-day chart counting sessions on the same date in a different year.

## [2.14.0] - 2026-12-31

- Home suggests an optional, better-recovered workout in the same program when a planned muscle is marked fatigued and at least two working sets in the last 72 hours reached RPE 9 or missed a saved coach target.
- Select **Compare** to see eligible days ranked by their lowest main-muscle recovery estimate. Compare exercises, working sets and estimated time. The explanation counts high-effort sets and missed targets separately, counting each set only once.
- Preview the alternative and its exercises, restore the original, or start the chosen day. An active draft, a pinned workout today, a low readiness check-in or a deload takes priority. Suggestions respect joint guards and work offline.

## [2.13.1] - 2026-12-31

- Report a bug from Settings, a workout, its summary or a routing error. Hold the Settings tab to capture the screen you are on, or use Alt + Shift + B.
- Preview, replace or remove a screenshot before sending. Signed-in users can publish the report text and app details to GitHub Issues. Only the designated owner can open the private screenshot link for 90 days.
- The server queues reports for GitHub Actions. If offline, you can copy the text and keep logging workouts.

## [2.13.0] - 2026-12-31

- Smart Coach v4 learns from up to eight recent sessions per weighted lift. After two successful increases it uses their median size, capped by the existing progression and equipment rules. Repeated misses and lighter overrides can lead to smaller steps, extra reps or a hold.
- **Why this target?** shows the recent evidence behind the recommendation. **Use coach target** restores eligible pending sets while leaving completed work untouched.
- Suggested weights and reps travel with logged sets through draft recovery, unit conversion, JSON backups and sync. The coach works offline. Older workouts still contribute without counting as accepted suggestions.

## [2.12.1] - 2026-12-31

- The floating rest timer keeps the set number visible for long exercise names. You can close the window from the workout, and pausing preserves fractional seconds.
- Fixed a sync issue that could discard a recreated fuel entry when another device's clock was ahead. Edits to older records now account for their original timestamps. A restore rechecks the signed-in account before reporting success.
- Added browser checks for two independent local profiles sharing a simulated cloud backup, and for the floating timer across both themes and workout modes.

## [2.12.0] - 2026-12-31

- The rest timer can float over other apps in a small window that shows the countdown and then the next set. This is a trial: a phone may slow it down in the background.

## [2.11.3] - 2026-12-31

- Rest alerts name the next set, such as "Next: Bench Press, set 2 of 3". They used to say "Time for Recovery".
- Settings explains how to make alerts pop up over other apps on Android.

## [2.11.2] - 2026-12-31

- Settings → Background Rest Alerts has a test button that shows why an alert failed. It also says whether the phone paused the app during the last background rest.
- The hosting rules ask browsers and CDNs to recheck the app's update files, so uploads reach devices sooner.

## [2.11.1] - 2026-12-31

- Rest alerts and workout reminders now use the service worker, which phones require. Tapping one returns to the app.
- A rest alert no longer gets cancelled when the on-screen countdown finishes first in the background.
- Workout reminders are scheduled again each time the app starts. They need the app to be open or in the background.
- Opening the app offline with an expired sign-in now opens that account's local profile immediately. Previously startup waited for Supabase and then showed the empty guest profile. A failed token refresh no longer counts as a sign-out.
- Updated dependencies to clear all known vulnerabilities in shipped packages, including Capacitor, React Router and Vite.
- Removed the Android app and Capacitor. The app is now a PWA only. Keep Screen Awake, rest alerts, vibration and sounds still use browser features.

## [2.11.0] - 2026-12-24

- Home and active workouts no longer load the photo or form review libraries at startup. Workout summaries fetch linked reviews, Analytics reads media on demand, and Settings retains only clip totals.
- The rest timer updates independently of the workout form. Exercise cards reuse calculations for coaching, equipment and history.
- Split workout draft recovery and autosave, completion, gym selection and coaching into dedicated hooks. Extracted set rows, coaching prompts and history previews from exercise cards.
- Added React hook order checks to lint and fixed a conditional hook in the history editor.

## [2.10.1] - 2026-12-24

- JSON exports now include readiness check-ins, progress photos and form reviews with recorded video. These files contain private media. Cloud sync still excludes photos and form reviews.
- Validate a backup before writing, review its contents and confirm the import. Matching records and included settings are restored as local edits. Unrelated records and active drafts remain in place. Older JSON backups are supported.
- JSON, CSV and multi-program QR imports use a single transaction per import. An import that would exceed the 15-clip limit stops without deleting any clips.
- IndexedDB v10 removes duplicate exercise history from session snapshots. Coach summaries rebuild prior history from the original workouts.

## [2.10.0] - 2026-12-24

- Save separate kg and lb equipment for each gym. The plate calculator, weight controls, warm-ups and coach use the active gym's bar, plates, dumbbells and stacks.
- Switch gyms mid-workout. Snap Loads adjusts pending working sets and Adapt All suggests compatible exercises for unstarted lifts. Both actions support undo. Workout history shows the gym used.
- Switching units converts saved workouts, programs, drafts, personal records, weight measurements and goals for display. Shared programs carry their original unit and exercise equipment.
- IndexedDB v9 tags older workouts and programs with the profile's saved unit, defaulting to kg. Legacy backups use their own saved preference when available. Mixed units in older untagged records cannot be inferred individually.

## [2.9.2] - 2026-12-21

- Cloud backups carry edit timestamps and durable deletion records. Concurrent updates retry against the newest backup.
- Each account has separate local data, drafts and sync status. On first sign-in, choose whether the existing offline profile belongs to that account.
- Reset removes only the active local profile. Synced data can be restored from the cloud.

## [2.9.1] - 2026-12-21

### Fixed
- Opening a workout directly now waits for local data before restoring and autosaving a draft. This prevents a startup crash and loss of in-progress sets.
- Starting a repeat or a workout from the exercise library asks before replacing an existing freestyle draft.
- Finishing a workout saves the session, program changes, and form review links in one IndexedDB transaction. If saving fails, the draft remains available for retry.

## [1.8.0] - 2026-11-24

### Added
- **Supersets & Giant Sets Workflow (`A1` / `A2` / `A3`)**: Group header bar showing round progress (`Round X/Y`) and shared round rest timer (`45s–180s`), clean split-on-unlink for 3+ giant sets, automatic round advance (`A1 -> A2 -> ... -> shared rest`) with jump banner, and superset-aware duration estimation.
- **Timed, Bodyweight & Assisted Tracking Modes**: Support for Timed Holds (`duration` seconds, inline hold stopwatch with `Start Hold` / `Stop & Log`, `-5s/+5s` steppers, `+5s` coach progression, and `duration` PRs), Bodyweight reps (weighted/unweighted with `+1 rep` overload), and Assisted lifts (`-weight` display and `-2.5` reduced assistance overload), across Active Workout, Program Editor, Quick Add, Custom Exercises, History, Session Editor, CSV export (`Tracking Mode`, `Duration (s)`), and Summary cards.
- **Program Sharing & Upgraded Summary Cards**: Individual program sharing via lazy-loaded `ProgramShareModal` (QR code, copyable `DRG2:` share code, JSON export, plain-text summary) and `ImportProgramModal` (QR camera scan, code/JSON paste with live preview, JSON file import, safe UUID remapping); upgraded `WorkoutSummaryPage` with `9:16` / `4:5` / `1:1` aspect ratio switcher, 4 card studio gradients (`Obsidian`, `Ember`, `Emerald`, `Steel`), mode/superset formatting, and inline feedback toasts.
- **GitHub Actions CI & Android Debug APK Release**: Added `.github/workflows/ci.yml` (`lint`, `test`, `build`, `build:android` asset check) and `.github/workflows/android-release.yml` (automated Java 21 + Android SDK debug APK build + GitHub Release attachment on `v*` tags), plus optional Supabase env guards so zero-secret CI builds boot cleanly offline.

### Changed
- **Release Metadata**: Bumped `package.json`, `package-lock.json`, Workbox `cacheId` (`dragotracker-v1.8.0`), `SettingsPage`, and Android (`versionCode 4`, `versionName "1.8.0"`).

## [1.7.0] - 2026-11-24

### Added
- **Estimated 1RM & Barbell Plate Calculator**: Live Epley `e1RM` tracking, training percentage strips in progress charts, Strength Benchmarks leaderboard, and a customizable kg/lbs barbell plate calculator.
- **Set Types & Effort Logging**: Per-set Working, Warmup (`W`), Drop (`D`), and Failure (`F`) tags plus `RPE` (`6–10`) / `RIR` (`0–4`) logging integrated into Smart Coach, PRs, 1RM math, Analytics, and History.
- **Muscle Recovery & Weekly Volume Tracker**: 7-group weekly effective set targets and recovery readiness `%` surfaced across Home, Analytics, and Active Workout.
- **Custom Exercise Library & Quick Freestyle Workout**: IndexedDB v4 `customExercises` store, JSON/Supabase backup support, unified search/swap integration, `/quick-workout` freestyle sessions, and saving freestyle sessions as programs.
- **Smart Auto-Syncing Goals & Body Trends**: Auto-updating goals linked to exercise e1RM/weight, monthly workouts, weekly volume, streaks, and body weight, plus 7-day moving averages and weekly rate-of-change trends.
- **Session Comparison & PR Progression Timeline**: Side-by-side session diffs (`Volume`, `Sets`, `Duration`, per-exercise deltas) and a filterable chronological PR milestone timeline.
- **Warm-Up Set Ramp Generator & One-Handed Gym Controls**: Plate-rounded 40%/60%/80% warm-up generator, `±` quick weight/rep steppers, and live per-exercise rest timer presets (`45s–180s`).
- **Workout History Editor & CSV Export**: Past-session editor with automatic volume & PR recalculation and RFC-4180 CSV export across History, Analytics, and Settings.

### Changed
- **Light/Dark Theme Polish**: Improved light-mode muted text contrast (`--text-muted`), theme-aware card borders and chart bars (`MuscleGroupChart`, `ProgressRing`), responsive calendar cards, and dark-only calendar icon scheme scoping.
- **Release Metadata**: Bumped `package.json`, `package-lock.json`, Workbox `cacheId` (`dragotracker-v1.7.0`), `SettingsPage`, and Android (`versionCode 3`, `versionName "1.7.0"`).

## [1.6.0] - 2026-11-23

### Added
- Granular Vite code splitting, CSS ambient backdrop (replacing 10 MB bundled MP4s), route-level lazy loading, strict TypeScript null checks, timestamp-based rest timer, voice countdown setting, extracted analytics/coach/session components, and unit test suite.
