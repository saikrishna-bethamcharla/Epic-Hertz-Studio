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
