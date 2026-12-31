<?php
declare(strict_types=1);

namespace Tagfacets;

/**
 * Questions about the objects of one index that match some filters. All answers are exact counts.
 * Follows `crates/core/src/query.rs`; `scripts/compare-php.ts` checks that both give the same answers.
 */
final class Query
{
    public const array TYPES = ['node', 'way', 'relation'];
    /** Longest list of an answer. */
    public const int MAX_LIST = 1000;

    private Runs $selected;
    private int $total;
    /** The selection holds every tagged object, so stored counts are the answer. */
    private bool $everything;
    /** @var array<int, true> keys that every selected object has, because a filter asks for them */
    private array $required = [];

    /**
     * @param list<string> $types none means all
     * @param list<Filter> $filters
     */
    public function __construct(private IndexFile $index, array $types, array $filters)
    {
        $this->selected = $index->ofTypes($types);
        $this->everything = $filters === [] && $this->selected->total() === array_sum($index->meta['tagged']);

        // Rare conditions first: everything after them has less to do. Those that remove objects come last.
        $steps = [];
        foreach ($filters as $filter) {
            $key = $index->findKey($filter->key);
            $values = [];
            if ($key !== null && in_array($filter->kind, ['in', 'not-in'], true)) {
                foreach ($filter->values as $name) {
                    $value = $index->findValue($key, $name);
                    if ($value !== null) {
                        $values[$value] = $value;
                    }
                }
            }
            $cost = match (true) {
                $key === null => 0,
                $filter->kind === 'in' => array_sum(array_map($index->valueCount(...), $values)),
                $filter->kind === 'missing', $filter->kind === 'not-in' => PHP_INT_MAX,
                default => $index->keyCount($key),
            };
            if ($key !== null && $filter->kind !== 'missing') {
                $this->required[$key] = true;
            }
            $steps[] = [$cost, $filter, $key, $values];
        }
        usort($steps, static fn (array $a, array $b) => $a[0] <=> $b[0]);
        foreach ($steps as [, $filter, $key, $values]) {
            if ($this->selected->isEmpty()) {
                break;
            }
            $this->selected = $this->apply($this->selected, $filter, $key, $values);
        }
        $this->total = $this->selected->total();
    }

    /** @param array<int, int> $values the ones that the filter names */
    private function apply(Runs $selected, Filter $filter, ?int $key, array $values): Runs
    {
        if ($key === null) {
            return $filter->kind === 'missing' ? $selected : new Runs();
        }
        switch ($filter->kind) {
            case 'exists':
                return $this->index->keyList($key)->intersect($selected);
            case 'missing':
                return $this->without($selected, $key);
            case 'in':
                return $this->withAny($selected, $values);
            case 'not-in':
                $withKey = $this->index->keyList($key)->intersect($selected);
                return $withKey->subtract($this->withAny($withKey, $values));
            case 'contains':
                return $this->withAny($selected, $this->valuesWith($key, $filter->values[0]));
            case 'item':
                return $this->withAny($selected, $this->valuesWithItem($key, $filter->values[0]));
        }
        throw new \LogicException("unknown filter kind {$filter->kind}");
    }

    private function without(Runs $selected, int $key): Runs
    {
        return $selected->subtract($this->index->keyList($key)->intersect($selected));
    }

    /** @param iterable<int> $values */
    private function withAny(Runs $selected, iterable $values): Runs
    {
        $parts = function () use ($selected, $values) {
            foreach ($values as $value) {
                yield $this->index->valueList($value)->intersect($selected);
            }
        };
        return Runs::union($parts());
    }

    /** @return \Generator<int> values of a key that contain a text */
    private function valuesWith(int $key, string $text): \Generator
    {
        foreach ($this->index->valuesWith($text, ...$this->index->values($key)) as $value => $_) {
            yield $value;
        }
    }

    /** @return \Generator<int> values of a key that list all of the items in `$item` */
    private function valuesWithItem(int $key, string $item): \Generator
    {
        $wanted = array_map(Text::lower(...), Text::items($item));
        $longest = array_reduce($wanted, static fn (string $a, string $b) => strlen($b) > strlen($a) ? $b : $a, '');
        foreach ($this->index->valuesWith($longest, ...$this->index->values($key)) as $value => $name) {
            if (array_diff($wanted, array_map(Text::lower(...), Text::items($name))) === []) {
                yield $value;
            }
        }
    }

