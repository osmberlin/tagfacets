<?php
declare(strict_types=1);

// Small tests of the parts that need no data. `scripts/compare-php.ts` checks the answers.
//     php php/tests/run.php

namespace Tagfacets;

spl_autoload_register(static fn (string $class) => require __DIR__ . '/../src/' . substr($class, strlen('Tagfacets\\')) . '.php');

$checks = 0;
$same = static function (mixed $got, mixed $expected, string $about) use (&$checks): void {
    $checks++;
    if ($got !== $expected) {
        fwrite(STDERR, "$about\n  got      " . json_encode($got) . "\n  expected " . json_encode($expected) . "\n");
        exit(1);
    }
};
$fails = static function (callable $f, int $status) use ($same): void {
    try {
        $f();
        $got = 'no error';
    } catch (BadQuestion $mistake) {
        $got = $mistake->status;
    }
    $same($got, $status, 'an error');
};

// The Rust and TypeScript parsers follow the same file.
$syntax = json_decode(file_get_contents(__DIR__ . '/../../testdata/filter-syntax.json'), true);
foreach ($syntax['valid'] as $case) {
    $filter = Filter::parse($case['text']);
    $same([$filter->key, $filter->kind, $filter->values], [$case['key'], $case['kind'], $case['values']], $case['text']);
}
foreach ($syntax['invalid'] as $text) {
    $fails(fn () => Filter::parse($text), 400);
}

$same(Text::items('DE: DE:240;DE:1026-35; 240,'), ['240', '1026-35'], 'items');
$same(Text::items('hazard;HAZARD| ü '), ['hazard', 'ü'], 'items that differ in case');
$same(Text::lower('ΟΔΟΣ'), Text::lower('οδος'), 'sigma');

// Every letter is found by its lowercase form.
for ($code = 0; $code <= 0x10ffff; $code++) {
    if ($code >= 0xd800 && $code <= 0xdfff) {
        continue;
    }
    $letter = mb_chr($code, 'UTF-8');
    $lower = Text::lower($letter);
    if ($lower !== $letter && preg_match((string) Text::scanPattern($lower), $letter) !== 1) {
        $same($letter, $lower, sprintf('U+%04X is missed', $code));
    }
}

// Lists of runs against plain sets.
$encode = static function (array $set): string {
    $runs = new Runs();
    foreach ($set as $position) {
        $runs->push($position, $position + 1);
    }
    $number = static function (int $n): string {
        for ($out = ''; $n >= 128; $n >>= 7) {
            $out .= chr($n & 127 | 128);
        }
        return $out . chr($n);
    };
    $bytes = $marks = '';
    $end = $rank = 0;
    foreach ($runs->starts as $i => $start) {
        if ($i % 64 === 0) {
            $marks .= pack('V3', $end, $rank, strlen($bytes));
        }
        $bytes .= $number($start - $end) . $number($runs->ends[$i] - $start);
        $end = $runs->ends[$i];
        $rank += $end - $start;
    }
    return strlen($bytes) <= 256 ? $bytes : pack('V', intdiv(strlen($marks), 12)) . $marks . $bytes;
};
$runsOf = static function (array $set): Runs {
    $runs = new Runs();
    foreach ($set as $position) {
        $runs->push($position, $position + 1);
    }
    return $runs;
};
$positions = static function (Runs $runs): array {
    $out = [];
    foreach ($runs->starts as $i => $start) {
        array_push($out, ...range($start, $runs->ends[$i] - 1));
    }
    return $out;
};
mt_srand(7);
for ($round = 0; $round < 400; $round++) {
    $most = $round % 2 === 0 ? 300 : 9000;
    $set = static function (int $share) use ($most): array {
        for ($out = [], $at = 0; $at < $most; $at++) {
            if (mt_rand(0, 99) < $share) {
                $out[] = $at;
            }
        }
        return $out;
    };
    $a = $set([1, 50, 97][$round % 3]);
    $b = $set([50, 3, 90, 1][$round % 4]);
    $list = new PositionList($encode($b));
    $both = array_values(array_intersect($a, $b));
    $same($list->countOverlap($runsOf($a)), count($both), "count, round $round");
    $same($positions($list->intersect($runsOf($a))), $both, "intersect, round $round");
    $same($positions($runsOf($a)->overlap($runsOf($b))), $both, "overlap, round $round");
    $same($positions($runsOf($a)->subtract($runsOf($b))), array_values(array_diff($a, $b)), "subtract, round $round");
}

foreach (['x=1' => 400, 'dataset=a&dataset=b' => 400, 'dataset=%ff' => 400, 'dataset=' . str_repeat('a', 9000) => 400] as $query => $status) {
    $fails(fn () => Params::parse($query, ['dataset', 'filter']), $status);
}
$same(count(Params::parse('filter=a&filter=b%3D1', ['filter'])->filters()), 2, 'repeated filters');
$fails(fn () => Verify::folder(__DIR__), 409);

echo "$checks checks passed\n";
