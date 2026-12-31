<?php
declare(strict_types=1);

// The only PHP file inside the document root. The code, the data and the cache lie next to it.
$home = dirname(__DIR__, 2);

// `live` names the data and the program that visitors get, `next` those that the release script checks before.
$isCheck = strtok($_SERVER['REQUEST_URI'] ?? '', '?') === '/api/verify';
$named = trim((string) @file_get_contents("$home/data/" . ($isCheck ? 'next' : 'live')));
if (preg_match('/^([a-z0-9-]{1,64}) ([a-z0-9-]{1,64})$/D', $named, $release) !== 1) {
    http_response_code(503);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    exit('{"error":"there is no release here"}');
}
[, $data, $program] = $release;

spl_autoload_register(static function (string $class) use ($home, $program): void {
    if (str_starts_with($class, 'Tagfacets\\')) {
        require "$home/src/$program/" . substr($class, strlen('Tagfacets\\')) . '.php';
    }
});

// An older copy of this file checks a newer program before it goes live, so keep this call as it is.
Tagfacets\Api::run($home, $data, $program);