    /** @return array<string, mixed> */
    public function count(): array
    {
        $byType = [];
        foreach (self::TYPES as $type) {
            $byType[$type] = $this->selected->overlap($this->index->ofTypes([$type]))->total();
        }
        return ['total' => $this->total, 'by_type' => $byType];
    }

    /** Split by the values of a key. @return array<string, mixed> */
    public function breakdown(string $name, string $text, int $limit): array
    {
        $key = $this->index->findKey($name);
        if ($key === null) {
            return ['total' => $this->total, 'missing' => $this->total, 'distinct' => 0, 'values' => [], 'other' => 0];
        }
        $withKey = $this->withKey($key);
        if ($text === '' && $withKey === $this->index->keyCount($key)) {
            // Every object with the key is selected, so the counts are the stored ones and in order already.
            [$from, $to] = $this->index->values($key);
            $distinct = $to - $from;
            $counts = [];
            foreach ($this->index->numbers('ValueCounts', $from, min($to, $from + $limit)) as $i => $n) {
                $counts[$from + $i] = $n;
            }
        } elseif ($withKey === $this->index->keyCount($key)) {
            // The same with a text: the first matches are the most frequent ones.
            $exact = $this->index->findValue($key, $text);
            $counts = $exact === null || $limit === 0 ? [] : [$exact => $this->index->valueCount($exact)];
            $distinct = 0;
            foreach ($this->valuesWith($key, $text) as $value) {
                $distinct++;
                if (count($counts) < $limit && $value !== $exact) {
                    $counts[$value] = $this->index->valueCount($value);
                }
            }
        } else {
            $counts = $this->valueCounts($key, $text);
            $distinct = count($counts);
            $exact = $text === '' ? null : $this->index->findValue($key, $text);
            $counts = self::top($counts, $limit, [$exact]);
        }
        $values = [];
        foreach ($counts as $value => $n) {
            $values[] = ['value' => $this->index->valueName($value), 'count' => $n];
        }
        return [
            'total' => $this->total,
            'missing' => $this->total - $withKey,
            'distinct' => $distinct,
            'values' => $values,
            'other' => $withKey - array_sum($counts),
        ];
    }

    /** Split by the items inside the values of a key. @return array<string, mixed> */
    public function items(string $name, int $limit): array
    {
        $key = $this->index->findKey($name);
        // Texts as array keys get a prefix, because PHP would turn "240" into a number.
        $spellings = [];
        foreach ($key === null ? [] : $this->valueCounts($key, '') as $value => $n) {
            foreach (Text::items($this->index->valueName($value)) as $item) {
                $spellings["=$item"] = ($spellings["=$item"] ?? 0) + $n;
            }
            // A text takes about four times the memory of a number.
            Budget::check(4 * count($spellings));
        }
        // Spellings that only differ in case are one item, shown in its most frequent spelling.
        $counts = $shown = [];
        foreach (self::byCountAndName($spellings) as $item => $n) {
            $lower = Text::lower($item);
            $shown[$lower] ??= $item;
            $counts[$lower] = ($counts[$lower] ?? 0) + $n;
        }
        $named = [];
        foreach ($counts as $lower => $n) {
            $named[$shown[$lower]] = $n;
        }
        $items = [];
        foreach (array_slice(self::byCountAndName($named), 0, $limit, true) as $item => $n) {
            $items[] = ['value' => substr($item, 1), 'count' => $n];
        }
        return [
            'total' => $this->total,
            'missing' => $this->total - ($key === null ? 0 : $this->withKey($key)),
            'distinct' => count($named),
            'items' => $items,
        ];
    }

