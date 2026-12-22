# Gather

Gather is a calendar that finds plans in WhatsApp text exports and images. The calendar UI is a static GitHub Pages site; its API and persistent event store run as a Render web service.

## Deploy the server to Render

1. Push this repository to GitHub.
2. In Render, choose **New → Blueprint**, select `motty-mandel/lone-soldier-calendar`, and apply the settings in [`render.yaml`](./render.yaml).
3. The blueprint uses an always-on Starter web service and a 1 GB persistent disk for the admin credential and imported plans. These Render resources are paid; a free web service can sleep and does not provide the required persistent disk.
4. The API allows the GitHub Pages origin `https://motty-mandel.github.io` by default. To allow an additional frontend origin, add it to `ALLOWED_ORIGINS` in Render (scheme and hostname only, no path).
5. The frontend is configured for `https://lone-soldier-calendar1.onrender.com` in [`api-config.js`](./api-config.js). If Render assigns a different service URL, update this value and push the change so GitHub Pages redeploys.
6. Create a Gemini API key in [Google AI Studio](https://aistudio.google.com/app/apikey) and add it as the Render environment variable `GEMINI_API_KEY`. The blueprint marks it as a secret input; never commit the key to GitHub. `GEMINI_MODEL` defaults to `gemini-3.8-flash`.
7. Set the Render `ADMIN_PASSWORD` secret to the fixed password you want to keep using. The server stores only its salted hash on the persistent disk and never prints the password. Startup fails if `ADMIN_PASSWORD` is unset. Admin sessions expire after eight hours or when the service restarts.

Imported plans are saved in `folder-sync.json` under the mounted persistent disk and do not expire automatically. Scheduled cleanup only removes older source `.txt` exports from the watched folder; it does not remove saved plans. Plans remain until an admin explicitly deletes them.

## Upload chats

Open **Upload chats**, sign in, select `.txt` exports and/or JPG, PNG, GIF, or WebP images, then explicitly consent and choose **Analyze**. The server sends those selected contents to Google’s Gemini API for extraction. Gather does not store raw files; it shows suggested titles, dates, hosts, times, links, confidence, and evidence for review before saving selected plans. Gemini API usage may be billed to your Google account. Anyone with the calendar link can view imported plans; admin sign-in is required to import or edit them. Manually added plans remain on the device where they were created. The admin token is kept in browser local storage and expires when the server session ends.

## Install on iPhone

Open the deployed site in Safari, tap **Share**, then **Add to Home Screen**. Gather provides an iPhone home-screen icon and standalone display metadata. Shared plans, sign-in, and uploads still need an internet connection.

## Local development

1. Install Node.js 18 or newer.
2. Set `GEMINI_API_KEY` and `ADMIN_PASSWORD` in the environment, run `npm start`, and open <http://127.0.0.1:8765>. Localhost automatically uses the local API. `ADMIN_PASSWORD` is required; the server will not start without it.
3. Imported plan data is saved under `%USERPROFILE%\.gather-calendar`; source files are processed in memory and are not saved by Gather.

Run tests with:

```powershell
npm test
```
