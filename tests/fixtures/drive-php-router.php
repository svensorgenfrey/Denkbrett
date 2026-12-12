<?php
// Test-only adapter for PHP's development server, exercising the real /denkbrett/ endpoint.
$root = dirname(__DIR__, 2);
$path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
if ($path === '/denkbrett/drive-api.php') { require $root . '/drive-api.php'; return true; }
http_response_code(404);
echo 'Not found';
