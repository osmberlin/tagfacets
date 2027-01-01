<?php
declare(strict_types=1);

namespace Tagfacets;

/** The HTTP API, see `docs/api.md`. Follows `crates/server/src/service.rs` and `http.rs`. */
final class Api
{
    /** What each endpoint accepts. */
    private const array QUESTIONS = [
        'datasets' => [],
        'count' => ['dataset', 'filter', 'type'],
        'breakdown' => ['dataset', 'filter', 'type', 'key', 'text', 'limit'],
        'items' => ['dataset', 'filter', 'type', 'key', 'limit'],
        'matrix' => ['dataset', 'filter', 'type', 'row_key', 'column_key', 'rows', 'columns'],
        'keys' => ['dataset', 'filter', 'type', 'text', 'limit'],
        'tags' => ['dataset', 'filter', 'type', 'limit'],
        'search' => ['dataset', 'text', 'limit'],
        'docs' => ['key', 'value'],
    ];
    private const int MAX_MATRIX = 50;
    /** Answers that took longer are kept. */
    private const float SLOW_SECONDS = 0.15;
    private const int JSON = JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE;

    /**
     * Answer the current request.
     *
     * @param string $home holds `data` and `cache`
     * @param string $data the data folder to use
     * @param string $program the version of this program
     */
    public static function run(string $home, string $data, string $program): void
    {
        ini_set('display_errors', '0');
        ini_set('memory_limit', '256M');
        set_time_limit(20);
        header_remove('X-Powered-By');
        header('Content-Type: application/json; charset=utf-8');
        header('X-Content-Type-Options: nosniff');
        // Out of memory or time ends the program without an exception.
        register_shutdown_function(static function (): void {
            if (in_array(error_get_last()['type'] ?? 0, [E_ERROR, E_CORE_ERROR, E_COMPILE_ERROR], true) && !headers_sent()) {
                self::problem(500, 'something went wrong on the server');
            }
        });
        try {
            if (!in_array($_SERVER['REQUEST_METHOD'] ?? 'GET', ['GET', 'HEAD'], true)) {
                header('Allow: GET, HEAD');
                throw new BadQuestion('only GET works', 405);
            }
            $address = explode('?', $_SERVER['REQUEST_URI'] ?? '', 2);
            self::answer($home, new Release("$home/data/$data", "$data-$program"), substr($address[0], strlen('/api/')), $address[1] ?? '');
        } catch (BadQuestion $mistake) {
            self::problem($mistake->status, $mistake->getMessage());
        } catch (\Throwable $error) {
            // Details only go to the log of the server.
            error_log("tagfacets: $error");
            self::problem(500, 'something went wrong on the server');
        }
    }

    private static function answer(string $home, Release $release, string $endpoint, string $query): void
    {
        if ($endpoint === 'verify') {
            // For the release script: is the data complete that is about to go live, and can this program read it?
            header('Cache-Control: no-store');
            $cache = new Cache("$home/cache", '');
            if (!$cache->takePlace()) {
                throw new BadQuestion('too many questions at once, try again in a moment', 503);
            }
            Verify::folder($release->folder);
            echo json_encode(['ok' => $release->id], self::JSON);
            return;
        }
        $known = self::QUESTIONS[$endpoint] ?? throw new BadQuestion('there is no such endpoint', 404);
        $version = "W/\"{$release->id}\"";
        // The browser may keep an answer but asks each time whether it still holds, see `http.rs`.
        $holds = static function () use ($version): void {
            header('Cache-Control: public, no-cache');
            header("ETag: $version");
        };
        $params = Params::parse($query, $known);
        // Apache adds `-gzip` to the version when it compresses the answer.
        $seen = array_map(trim(...), explode(',', str_replace('-gzip"', '"', $_SERVER['HTTP_IF_NONE_MATCH'] ?? '')));
        // Apache adds `-gzip` to the name of a compressed answer.
        if (in_array($version, str_replace('-gzip"', '"', $seen), true)) {
            $holds();
            http_response_code(304);
            return;
        }

        $cache = new Cache("$home/cache", $release->id);
        $question = "$endpoint {$params->id()}";
        // For most questions, a shorter list is not cheaper.
        $sizes = in_array($endpoint, ['matrix', 'tags', 'search'], true) ? [] : ['limit'];
        $tooBroad = "too broad: $endpoint {$params->id($sizes)}";
        $answer = $cache->get($question);
        if ($answer === null) {
            // The web space may have been busy, so this holds for an hour only.
            $refusal = $cache->get($tooBroad, 3600);
            if ($refusal !== null) {
                throw new BadQuestion($refusal, 422);
            }
            // These two are always quick, and the page needs the first one to show anything.
            if (!in_array($endpoint, ['datasets', 'docs'], true) && !$cache->takePlace()) {
                header('Retry-After: 5');
                throw new BadQuestion('too many questions at once, try again in a moment', 503);
            }
            $start = microtime(true);
            Budget::start();
            try {
                $answer = json_encode(self::compute($release, $endpoint, $params), self::JSON);
            } catch (BadQuestion $mistake) {
                if ($mistake->status === 422) {
                    $cache->put($tooBroad, $mistake->getMessage());
                }
                throw $mistake;
            }
            if (microtime(true) - $start > self::SLOW_SECONDS) {
                $cache->put($question, $answer);
            }
        }
        $holds();
        echo $answer;
    }

    /** @return array<string, mixed> */
    private static function compute(Release $release, string $endpoint, Params $params): array
    {
        $limit = static fn () => $params->number('limit', 20, Query::MAX_LIST);
        if ($endpoint === 'datasets') {
            return $release->list();
        }
        if ($endpoint === 'docs') {
            return $release->docs($params->text('key'), $params->text('value', ''));
        }
        $index = $release->index($params->text('dataset'));
        if ($endpoint === 'search') {
            return Query::search($index, $params->text('text'), $limit());
        }
        // Read every parameter before computing, so that mistakes cost nothing.
        $keys = match ($endpoint) {
            'breakdown', 'items' => [$params->text('key')],
            'matrix' => [$params->text('row_key'), $params->text('column_key')],
            default => [],
        };
        $limits = match ($endpoint) {
            'count' => [],
            'matrix' => [$params->number('rows', 10, self::MAX_MATRIX), $params->number('columns', 10, self::MAX_MATRIX)],
            default => [$limit()],
        };
        $filters = $params->filters();
        $query = new Query($index, $params->types(), $filters);
        $answer = match ($endpoint) {
            'count' => $query->count(),
            'breakdown' => $query->breakdown($keys[0], $params->text('text', ''), $limits[0]),
            'items' => $query->items($keys[0], $limits[0]),
            'matrix' => $query->matrix(...$keys, ...$limits),
            'keys' => $query->keys($params->text('text', ''), $limits[0]),
            'tags' => $query->tags($limits[0]),
        };
        $asked = array_unique([...array_map(static fn (Filter $filter) => $filter->key, $filters), ...$keys]);
        $unknown = array_values(array_filter($asked, static fn (string $key) => $index->findKey($key) === null));
        return $unknown === [] ? $answer : $answer + ['unknown_keys' => $unknown];
    }

    private static function problem(int $status, string $message): void
    {
        http_response_code($status);
        header('Cache-Control: no-store');
        echo json_encode(['error' => $message], self::JSON);
    }
}
