# Gather

Gather is a calendar for plans found in WhatsApp text exports. The calendar UI is a static GitHub Pages site; its API and persistent event store run as a Render web service.

## Deploy the server to Render

1. Push this repository to GitHub.
2. In Render, choose **New → Blueprint**, select `motty-mandel/lone-soldier-calendar`, and apply the settings in [`render.yaml`](./render.yaml).
3. The blueprint uses an always-on Starter web service and a 1 GB persistent disk for the admin credential and imported plans. These Render resources are paid; a free web service can sleep and does not provide the required persistent disk.
4. The blueprint allows the GitHub Pages origin `https://motty-mandel.github.io`. If the site uses a different origin, update `ALLOWED_ORIGINS` in Render to that origin (scheme and hostname only, no path).
5. The frontend is configured for `https://motty-mandel-gather-calendar-api.onrender.com` in [`api-config.js`](./api-config.js). If Render assigns a different service URL, update this value and push the change so GitHub Pages redeploys.
6. After the first deploy, find the generated one-time admin password in the Render service logs and save it. The password hash and imported plans are stored on the persistent disk; admin sessions expire after eight hours or when the service restarts.

## Upload chats

Open the **Upload chats** page from the calendar, sign in with the admin password, and select WhatsApp `.txt` exports. The browser reads and parses the files locally; only extracted plan titles, dates, and chat names are sent to Render. Raw chat text is not uploaded or stored by the server. Admin sign-in is also required to load or edit shared imported plans; the admin token is kept in browser local storage and expires when the server session ends.

## Local development

1. Install Node.js 18 or newer.
2. Run `npm start` and open <http://127.0.0.1:8765>. Localhost automatically uses the local API. On first startup, the terminal prints a generated admin password.
3. Chat exports are parsed in the browser, and imported plan data is saved under `%USERPROFILE%\.gather-calendar`.

Run tests with:

```powershell
npm test
```
