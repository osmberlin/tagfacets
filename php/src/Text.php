<?php
declare(strict_types=1);

namespace Tagfacets;

/** Letters and items. Follows `crates/core/src/items.rs` and the comparison in `text.rs`. */
final class Text
{
    /** Lowercase, letter by letter: the result for a part of a text is the same part of the result. */
    public static function lower(string $text): string
    {
        // Greek writes a lowercase sigma differently at the end of a word.
        return preg_match('/[\x80-\xff]/', $text) === 1
            ? str_replace('ς', 'σ', mb_strtolower($text, 'UTF-8'))
            : strtolower($text);
    }

    /** Remove white space like Rust's `trim`. */
    public static function trim(string $text): string
    {
        return preg_replace('/^[\p{Z}\x{9}-\x{d}\x{85}]+|[\p{Z}\x{9}-\x{d}\x{85}]+$/Du', '', $text) ?? $text;
    }

    /**
     * Split a value such as `DE:240,1022-10` into its items, without country prefix and repetitions.
     *
     * @return list<string>
     */
    public static function items(string $value): array
    {
        $items = [];
        foreach (preg_split('/[;,|]/', $value) as $part) {
            $item = self::trim($part);
            while (preg_match('/^[A-Z]{2}:/', $item) === 1) {
                $item = self::trim(substr($item, 3));
            }
            if ($item !== '') {
                // The prefix keeps PHP from turning "240" into a number.
                $items['=' . self::lower($item)] ??= $item;
            }
        }
        return array_values($items);
    }

    /**
     * A pattern that matches in every text that contains `$lower` in any case, and maybe in some more.
     * `null` if there is no letter to look for.
     */
    public static function scanPattern(string $lower): ?string
    {
        $pattern = '';
        $required = false;
        foreach (array_slice(mb_str_split($lower, 1, 'UTF-8'), 0, 24) as $letter) {
            // `İ` is the only letter that becomes two in lowercase: `i` and a dot above.
            if ($letter === "\u{307}") {
                $pattern .= '\x{307}?';
                continue;
            }
            // Both cases by name: the pattern library may know fewer letters than PHP itself.
            $pattern .= match (true) {
                $letter === 'i' => '[iİ]',
                strlen($letter) > 1 => '[' . $letter . mb_convert_case($letter, MB_CASE_UPPER_SIMPLE, 'UTF-8') . ']',
                default => preg_quote($letter, '/'),
            };
            $required = true;
        }
        if (!$required) {
            return null;
        }
        return "/$pattern/iu";
    }
}
