//! Inverted tag index for OpenStreetMap.
//!
//! Every tagged object gets a *position*. Objects are sorted by type and then by their tag set, so
//! objects with the same tags sit next to each other. Each tag (and each key) stores the positions
//! that carry it as a list of runs. Any combination of tags is then an exact set operation on those
//! lists: no thresholds, no fixed themes, no limit on the number of tags.
//!
//! - [`build`]: PBF file → index file
//! - [`index`]: the file format and read access
//! - [`filter`]: the text form of a condition such as `highway=track`
//! - [`query`]: counts, breakdowns, matrices and co-occurring keys

#[cfg(feature = "build")]
pub mod build;
pub mod filter;
pub mod index;
pub mod items;
pub mod object;
pub mod query;
pub mod runs;
mod text;

pub use filter::{Filter, Matcher};
pub use index::Index;
pub use object::ObjectType;
