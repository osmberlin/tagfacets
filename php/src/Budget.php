<?php
declare(strict_types=1);

namespace Tagfacets;

/**
 * What one question may cost. A few very broad ones, like all names that contain an "e", need more than shared
 * web space should give. They get an honest refusal instead of a wrong or missing answer.
 */
final class Budget
{
    private const float SECONDS = 10;
    /** Numbers held at once. PHP doubles the memory of a list at 2^21 entries, so this stays below. */
    private const int MOST_ENTRIES = 2_000_000;

    private static float $until = INF;

    public static function start(): void
    {
        self::$until = microtime(true) + self::SECONDS;
    }

    /** Called in every long loop. @throws BadQuestion */
    public static function check(int $entries = 0): void
    {
        if ($entries > self::MOST_ENTRIES || microtime(true) > self::$until) {
            throw new BadQuestion('this question is too broad for the experiment, add a condition or a longer text', 422);
        }
    }
}
