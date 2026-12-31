<?php
declare(strict_types=1);

namespace Tagfacets;

/**
 * Reads an index file made by `tagfacets build`. Follows `crates/core/src/index.rs`.
 *
 * Only the parts that a question needs are read. Keys and values are numbers: the values of a key have
 * consecutive ones, most frequent first.
 */
final class IndexFile
{
    private const int FORMAT_VERSION = 3;
    private const array SECTIONS = [
        'Meta', 'KeyNames', 'KeyNameOffsets', 'KeysByName', 'KeyCounts', 'KeyLists', 'KeyListOffsets', 'KeyValues',
        'ValueNames', 'ValueNameOffsets', 'ValuesByName', 'ValueCounts', 'ValueLists', 'ValueListOffsets',
    ];
    /** Values read at once. */
    public const int STEP = 4096;

    /** @var resource */
    private $file;
    /** @var array<string, array{int, int}> start and length */
    private array $sections = [];
    /** @var array<string, string> small sections that stay in memory */
    private array $loaded = [];
    /** @var array{region: string, timestamp: ?int, objects: array<string, int>, tagged: array<string, int>, tags: int} */
    public readonly array $meta;

    public function __construct(string $path)
    {
        $file = @fopen($path, 'rb');
        if ($file === false) {
            throw new \RuntimeException('an index file is missing');
        }
        $this->file = $file;
        $header = $this->readAt(0, 24 + count(self::SECTIONS) * 16);
        if (!str_starts_with($header, 'TAGFACET') || unpack('V', $header, 8)[1] !== self::FORMAT_VERSION) {
            throw new \RuntimeException('an index file has another format');
        }
        $size = fstat($file)['size'];
        foreach (self::SECTIONS as $i => $name) {
            [1 => $start, 2 => $length] = unpack('P2', $header, 24 + $i * 16);
            if ($start + $length > $size) {
                throw new \RuntimeException('an index file is cut off');
            }
            $this->sections[$name] = [$start, $length];
        }
        $this->meta = json_decode($this->whole('Meta'), true, flags: JSON_THROW_ON_ERROR);
    }

    private function readAt(int $at, int $length): string
    {
        if ($length === 0) {
            return '';
        }
        $bytes = fseek($this->file, $at) === 0 ? stream_get_contents($this->file, $length) : false;
        if ($bytes === false || strlen($bytes) !== $length) {
            throw new \RuntimeException('an index file cannot be read');
        }
        return $bytes;
    }

    private function part(string $section, int $at, int $length): string
    {
        [$start, $size] = $this->sections[$section];
        if ($at < 0 || $length < 0 || $at + $length > $size) {
            throw new \RuntimeException('an index file is damaged');
        }
        return $this->readAt($start + $at, $length);
    }

    private function whole(string $section): string
    {
        return $this->loaded[$section] ??= $this->part($section, 0, $this->sections[$section][1]);
    }

    /** Entry `$i` of a small section of numbers. */
    private function number(string $section, int $i): int
    {
        return unpack('V', $this->whole($section), $i * 4)[1];
    }

    /** @return list<int> entries `$from` up to `$to` of a large section of numbers */
    public function numbers(string $section, int $from, int $to): array
    {
        return $to > $from ? array_values(unpack('V*', $this->part($section, $from * 4, ($to - $from) * 4))) : [];
    }

    /** Positions of all tagged objects of these types. No types means all. @param list<string> $types */
    public function ofTypes(array $types): Runs
    {
        $runs = new Runs();
        $start = 0;
        foreach (Query::TYPES as $type) {
            $end = $start + $this->meta['tagged'][$type];
            if ($types === [] || in_array($type, $types, true)) {
                $runs->push($start, $end);
            }
            $start = $end;
        }
        return $runs;
    }

    public function keyName(int $key): string
    {
        $from = $this->number('KeyNameOffsets', $key);
        return substr($this->whole('KeyNames'), $from, $this->number('KeyNameOffsets', $key + 1) - $from);
    }

    /** Number of objects with the key. */
    public function keyCount(int $key): int
    {
        return $this->number('KeyCounts', $key);
    }

    public function keyList(int $key): PositionList
    {
        $from = $this->number('KeyListOffsets', $key);
        return new PositionList($this->part('KeyLists', $from, $this->number('KeyListOffsets', $key + 1) - $from));
    }

    /** All keys with their number of objects, most frequent first, equally frequent ones by name. @return array<int, int> */
    public function keysByCount(): array
    {
        $counts = array_values(unpack('V*', $this->whole('KeyCounts')));
        $keys = [];
        foreach (unpack('V*', $this->whole('KeysByName')) as $key) {
            $keys[$key] = $counts[$key];
        }
        arsort($keys);
        return $keys;
    }

    public function findKey(string $name): ?int
    {
        $low = 0;
        $high = intdiv($this->sections['KeysByName'][1], 4);
        while ($low < $high) {
            $middle = ($low + $high) >> 1;
            $key = $this->number('KeysByName', $middle);
            $order = strcmp($this->keyName($key), $name);
            if ($order === 0) {
                return $key;
            }
            if ($order < 0) {
                $low = $middle + 1;
            } else {
                $high = $middle;
            }
        }
        return null;
    }

