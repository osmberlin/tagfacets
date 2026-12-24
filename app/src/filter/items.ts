/** The items of a list, as `split` in `crates/core/src/items.rs` finds them. */
export const splitItems = (text: string) =>
  text
    .split(/[;,|]/)
    .map((part) => part.trim().replace(/^([A-Z]{2}:\s*)+/, ''))
    .filter((item) => item !== '')
