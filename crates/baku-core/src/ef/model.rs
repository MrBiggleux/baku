//! The Entity Framework model Baku shows (ADR 0018): the output of the probe for EF Core
//! (`dotnet/Baku.EfProbe/ModelWriter.cs`, camelCase: keep both aligned) and the result of the EDMX
//! reader for EF6 (`edmx.rs`), so that the panel, the document and the diagram read one shape.

use serde::{Deserialize, Serialize};

/// A model: its entity types, sorted by name.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EfModel {
    /// EF Core version that built the model (`8.0.11`), absent for an EDMX.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub product_version: Option<String>,
    #[serde(default)]
    pub entities: Vec<EfEntity>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EfEntity {
    /// Unique name in the model (`Shop.Customer`, or a shared type's name: `OrderProduct`).
    pub name: String,
    /// `Customer`, or `OrderProduct (Dictionary<string, object>)` for a shared type.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub display_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub short_name: Option<String>,
    /// C# name of the CLR type (`Customer`, `Dictionary<string, object>`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub clr_type: Option<String>,
    /// Name of the base entity type (inheritance).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub base_type: Option<String>,
    #[serde(default, skip_serializing_if = "is_false")]
    pub r#abstract: bool,
    /// A shared-type entity (the join entity of a many-to-many relation).
    #[serde(default, skip_serializing_if = "is_false")]
    pub shared_type: bool,
    /// No key (`HasNoKey`, a view or a query).
    #[serde(default, skip_serializing_if = "is_false")]
    pub keyless: bool,
    /// An owned type (`OwnsOne`, `OwnsMany`, EF6 complex types).
    #[serde(default, skip_serializing_if = "is_false")]
    pub owned: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ownership: Option<EfOwnership>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub table: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub schema: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub view: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub view_schema: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sql_query: Option<String>,
    /// `TPH`, `TPT`, `TPC` (EF Core 7+).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mapping_strategy: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub comment: Option<String>,
    /// Discriminator property of a hierarchy (TPH) and this type's value.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub discriminator: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub discriminator_value: Option<String>,
    /// Properties declared on this type (a derived type's own; its base has the others).
    #[serde(default)]
    pub properties: Vec<EfProperty>,
    /// Complex properties (EF Core 8+).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub complex_properties: Vec<EfComplexProperty>,
    #[serde(default)]
    pub keys: Vec<EfKey>,
    #[serde(default)]
    pub foreign_keys: Vec<EfForeignKey>,
    #[serde(default)]
    pub navigations: Vec<EfNavigation>,
    /// Navigations of many-to-many relations through a join entity.
    #[serde(default)]
    pub skip_navigations: Vec<EfSkipNavigation>,
    #[serde(default)]
    pub indexes: Vec<EfIndex>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EfOwnership {
    pub owner: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub navigation: Option<String>,
    #[serde(default, skip_serializing_if = "is_false")]
    pub collection: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EfProperty {
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub clr_type: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub column: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub column_type: Option<String>,
    #[serde(default, skip_serializing_if = "is_false")]
    pub nullable: bool,
    #[serde(default, skip_serializing_if = "is_false")]
    pub primary_key: bool,
    #[serde(default, skip_serializing_if = "is_false")]
    pub foreign_key: bool,
    /// No CLR property (a foreign key EF added, a discriminator).
    #[serde(default, skip_serializing_if = "is_false")]
    pub shadow: bool,
    #[serde(default, skip_serializing_if = "is_false")]
    pub concurrency_token: bool,
    /// `OnAdd`, `OnUpdate`, `OnAddOrUpdate` (absent: never).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub value_generated: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max_length: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default_value_sql: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub computed_sql: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub comment: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EfComplexProperty {
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub clr_type: Option<String>,
    #[serde(default, skip_serializing_if = "is_false")]
    pub nullable: bool,
    #[serde(default, skip_serializing_if = "is_false")]
    pub collection: bool,
    #[serde(default)]
    pub properties: Vec<EfProperty>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EfKey {
    pub properties: Vec<String>,
    #[serde(default, skip_serializing_if = "is_false")]
    pub primary: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EfForeignKey {
    pub properties: Vec<String>,
    pub principal_entity: String,
    #[serde(default)]
    pub principal_key: Vec<String>,
    /// `Cascade`, `Restrict`, `SetNull`, `ClientSetNull`, `NoAction`…
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub delete_behavior: Option<String>,
    #[serde(default, skip_serializing_if = "is_false")]
    pub required: bool,
    /// One-to-one.
    #[serde(default, skip_serializing_if = "is_false")]
    pub unique: bool,
    /// The link of an owned type to its owner.
    #[serde(default, skip_serializing_if = "is_false")]
    pub ownership: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dependent_to_principal: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub principal_to_dependent: Option<String>,
    /// Constraint name in the database.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EfNavigation {
    pub name: String,
    pub target: String,
    #[serde(default, skip_serializing_if = "is_false")]
    pub collection: bool,
    #[serde(default, skip_serializing_if = "is_false")]
    pub on_dependent: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub inverse: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EfSkipNavigation {
    pub name: String,
    pub target: String,
    #[serde(default, skip_serializing_if = "is_false")]
    pub collection: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub join_entity: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub inverse: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EfIndex {
    pub properties: Vec<String>,
    #[serde(default, skip_serializing_if = "is_false")]
    pub unique: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub filter: Option<String>,
}

fn is_false(value: &bool) -> bool {
    !value
}
