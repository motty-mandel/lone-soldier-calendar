# Gather

Gather is a calendar that finds plans in WhatsApp text exports and images. The calendar UI is a static GitHub Pages site; its API and persistent event store run as a Render web service.

## Deploy the server to Render

1. Push this repository to GitHub.
2. In Render, choose **New → Blueprint**, select `motty-mandel/lone-soldier-calendar`, and apply the settings in [`render.yaml`](./render.yaml).
3. The blueprint uses an always-on Starter web service and a 1 GB persistent disk for the admin credential and imported plans. These Render resources are paid; a free web service can sleep and does not provide the required persistent disk.
4. The API allows the GitHub Pages origin `https://motty-mandel.github.io` by default. To allow an additional frontend origin, add it to `ALLOWED_ORIGINS` in Render (scheme and hostname only, no path).
5. The frontend is configured for `https://lone-soldier-calendar1.onrender.com` in [`api-config.js`](./api-config.js). If Render assigns a different service URL, update this value and push the change so GitHub Pages redeploys.
6. Create a Gemini API key in [Google AI Studio](https://aistudio.google.com/app/apikey) and add it as the Render environment variable `GEMINI_API_KEY`. The blueprint marks it as a secret input; never commit the key to GitHub. `GEMINI_MODEL` defaults to `gemini-3.8-flash`.
7. After the first deploy, find the generated one-time admin password in the Render service logs and save it. The password hash and imported plans are stored on the persistent disk; admin sessions expire after eight hours or when the service restarts.

## Upload chats

Open **Upload chats**, sign in, select `.txt` exports and/or JPG, PNG, GIF, or WebP images, then explicitly consent and choose **Analyze**. The server sends those selected contents to Google’s Gemini API for extraction. Gather does not store raw files; it shows suggested titles, dates, hosts, times, links, confidence, and evidence for review before saving selected plans. Gemini API usage may be billed to your Google account. Anyone with the calendar link can view imported plans; admin sign-in is required to import or edit them. Manually added plans remain on the device where they were created. The admin token is kept in browser local storage and expires when the server session ends.

## Local development

1. Install Node.js 18 or newer.
2. Set `GEMINI_API_KEY` in the environment, run `npm start`, and open <http://127.0.0.1:8765>. Localhost automatically uses the local API. On first startup, the terminal prints a generated admin password.
3. Imported plan data is saved under `%USERPROFILE%\.gather-calendar`; source files are processed in memory and are not saved by Gather.

Run tests with:

```powershell
npm test
```