    /** The values of a key as a range: first one, and one past the last. @return array{int, int} */
    public function values(int $key): array
    {
        return [$this->number('KeyValues', $key), $this->number('KeyValues', $key + 1)];
    }

    /** First value of each key, and one past the last value. @return list<int> */
    public function keyStarts(): array
    {
        return array_values(unpack('V*', $this->whole('KeyValues')));
    }

    public function valueName(int $value): string
    {
        [$from, $to] = $this->numbers('ValueNameOffsets', $value, $value + 2);
        return $this->part('ValueNames', $from, $to - $from);
    }

    /** Number of objects with the value. */
    public function valueCount(int $value): int
    {
        return $this->numbers('ValueCounts', $value, $value + 1)[0];
    }

    public function valueList(int $value): PositionList
    {
        [$from, $to] = $this->numbers('ValueListOffsets', $value, $value + 2);
        return new PositionList($this->part('ValueLists', $from, $to - $from));
    }

    public function findValue(int $key, string $name): ?int
    {
        [$low, $high] = $this->values($key);
        while ($low < $high) {
            $middle = ($low + $high) >> 1;
            $value = $this->numbers('ValuesByName', $middle, $middle + 1)[0];
            $order = strcmp($this->valueName($value), $name);
            if ($order === 0) {
                return $value;
            }
            if ($order < 0) {
                $low = $middle + 1;
            } else {
                $high = $middle;
            }
        }
        return null;
    }

    /** The encoded lists of values `$from` up to `$to`. @return \Generator<int, string> */
    public function encodedLists(int $from, int $to): \Generator
    {
        for (; $from < $to; $from = $end) {
            $end = min($from + self::STEP, $to);
            Budget::check();
            yield from $this->entries('ValueLists', 'ValueListOffsets', $from, $end);
        }
    }

    /** The texts of values `$from` up to `$to`. @return \Generator<int, string> */
    public function valueNames(int $from, int $to): \Generator
    {
        for (; $from < $to; $from = $end) {
            $end = min($from + self::STEP, $to);
            yield from $this->entries('ValueNames', 'ValueNameOffsets', $from, $end);
        }
    }

    /** @return \Generator<int, string> */
    private function entries(string $section, string $offsets, int $from, int $to): \Generator
    {
        $offsets = $this->numbers($offsets, $from, $to + 1);
        $bytes = $this->part($section, $offsets[0], $offsets[$to - $from] - $offsets[0]);
        for ($i = 0; $i < $to - $from; $i++) {
            yield $from + $i => substr($bytes, $offsets[$i] - $offsets[0], $offsets[$i + 1] - $offsets[$i]);
        }
    }

    /**
     * Values `$from` up to `$to` that contain a text, in order.
     *
     * The texts lie back to back in the file. Scanning them as one long text is much faster than looking
     * at each. After a hit, the caller may `send` the number of a later value to go on from.
     *
     * @return \Generator<int, string, ?int, void> texts by value
     */
    public function valuesWith(string $text, int $from, int $to): \Generator
    {
        $needle = Text::lower($text);
        $pattern = Text::scanPattern($needle);
        while ($from < $to) {
            Budget::check();
            $end = min($from + self::STEP, $to);
            $offsets = $this->numbers('ValueNameOffsets', $from, $end + 1);
            $first = $offsets[0];
            $texts = $this->part('ValueNames', $first, $offsets[$end - $from] - $first);
            // Texts that are no valid UTF-8 cannot be scanned as one. The loop then looks at each.
            $scan = $pattern !== null && preg_match('//u', $texts) === 1 ? $pattern : null;
            for ($value = $from; $value < $end; $value++) {
                if ($scan !== null) {
                    if (preg_match($scan, $texts, $hit, PREG_OFFSET_CAPTURE, $offsets[$value - $from] - $first) !== 1) {
                        $value = $end;
                        break;
                    }
                    $value = $from + self::lastAtMost($offsets, $value - $from, $end - $from, $hit[0][1] + $first);
                }
                $at = $offsets[$value - $from];
                $name = substr($texts, $at - $first, $offsets[$value - $from + 1] - $at);
                if ($needle === '' || str_contains(Text::lower($name), $needle)) {
                    $skip = yield $value => $name;
                    $value = $skip === null ? $value : $skip - 1;
                }
            }
            $from = max($end, $value);
        }
    }

    /** The last entry of a sorted list between `$low` and `$high` (without it) that is at most `$limit`. @param list<int> $list */
    private static function lastAtMost(array $list, int $low, int $high, int $limit): int
    {
        while ($low + 1 < $high) {
            $middle = ($low + $high) >> 1;
            if ($list[$middle] <= $limit) {
                $low = $middle;
            } else {
                $high = $middle;
            }
        }
        return $low;
    }
}
