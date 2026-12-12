# Denkbrett

Denkbrett is a browser-based whiteboard. It stores boards locally in IndexedDB and can optionally share individual boards through Google Drive. There is no build step or package installation. The interface is in German.

## Features

- Canvas with zoom, panning, grid snapping, a minimap and frame-based presentations. Hold Space and drag to pan; Shift-click or drag a selection rectangle to select multiple objects.
- Sticky notes, text, shapes, freehand drawing, markers, lines and arrows. Connections can attach to objects and follow their movement. Notes support tags and optional last-editor names.
- Move, resize, rotate, duplicate, align and arrange objects; manage layers and frame contents. Groups move and change stacking order as a unit. Their menu offers ungrouping and layer order; editing their contents requires ungrouping.
- Editable wireframe components, diagram templates and a separate UML editor for class, use-case, sequence, activity, state and component diagrams.
- Tables, Kanban boards, tasks, timelines, documents and slides; image uploads, PDF attachments and web/video links.
- Multiple boards, automatic local saving, undo/redo and JSON import/export, including embedded media. Individual uploads are limited to 8 MB; shared board JSON is limited to 20 MB.

Local boards require no account and make no Google or PHP requests. Browser storage is tied to the site's origin and browser profile; use JSON exports for backups or migration to another address. Documents and slides are board objects, not Office files.

Google sharing supports sequential editing: one browser tab holds the editing lock at a time. It does not provide simultaneous editing, live cursors or automatic merging.

## Run locally

With Python 3 installed:

```sh
./run-local.sh
```

Open [http://127.0.0.1:4174](http://127.0.0.1:4174). Set `PORT` to use another port. This static server supports local boards only.

For Google integration development, use `./run-php.sh` with PHP and cURL. Set `DENKBRETT_CONFIG_FILE` to a development configuration outside the repository, use `http://127.0.0.1:4174/` as `public_url`, and register the matching OAuth callback. Set `private_dir` to a writable directory outside the document root: PHP's development server does not enforce `.htaccess` rules.

## Install on a web server

1. Upload the root HTML, CSS and JavaScript files and `assets/` to a directory such as `https://example.com/denkbrett/`. No server-side runtime is needed for local boards.
2. For Google sharing, also upload `drive-api.php` and `server/`, including `server/Drive.php`, `server/recover.php`, the supplied `.htaccess` files and both `server/private/access-check` files (`access-check` and `access-check.json`). Tests, development scripts and documentation do not need to be published.
3. Enable HTTPS and PHP 8.1 or later with cURL, sessions and JSON support. PHP must be able to reach Google's OAuth and Drive endpoints and the installation's own public HTTPS address. For larger boards, use `post_max_size = 24M` or higher, `memory_limit = 256M` or higher, and allow approximately 90 seconds per request; check proxy limits too.
4. Allow PHP to write to `server/private/`. It creates session and editing-lock directories there. All PHP workers serving this installation must use the same storage with working `flock` locks.
5. Deny HTTP access to `server/` and its contents. Apache must honor the supplied `.htaccess` files. On Nginx or another web server, configure equivalent access rules, for example `location ^~ /denkbrett/server/ { deny all; }` on Nginx.

With the default private storage, both URLs below must return **403**, not a redirect or 404:

```text
https://example.com/denkbrett/server/private/access-check
https://example.com/denkbrett/server/private/access-check.json
```

The PHP endpoint verifies these responses and the public app icon before storing session data. Alternatively, set `private_dir` to an absolute, writable directory outside the document root. Preserve the private configuration, sessions and lock files during updates; do not delete live lock files.

## Configure Google sharing

### Google Cloud project

1. Create a project in the [Google Cloud Console](https://console.cloud.google.com/) and enable **Google Drive API** and **Google Picker API**.
2. Configure the OAuth consent screen. Add the intended accounts as test users while the app is in testing; complete Google's publishing requirements before wider use. Declare `openid`, `email`, `profile` and `https://www.googleapis.com/auth/drive.file`. The `drive.file` scope grants access to files created or explicitly selected for the app. See [Drive authorization scopes](https://developers.google.com/workspace/drive/api/guides/api-specific-auth).
3. Create an OAuth client of type **Web application**. For the example installation, set the authorized JavaScript origin to `https://example.com` and the authorized redirect URI to `https://example.com/denkbrett/drive-api.php?action=callback`. The origin has no path; the callback must match exactly. See [Google's web-server OAuth setup](https://developers.google.com/identity/protocols/oauth2/web-server).
4. Create a Picker API key in the same project. Restrict it to the Google Picker API and website referrers `https://example.com/*` and `https://docs.google.com/*`; the latter is required for Picker's iframe. Record the numeric project number, not the project ID. See [Google Picker setup](https://developers.google.com/workspace/drive/picker/guides/web-picker).

### Server configuration

Copy `server/config.example.php` to `server/private/config.php` and fill in the installation URL and Google values:

```php
<?php
return [
    'public_url' => 'https://example.com/denkbrett/',
    'google_client_id' => 'YOUR_CLIENT_ID.apps.googleusercontent.com',
    'google_client_secret' => 'YOUR_CLIENT_SECRET',
    'google_picker_api_key' => 'YOUR_PICKER_API_KEY',
    'google_project_number' => 'YOUR_NUMERIC_PROJECT_NUMBER',
    'private_dir' => '', // Uses the protected server/private/ directory.
];
```

`public_url` must include the installation path and end with `/`. Configuration lookup order is `DENKBRETT_CONFIG_FILE`, then `server/private/config.php`, then the legacy `server/config.php`. The environment variable can point to a configuration outside the web root and repository. No Composer installation or database server is required.

Local configuration files, `.env` files, Google credential exports and private runtime data are excluded by `.gitignore`; keep the example configuration free of credentials. If you choose a custom configuration filename inside the repository, add its path to `.gitignore` too. Ignore rules do not remove files already tracked by Git.

## Use and verify sharing

1. Open a board and choose **Teilen → Mit Google verbinden → Dieses Board in Drive bereitstellen**. Choose a destination folder and grant the requested Drive access. Other local boards remain local.
2. Invite another Google account with viewing or editing permission and send the Denkbrett link. The recipient may need to select the same `.denkbrett.json` file through **Board aus Drive öffnen** to authorize the app's access. A link alone does not grant file access.
3. With two separate browser sessions, open the same link and choose **Bearbeitung starten**. Only one session should receive editing access. Make a change, choose **Speichern & freigeben**, then use **Aktualisieren** in the other session to check the saved result.

All participants must use the same Denkbrett installation and Drive file. Edit shared files through Denkbrett so its locking and version checks apply. On failed uploads or lost editing access, the app retains changes as a separate local draft. Google tokens expire and may require signing in again.

Further operational details, troubleshooting and recovery of an unconfirmed upload are documented in [Google Drive operations (German)](docs/google-drive.md).

## Checks

JavaScript model tests require Node.js; browser tests additionally require Playwright and Chromium. `CHROMIUM_PATH` can select an installed Chromium executable.

```sh
node tests/board.test.cjs
node --test tests/*.browser.test.cjs
php tests/drive.test.php
php tests/storage.test.php
node --test tests/drive-api.test.cjs tests/storage-http.test.cjs
```

The automated sharing tests use controlled Google responses. Verify real sign-in, permissions, saving and exclusive editing with two Google accounts after deployment.
