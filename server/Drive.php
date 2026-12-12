<?php
declare(strict_types=1);

namespace Denkbrett;

final class Problem extends \RuntimeException
{
    public function __construct(public int $status, string $message, public string $reason = '')
    {
        parent::__construct($message);
    }
}

function configurationFile(string $appRoot): string
{
    $override = getenv('DENKBRETT_CONFIG_FILE');
    if ($override !== false && $override !== '') return $override;
    $private = $appRoot . '/server/private/config.php';
    return is_file($private) ? $private : $appRoot . '/server/config.php';
}

interface DriveStorage
{
    public function metadata(string $id): array;
    public function download(string $id): array;
    public function upload(string $id, array $payload): array;
}

/** Protected webspace storage, or an explicitly configured directory outside the web root. */
final class PrivateStorage
{
    private \Closure $fetch;

    public function __construct(private string $appRoot, private string $documentRoot, ?\Closure $fetch = null)
    {
        $this->fetch = $fetch ?? self::fetch(...);
    }

    private static function fetch(string $url): array
    {
        $curl = curl_init($url);
        $body = '';
        curl_setopt_array($curl, [
            CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_CONNECTTIMEOUT => 3,
            CURLOPT_TIMEOUT => 5,
            CURLOPT_PROTOCOLS => CURLPROTO_HTTPS | CURLPROTO_HTTP,
            CURLOPT_ENCODING => '',
            CURLOPT_HTTPHEADER => ['Cache-Control: no-cache'],
            CURLOPT_WRITEFUNCTION => static function ($handle, string $chunk) use (&$body): int {
                if (strlen($body) + strlen($chunk) > 65536) return 0;
                $body .= $chunk;
                return strlen($chunk);
            },
        ]);
        $ok = curl_exec($curl);
        if ($ok === false) throw new Problem(503, 'Der Webzugriffsschutz konnte nicht geprüft werden. Der Server muss seine eigene HTTPS-Adresse erreichen können.', 'storage_unverified');
        return ['status' => (int) curl_getinfo($curl, CURLINFO_RESPONSE_CODE), 'body' => $body];
    }

    private static function within(string $path, string $root): bool
    {
        return $path === $root || str_starts_with($path, rtrim($root, '/') . '/');
    }

    public function resolve(string $directory, string $publicUrl): string
    {
        if (!str_starts_with($directory, '/')) throw new Problem(503, 'Der Serverspeicher muss als absoluter Pfad eingerichtet werden. Für den Standardordner private_dir leer lassen.');
        if (!is_dir($directory) && !mkdir($directory, 0700, true) && !is_dir($directory)) throw new Problem(503, 'Der private Serverspeicher ist nicht verfügbar.');
        $real = realpath($directory);
        $app = realpath($this->appRoot);
        $webRoot = realpath($this->documentRoot) ?: $app;
        if ($real === false || $app === false || !is_writable($real)) throw new Problem(503, 'Der private Serverspeicher ist nicht schreibbar.');
        $managed = realpath($app . '/server/private');
        if ($managed !== false && $real === $managed && $managed !== $app . '/server/private') throw new Problem(503, 'Der geschützte Speicherordner darf nicht über symbolische Verknüpfungen auf andere Verzeichnisse zeigen.', 'storage_unverified');
        if ($real !== $managed && !self::within($real, $webRoot) && !self::within($real, $app)) return $real;
        if ($real !== $managed) throw new Problem(503, 'Innerhalb des Webspace bitte den geschützten Standardordner server/private verwenden.', 'storage_unverified');

        $files = [$app . '/.htaccess', $app . '/server/.htaccess', $real . '/.htaccess', $real . '/access-check.json', $real . '/access-check', $app . '/assets/denkbrett-icon.svg'];
        $hashes = [];
        foreach ($files as $file) {
            if (!is_file($file) || !is_readable($file)) throw new Problem(503, 'Bitte den vollständigen Ordner server/private einschließlich .htaccess und Prüfdateien hochladen.', 'storage_unverified');
            $hashes[] = hash_file('sha256', $file);
        }
        $fingerprint = hash('sha256', $publicUrl . $real . implode('', $hashes));
        // Keep one persistent mutex; do not rename it. No session/token data is written before verification.
        $guard = fopen($real . '/.protection.lock', 'c+');
        if ($guard === false) throw new Problem(503, 'Der private Serverspeicher ist nicht schreibbar.');
        $deadline = microtime(true) + 1;
        while (!flock($guard, LOCK_EX | LOCK_NB)) {
            if (microtime(true) >= $deadline) { fclose($guard); throw new Problem(503, 'Der Webzugriffsschutz wird gerade geprüft. Bitte kurz warten.', 'storage_unverified'); }
            usleep(50000);
        }
        try {
            $cacheFile = $real . '/.protection-check.json';
            $cache = is_file($cacheFile) ? json_decode((string) file_get_contents($cacheFile), true) : null;
            $now = time();
            if (is_array($cache) && ($cache['fingerprint'] ?? '') === $fingerprint && ($cache['checkedAt'] ?? 0) > $now - 60 && ($cache['checkedAt'] ?? PHP_INT_MAX) <= $now) return $real;
            $nonce = '?check=' . bin2hex(random_bytes(12));
            $public = ($this->fetch)($publicUrl . 'assets/denkbrett-icon.svg' . $nonce);
            if ($public['status'] !== 200 || !hash_equals(hash_file('sha256', $app . '/assets/denkbrett-icon.svg'), hash('sha256', $public['body']))) {
                throw new Problem(503, 'Die öffentliche Denkbrett-Adresse ist für die Speicherprüfung nicht erreichbar oder zeigt auf andere Dateien.', 'storage_unverified');
            }
            foreach (['access-check.json', 'access-check'] as $probe) {
                $response = ($this->fetch)($publicUrl . 'server/private/' . $probe . $nonce);
                if ($response['status'] !== 403) throw new Problem(503, 'Der private Speicher ist nicht zuverlässig vor Webzugriffen gesperrt. Bitte beide .htaccess-Dateien in server/ und server/private/ prüfen.', 'storage_unverified');
            }
            if (file_put_contents($cacheFile, json_encode(['fingerprint' => $fingerprint, 'checkedAt' => $now], JSON_THROW_ON_ERROR), LOCK_EX) === false) throw new Problem(503, 'Die Speicherprüfung konnte nicht gesichert werden.');
            chmod($cacheFile, 0600);
            return $real;
        } finally { flock($guard, LOCK_UN); fclose($guard); }
    }
}