    /** Cross table of the top values of two keys. @return array<string, mixed> */
    public function matrix(string $rowName, string $columnName, int $rows, int $columns): array
    {
        $rowKey = $this->index->findKey($rowName);
        $columnKey = $this->index->findKey($columnName);
        $rowValues = $rowKey === null ? [] : array_keys($this->topValues($rowKey, $rows));
        $columnValues = $columnKey === null ? [] : array_keys($this->topValues($columnKey, $columns));
        $columnLists = array_map($this->index->valueList(...), $columnValues);
        $columnList = $columnKey === null ? null : $this->index->keyList($columnKey);

        // Objects of a part per column value, then with another value, then without the key.
        $split = static function (Runs $part) use ($columnLists, $columnList): array {
            $counts = array_map(static fn (PositionList $list) => $list->countOverlap($part), $columnLists);
            $withKey = $columnList?->countOverlap($part) ?? 0;
            return [...$counts, $withKey - array_sum($counts), $part->total() - $withKey];
        };
        $columnTotals = $split($this->selected);
        $cells = [];
        foreach ($rowValues as $value) {
            $cells[] = $split($this->index->valueList($value)->intersect($this->selected));
        }
        $missing = $rowKey === null ? $columnTotals : $split($this->without($this->selected, $rowKey));
        $other = $columnTotals;
        foreach ([...$cells, $missing] as $row) {
            foreach ($row as $i => $n) {
                $other[$i] -= $n;
            }
        }
        array_push($cells, $other, $missing);
        return [
            'total' => $this->total,
            'rows' => $this->buckets($rowValues, array_map(array_sum(...), $cells)),
            'columns' => $this->buckets($columnValues, $columnTotals),
            'cells' => $cells,
        ];
    }

    /**
     * @param list<int> $values
     * @param list<int> $counts
     * @return list<array<string, mixed>>
     */
    private function buckets(array $values, array $counts): array
    {
        $buckets = array_map(fn (int $value) => ['kind' => 'value', 'value' => $this->index->valueName($value)], $values);
        array_push($buckets, ['kind' => 'other'], ['kind' => 'missing']);
        return array_map(static fn (array $bucket, int $n) => $bucket + ['count' => $n], $buckets, $counts);
    }

    /** The keys on the selected objects. @return array<string, mixed> */
    public function keys(string $text, int $limit): array
    {
        $all = $this->keyCounts();
        $needle = Text::lower($text);
        $counts = $needle === '' ? $all : array_filter(
            $all,
            fn (int $key) => str_contains(Text::lower($this->index->keyName($key)), $needle),
            ARRAY_FILTER_USE_KEY,
        );
        $keys = [];
        foreach (self::top($counts, $limit, [$text === '' ? null : $this->index->findKey($text)]) as $key => $n) {
            $keys[] = ['key' => $this->index->keyName($key), 'count' => $n, 'count_all' => $this->index->keyCount($key)];
        }
        return [
            'total' => $this->total,
            'distinct' => count($counts),
            'keys' => $keys,
            'no_other_key' => $this->noOtherKey($all),
        ];
    }

    /** The most frequent tags besides the keys that the filters ask for. @return array<string, mixed> */
    public function tags(int $limit): array
    {
        $keys = array_diff_key($this->keyCounts(), $this->required);
        arsort($keys);
        $top = [];
        $keyOf = [];
        foreach ($keys as $key => $withKey) {
            // No tag is more frequent than its key.
            if (count($top) === $limit && ($top === [] || $withKey <= end($top))) {
                break;
            }
            $weakest = count($top) === $limit ? end($top) : 0;
            foreach ($this->topValues($key, $limit, $weakest) as $value => $n) {
                $top[$value] = $n;
                $keyOf[$value] = $key;
            }
            $top = self::top($top, $limit);
        }
        $tags = [];
        foreach ($top as $value => $n) {
            $tags[] = [
                'key' => $this->index->keyName($keyOf[$value]),
                'value' => $this->index->valueName($value),
                'count' => $n,
            ];
        }
        return ['total' => $this->total, 'tags' => $tags];
    }

    /** The keys that occur in the selection, in the order of `keysByCount`. @return array<int, int> */
    private function keyCounts(): array
    {
        $counts = $this->index->keysByCount();
        if ($this->everything) {
            return $counts;
        }
        foreach ($counts as $key => $_) {
            Budget::check();
            $counts[$key] = $this->withKey($key);
        }
        return array_filter($counts);
    }

    /** Selected objects without any key besides the required ones. @param array<int, int> $counts */
    private function noOtherKey(array $counts): int
    {
        if ($this->required === []) {
            // The index only holds objects with tags.
            return 0;
        }
        $others = array_diff_key($counts, $this->required);
        // Frequent keys first: they leave little for the many rare ones.
        arsort($others);
        $left = $this->selected;
        foreach ($others as $key => $_) {
            if ($left->isEmpty()) {
                break;
            }
            Budget::check();
            $hit = $this->index->keyList($key)->intersect($left);
            if (!$hit->isEmpty()) {
                $left = $left->subtract($hit);
            }
        }
        return $left->total();
    }

