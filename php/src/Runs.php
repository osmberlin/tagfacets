<?php
declare(strict_types=1);

namespace Tagfacets;

/**
 * Sorted runs of positions without overlaps: `[$starts[i], $ends[i])`. Follows `crates/core/src/runs.rs`.
 *
 * Two flat lists instead of a list of pairs, because PHP needs far less memory for them.
 */
final class Runs
{
    /**
     * @param list<int> $starts
     * @param list<int> $ends
     */
    public function __construct(public array $starts = [], public array $ends = [])
    {
    }

    public function isEmpty(): bool
    {
        return $this->starts === [];
    }

    /** Number of positions. */
    public function total(): int
    {
        return array_sum($this->ends) - array_sum($this->starts);
    }

    /** Append a run that starts at or after the last one. Joins the two if they touch or overlap. */
    public function push(int $start, int $end): void
    {
        if ($start >= $end) {
            return;
        }
        $last = count($this->ends) - 1;
        if ($last >= 0 && $this->ends[$last] >= $start) {
            if ($end > $this->ends[$last]) {
                $this->ends[$last] = $end;
            }
            return;
        }
        $this->starts[] = $start;
        $this->ends[] = $end;
    }

    /** First run at or after `$from` that ends behind `$position`. Gallops, so skipping far ahead is cheap. */
    public function seek(int $from, int $position): int
    {
        $ends = $this->ends;
        $count = count($ends);
        if ($from >= $count || $ends[$from] > $position) {
            return $from;
        }
        // From here on, the run at `$low` ends at or before the position.
        $low = $from;
        $step = 1;
        while ($low + $step < $count && $ends[$low + $step] <= $position) {
            $low += $step;
            $step *= 2;
        }
        $high = min($low + $step, $count);
        while ($low + 1 < $high) {
            $middle = ($low + $high) >> 1;
            if ($ends[$middle] <= $position) {
                $low = $middle;
            } else {
                $high = $middle;
            }
        }
        return $high;
    }

    /** Positions in both. */
    public function overlap(self $other): self
    {
        $out = new self();
        $at = 0;
        $count = count($this->starts);
        foreach ($other->starts as $i => $start) {
            $end = $other->ends[$i];
            $at = $this->seek($at, $start);
            while ($at < $count && $this->starts[$at] < $end) {
                $out->push(max($this->starts[$at], $start), min($this->ends[$at], $end));
                if ($this->ends[$at] > $end) {
                    break;
                }
                $at++;
            }
        }
        return $out;
    }

    /** Positions in this one, but not in `$other`. */
    public function subtract(self $other): self
    {
        $out = new self();
        $at = 0;
        $count = count($other->starts);
        foreach ($this->starts as $i => $start) {
            $end = $this->ends[$i];
            while ($at < $count && $other->starts[$at] < $end) {
                if ($other->starts[$at] > $start) {
                    $out->push($start, $other->starts[$at]);
                }
                $start = max($start, $other->ends[$at]);
                if ($other->ends[$at] > $end) {
                    break;
                }
                $at++;
            }
            if ($start < $end) {
                $out->push($start, $end);
            }
        }
        return $out;
    }

    /**
     * All positions of several parts. Two runs with the same start must be the same run, which holds for
     * parts of the lists of one key.
     *
     * @param iterable<self> $parts
     */
    public static function union(iterable $parts): self
    {
        $byStart = [];
        foreach ($parts as $part) {
            foreach ($part->starts as $i => $start) {
                $byStart[$start] = $part->ends[$i];
            }
            Budget::check(count($byStart));
        }
        ksort($byStart);
        $out = new self();
        foreach ($byStart as $start => $end) {
            $out->push($start, $end);
        }
        return $out;
    }
}
