<?php
declare(strict_types=1);

namespace Tagfacets;

/**
 * An encoded list of runs as the index file stores it. Follows `List` in `crates/core/src/runs.rs`.
 *
 * Runs are pairs of (gap since the end of the previous run, length) as LEB128 numbers. A list longer than
 * 256 bytes starts with marks: their number, then for every 64 runs the end of the run before, the
 * positions so far and the offset in bytes. With them a reader jumps into the middle of the list.
 */
final class PositionList
{
    private const int PLAIN_BYTES = 256;
    private const int MARK_BYTES = 12;
    /** Bytes decoded at once. PHP needs 16 times as much memory for the decoded piece. */
    private const int PIECE = 65536;

    private int $marks = 0;
    /** Where the encoded runs start in `$bytes`. */
    private int $base = 0;

    public function __construct(private string $bytes)
    {
        if (strlen($bytes) > self::PLAIN_BYTES) {
            $this->marks = unpack('V', $bytes)[1];
            $this->base = 4 + $this->marks * self::MARK_BYTES;
            if ($this->marks === 0 || $this->base > strlen($bytes)) {
                throw new \RuntimeException('a position list is damaged');
            }
        }
    }

    /** Number of positions in both the selection and this list. */
    public function countOverlap(Runs $selection): int
    {
        if ($this->marks > count($selection->starts)) {
            $n = 0;
            $cursor = 0;
            $block = null;
            foreach ($selection->starts as $i => $start) {
                if ($i % 4096 === 0) {
                    Budget::check();
                }
                $before = $this->rank($start, $cursor, $block);
                $n += $this->rank($selection->ends[$i], $cursor, $block) - $before;
            }
            return $n;
        }
        $n = 0;
        $at = 0;
        $starts = $selection->starts;
        $ends = $selection->ends;
        $count = count($starts);
        foreach ($this->pieces() as [$listStarts, $listEnds]) {
            foreach ($listStarts as $i => $start) {
                if ($at < $count && $ends[$at] <= $start) {
                    $at = $selection->seek($at, $start);
                }
                if ($at >= $count) {
                    return $n;
                }
                $end = $listEnds[$i];
                while ($at < $count && ($from = $starts[$at]) < $end) {
                    $to = $ends[$at];
                    $n += ($to < $end ? $to : $end) - ($from > $start ? $from : $start);
                    if ($to > $end) {
                        break;
                    }
                    $at++;
                }
            }
        }
        return $n;
    }

    /** Positions in both the selection and this list. */
    public function intersect(Runs $selection): Runs
    {
        $out = new Runs();
        if ($this->marks > count($selection->starts)) {
            $cursor = 0;
            $loaded = -1;
            $block = [[], []];
            foreach ($selection->starts as $i => $start) {
                if ($i % 4096 === 0) {
                    Budget::check();
                }
                $end = $selection->ends[$i];
                $cursor = $this->blockAt($cursor, $start);
                for ($number = $cursor; $number < $this->marks; $number++) {
                    if ($number !== $loaded) {
                        $block = $this->block($number);
                        $loaded = $number;
                    }
                    foreach ($block[0] as $k => $runStart) {
                        if ($runStart >= $end) {
                            break 2;
                        }
                        if ($block[1][$k] > $start) {
                            $out->push(max($start, $runStart), min($end, $block[1][$k]));
                        }
                    }
                }
            }
            return $out;
        }
        $at = 0;
        $starts = $selection->starts;
        $ends = $selection->ends;
        $count = count($starts);
        foreach ($this->pieces() as [$listStarts, $listEnds]) {
            foreach ($listStarts as $i => $start) {
                if ($at < $count && $ends[$at] <= $start) {
                    $at = $selection->seek($at, $start);
                }
                if ($at >= $count) {
                    return $out;
                }
                $end = $listEnds[$i];
                while ($at < $count && ($from = $starts[$at]) < $end) {
                    $to = $ends[$at];
                    $out->push($from > $start ? $from : $start, $to < $end ? $to : $end);
                    if ($to > $end) {
                        break;
                    }
                    $at++;
                }
            }
        }
        return $out;
    }

    /**
     * Number of positions in the list before `$position`. Positions must only go up between calls with the
     * same `$cursor` and `$block`, which keep the place.
     *
     * @param array{int, list<int>, list<int>}|null $block
     */
    private function rank(int $position, int &$cursor, ?array &$block): int
    {
        $cursor = $this->blockAt($cursor, $position);
        if ($block === null || $block[0] !== $cursor) {
            $block = [$cursor, ...$this->block($cursor)];
        }
        $rank = $this->mark($cursor)[2];
        foreach ($block[1] as $k => $start) {
            if ($start >= $position) {
                break;
            }
            $end = $block[2][$k];
            $rank += ($end < $position ? $end : $position) - $start;
        }
        return $rank;
    }

    /** @return array{1: int, 2: int, 3: int} end of the run before, positions so far, offset in bytes */
    private function mark(int $number): array
    {
        return unpack('V3', $this->bytes, 4 + $number * self::MARK_BYTES);
    }

    /** The last block at or after `$from` that starts at or before `$position`. Gallops. */
    private function blockAt(int $from, int $position): int
    {
        $low = $from;
        $step = 1;
        while ($low + $step < $this->marks && $this->mark($low + $step)[1] <= $position) {
            $low += $step;
            $step *= 2;
        }
        $high = min($low + $step, $this->marks);
        while ($low + 1 < $high) {
            $middle = ($low + $high) >> 1;
            if ($this->mark($middle)[1] <= $position) {
                $low = $middle;
            } else {
                $high = $middle;
            }
        }
        return $low;
    }

    /** @return array{list<int>, list<int>} starts and ends of the runs in a block */
    private function block(int $number): array
    {
        [1 => $end, 3 => $offset] = $this->mark($number);
        $to = $number + 1 < $this->marks ? $this->mark($number + 1)[3] : strlen($this->bytes) - $this->base;
        $state = [$end, 0, 0, null];
        return self::decode(substr($this->bytes, $this->base + $offset, $to - $offset), $state);
    }

    /** @return \Generator<array{list<int>, list<int>}> all runs in order, piece by piece */
    private function pieces(): \Generator
    {
        $state = [0, 0, 0, null];
        for ($at = $this->base; $at < strlen($this->bytes); $at += self::PIECE) {
            Budget::check();
            yield self::decode(substr($this->bytes, $at, self::PIECE), $state);
        }
    }

    /**
     * @param array{int, int, int, ?int} $state end of the last run, unfinished number, its bits so far, and
     *     the start of a run whose length is still to come
     * @return array{list<int>, list<int>}
     */
    private static function decode(string $bytes, array &$state): array
    {
        [$end, $value, $shift, $start] = $state;
        $starts = $ends = [];
        if ($bytes !== '') {
            foreach (unpack('C*', $bytes) as $byte) {
                if ($byte >= 128) {
                    $value |= ($byte & 127) << $shift;
                    $shift += 7;
                    continue;
                }
                $value |= $byte << $shift;
                if ($start === null) {
                    $start = $end + $value;
                } else {
                    $end = $start + $value;
                    $starts[] = $start;
                    $ends[] = $end;
                    $start = null;
                }
                $value = $shift = 0;
            }
        }
        $state = [$end, $value, $shift, $start];
        return [$starts, $ends];
    }
}
