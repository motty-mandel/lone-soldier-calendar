# Gather

Gather is a local calendar PWA for WhatsApp chat exports. WhatsApp does not create scheduled exports, so each chat still needs to be exported manually. The local server can then watch a folder for those exports.

## Run the scheduled folder importer

1. Install Node.js 18 or newer.
2. Export a chat from WhatsApp as a `.txt` file (choose **Without media**) and save it into `chat-exports`.
3. If you use a synced folder such as OneDrive or Dropbox, set `watchFolder` in `server-config.json` to that folder's local path. For example:

   ```json
   {
       "watchFolder": "C:\\Users\\you\\OneDrive\\WhatsApp Exports"
   }
   ```

4. From this directory, run:

   ```powershell
   npm start
   ```

   On first startup, the terminal prints a generated admin password once. Save it; Gather stores only its password hash in `%USERPROFILE%\.gather-calendar\admin-auth.json`.

5. Open <http://127.0.0.1:8765> and use **Admin sign in** at the top. Admin access enables manual imports and starts the watched-folder importer.

The server scans the folder immediately after admin sign-in and then every 120 minutes while at least one valid admin session is active. Sessions last up to 8 hours; signing out or letting the session expire pauses scheduled imports. Restarting the server requires signing in again. The server processes all `.txt` exports before deleting older `.txt` files, keeping only the newest one after a successful scan. If a file cannot be read or saved, cleanup is skipped so the source exports remain available to retry. Other file types are not touched.

Use a folder dedicated to chat exports: cleanup deletes older `.txt` files in that folder, and a synced drive may mirror those deletions.

The server must remain running, this computer must be on, and an admin session must be valid for scheduled scans. Manual exports are parsed in the browser; only extracted plan details are sent to the local server, never the raw chat text. Extracted event titles, dates, source names, file hashes, and the admin credential hash are stored under `%USERPROFILE%\.gather-calendar`.

To reset the admin password, stop the server, remove `%USERPROFILE%\.gather-calendar\admin-auth.json`, and start the server again. It will generate and print a new password.

The default watched folder is `chat-exports` next to the app. You can change the scan interval (`pollIntervalMinutes`) and retention (`keepNewest`) in `server-config.json`.

## Run tests

```powershell
npm test
```

The server binds to `127.0.0.1` only. It is intended for use on this computer, not as an internet-facing server.
