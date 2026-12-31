<?php
declare(strict_types=1);

namespace Tagfacets;

/**
 * Keeps answers that took long to compute, and lets only a few questions compute at the same time.
 *
 * Works without the folder too: then nothing is kept and nothing limited.
 */
final class Cache
{
    private const int FOLDERS = 16;
    /** At most `FOLDERS` times this many answers, about 100 MB in the worst case. */
    private const int FILES_PER_FOLDER = 64;
    private const int MAX_BYTES = 131072;
    private const int PLACES = 3;
    /** Each waiting request holds a process of the web server, so only a few may wait. */
    private const int WAITING = 10;
    private const int WAIT_SECONDS = 10;

    /** @var resource|null */
    private $place = null;
    /** @var resource|null */
    private $seat = null;

    public function __construct(private string $folder, private string $release)
    {
    }

    private function path(string $question): string
    {
        $name = hash('sha256', "{$this->release}\n$question");
        return sprintf('%s/%d/%s.json', $this->folder, hexdec($name[0]) % self::FOLDERS, $name);
    }

    /** @param int $seconds how old the answer may be */
    public function get(string $question, int $seconds = PHP_INT_MAX): ?string
    {
        $path = $this->path($question);
        if (time() - (int) @filemtime($path) > $seconds) {
            return null;
        }
        $answer = @file_get_contents($path);
        return $answer === false || $answer === '' ? null : $answer;
    }

    public function put(string $question, string $answer): void
    {
        if (strlen($answer) > self::MAX_BYTES) {
            return;
        }
        $path = $this->path($question);
        $folder = dirname($path);
        if (!is_dir($folder) && !@mkdir($folder, 0700, true) && !is_dir($folder)) {
            return;
        }
        $files = glob("$folder/*") ?: [];
        shuffle($files);
        foreach (array_slice($files, self::FILES_PER_FOLDER - 1) as $file) {
            @unlink($file);
        }
        // Under another name first, so that nobody reads half an answer.
        $partial = "$folder/" . bin2hex(random_bytes(8)) . '.partial';
        if (@file_put_contents($partial, $answer) !== strlen($answer) || !@rename($partial, $path)) {
            @unlink($partial);
        }
    }

    /** Wait for one of the places to compute. PHP gives it back at the end of the request. */
    public function takePlace(): bool
    {
        if (!is_dir($this->folder) && !@mkdir($this->folder, 0700, true) && !is_dir($this->folder)) {
            return true;
        }
        if (!is_writable($this->folder)) {
            error_log('tagfacets: PHP may not write to the folder cache, so nothing is kept or limited');
            return true;
        }
        $this->place = $this->free('place', self::PLACES);
        if ($this->place !== null) {
            return true;
        }
        $this->seat = $this->free('seat', self::WAITING);
        $until = microtime(true) + self::WAIT_SECONDS;
        while ($this->seat !== null && $this->place === null && microtime(true) < $until) {
            usleep(random_int(20_000, 60_000));
            $this->place = $this->free('place', self::PLACES);
        }
        $this->seat = null;
        return $this->place !== null;
    }

    /** Lock one of some files, if one is free. @return resource|null */
    private function free(string $name, int $count)
    {
        for ($number = 1; $number <= $count; $number++) {
            $file = @fopen("{$this->folder}/$name-$number", 'c');
            if ($file !== false && flock($file, LOCK_EX | LOCK_NB)) {
                return $file;
            }
        }
        return null;
    }
}
