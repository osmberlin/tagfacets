//! OSM object types.

use serde::{Deserialize, Serialize};

/// The three OSM object types, in index order.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[cfg_attr(feature = "schema", derive(schemars::JsonSchema))]
#[serde(rename_all = "lowercase")]
pub enum ObjectType {
    /// A node.
    Node,
    /// A way.
    Way,
    /// A relation.
    Relation,
}

impl ObjectType {
    /// All types in the order in which the index lays them out.
    pub const ALL: [Self; 3] = [Self::Node, Self::Way, Self::Relation];
}

impl std::str::FromStr for ObjectType {
    type Err = String;

    fn from_str(s: &str) -> Result<Self, Self::Err> {
        match s {
            "node" => Ok(Self::Node),
            "way" => Ok(Self::Way),
            "relation" => Ok(Self::Relation),
            _ => Err(format!("unknown object type `{s}`, expected node, way or relation")),
        }
    }
}
