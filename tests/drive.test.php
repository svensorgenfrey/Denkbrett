<?php
declare(strict_types=1);
require_once __DIR__ . '/../server/Drive.php';
use Denkbrett\{Boards, DriveStorage, GoogleDrive, LeaseStore, Problem};

final class FakeDrive implements DriveStorage
{
    public bool $editable = true;
    public bool $shareable = true;
    public ?Problem $failure = null;
    public function __construct(public string $file) {}
    public function metadata(string $id): array {
        $data = json_decode(file_get_contents($this->file), true, 64, JSON_THROW_ON_ERROR);
        return ['id' => $id, 'headRevisionId' => (string) $data['revision'], 'md5Checksum' => md5(json_encode($data['payload'])), 'capabilities' => ['canEdit' => $this->editable, 'canShare' => $this->shareable]];
    }
    public function download(string $id): array { return json_decode(file_get_contents($this->file), true, 64, JSON_THROW_ON_ERROR)['payload']; }
    public function upload(string $id, array $payload): array {
        if ($this->failure) throw $this->failure;
        $revision = (int) $this->metadata($id)['headRevisionId'] + 1;
        file_put_contents($this->file, json_encode(['revision' => $revision, 'payload' => $payload], JSON_THROW_ON_ERROR));
        return $this->metadata($id);
    }
}
function check(bool $value, string $message): void { if (!$value) throw new RuntimeException($message); }
function problem(int $status, callable $fn, ?string $reason = null): void {
    try { $fn(); } catch (Problem $error) { check($error->status === $status, "Expected $status, got {$error->status}: {$error->getMessage()}"); if ($reason !== null) check($error->reason === $reason, 'Unexpected reason'); return; }
    throw new RuntimeException("Expected error $status");
}
$origin = 'https://sorgenfrey.de/denkbrett/';
$anna = ['id' => 'google-anna', 'name' => 'Anna', 'session' => 'session-anna'];
$ben = ['id' => 'google-ben', 'name' => 'Ben', 'session' => 'session-ben'];
$board = ['id' => 'board-stable', 'name' => 'Team', 'schemaVersion' => 1, 'elements' => [], 'view' => ['x' => 900, 'y' => 99, 'zoom' => 2]];

if (($argv[1] ?? '') === 'worker') {
    $directory = $argv[2]; $who = $argv[3];
    $service = new Boards(new LeaseStore($directory . '/locks'), new FakeDrive($directory . '/cloud.json'), $origin);
    file_put_contents($directory . '/' . $who . '.ready', '1');
    while (!is_file($directory . '/go')) usleep(1000);
    try { $service->acquire('race', ['id' => $who, 'name' => $who, 'session' => $who], 'tab-' . $who); echo 'acquired'; }
    catch (Problem $error) { echo (string) $error->status; }
    exit;
}