final class GoogleDrive implements DriveStorage
{
    public const MAX_BYTES = 20 * 1024 * 1024;
    public const FIELDS = 'id,name,version,headRevisionId,md5Checksum,size,trashed,capabilities(canEdit,canShare)';

    public function __construct(private string $accessToken) {}

    /** Fixed Google endpoints only; redirects are deliberately disabled. */
    public static function request(string $url, string $method = 'GET', ?string $body = null, array $headers = []): array
    {
        $curl = curl_init($url);
        $response = '';
        curl_setopt_array($curl, [
            CURLOPT_CUSTOMREQUEST => $method,
            CURLOPT_HTTPHEADER => $headers,
            CURLOPT_CONNECTTIMEOUT => 8,
            CURLOPT_TIMEOUT => 20,
            CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_PROTOCOLS => CURLPROTO_HTTPS,
            CURLOPT_WRITEFUNCTION => static function ($handle, string $chunk) use (&$response): int {
                if (strlen($response) + strlen($chunk) > self::MAX_BYTES) return 0;
                $response .= $chunk;
                return strlen($chunk);
            },
        ]);
        if ($body !== null) curl_setopt($curl, CURLOPT_POSTFIELDS, $body);
        $ok = curl_exec($curl);
        $status = (int) curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
        if ($ok === false) throw new Problem(502, 'Google Drive ist nicht sicher erreichbar. Bitte den lokalen Entwurf behalten.', 'transport');
        if ($status < 200 || $status >= 300) {
            $mapped = match ($status) { 401 => 401, 403 => 403, 404 => 404, 429 => 429, default => 502 };
            $message = match ($mapped) {
                401 => 'Bitte erneut mit Google verbinden.',
                403 => 'Google erlaubt diesen Zugriff nicht. Bitte Freigaben und Unternehmensrichtlinien prüfen.',
                404 => 'Datei nicht erreichbar. Bitte das Board im Google-Dateidialog auswählen und das richtige Konto verwenden.',
                429 => 'Google Drive ist ausgelastet. Bitte später erneut versuchen.',
                default => 'Google Drive konnte die Anfrage nicht abschließen.',
            };
            throw new Problem($mapped, $message, $status >= 400 && $status < 500 ? 'google' : 'transport');
        }
        try { return $response === '' ? [] : json_decode($response, true, 64, JSON_THROW_ON_ERROR); }
        catch (\JsonException $error) { throw new Problem(502, 'Google hat eine ungültige Antwort geliefert.', 'transport'); }
    }

