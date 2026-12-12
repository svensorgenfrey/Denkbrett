<?php
declare(strict_types=1);

use Denkbrett\Boards;
use Denkbrett\GoogleDrive;
use Denkbrett\LeaseStore;
use Denkbrett\Problem;
use Denkbrett\PrivateStorage;

require_once __DIR__ . '/server/Drive.php';
ini_set('display_errors', '0');
ignore_user_abort(true);

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: no-referrer');
header('Cross-Origin-Resource-Policy: same-origin');

function output(array $value, int $status = 200): never
{
    http_response_code($status);
    echo json_encode($value, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE);
    exit;
}

function redirectTo(string $url): never
{
    header('Location: ' . $url, true, 303);
    exit;
}

function configuration(): array
{
    $file = Denkbrett\configurationFile(__DIR__);
    $config = is_file($file) ? require $file : [];
    if (!is_array($config)) throw new Problem(503, 'Die Serverkonfiguration ist ungültig.');
    $config += ['public_url' => 'https://sorgenfrey.de/denkbrett/', 'private_dir' => '', 'google_client_id' => '', 'google_client_secret' => '', 'google_picker_api_key' => '', 'google_project_number' => ''];
    if ($config['private_dir'] === '') $config['private_dir'] = __DIR__ . '/server/private';
    $url = parse_url($config['public_url']);
    if (!$url || !isset($url['host']) || isset($url['query']) || isset($url['fragment']) || isset($url['user']) || isset($url['pass'])
        || !str_ends_with($config['public_url'], '/') || !(($url['scheme'] ?? '') === 'https' || (($url['scheme'] ?? '') === 'http' && in_array($url['host'], ['127.0.0.1', 'localhost'], true)))) {
        throw new Problem(503, 'Die öffentliche Denkbrett-Adresse ist ungültig.');
    }
    $config['origin'] = $url['scheme'] . '://' . $url['host'] . (isset($url['port']) ? ':' . $url['port'] : '');
    $config['cookie_path'] = $url['path'] ?? '/';
    $config['secure'] = $url['scheme'] === 'https';
    $config['configured'] = true;
    foreach (['private_dir', 'google_client_id', 'google_client_secret', 'google_picker_api_key', 'google_project_number'] as $required) {
        if (!is_string($config[$required]) || $config[$required] === '') $config['configured'] = false;
    }
    if (!extension_loaded('curl')) $config['configured'] = false;
    return $config;
}

function privateDirectory(array $config): string
{
    return (new PrivateStorage(__DIR__, $_SERVER['DOCUMENT_ROOT'] ?? __DIR__))->resolve($config['private_dir'], $config['public_url']);
}

function startSession(array $config, string $private): void
{
    $dir = $private . '/sessions';
    if (!is_dir($dir) && !mkdir($dir, 0700, true) && !is_dir($dir)) throw new Problem(503, 'Der Sitzungsspeicher ist nicht verfügbar.');
    ini_set('session.use_strict_mode', '1');
    ini_set('session.use_only_cookies', '1');
    session_name('denkbrett_' . substr(hash('sha256', $config['public_url']), 0, 12));
    session_save_path($dir);
    session_set_cookie_params(['lifetime' => 0, 'path' => $config['cookie_path'], 'secure' => $config['secure'], 'httponly' => true, 'samesite' => 'Lax']);
    if (!session_start()) throw new Problem(503, 'Die Anmeldung konnte nicht gestartet werden.');
    $_SESSION['csrf'] ??= bin2hex(random_bytes(32));
}

function input(): array
{
    if (!str_starts_with(strtolower($_SERVER['CONTENT_TYPE'] ?? ''), 'application/json')) throw new Problem(415, 'JSON-Anfrage erwartet.');
    $raw = file_get_contents('php://input', false, null, 0, GoogleDrive::MAX_BYTES + 1);
    if ($raw === false || strlen($raw) > GoogleDrive::MAX_BYTES) throw new Problem(413, 'Cloud-Boards dürfen höchstens 20 MB groß sein.');
    try { $body = json_decode($raw, true, 64, JSON_THROW_ON_ERROR); }
    catch (JsonException $error) { throw new Problem(400, 'Ungültige JSON-Anfrage.'); }
    if (!is_array($body)) throw new Problem(400, 'Ungültige Anfrage.');
    return $body;
}

