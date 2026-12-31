<?php
declare(strict_types=1);

namespace Tagfacets;

/**
 * One state of the site: a folder with index files and `wiki.json`, and the program that reads it.
 *
 * Both are new folders for every change. `data/live` names the pair that visitors get, so they never see half a release.
 */
final class Release
{
    /** @param string $id changes with the data and with the program, which may answer the same question differently */
    public function __construct(public readonly string $folder, public readonly string $id)
    {
        if (!is_dir($folder)) {
            throw new \RuntimeException("the data folder $folder is missing");
        }
    }

    /** @return list<string> */
    private function datasets(): array
    {
        return array_map(static fn (string $path) => basename($path, '.tagfacets'), glob("{$this->folder}/*.tagfacets") ?: []);
    }

    /** @throws BadQuestion */
    public function index(string $dataset): IndexFile
    {
        // Only names from the folder: the parameter never becomes part of a path unseen.
        if (!in_array($dataset, $this->datasets(), true)) {
            throw new BadQuestion("no dataset `$dataset`, see `/api/datasets`", 404);
        }
        return new IndexFile("{$this->folder}/$dataset.tagfacets");
    }

    /** @return array<string, mixed> */
    public function list(): array
    {
        return ['datasets' => array_map(
            fn (string $id) => ['id' => $id] + $this->index($id)->meta,
            $this->datasets(),
        )];
    }

    /** What the OSM wiki says about a key and its values, or only one of them. @return array<string, mixed> */
    public function docs(string $key, string $value): array
    {
        $wiki = json_decode((string) @file_get_contents("{$this->folder}/wiki.json"), true);
        $found = $wiki['keys'][$key] ?? null;
        $entry = static fn (array $e) => [
            'status' => $e['status'] ?? null,
            'projects' => $e['projects'],
            'en' => $e['en'] ?? null,
            'de' => $e['de'] ?? null,
        ];
        $values = array_map($entry, $found['values'] ?? []);
        if ($value !== '') {
            $values = array_intersect_key($values, [$value => true]);
        }
        return [
            'key' => isset($found['en']) || isset($found['de']) ? $entry($found) : null,
            'values' => (object) $values,
        ];
    }
}