    public function call(string $path, string $method = 'GET', ?array $payload = null, bool $upload = false): array
    {
        $base = $upload ? 'https://www.googleapis.com/upload/drive/v3/' : 'https://www.googleapis.com/drive/v3/';
        return self::request($base . $path, $method, $payload === null ? null : json_encode($payload, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE),
            ['Authorization: Bearer ' . $this->accessToken, 'Content-Type: application/json']);
    }

    public function metadata(string $id): array
    {
        $meta = $this->call('files/' . rawurlencode($id) . '?' . http_build_query(['fields' => self::FIELDS, 'supportsAllDrives' => 'true']));
        if (!empty($meta['trashed'])) throw new Problem(404, 'Das Board liegt im Papierkorb von Google Drive.');
        if ((int) ($meta['size'] ?? 0) > self::MAX_BYTES) throw new Problem(413, 'Cloud-Boards dürfen höchstens 20 MB groß sein.');
        return $meta;
    }

    public function download(string $id): array
    {
        return $this->call('files/' . rawurlencode($id) . '?alt=media&supportsAllDrives=true');
    }

    public function upload(string $id, array $payload): array
    {
        return $this->call('files/' . rawurlencode($id) . '?' . http_build_query(['uploadType' => 'media', 'supportsAllDrives' => 'true', 'fields' => self::FIELDS]), 'PATCH', $payload, true);
    }

    public function create(array $payload, ?string $folder): array
    {
        $boundary = 'denkbrett_' . bin2hex(random_bytes(16));
        $meta = ['name' => ($payload['board']['name'] ?: 'Denkbrett') . '.denkbrett.json', 'mimeType' => 'application/json', 'appProperties' => ['denkbrett' => '1']];
        if ($folder !== null) $meta['parents'] = [$folder];
        $body = '--' . $boundary . "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" . json_encode($meta, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE)
            . "\r\n--" . $boundary . "\r\nContent-Type: application/json\r\n\r\n" . json_encode($payload, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE) . "\r\n--" . $boundary . "--\r\n";
        return self::request('https://www.googleapis.com/upload/drive/v3/files?' . http_build_query(['uploadType' => 'multipart', 'supportsAllDrives' => 'true', 'fields' => self::FIELDS]), 'POST', $body,
            ['Authorization: Bearer ' . $this->accessToken, 'Content-Type: multipart/related; boundary=' . $boundary]);
    }
}

/** Durable per-file mutex. Never unlink/rename .lock files; replace only the state file. */
final class LeaseStore
{
    public function __construct(private string $directory)
    {
        if (!is_dir($directory) && !mkdir($directory, 0700, true) && !is_dir($directory)) throw new Problem(503, 'Sperrspeicher ist nicht verfügbar.');
    }

    public function locked(string $fileId, callable $operation): mixed
    {
        $stem = $this->directory . '/' . hash('sha256', $fileId);
        $path = $stem . '.lock';
        $handle = fopen($path, 'c+');
        if ($handle === false) throw new Problem(503, 'Sperrspeicher ist nicht verfügbar.');
        chmod($path, 0600);
        $deadline = microtime(true) + 3;
        while (!flock($handle, LOCK_EX | LOCK_NB)) {
            if (microtime(true) >= $deadline) { fclose($handle); throw new Problem(423, 'Ein Speichervorgang läuft. Bitte kurz warten.'); }
            usleep(50000);
        }
        try {
            $raw = is_file($stem . '.json') ? file_get_contents($stem . '.json') : null;
            try { $state = $raw === null ? [] : json_decode($raw, true, 32, JSON_THROW_ON_ERROR); }
            catch (\JsonException $error) { throw new Problem(503, 'Der Sperrspeicher muss geprüft werden.'); }
            if (!is_array($state)) throw new Problem(503, 'Der Sperrspeicher muss geprüft werden.');
            $persist = static function (array $next) use ($stem): void {
                $encoded = json_encode($next, JSON_THROW_ON_ERROR);
                $temporary = $stem . '.' . bin2hex(random_bytes(8)) . '.tmp';
                $file = fopen($temporary, 'x');
                if ($file === false) throw new Problem(503, 'Sperrspeicher ist nicht verfügbar.');
                chmod($temporary, 0600);
                try {
                    if (fwrite($file, $encoded) !== strlen($encoded) || !fflush($file)) throw new Problem(503, 'Sperre konnte nicht dauerhaft gespeichert werden.');
                    if (function_exists('fsync') && !fsync($file)) throw new Problem(503, 'Sperre konnte nicht dauerhaft gespeichert werden.');
                } finally { fclose($file); }
                if (!rename($temporary, $stem . '.json')) throw new Problem(503, 'Sperre konnte nicht dauerhaft gespeichert werden.');
            };
            return $operation($state, $persist);
        } finally { flock($handle, LOCK_UN); fclose($handle); }
    }
}

