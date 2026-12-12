<?php
declare(strict_types=1);
require_once __DIR__ . '/../server/Drive.php';
use Denkbrett\{PrivateStorage, Problem};

function check(bool $value, string $message): void { if (!$value) throw new RuntimeException($message); }
function denied(callable $fn): void {
    try { $fn(); } catch (Problem $error) { check($error->status === 503, 'Unexpected status'); return; }
    throw new RuntimeException('An unprotected directory was accepted');
}
$root = sys_get_temp_dir() . '/denkbrett-storage-' . bin2hex(random_bytes(6));
$app = $root . '/web/denkbrett'; $private = $app . '/server/private';
mkdir($private, 0700, true); mkdir($app . '/assets');
foreach (['.htaccess', 'server/.htaccess', 'server/private/.htaccess', 'server/private/access-check', 'server/private/access-check.json', 'assets/denkbrett-icon.svg'] as $file) {
    copy(__DIR__ . '/../' . $file, $app . '/' . $file);
}
$url = 'https://sorgenfrey.de/denkbrett/'; $calls = []; $privateStatus = 403; $bareStatus = 403; $publicStatus = 200; $publicBody = file_get_contents($app . '/assets/denkbrett-icon.svg');
$fetch = static function (string $url) use (&$calls, &$privateStatus, &$bareStatus, &$publicStatus, &$publicBody): array {
    $calls[] = $url;
    if (str_contains($url, 'assets/')) return ['status' => $publicStatus, 'body' => $publicBody];
    return ['status' => str_contains($url, 'access-check.json') ? $privateStatus : $bareStatus, 'body' => 'No secret data'];
};
$service = new PrivateStorage($app, $root . '/web', $fetch);
$cache = $private . '/.protection-check.json';
function clearCache(): void { global $cache; if (is_file($cache)) unlink($cache); }
$count = 0;
function testCase(string $name, callable $fn): void { global $count; clearCache(); $fn(); $count++; echo "PASS $name\n"; }
try {
    testCase('an outside-webroot path remains supported without HTTP checks', function () use ($root, $service, $url, &$calls) {
        $calls = []; $path = $service->resolve($root . '/outside', $url); check(is_dir($path), 'Outside directory missing'); check($calls === [], 'Unnecessary HTTP calls');
    });
    testCase('webspace storage requires the actual public asset and two denied private probes', function () use ($service, $private, $url, &$calls) {
        $calls = []; check($service->resolve($private, $url) === $private, 'Wrong directory'); check(count($calls) === 3, 'Not all probes checked');
        check(str_starts_with($calls[1], $url . 'server/private/access-check.json?check='), 'Wrong URL below subdirectory');
        $service->resolve($private, $url); check(count($calls) === 3, 'Verification was not cached');
    });
    testCase('publicly readable JSON storage is rejected before sessions exist', function () use ($service, $private, $url, &$privateStatus) {
        $privateStatus = 200; denied(fn () => $service->resolve($private, $url)); $privateStatus = 403;
        check(!is_dir($private . '/sessions') && !is_file($private . '/.protection-check.json'), 'Sensitive state created before verification');
    });
    testCase('a server protecting only JSON but exposing session files is rejected', function () use ($service, $private, $url, &$bareStatus) {
        $bareStatus = 200; denied(fn () => $service->resolve($private, $url)); $bareStatus = 403;
    });
    testCase('redirects, missing probes, server errors and unknown destinations are not protection evidence', function () use ($service, $private, $url, &$privateStatus, &$publicStatus, &$publicBody) {
        foreach ([302, 404, 500] as $status) { $privateStatus = $status; denied(fn () => $service->resolve($private, $url)); }
        $privateStatus = 403; $publicStatus = 403; denied(fn () => $service->resolve($private, $url)); $publicStatus = 200;
        $old = $publicBody; $publicBody = 'another site'; denied(fn () => $service->resolve($private, $url)); $publicBody = $old;
    });
    testCase('missing htaccess invalidates verification immediately; restored rules trigger new probes', function () use ($service, $private, $url, &$calls) {
        $service->resolve($private, $url); $before = count($calls); $rule = file_get_contents($private . '/.htaccess'); unlink($private . '/.htaccess');
        denied(fn () => $service->resolve($private, $url)); file_put_contents($private . '/.htaccess', $rule . "\n");
        $service->resolve($private, $url); check(count($calls) === $before + 3, 'Changed protection was not rechecked');
    });
    testCase('expired verification is rechecked and fails closed on exposure', function () use ($service, $private, $url, $cache, &$privateStatus) {
        $service->resolve($private, $url); $cached = json_decode(file_get_contents($cache), true); $cached['checkedAt'] = time() - 61; file_put_contents($cache, json_encode($cached));
        $privateStatus = 200; denied(fn () => $service->resolve($private, $url)); $privateStatus = 403;
    });
    testCase('arbitrary public directories and symlink aliases cannot bypass protection', function () use ($service, $root, $app, $private, $url) {
        denied(fn () => $service->resolve($app . '/some-public-folder', $url));
        rename($private, $root . '/moved-private'); symlink($root . '/moved-private', $private);
        denied(fn () => $service->resolve($private, $url)); unlink($private); rename($root . '/moved-private', $private);
    });
    echo "$count storage protection tests passed.\n";
} finally {
    $files = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($root, FilesystemIterator::SKIP_DOTS), RecursiveIteratorIterator::CHILD_FIRST);
    foreach ($files as $file) { $file->isDir() && !$file->isLink() ? rmdir($file->getPathname()) : unlink($file->getPathname()); }
    rmdir($root);
}
