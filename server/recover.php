<?php
declare(strict_types=1);
// Only clear an uncertain upload when its exact saveId is proven present in a downloaded Drive file.
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
require_once __DIR__ . '/Drive.php';
use Denkbrett\{Boards, LeaseStore, Problem};
if ($argc !== 3) { fwrite(STDERR, "Usage: php server/recover.php DRIVE_FILE_ID DOWNLOADED_BOARD_JSON\n"); exit(1); }
try {
    $config = require Denkbrett\configurationFile(dirname(__DIR__));
    if (($config['private_dir'] ?? '') === '') $config['private_dir'] = __DIR__ . '/private';
    $id = Boards::fileId($argv[1]);
    $payload = json_decode(file_get_contents($argv[2]), true, 64, JSON_THROW_ON_ERROR);
    if (($payload['coordinator'] ?? '') !== $config['public_url'] || ($payload['format'] ?? '') !== 'denkbrett-shared-board') throw new RuntimeException('Wrong downloaded file or coordinator.');
    (new LeaseStore($config['private_dir'] . '/leases'))->locked($id, static function (array $state, callable $persist) use ($payload): void {
        if (empty($state['pending']['saveId']) || !is_string($payload['saveId'] ?? null) || !hash_equals($state['pending']['saveId'], $payload['saveId'])) {
            throw new RuntimeException('Upload completion is not proven. Keep the lock and create a new shared file from the local draft instead.');
        }
        $persist([]);
    });
    echo "Confirmed upload recovered. All editors must reload and acquire a new lease.\n";
} catch (Throwable $error) { fwrite(STDERR, $error->getMessage() . "\n"); exit(1); }
