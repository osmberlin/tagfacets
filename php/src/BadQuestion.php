<?php
declare(strict_types=1);

namespace Tagfacets;

/** A mistake in the question. The message goes to the person who asked. */
final class BadQuestion extends \Exception
{
    public function __construct(string $message, public readonly int $status = 400)
    {
        parent::__construct($message);
    }
}
