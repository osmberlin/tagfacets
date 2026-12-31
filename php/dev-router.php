<?php
declare(strict_types=1);

// Stands in for Apache on this computer: `php -S 127.0.0.1:8093 -t <site>/public php/dev-router.php`
$path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH) ?: '/';
if (str_starts_with($path, '/api/')) {
    require $_SERVER['DOCUMENT_ROOT'] . '/api/index.php';
    return true;
}
if (preg_match('~/\.(?!well-known/)~', $path) === 1) {
    http_response_code(403);
    return true;
}
if ($path !== '/' && is_file($_SERVER['DOCUMENT_ROOT'] . $path)) {
    return false;
}
header('Content-Type: text/html; charset=utf-8');
readfile($_SERVER['DOCUMENT_ROOT'] . '/index.html');
return true;
