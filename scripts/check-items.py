"""Check that every item of a list has the same count as the filter for it.

    python scripts/check-items.py http://127.0.0.1:8080 berlin [key ...]

Needs a running server. Uses the 200 most frequent items of each key.
"""

import json
import sys
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urlencode
from urllib.request import urlopen

server, dataset, *keys = sys.argv[1:]
keys = keys or ["traffic_sign", "sport", "opening_hours", "source", "cuisine", "name", "destination", "ref"]


def ask(endpoint, **params):
    query = urlencode({"dataset": dataset, **params}, doseq=True)
    with urlopen(f"{server}/api/{endpoint}?{query}") as response:
        return json.load(response)


def differs(key, item):
    text = item["value"].replace("\\", "\\\\")
    total = ask("count", filter=f"{key}^{text}")["total"]
    return f"{key}: {item['value']!r} lists {item['count']}, filter finds {total}" if total != item["count"] else None


wrong = 0
for key in keys:
    items = ask("items", key=key, limit=200)["items"]
    with ThreadPoolExecutor(4) as pool:
        found = [text for text in pool.map(lambda item: differs(key, item), items) if text]
    wrong += len(found)
    print(f"{key}: {len(items) - len(found)} of {len(items)} items match")
    print("\n".join(found[:5]), end="\n" if found else "")
sys.exit(wrong > 0)