    private function withKey(int $key): int
    {
        return $this->everything ? $this->index->keyCount($key) : $this->index->keyList($key)->countOverlap($this->selected);
    }

    /** The values of a key that contain a text and occur in the selection, in file order. @return array<int, int> */
    private function valueCounts(int $key, string $text): array
    {
        $counts = [];
        if ($text === '') {
            foreach ($this->index->encodedLists(...$this->index->values($key)) as $value => $bytes) {
                $n = new PositionList($bytes)->countOverlap($this->selected);
                if ($n > 0) {
                    $counts[$value] = $n;
                }
            }
            return $counts;
        }
        foreach ($this->valuesWith($key, $text) as $value) {
            $n = $this->index->valueList($value)->countOverlap($this->selected);
            if ($n > 0) {
                $counts[$value] = $n;
            }
            Budget::check(count($counts));
        }
        return $counts;
    }

    /**
     * The most frequent values of a key in the selection. Stops as soon as the remaining values are too rare
     * in the whole dataset to still make it into the list.
     *
     * @param int $floor only values with a higher count are of interest
     * @return array<int, int>
     */
    private function topValues(int $key, int $limit, int $floor = 0): array
    {
        [$from, $to] = $this->index->values($key);
        $top = [];
        for ($step = 64; $from < $to; $from = $end, $step = min($step * 2, IndexFile::STEP)) {
            $weakest = count($top) === $limit ? ($top === [] ? PHP_INT_MAX : end($top)) : 0;
            if ($this->index->valueCount($from) <= max($weakest, $floor)) {
                break;
            }
            $end = min($from + $step, $to);
            foreach ($this->index->encodedLists($from, $end) as $value => $bytes) {
                $n = new PositionList($bytes)->countOverlap($this->selected);
                if ($n > 0) {
                    $top[$value] = $n;
                }
            }
            $top = self::top($top, $limit);
        }
        return $top;
    }

    /**
     * Tags of any key whose value contains a text. Counts are for the whole dataset.
     *
     * @return array<string, mixed>
     */
    public static function search(IndexFile $index, string $text, int $limit): array
    {
        $starts = $index->keyStarts();
        $last = count($starts) - 1;
        $rank = array_flip(array_keys($index->keysByCount()));
        // Rows sort by: exact match first, then count, key and value. Without a text, the empty value is the
        // "exact" one: it does not come first, but after its equals.
        $row = static fn (int $value, int $key, bool $exact) => [!$exact || $text === '', -$index->valueCount($value), $rank[$key], $exact, $value, $key];
        $rows = [];
        $key = 0;
        $hits = 0;
        $values = $index->valuesWith($text, 0, $starts[$last]);
        while ($limit > 0 && $values->valid()) {
            $value = $values->key();
            while ($starts[$key + 1] <= $value) {
                $key++;
                $hits = 0;
            }
            $rows[] = $row($value, $key, $values->current() === $text);
            $hits++;
            if (count($rows) >= 20 * self::MAX_LIST) {
                sort($rows);
                $rows = array_slice($rows, 0, $limit);
            }
            if ($hits < $limit) {
                $values->next();
                continue;
            }
            // Values come in order of frequency, so from here on only an exact match of this key counts.
            $same = $index->findValue($key, $text);
            if ($same !== null && $same > $value) {
                $rows[] = $row($same, $key, true);
            }
            $values->send($starts[$key + 1]);
        }
        sort($rows);
        $tags = array_map(static fn (array $row) => [
            'key' => $index->keyName($row[5]),
            'value' => $index->valueName($row[4]),
            'count' => -$row[1],
        ], array_slice($rows, 0, $limit));
        return ['tags' => $tags];
    }

    /**
     * The `$limit` highest counts, highest first; equal ones keep their order. `$first` come before all others.
     *
     * @param array<int, int> $counts
     * @param list<?int> $first
     * @return array<int, int>
     */
    private static function top(array $counts, int $limit, array $first = []): array
    {
        arsort($counts);
        foreach ($first as $id) {
            if ($id !== null && isset($counts[$id])) {
                $counts = [$id => $counts[$id]] + $counts;
            }
        }
        return array_slice($counts, 0, $limit, true);
    }

    /** @param array<string, int> $counts @return array<string, int> */
    private static function byCountAndName(array $counts): array
    {
        uksort($counts, static fn (string $a, string $b) => $counts[$b] <=> $counts[$a] ?: strcmp($a, $b));
        return $counts;
    }
}