final class Boards
{
    public const LEASE_SECONDS = 120;
    private \Closure $clock;

    public function __construct(private LeaseStore $store, private DriveStorage $drive, private string $coordinator, ?\Closure $clock = null)
    {
        $this->clock = $clock ?? static fn (): int => time();
    }

    public static function fileId(mixed $id): string
    {
        if (!is_string($id) || !preg_match('/^[a-zA-Z0-9_-]{1,200}$/D', $id)) throw new Problem(400, 'Ungültige Drive-Datei-ID.');
        return $id;
    }

    public static function board(mixed $board): array
    {
        if (!is_array($board) || !is_string($board['id'] ?? null) || strlen($board['id']) > 200 || $board['id'] === ''
            || !is_string($board['name'] ?? null) || !is_array($board['elements'] ?? null) || !array_is_list($board['elements']) || count($board['elements']) > 20000
            || ($board['schemaVersion'] ?? 1) !== 1) throw new Problem(400, 'Ungültiges Board oder nicht unterstützte Board-Version.');
        unset($board['drive']);
        $board['view'] = ['x' => 0, 'y' => 0, 'zoom' => 1];
        if (strlen(json_encode($board, JSON_THROW_ON_ERROR)) > GoogleDrive::MAX_BYTES - 2048) throw new Problem(413, 'Cloud-Boards dürfen höchstens 20 MB groß sein.');
        return $board;
    }

    public function envelope(array $board): array
    {
        return ['format' => 'denkbrett-shared-board', 'version' => 1, 'coordinator' => $this->coordinator, 'board' => self::board($board)];
    }

    public static function revision(array $meta): string
    {
        if (empty($meta['headRevisionId']) && !isset($meta['version'])) throw new Problem(502, 'Drive hat keinen Versionsstand geliefert.');
        return (string) ($meta['headRevisionId'] ?? $meta['version']) . ':' . ($meta['md5Checksum'] ?? '');
    }

    private function snapshot(string $id): array
    {
        for ($attempt = 0; $attempt < 3; $attempt++) {
            $before = $this->drive->metadata($id);
            $payload = $this->drive->download($id);
            $meta = $this->drive->metadata($id);
            if (self::revision($before) !== self::revision($meta)) continue;
            if (($payload['format'] ?? '') !== 'denkbrett-shared-board' || ($payload['version'] ?? 0) !== 1) throw new Problem(400, 'Diese Datei ist kein geteiltes Denkbrett-Board.');
            if (($payload['coordinator'] ?? '') !== $this->coordinator) throw new Problem(409, 'Dieses Board gehört zu einer anderen Denkbrett-Installation. Bitte den ursprünglichen Denkbrett-Link verwenden.', 'coordinator');
            return ['board' => self::board($payload['board'] ?? null), 'version' => self::revision($meta), 'canEdit' => !empty($meta['capabilities']['canEdit']), 'canShare' => !empty($meta['capabilities']['canShare'])];
        }
        throw new Problem(409, 'Die Datei wurde während des Ladens geändert. Bitte erneut laden.');
    }

    private function publicLease(array $state): ?array
    {
        $lease = $state['lease'] ?? null;
        if (!$lease || $lease['expiresAt'] <= ($this->clock)()) return null;
        return ['name' => $lease['name'], 'expiresAt' => $lease['expiresAt']];
    }

    private function usable(array $state): void
    {
        if (!empty($state['pending'])) throw new Problem(503, 'Der letzte Upload wurde nicht eindeutig bestätigt. Das Board bleibt zum Schutz vor Überschreiben gesperrt. Bitte den Betrieb kontaktieren.', 'uncertain');
    }

