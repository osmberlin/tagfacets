<?php
declare(strict_types=1);

namespace Tagfacets;

/**
 * The parameters of a question. PHP's own `$_GET` keeps only the last of several `filter=…`.
 *
 * Unknown parameters are errors: a misspelled `filter` would otherwise give a plausible but wrong number.
 */
final class Params
{
    private const int MAX_FILTERS = 20;
    /** Enough for a filter with dozens of values. Web servers cut addresses at about the same length. */
    private const int MAX_TEXT = 8000;
    private const array LISTS = ['filter', 'type'];

    /** @param array<string, list<string>> $given */
    private function __construct(private array $given)
    {
    }

    /** @param list<string> $known @throws BadQuestion */
    public static function parse(string $query, array $known): self
    {
        $given = [];
        foreach (explode('&', $query) as $pair) {
            if ($pair === '') {
                continue;
            }
            [$name, $value] = array_map(urldecode(...), explode('=', $pair, 2) + [1 => '']);
            if (!mb_check_encoding($name . $value, 'UTF-8')) {
                throw new BadQuestion('the parameters are no valid UTF-8');
            }
            if (!in_array($name, $known, true)) {
                throw new BadQuestion("unknown field `$name`, expected " . ($known === [] ? 'none' : 'one of `' . implode('`, `', $known) . '`'));
            }
            if (isset($given[$name]) && !in_array($name, self::LISTS, true)) {
                throw new BadQuestion("duplicate field `$name`");
            }
            if (strlen($value) > self::MAX_TEXT) {
                throw new BadQuestion("`$name` is too long");
            }
            $given[$name][] = $value;
        }
        return new self($given);
    }

    /** @throws BadQuestion if it is missing and there is no default */
    public function text(string $name, ?string $default = null): string
    {
        return $this->given[$name][0] ?? $default ?? throw new BadQuestion("missing field `$name`");
    }

    public function number(string $name, int $default, int $most): int
    {
        $text = $this->given[$name][0] ?? (string) $default;
        if (preg_match('/^[0-9]{1,9}$/D', $text) !== 1) {
            throw new BadQuestion("`$name` is no whole number");
        }
        $number = (int) $text;
        return $number <= $most ? $number : throw new BadQuestion("`$name` is $number, at most $most work");
    }

    /** @return list<string> */
    public function types(): array
    {
        foreach ($this->given['type'] ?? [] as $type) {
            if (!in_array($type, Query::TYPES, true)) {
                throw new BadQuestion("unknown variant `$type`, expected one of `" . implode('`, `', Query::TYPES) . '`');
            }
        }
        return array_values(array_unique($this->given['type'] ?? []));
    }

    /** @return list<Filter> */
    public function filters(): array
    {
        $texts = $this->given['filter'] ?? [];
        if (count($texts) > self::MAX_FILTERS) {
            throw new BadQuestion('`filters` is ' . count($texts) . ', at most ' . self::MAX_FILTERS . ' work');
        }
        return array_map(Filter::parse(...), $texts);
    }

    /** The same for every spelling of the same question. @param list<string> $without */
    public function id(array $without = []): string
    {
        $given = array_diff_key($this->given, array_flip($without));
        ksort($given);
        return json_encode($given, JSON_THROW_ON_ERROR);
    }
}
