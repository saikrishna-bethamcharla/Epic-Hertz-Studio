# Studio accounts

Epic Hertz uses Supabase Auth and Postgres. Guests keep their existing browser projects. Each signed-in account has its own browser workspace for drafts, media, presets and preferences. Browser storage is local to the browser profile.

## Enable accounts

1. Create or select a Supabase project. Apply `supabase/migrations/202612110001_project_backups.sql` once through the SQL editor or `supabase db push`.
2. In Supabase Auth URL Configuration, set the Site URL to `https://epic-hertz-studio.vercel.app/`. Allow that return URL and the local development URL you use, such as `http://localhost:5173/`.
3. Enable Google in Supabase Auth. Create a Google OAuth web client, add the callback URL shown by Supabase to Google's authorized redirect URIs, and enter the Google client ID and secret in Supabase. Keep the OAuth secret there. Publish the Google consent configuration for public sign-in when ready.
4. Optionally enable GitHub with its own OAuth app and the same Supabase callback URL. Set `VITE_AUTH_GITHUB=true` in the frontend environment. For email links, enable the Email provider, configure production SMTP in Supabase, and set `VITE_AUTH_EMAIL=true`.
5. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in Vercel and redeploy. For local testing set those variables in `.env.local`. Use a publishable key. Keep service-role keys and provider secrets out of Vite variables.

## How backups work

In **Projects → This device**, choose **Back up** on a project. **Account backups** lists the signed-in user's copies. Restore a copy by selecting the original media file. A backup includes caption text, timing, formatting and lower-third settings. Media, uploaded photos, and custom font files stay in browser storage. Restoring makes a new local project. Deleting a backup removes only that cloud copy.

Before enabling public sign-in, verify Google round-trip and sign-out. Using two real accounts, confirm that a backup written by one account is unavailable to the other, including through direct PostgREST requests with the second account's access token. Confirm guest drafts remain accessible after sign-out.

## Workspace migration and verification

Apply `migrations/202612120001_studio_workspace.sql` after the original backup migration and before deploying My Studio.

- Verify a signed-out visitor sees the demo and sign-in, then check that the signed-in account lands in My Studio.
- Import a browser guest project twice, check the original guest copy remains, and use a second account to verify isolation.
- Save dictionary entries and change preset favorites, brand colors, and transcription preferences. Open another browser to verify the saved values.
- Edit a caption, wait for backup, edit again, and restore the earlier version as a copy. Attach a source under 50 MB and open it on another device.
- Export account data. Verify deletion with a disposable account, including preferences, versions, private media and the account itself.

Backups keep the 25 most recent distinct caption states. Private source uploads are opt-in and capped at 50 MB per file on the current storage plan. Account exports contain JSON project data and metadata. Uploaded video files are separate.

## Email and mobile passwords

Email/password and recovery use the enabled Supabase Email provider. For public confirmation and reset delivery, configure your own SMTP provider in Supabase Auth. The hosted default only delivers to project team addresses. Mobile signup, sign-in and recovery require an enabled Phone provider, configured SMS delivery, and `VITE_AUTH_PHONE=true`.

## Launch verification and operating limits

1. Apply dependency patches and rerun the production dependency audit and automated tests.
2. Verify Google sign-in and the sample demo on the production URL. Check that signed-out transcription returns HTTP 401, then test a real caption job with a signed-in disposable account.
3. Configure custom SMTP on Supabase Auth and test public signup and password reset with an inbox outside the project team. Enable the Phone provider and set `VITE_AUTH_PHONE=true` only after configuring your SMS provider and testing delivery. After enabling phone auth, test signup, password sign-in and SMS recovery separately.
4. Use a second disposable account to verify that account A's backups, history and source media are inaccessible to account B. Test restoration and self-deletion only with disposable projects and accounts.
5. Test backup recovery by disconnecting the browser after editing, reconnecting, and reviewing the latest version in Account Backups. Test a video above 50 MB with Upload video, verify the compressed copy plays, then restore with the original file for full-quality export.
6. Set spend alerts in the billing systems for the Gemini project and the Deepgram project. Compare provider consumption with the Vercel transcription logs. Logs contain accepted audio byte counts and measurable WAV seconds. No per-user quotas are enabled.

### Caption quality benchmark

Keep consented evaluation clips and reference annotations outside the repository. For each clip, create a reference JSON with `words: [{ word, start, end }]` using manually checked wording and times in seconds. Save the candidate API response as JSON, either with the same shape or `segments[].words[]`. Compare one clip at a time:

```sh
node scripts/measure-captions.mjs reference.json candidate.json --max-wer 0.15 --max-p95-onset-ms 180
```

Use separate reference clips for Telugu-English switches, names and short syllables, fast speech, and noise. The command reports word error rate separately from onset and end error for matched words. Choose pass thresholds from an approved baseline before evaluating a new model. Example thresholds above are starting values.

## Restore drill and incident triage

- Keep an encrypted off-site logical export of the production database. Separately inventory and back up objects in the private media bucket. Database dumps contain catalog entries and application records, while media objects need their own copy.
- Test recovery in an isolated project with disposable accounts. Confirm authentication, row-level policies, version history, and both original and proxy media restores. Record the date, restore time, and any missing data.
- Use the request reference from a failed job to find its `studio.transcription` entry in Vercel. Group entries by status and model and watch latency and fallback frequency. Provider dashboards remain the source of truth for billing and alert configuration.
- Current transcription retries retain successful chunks and extracted audio while the same editor tab remains open. Users can pause and continue after a transient failure. Reloading discards transcription progress.
- Use the WebKit smoke suite plus a physical iPhone check before announcing Safari support. The automated browser suite does not cover every device encoder, hardware restriction, or media format.
