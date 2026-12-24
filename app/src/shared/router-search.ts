import { parseSearchWith, stringifySearchWith } from '@tanstack/react-router'

// With the parser, text that looks like JSON (`1.0`, `null`) gets quotes and stays text.
const stringifyDefault = stringifySearchWith(JSON.stringify, JSON.parse)

/** Characters that are safe inside a query value. Decoding them keeps shared links readable. */
const readable = {
  '%21': '!',
  '%22': '"',
  '%2C': ',',
  '%27': "'",
  '%28': '(',
  '%29': ')',
  '%3A': ':',
  '%3B': ';',
  '%5B': '[',
  '%5D': ']',
  '%7B': '{',
  '%7D': '}',
  '%2F': '/',
}

export const routerSearch = {
  parse: parseSearchWith(JSON.parse),
  stringify: (search: Record<string, unknown>) =>
    Object.entries(readable).reduce(
      (text, [code, char]) => text.replaceAll(code, char),
      stringifyDefault(search),
    ),
}
