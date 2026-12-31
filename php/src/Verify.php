<?php
declare(strict_types=1);

namespace Tagfacets;

/** Compares uploaded index files with the checksum they state. Computes it only once for each folder. */
final class Verify
{
    private const string DONE = 'verified';

    /** @throws BadQuestion */
    public static function folder(string $folder): void
    {
        $files = glob("$folder/*.tagfacets") ?: [];
        // Opening them checks that this program can read the format, also for data that is live already.
        foreach ($files as $path) {
            new IndexFile($path);
        }
        if (is_file("$folder/" . self::DONE)) {
            return;
        }
        foreach ($files as $path) {
            $file = fopen($path, 'rb');
            $stated = unpack('P', (string) stream_get_contents($file, 8, 16))[1];
            fseek($file, 24);
            $hash = hash_init('crc32b');
            hash_update_stream($hash, $file);
            if (hexdec(hash_final($hash)) !== $stated) {
                throw new BadQuestion(basename($path) . ' is damaged, upload it again', 409);
            }
        }
        $wiki = json_decode((string) @file_get_contents("$folder/wiki.json"), true);
        if ($files === [] || !isset($wiki['keys'])) {
            throw new BadQuestion('the data folder is not complete', 409);
        }
        file_put_contents("$folder/" . self::DONE, '');
    }
}