try {
    $config = configuration();
    $action = $_GET['action'] ?? 'config';
    $method = $_SERVER['REQUEST_METHOD'];
    $getActions = ['config', 'session', 'login', 'callback', 'picker-token', 'open'];
    $postActions = ['logout', 'create', 'acquire', 'heartbeat', 'save', 'release', 'invite'];
    if (!in_array($action, array_merge($getActions, $postActions), true)) throw new Problem(404, 'Unbekannte Aktion.');
    if (($method !== 'GET' || !in_array($action, $getActions, true)) && ($method !== 'POST' || !in_array($action, $postActions, true))) throw new Problem(405, 'Diese HTTP-Methode ist nicht erlaubt.');
    if ($action === 'config') output(['configured' => $config['configured'], 'publicUrl' => $config['public_url']]);
    if (!$config['configured']) throw new Problem(503, 'Google Drive ist noch nicht eingerichtet. Bitte die Serverkonfiguration vervollständigen.');
    $private = privateDirectory($config);
    startSession($config, $private);

    if ($method === 'POST') {
        if (isset($_SERVER['HTTP_ORIGIN']) && $_SERVER['HTTP_ORIGIN'] !== $config['origin']) throw new Problem(403, 'Anfrage von einer anderen Website abgewiesen.');
        if (!hash_equals($_SESSION['csrf'], $_SERVER['HTTP_X_DENKBRETT_CSRF'] ?? '')) throw new Problem(403, 'Die Sitzung ist nicht mehr aktuell. Bitte neu laden.', 'csrf');
    }

    if ($action === 'login') {
        $return = $_GET['return'] ?? '';
        if (!is_string($return) || !preg_match('/^#(?:drive=[a-zA-Z0-9_-]{1,200}|share=1)$/D', $return)) $return = '#share=1';
        $state = bin2hex(random_bytes(32));
        $verifier = rtrim(strtr(base64_encode(random_bytes(48)), '+/', '-_'), '=');
        $_SESSION['oauth'] = ['state' => $state, 'verifier' => $verifier, 'return' => $return, 'expires' => time() + 600];
        session_write_close();
        redirectTo('https://accounts.google.com/o/oauth2/v2/auth?' . http_build_query([
            'client_id' => $config['google_client_id'], 'redirect_uri' => $config['public_url'] . 'drive-api.php?action=callback', 'response_type' => 'code',
            'scope' => 'openid email profile https://www.googleapis.com/auth/drive.file', 'state' => $state,
            'code_challenge' => rtrim(strtr(base64_encode(hash('sha256', $verifier, true)), '+/', '-_'), '='), 'code_challenge_method' => 'S256',
            'access_type' => 'online', 'prompt' => 'select_account',
        ]));
    }

    if ($action === 'callback') {
        $oauth = $_SESSION['oauth'] ?? [];
        unset($_SESSION['oauth']);
        if (($oauth['expires'] ?? 0) < time() || !is_string($_GET['state'] ?? null) || !hash_equals($oauth['state'] ?? '', $_GET['state'])) throw new Problem(400, 'Die Google-Anmeldung ist abgelaufen. Bitte erneut starten.');
        if (isset($_GET['error'])) { $_SESSION['login_error'] = 'Die Google-Anmeldung wurde abgebrochen.'; session_write_close(); redirectTo($config['public_url'] . $oauth['return']); }
        if (!is_string($_GET['code'] ?? null) || strlen($_GET['code']) > 4096) throw new Problem(400, 'Google hat keinen gültigen Anmeldecode geliefert.');
        $tokens = GoogleDrive::request('https://oauth2.googleapis.com/token', 'POST', http_build_query([
            'client_id' => $config['google_client_id'], 'client_secret' => $config['google_client_secret'], 'code' => $_GET['code'], 'code_verifier' => $oauth['verifier'],
            'redirect_uri' => $config['public_url'] . 'drive-api.php?action=callback', 'grant_type' => 'authorization_code',
        ]), ['Content-Type: application/x-www-form-urlencoded']);
        if (!is_string($tokens['access_token'] ?? null) || !in_array('https://www.googleapis.com/auth/drive.file', explode(' ', $tokens['scope'] ?? ''), true)) throw new Problem(403, 'Bitte den Zugriff auf ausgewählte Google-Drive-Dateien erlauben.');
        $user = GoogleDrive::request('https://openidconnect.googleapis.com/v1/userinfo', 'GET', null, ['Authorization: Bearer ' . $tokens['access_token']]);
        if (!is_string($user['sub'] ?? null)) throw new Problem(401, 'Das Google-Konto konnte nicht bestätigt werden.');
        session_regenerate_id(true);
        $_SESSION['csrf'] = bin2hex(random_bytes(32));
        $_SESSION['google'] = ['token' => $tokens['access_token'], 'expires' => time() + min(3600, (int) ($tokens['expires_in'] ?? 3600)),
            'user' => ['id' => $user['sub'], 'name' => (string) ($user['name'] ?? $user['email'] ?? 'Google-Nutzer'), 'email' => (string) ($user['email'] ?? '')]];
        session_write_close();
        redirectTo($config['public_url'] . $oauth['return']);
    }

    if ($action === 'logout') { $_SESSION = []; session_destroy(); output(['disconnected' => true]); }
    $google = $_SESSION['google'] ?? null;
    $valid = $google && $google['expires'] > time() + 15;
    if ($action === 'session') {
        $result = ['user' => $valid ? $google['user'] : null, 'csrf' => $_SESSION['csrf'], 'message' => $_SESSION['login_error'] ?? '',
            'pickerApiKey' => $config['google_picker_api_key'], 'projectNumber' => $config['google_project_number']];
        unset($_SESSION['login_error']);
        session_write_close();
        output($result);
    }
    if (!$valid) throw new Problem(401, 'Bitte mit Google verbinden oder die Anmeldung erneuern.');
    $identity = $google['user'] + ['session' => hash('sha256', session_id())];
    session_write_close(); // Do not serialize unrelated tabs behind PHP's session lock.
    if ($action === 'picker-token') output(['accessToken' => $google['token']]);
    $drive = new GoogleDrive($google['token']);
    $boards = new Boards(new LeaseStore($private . '/leases'), $drive, $config['public_url']);
    if ($action === 'open') output($boards->read(Boards::fileId($_GET['fileId'] ?? null)));
    $body = input();
    if ($action === 'create') {
        $folder = isset($body['folderId']) ? Boards::fileId($body['folderId']) : null;
        $payload = $boards->envelope(Boards::board($body['board'] ?? null));
        $meta = $drive->create($payload, $folder);
        output(['fileId' => Boards::fileId($meta['id'] ?? null), 'version' => Boards::revision($meta), 'canEdit' => !empty($meta['capabilities']['canEdit']), 'canShare' => !empty($meta['capabilities']['canShare']), 'board' => $payload['board']], 201);
    }
    $fileId = Boards::fileId($body['fileId'] ?? null);
    if ($action === 'acquire') {
        if (!is_string($body['tab'] ?? null) || !preg_match('/^[a-zA-Z0-9_-]{8,100}$/D', $body['tab'])) throw new Problem(400, 'Ungültige Bearbeitungssitzung.');
        output($boards->acquire($fileId, $identity, $body['tab']));
    }
    if ($action === 'invite') {
        $email = $body['email'] ?? '';
        $role = $body['role'] ?? '';
        if (!is_string($email) || strlen($email) > 254 || !filter_var($email, FILTER_VALIDATE_EMAIL) || !in_array($role, ['reader', 'writer'], true)) throw new Problem(400, 'Bitte eine gültige E-Mail-Adresse und Zugriffsrolle wählen.');
        $link = $config['public_url'] . '#drive=' . $fileId;
        $boards->serialized($fileId, fn () => $drive->call('files/' . rawurlencode($fileId) . '/permissions?' . http_build_query([
            'supportsAllDrives' => 'true', 'sendNotificationEmail' => 'true', 'emailMessage' => 'Denkbrett öffnen: ' . $link,
        ]), 'POST', ['type' => 'user', 'role' => $role, 'emailAddress' => $email]));
        output(['invited' => true]);
    }
    output($boards->mutate($fileId, $action, $identity, $body));
} catch (Problem $error) {
    if (session_status() === PHP_SESSION_ACTIVE) session_write_close();
    output(['error' => $error->getMessage(), 'reason' => $error->reason], $error->status);
} catch (Throwable $error) {
    // Log neither tokens, OAuth codes nor board contents.
    error_log('Denkbrett: internal error (' . get_class($error) . ')');
    if (session_status() === PHP_SESSION_ACTIVE) session_write_close();
    output(['error' => 'Der Server konnte die Anfrage nicht abschließen. Lokale Änderungen bitte behalten.'], 500);
}
