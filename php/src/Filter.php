<?php
declare(strict_types=1);

namespace Tagfacets;

/** A condition on one key. Follows `crates/core/src/filter.rs`; `docs/api.md` explains the text form. */
final class Filter
{
    /** @param list<string> $values */
    private function __construct(
        public readonly string $key,
        public readonly string $kind,
        public readonly array $values = [],
    ) {
    }

    /** @throws BadQuestion */
    public static function parse(string $text): self
    {
        $fail = static fn (string $reason) => new BadQuestion("invalid filter `$text`: $reason");
        $negated = str_starts_with($text, '!');
        [$key, $rest] = self::takeUntil($negated ? substr($text, 1) : $text, '=!~^');
        if ($key === '') {
            throw $fail('the key is empty');
        }
        if ($negated) {
            return $rest === ''
                ? new self($key, 'missing')
                : throw $fail('`!key` takes no value, use `key!=value`');
        }
        if ($rest === '' || $rest === '=*') {
            return new self($key, 'exists');
        }
        if (str_starts_with($rest, '!=')) {
            return new self($key, 'not-in', self::splitValues(substr($rest, 2)));
        }
        if ($rest[0] === '=') {
            return new self($key, 'in', self::splitValues(substr($rest, 1)));
        }
        if ($rest[0] === '~') {
            $needle = self::takeUntil(substr($rest, 1), '')[0];
            return Text::trim($needle) === ''
                ? throw $fail('the search text is empty')
                : new self($key, 'contains', [$needle]);
        }
        if ($rest[0] === '^') {
            $item = self::takeUntil(substr($rest, 1), '')[0];
            return Text::items($item) === []
                ? throw $fail('there is no item after `^`')
                : new self($key, 'item', [$item]);
        }
        throw $fail('expected `=`, `!=`, `~` or `^` after the key');
    }

    /**
     * Split off everything up to the first of the ASCII characters `$stop`, resolving escapes.
     *
     * @return array{string, string}
     */
    private static function takeUntil(string $text, string $stop): array
    {
        $out = '';
        for ($at = 0; $at < strlen($text); $at++) {
            if ($text[$at] === '\\' && $at + 1 < strlen($text)) {
                // Only the first byte of the next letter. The others can be no stop character.
                $out .= $text[++$at];
            } elseif ($stop !== '' && str_contains($stop, $text[$at])) {
                return [$out, substr($text, $at)];
            } else {
                $out .= $text[$at];
            }
        }
        return [$out, ''];
    }

    /** @return list<string> */
    private static function splitValues(string $text): array
    {
        $values = [];
        do {
            [$values[], $rest] = self::takeUntil($text, '|');
            $text = substr($rest, 1);
        } while ($rest !== '');
        return $values;
    }
}