    public function read(string $id): array
    {
        return $this->store->locked($id, function (array $state) use ($id): array {
            $result = $this->snapshot($id);
            return $result + ['lease' => $this->publicLease($state), 'blocked' => !empty($state['pending'])];
        });
    }

    public function acquire(string $id, array $identity, string $tab): array
    {
        return $this->store->locked($id, function (array $state, callable $persist) use ($id, $identity, $tab): array {
            $this->usable($state);
            $snapshot = $this->snapshot($id);
            if (!$snapshot['canEdit']) throw new Problem(403, 'Du hast für dieses Board nur Leserechte.');
            if ($this->publicLease($state) !== null) throw new Problem(423, ($state['lease']['name'] ?: 'Eine andere Person') . ' bearbeitet dieses Board bereits – möglicherweise in einem anderen Fenster.', 'locked');
            $token = bin2hex(random_bytes(32));
            $lease = ['user' => $identity['id'], 'session' => $identity['session'], 'tab' => $tab, 'name' => $identity['name'],
                'token' => hash('sha256', $token), 'expiresAt' => ($this->clock)() + self::LEASE_SECONDS, 'version' => $snapshot['version'], 'boardId' => $snapshot['board']['id']];
            $persist(['lease' => $lease]);
            return $snapshot + ['lease' => ['token' => $token, 'expiresAt' => $lease['expiresAt']]];
        });
    }

    private function owned(array $state, array $identity, array $body): array
    {
        $lease = $state['lease'] ?? [];
        if (($lease['expiresAt'] ?? 0) <= ($this->clock)() || ($lease['user'] ?? '') !== $identity['id'] || ($lease['session'] ?? '') !== $identity['session']
            || ($lease['tab'] ?? '') !== ($body['tab'] ?? null) || !is_string($body['token'] ?? null) || !hash_equals($lease['token'] ?? '', hash('sha256', $body['token']))) {
            throw new Problem(409, 'Die Bearbeitungssperre ist abgelaufen oder gehört einer anderen Sitzung. Deine Änderungen bleiben als lokaler Entwurf erhalten.', 'lease_lost');
        }
        return $lease;
    }

    public function mutate(string $id, string $action, array $identity, array $body): array
    {
        return $this->store->locked($id, function (array $state, callable $persist) use ($id, $action, $identity, $body): array {
            $this->usable($state);
            $lease = $this->owned($state, $identity, $body);
            $meta = $this->drive->metadata($id); // Recheck Google access, including revocation, on every mutation.
            if (empty($meta['capabilities']['canEdit'])) throw new Problem(403, 'Dein Schreibzugriff auf das Board wurde entzogen.');
            if ($action === 'release') { $persist([]); return ['released' => true]; }
            if (self::revision($meta) !== $lease['version']) throw new Problem(409, 'Die Drive-Datei wurde außerhalb dieser Bearbeitung geändert. Bitte den lokalen Entwurf behalten und neu laden.', 'conflict');
            if ($action === 'save') {
                if (($body['version'] ?? '') !== $lease['version']) throw new Problem(409, 'Veralteter Speichervorgang wurde abgewiesen.', 'conflict');
                $board = self::board($body['board'] ?? null);
                if ($board['id'] !== $lease['boardId']) throw new Problem(400, 'Die Board-ID darf nicht verändert werden.');
                $payload = $this->envelope($board);
                $payload['saveId'] = bin2hex(random_bytes(16));
                // Persist BEFORE the request. A killed PHP worker or ambiguous network failure must fail closed.
                $state['pending'] = ['saveId' => $payload['saveId'], 'startedAt' => ($this->clock)()];
                $persist($state);
                try { $meta = $this->drive->upload($id, $payload); }
                catch (Problem $error) {
                    if ($error->reason !== 'transport') { unset($state['pending']); $persist($state); }
                    throw $error;
                }
                $lease['version'] = self::revision($meta);
            }
            $lease['expiresAt'] = ($this->clock)() + self::LEASE_SECONDS;
            $persist(['lease' => $lease]);
            return ['version' => $lease['version'], 'expiresAt' => $lease['expiresAt']];
        });
    }

    public function serialized(string $id, callable $operation): mixed
    {
        return $this->store->locked($id, function (array $state) use ($id, $operation): mixed {
            $this->usable($state);
            $snapshot = $this->snapshot($id);
            if (!$snapshot['canShare']) throw new Problem(403, 'Du darfst die Freigabe dieses Boards nicht ändern.');
            return $operation();
        });
    }
}