$root = sys_get_temp_dir() . '/denkbrett-tests-' . bin2hex(random_bytes(6));
mkdir($root, 0700, true);
$cases = 0;
function testCase(string $name, callable $test): void { global $cases; $test(); $cases++; echo "PASS $name\n"; }
function fixture(): array {
    global $root, $board, $origin;
    $directory = $root . '/' . bin2hex(random_bytes(6)); mkdir($directory);
    $payload = ['format' => 'denkbrett-shared-board', 'version' => 1, 'coordinator' => $origin, 'board' => $board];
    file_put_contents($directory . '/cloud.json', json_encode(['revision' => 1, 'payload' => $payload]));
    $drive = new FakeDrive($directory . '/cloud.json'); $clock = (object) ['now' => 1000];
    $service = new Boards(new LeaseStore($directory . '/locks'), $drive, $origin, static fn () => $clock->now);
    return [$service, $drive, $clock, $directory];
}
function credentials(array $acquired, string $tab = 'tab-anna'): array { return ['token' => $acquired['lease']['token'], 'tab' => $tab]; }
try {
    testCase('exclusive acquisition covers other users and duplicate tabs; viewers see no token', function () use ($anna, $ben) {
        [$service] = fixture(); $a = $service->acquire('file', $anna, 'tab-anna');
        problem(423, fn () => $service->acquire('file', $ben, 'tab-ben'));
        problem(423, fn () => $service->acquire('file', $anna, 'tab-another'));
        $read = $service->read('file'); check($read['lease']['name'] === 'Anna' && !isset($read['lease']['token']), 'Lease disclosure');
        check($a['board']['id'] === 'board-stable', 'Stable ID lost');
    });
    testCase('save preserves identity, strips local metadata and isolates the viewport', function () use ($anna) {
        [$service, $drive] = fixture(); $a = $service->acquire('file', $anna, 'tab-anna');
        $changed = $a['board']; $changed['name'] = 'Changed'; $changed['drive'] = ['token' => 'never-export']; $changed['view']['x'] = 999;
        $saved = $service->mutate('file', 'save', $anna, credentials($a) + ['version' => $a['version'], 'board' => $changed]);
        check($saved['version'] !== $a['version'], 'Revision not advanced');
        $remote = $drive->download('file'); check($remote['board']['name'] === 'Changed' && !isset($remote['board']['drive']), 'Wrong payload');
        check($remote['board']['view'] === ['x' => 0, 'y' => 0, 'zoom' => 1], 'Viewport leaked');
        $service->mutate('file', 'release', $anna, credentials($a));
        check($service->read('file')['lease'] === null, 'Lease not released');
    });
    testCase('expired and replaced leases cannot save, heartbeat or release', function () use ($anna, $ben) {
        [$service, , $clock] = fixture(); $a = $service->acquire('file', $anna, 'tab-anna'); $clock->now += 121;
        $b = $service->acquire('file', $ben, 'tab-ben');
        foreach (['save', 'heartbeat', 'release'] as $action) problem(409, fn () => $service->mutate('file', $action, $anna, credentials($a) + ['board' => $a['board'], 'version' => $a['version']]), 'lease_lost');
        $service->mutate('file', 'heartbeat', $ben, credentials($b, 'tab-ben'));
    });
    testCase('session, tab and secret are all required', function () use ($anna, $ben) {
        [$service] = fixture(); $a = $service->acquire('file', $anna, 'tab-anna');
        problem(409, fn () => $service->mutate('file', 'heartbeat', $ben, credentials($a)));
        problem(409, fn () => $service->mutate('file', 'heartbeat', $anna, credentials($a, 'other-tab')));
        problem(409, fn () => $service->mutate('file', 'heartbeat', array_replace($anna, ['session' => 'relogin']), credentials($a)));
        problem(409, fn () => $service->mutate('file', 'heartbeat', $anna, ['tab' => 'tab-anna', 'token' => 'incorrect']));
    });
    testCase('heartbeat extends expiry and is still valid after service reconstruction', function () use ($anna, $origin) {
        [$service, $drive, $clock, $dir] = fixture(); $a = $service->acquire('file', $anna, 'tab-anna'); $clock->now += 90;
        $service->mutate('file', 'heartbeat', $anna, credentials($a)); $clock->now += 90;
        $restarted = new Boards(new LeaseStore($dir . '/locks'), $drive, $origin, static fn () => $clock->now);
        $restarted->mutate('file', 'heartbeat', $anna, credentials($a));
    });
    testCase('read-only access and revoked Google permissions block every write', function () use ($anna) {
        [$service, $drive] = fixture(); $drive->editable = false;
        problem(403, fn () => $service->acquire('file', $anna, 'tab-anna'));
        check(!$service->read('file')['canEdit'], 'Readonly not indicated'); $drive->editable = true;
        $a = $service->acquire('file', $anna, 'tab-anna'); $drive->editable = false;
        problem(403, fn () => $service->mutate('file', 'heartbeat', $anna, credentials($a)));
    });
    testCase('stale requests and out-of-app changes cannot silently overwrite', function () use ($anna) {
        [$service, $drive] = fixture(); $a = $service->acquire('file', $anna, 'tab-anna');
        problem(409, fn () => $service->mutate('file', 'save', $anna, credentials($a) + ['version' => 'old', 'board' => $a['board']]), 'conflict');
        $drive->upload('file', $drive->download('file'));
        problem(409, fn () => $service->mutate('file', 'save', $anna, credentials($a) + ['version' => $a['version'], 'board' => $a['board']]), 'conflict');
    });
    testCase('ambiguous writes persist a fail-closed journal even after lease expiry and restart', function () use ($anna, $ben, $origin) {
        [$service, $drive, $clock, $dir] = fixture(); $a = $service->acquire('file', $anna, 'tab-anna');
        $drive->failure = new Problem(502, 'Network timeout', 'transport');
        problem(502, fn () => $service->mutate('file', 'save', $anna, credentials($a) + ['version' => $a['version'], 'board' => $a['board']]));
        $clock->now += 1000; $restarted = new Boards(new LeaseStore($dir . '/locks'), $drive, $origin, static fn () => $clock->now);
        problem(503, fn () => $restarted->acquire('file', $ben, 'tab-ben'), 'uncertain');
        check($restarted->read('file')['blocked'], 'Uncertain flag missing');
    });
    testCase('a definite Google rejection does not leave an uncertain upload', function () use ($anna) {
        [$service, $drive] = fixture(); $a = $service->acquire('file', $anna, 'tab-anna'); $drive->failure = new Problem(403, 'Denied', 'google');
        problem(403, fn () => $service->mutate('file', 'save', $anna, credentials($a) + ['version' => $a['version'], 'board' => $a['board']]));
        check(!$service->read('file')['blocked'], 'Unnecessary uncertain flag');
    });
    testCase('another coordinator, malformed state, oversized boards and forged IDs fail closed', function () use ($anna, $origin, $board) {
        [$service, $drive, , $dir] = fixture(); $payload = $drive->download('file'); $payload['coordinator'] = 'https://other.invalid/'; $drive->upload('file', $payload);
        problem(409, fn () => $service->acquire('file', $anna, 'tab-anna'), 'coordinator');
        problem(400, fn () => Boards::fileId('../secret'));
        problem(413, fn () => Boards::board($board + ['large' => str_repeat('x', GoogleDrive::MAX_BYTES)]));
        file_put_contents($dir . '/locks/' . hash('sha256', 'broken') . '.json', '');
        problem(503, fn () => $service->read('broken'));
    });
    testCase('sharing requires provider canShare and runs inside the same file mutex', function () use ($anna) {
        [$service, $drive] = fixture(); $drive->shareable = false;
        problem(403, fn () => $service->serialized('file', static fn () => true));
        $drive->shareable = true; check($service->serialized('file', static fn () => 42) === 42, 'Sharing callback failed');
    });
    testCase('two real PHP processes racing for the same file yield exactly one editor', function () {
        [, , , $dir] = fixture(); $processes = [];
        foreach (['one', 'two'] as $who) {
            $pipes = []; $process = proc_open([PHP_BINARY, '-n', __FILE__, 'worker', $dir, $who], [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes);
            check(is_resource($process), 'Worker failed'); fclose($pipes[0]); $processes[] = [$process, $pipes];
        }
        $deadline = microtime(true) + 10;
        while (!is_file($dir . '/one.ready') || !is_file($dir . '/two.ready')) { if (microtime(true) > $deadline) throw new RuntimeException('Worker timeout'); usleep(1000); }
        file_put_contents($dir . '/go', '1'); $results = [];
        foreach ($processes as [$process, $pipes]) { $results[] = stream_get_contents($pipes[1]); $error = stream_get_contents($pipes[2]); fclose($pipes[1]); fclose($pipes[2]); check(proc_close($process) === 0, $error); }
        sort($results); check($results === ['423', 'acquired'], 'Race permitted multiple editors: ' . json_encode($results));
    });
    echo "$cases PHP integration tests passed.\n";
} finally {
    $iterator = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($root, FilesystemIterator::SKIP_DOTS), RecursiveIteratorIterator::CHILD_FIRST);
    foreach ($iterator as $path) { $path->isDir() ? rmdir($path->getPathname()) : unlink($path->getPathname()); }
    rmdir($root);
}
