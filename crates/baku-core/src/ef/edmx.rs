//! Minimal EDMX reader (ADR 0018): an EF6 model, from an `.edmx` file of the workspace (designer
//! models, database first) or from the probe (`EdmxWriter`, code first), as an `EfModel`.
//! Reads the conceptual model (entity types, keys, properties, inheritance, complex types,
//! associations and their navigations) and, when present, the mapping to tables and columns.
//! Namespaces differ between EDMX versions (v1 to v3): elements are matched by local name. The
//! complete EDMX library (designer diagrams, update from database, refactor) is Datanuki's, moving
//! to the kit (`@bestiaire/ef`, decision 19), which will replace this reader.

use std::collections::{BTreeMap, HashMap};

use roxmltree::{Document, Node};

use super::model::{
    EfComplexProperty, EfEntity, EfForeignKey, EfIndex, EfKey, EfModel, EfNavigation, EfProperty,
    EfSkipNavigation,
};
use crate::{Error, ErrorCode};

/// Reads an EDMX document; `subject` names it in errors.
pub fn read(text: &str, subject: &str) -> Result<EfModel, Error> {
    let doc = Document::parse(text).map_err(|e| {
        Error::new(ErrorCode::InvalidData)
            .subject(subject)
            .detail(e)
    })?;
    let root = doc.root_element();
    if root.tag_name().name() != "Edmx" {
        return Err(Error::new(ErrorCode::InvalidData)
            .subject(subject)
            .detail("not an EDMX document"));
    }
    let conceptual = descendant(root, "ConceptualModels")
        .and_then(|n| child(n, "Schema"))
        .ok_or_else(|| {
            Error::new(ErrorCode::InvalidData)
                .subject(subject)
                .detail("no conceptual model")
        })?;
    let schema = Schema::new(conceptual);
    let storage = Storage::read(root);
    let mapping = Mapping::read(root, &schema);

    // Associations: their ends, by association name.
    let mut associations: HashMap<String, Association> = HashMap::new();
    for association in children(conceptual, "Association") {
        let name = schema.qualify(attr(association, "Name"));
        let ends = children(association, "End")
            .map(|end| End {
                role: attr(end, "Role").to_owned(),
                entity: schema.qualify(attr(end, "Type")),
                multiplicity: attr(end, "Multiplicity").to_owned(),
                cascade: child(end, "OnDelete").is_some_and(|d| attr(d, "Action") == "Cascade"),
            })
            .collect();
        let constraint = child(association, "ReferentialConstraint").map(|c| {
            let refs = |role: &'static str| -> (String, Vec<String>) {
                child(c, role)
                    .map(|n| {
                        (
                            attr(n, "Role").to_owned(),
                            children(n, "PropertyRef")
                                .map(|p| attr(p, "Name").to_owned())
                                .collect(),
                        )
                    })
                    .unwrap_or_default()
            };
            (refs("Principal"), refs("Dependent"))
        });
        associations.insert(name, Association { ends, constraint });
    }

    let complex: HashMap<String, Node> = children(conceptual, "ComplexType")
        .map(|c| (schema.qualify(attr(c, "Name")), c))
        .collect();

    let mut entities = Vec::new();
    for entity_type in children(conceptual, "EntityType") {
        let name = schema.qualify(attr(entity_type, "Name"));
        let short = attr(entity_type, "Name").to_owned();
        let keys: Vec<String> = child(entity_type, "Key")
            .map(|k| {
                children(k, "PropertyRef")
                    .map(|p| attr(p, "Name").to_owned())
                    .collect()
            })
            .unwrap_or_default();
        let table = mapping.tables.get(&name);
        let columns = mapping.columns.get(&name);
        let store = table.and_then(|t| storage.types.get(&t.entity_type));
        let property = |p: Node| -> EfProperty {
            let prop_name = attr(p, "Name").to_owned();
            let column = columns.and_then(|c| c.get(&prop_name)).cloned();
            let column_type = column
                .as_ref()
                .and_then(|c| store.and_then(|s| s.get(c)))
                .cloned();
            EfProperty {
                clr_type: Some(clr_type(attr(p, "Type"))),
                nullable: attr(p, "Nullable") != "false",
                primary_key: keys.contains(&prop_name),
                value_generated: match attr(p, "StoreGeneratedPattern") {
                    "Identity" => Some("OnAdd".into()),
                    "Computed" => Some("OnAddOrUpdate".into()),
                    _ => None,
                },
                max_length: attr(p, "MaxLength").parse().ok(),
                concurrency_token: attr(p, "ConcurrencyMode") == "Fixed",
                column,
                column_type,
                name: prop_name,
                ..Default::default()
            }
        };
        let mut properties = Vec::new();
        let mut complex_properties = Vec::new();
        for p in children(entity_type, "Property") {
            let type_name = schema.qualify(attr(p, "Type"));
            if let Some(c) = complex.get(&type_name) {
                complex_properties.push(EfComplexProperty {
                    name: attr(p, "Name").to_owned(),
                    clr_type: Some(attr(*c, "Name").to_owned()),
                    nullable: attr(p, "Nullable") == "true",
                    properties: children(*c, "Property").map(property).collect(),
                    ..Default::default()
                });
            } else {
                properties.push(property(p));
            }
        }

        let mut navigations = Vec::new();
        let mut skip_navigations = Vec::new();
        for n in children(entity_type, "NavigationProperty") {
            let Some(association) = associations.get(&schema.qualify(attr(n, "Relationship")))
            else {
                continue;
            };
            let (Some(from), Some(to)) = (
                association.end(attr(n, "FromRole")),
                association.end(attr(n, "ToRole")),
            ) else {
                continue;
            };
            let collection = to.multiplicity == "*";
            if collection && from.multiplicity == "*" {
                skip_navigations.push(EfSkipNavigation {
                    name: attr(n, "Name").to_owned(),
                    target: to.entity.clone(),
                    collection: true,
                    join_entity: mapping
                        .join_tables
                        .get(&schema.qualify(attr(n, "Relationship")))
                        .cloned(),
                    inverse: None,
                });
                continue;
            }
            let on_dependent = association
                .constraint
                .as_ref()
                .is_some_and(|((_, _), (dependent, _))| *dependent == from.role)
                || (association.constraint.is_none()
                    && to.multiplicity != "*"
                    && from.multiplicity == "*");
            navigations.push(EfNavigation {
                name: attr(n, "Name").to_owned(),
                target: to.entity.clone(),
                collection,
                on_dependent,
                inverse: None,
            });
        }

        // Foreign keys: the associations whose dependent end is this type.
        let mut foreign_keys = Vec::new();
        for association in associations.values() {
            let Some(((principal_role, principal_key), (dependent_role, dependent_props))) =
                &association.constraint
            else {
                continue;
            };
            let (Some(principal), Some(dependent)) = (
                association.end(principal_role),
                association.end(dependent_role),
            ) else {
                continue;
            };
            if dependent.entity != name {
                continue;
            }
            for p in properties.iter_mut() {
                if dependent_props.contains(&p.name) {
                    p.foreign_key = true;
                }
            }
            foreign_keys.push(EfForeignKey {
                properties: dependent_props.clone(),
                principal_entity: principal.entity.clone(),
                principal_key: principal_key.clone(),
                delete_behavior: Some(
                    if principal.cascade {
                        "Cascade"
                    } else {
                        "NoAction"
                    }
                    .into(),
                ),
                required: principal.multiplicity == "1",
                unique: dependent.multiplicity != "*",
                ..Default::default()
            });
        }
        foreign_keys.sort_by(|a, b| a.properties.cmp(&b.properties));

        entities.push(EfEntity {
            display_name: Some(short.clone()),
            short_name: Some(short.clone()),
            clr_type: Some(short),
            base_type: (!attr(entity_type, "BaseType").is_empty())
                .then(|| schema.qualify(attr(entity_type, "BaseType"))),
            r#abstract: attr(entity_type, "Abstract") == "true",
            keyless: keys.is_empty() && attr(entity_type, "BaseType").is_empty(),
            table: table.map(|t| t.table.clone()),
            schema: table.and_then(|t| t.schema.clone()),
            properties,
            complex_properties,
            keys: if keys.is_empty() {
                Vec::new()
            } else {
                vec![EfKey {
                    properties: keys,
                    primary: true,
                    name: None,
                }]
            },
            foreign_keys,
            navigations,
            skip_navigations,
            indexes: Vec::<EfIndex>::new(),
            name,
            ..Default::default()
        });
    }
    // Navigations point at each other through their association: the inverse is the
    // navigation of the other end.
    link_inverses(&mut entities, conceptual, &schema);
    entities.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(EfModel {
        product_version: None,
        entities,
    })
}

/// Sets `inverse` on navigations of the same association, from both ends.
fn link_inverses(entities: &mut [EfEntity], conceptual: Node, schema: &Schema) {
    // (relationship, from role) → (entity, navigation)
    let mut by_role: HashMap<(String, String), (String, String)> = HashMap::new();
    let mut of_navigation: HashMap<(String, String), (String, String)> = HashMap::new();
    for entity_type in children(conceptual, "EntityType") {
        let entity = schema.qualify(attr(entity_type, "Name"));
        for n in children(entity_type, "NavigationProperty") {
            let relationship = schema.qualify(attr(n, "Relationship"));
            let name = attr(n, "Name").to_owned();
            by_role.insert(
                (relationship.clone(), attr(n, "FromRole").to_owned()),
                (entity.clone(), name.clone()),
            );
            of_navigation.insert(
                (entity.clone(), name),
                (relationship, attr(n, "ToRole").to_owned()),
            );
        }
    }
    for entity in entities.iter_mut() {
        for navigation in entity.navigations.iter_mut() {
            navigation.inverse = of_navigation
                .get(&(entity.name.clone(), navigation.name.clone()))
                .and_then(|key| by_role.get(key))
                .map(|(_, name)| name.clone());
        }
        for navigation in entity.skip_navigations.iter_mut() {
            navigation.inverse = of_navigation
                .get(&(entity.name.clone(), navigation.name.clone()))
                .and_then(|key| by_role.get(key))
                .map(|(_, name)| name.clone());
        }
    }
}

/// The conceptual schema: its namespace and alias, to qualify type references.
struct Schema {
    namespace: String,
    alias: String,
}

impl Schema {
    fn new(node: Node) -> Self {
        Self {
            namespace: attr(node, "Namespace").to_owned(),
            alias: attr(node, "Alias").to_owned(),
        }
    }

    /// `Self.Blog`, `Blog` or `Model.Blog` → `Model.Blog`.
    fn qualify(&self, name: &str) -> String {
        let name = name
            .strip_prefix("Collection(")
            .and_then(|n| n.strip_suffix(')'))
            .unwrap_or(name);
        if let Some(rest) = name
            .strip_prefix(&format!("{}.", self.alias))
            .filter(|_| !self.alias.is_empty())
        {
            return format!("{}.{rest}", self.namespace);
        }
        if name.contains('.') || self.namespace.is_empty() {
            name.to_owned()
        } else {
            format!("{}.{name}", self.namespace)
        }
    }
}

struct End {
    role: String,
    entity: String,
    multiplicity: String,
    cascade: bool,
}

type ConstraintRefs = (String, Vec<String>);

struct Association {
    ends: Vec<End>,
    /// (principal role, its key), (dependent role, its properties).
    constraint: Option<(ConstraintRefs, ConstraintRefs)>,
}

impl Association {
    fn end(&self, role: &str) -> Option<&End> {
        self.ends.iter().find(|e| e.role == role)
    }
}

/// Column types of the storage model: entity type → column → type (`nvarchar(max)`…).
struct Storage {
    types: HashMap<String, HashMap<String, String>>,
}

impl Storage {
    fn read(root: Node) -> Self {
        let mut types = HashMap::new();
        if let Some(schema) = descendant(root, "StorageModels").and_then(|n| child(n, "Schema")) {
            let namespace = attr(schema, "Namespace");
            for entity_type in children(schema, "EntityType") {
                let columns = children(entity_type, "Property")
                    .map(|p| {
                        let mut column_type = attr(p, "Type").to_owned();
                        let length = attr(p, "MaxLength");
                        if !length.is_empty() && !column_type.contains('(') {
                            column_type = format!("{column_type}({length})");
                        }
                        (attr(p, "Name").to_owned(), column_type)
                    })
                    .collect();
                types.insert(
                    format!("{namespace}.{}", attr(entity_type, "Name")),
                    columns,
                );
            }
        }
        Self { types }
    }
}

struct TableMapping {
    table: String,
    schema: Option<String>,
    /// Qualified storage entity type (for the column types).
    entity_type: String,
}

/// Conceptual → storage mapping: tables and columns of the entity types, join tables of the
/// many-to-many associations.
struct Mapping {
    tables: HashMap<String, TableMapping>,
    columns: HashMap<String, BTreeMap<String, String>>,
    join_tables: HashMap<String, String>,
}

impl Mapping {
    fn read(root: Node, schema: &Schema) -> Self {
        let mut mapping = Self {
            tables: HashMap::new(),
            columns: HashMap::new(),
            join_tables: HashMap::new(),
        };
        // Storage entity sets: name → (table, schema, entity type).
        let mut sets: HashMap<String, (String, Option<String>, String)> = HashMap::new();
        if let Some(storage) = descendant(root, "StorageModels").and_then(|n| child(n, "Schema")) {
            let namespace = attr(storage, "Namespace");
            for container in children(storage, "EntityContainer") {
                for set in children(container, "EntitySet") {
                    let name = attr(set, "Name").to_owned();
                    let table = set
                        .attributes()
                        .find(|a| a.name() == "Table")
                        .map(|a| a.value().to_owned())
                        .unwrap_or_else(|| name.clone());
                    let table_schema = set
                        .attributes()
                        .find(|a| a.name() == "Schema")
                        .map(|a| a.value().to_owned());
                    let entity_type = attr(set, "EntityType");
                    let entity_type = entity_type
                        .rsplit('.')
                        .next()
                        .map(|t| format!("{namespace}.{t}"))
                        .unwrap_or_default();
                    sets.insert(name, (table, table_schema, entity_type));
                }
            }
        }
        let Some(container) = descendant(root, "Mappings")
            .and_then(|n| child(n, "Mapping"))
            .and_then(|n| child(n, "EntityContainerMapping"))
        else {
            return mapping;
        };
        for set in children(container, "EntitySetMapping") {
            for type_mapping in children(set, "EntityTypeMapping") {
                let type_name = attr(type_mapping, "TypeName");
                let type_name = type_name
                    .strip_prefix("IsTypeOf(")
                    .and_then(|t| t.strip_suffix(')'))
                    .unwrap_or(type_name);
                let entity = schema.qualify(type_name);
                for fragment in children(type_mapping, "MappingFragment") {
                    if let Some((table, table_schema, entity_type)) =
                        sets.get(attr(fragment, "StoreEntitySet"))
                    {
                        mapping
                            .tables
                            .entry(entity.clone())
                            .or_insert(TableMapping {
                                table: table.clone(),
                                schema: table_schema.clone(),
                                entity_type: entity_type.clone(),
                            });
                    }
                    let columns = mapping.columns.entry(entity.clone()).or_default();
                    for scalar in fragment
                        .descendants()
                        .filter(|n| n.tag_name().name() == "ScalarProperty")
                    {
                        columns
                            .entry(attr(scalar, "Name").to_owned())
                            .or_insert_with(|| attr(scalar, "ColumnName").to_owned());
                    }
                }
            }
        }
        for set in children(container, "AssociationSetMapping") {
            let table = sets
                .get(attr(set, "StoreEntitySet"))
                .map(|(t, _, _)| t.clone())
                .unwrap_or_else(|| attr(set, "StoreEntitySet").to_owned());
            mapping
                .join_tables
                .insert(schema.qualify(attr(set, "TypeName")), table);
        }
        mapping
    }
}

/// EDM primitive type → C# (`Int32` → `int`).
fn clr_type(edm: &str) -> String {
    let name = edm.strip_prefix("Edm.").unwrap_or(edm);
    let name = name.rsplit('.').next().unwrap_or(name);
    match name {
        "Int32" => "int",
        "Int64" => "long",
        "Int16" => "short",
        "Byte" => "byte",
        "SByte" => "sbyte",
        "Boolean" => "bool",
        "String" => "string",
        "Decimal" => "decimal",
        "Double" => "double",
        "Single" => "float",
        "Binary" => "byte[]",
        "Guid" => "Guid",
        "DateTime" => "DateTime",
        "DateTimeOffset" => "DateTimeOffset",
        "Time" => "TimeSpan",
        other => other,
    }
    .to_owned()
}

fn attr<'a>(node: Node<'a, '_>, name: &str) -> &'a str {
    node.attributes()
        .find(|a| a.name() == name)
        .map(|a| a.value())
        .unwrap_or_default()
}

fn children<'a, 'input>(
    node: Node<'a, 'input>,
    name: &'static str,
) -> impl Iterator<Item = Node<'a, 'input>> {
    node.children()
        .filter(move |n| n.is_element() && n.tag_name().name() == name)
}

fn child<'a, 'input>(node: Node<'a, 'input>, name: &'static str) -> Option<Node<'a, 'input>> {
    children(node, name).next()
}

fn descendant<'a, 'input>(node: Node<'a, 'input>, name: &str) -> Option<Node<'a, 'input>> {
    node.descendants()
        .find(|n| n.is_element() && n.tag_name().name() == name)
}

#[cfg(test)]
mod tests {
    use super::*;

    const CODE_FIRST: &str = include_str!("fixtures/codefirst.edmx");

    #[test]
    fn reads_the_edmx_of_a_code_first_context() {
        let model = read(CODE_FIRST, "BlogContext").unwrap();
        let names: Vec<_> = model.entities.iter().map(|e| e.name.as_str()).collect();
        assert_eq!(names, ["Spike6.Blog", "Spike6.Post"]);
        let blog = &model.entities[0];
        assert_eq!(blog.table.as_deref(), Some("Blogs"));
        assert_eq!(blog.schema.as_deref(), Some("dbo"));
        assert_eq!(blog.keys[0].properties, ["BlogId"]);
        let id = &blog.properties[0];
        assert_eq!(
            (id.name.as_str(), id.clr_type.as_deref()),
            ("BlogId", Some("int"))
        );
        assert!(id.primary_key && !id.nullable);
        assert_eq!(id.value_generated.as_deref(), Some("OnAdd"));
        assert_eq!(id.column_type.as_deref(), Some("int"));
        assert_eq!(blog.navigations[0].name, "Posts");
        assert!(blog.navigations[0].collection);
        assert_eq!(blog.navigations[0].inverse.as_deref(), Some("Blog"));

        let post = &model.entities[1];
        let fk = &post.foreign_keys[0];
        assert_eq!(fk.properties, ["BlogId"]);
        assert_eq!(fk.principal_entity, "Spike6.Blog");
        assert_eq!(fk.principal_key, ["BlogId"]);
        assert_eq!(fk.delete_behavior.as_deref(), Some("Cascade"));
        assert!(fk.required && !fk.unique);
        assert!(post
            .properties
            .iter()
            .any(|p| p.name == "BlogId" && p.foreign_key));
        assert!(post.navigations[0].on_dependent);
        assert!(!post.navigations[0].collection);
    }

    #[test]
    fn reads_a_designer_edmx_with_inheritance_complex_types_and_many_to_many() {
        let text = r#"<?xml version="1.0" encoding="utf-8"?>
<edmx:Edmx Version="3.0" xmlns:edmx="http://schemas.microsoft.com/ado/2009/11/edmx">
  <edmx:Runtime>
    <edmx:StorageModels>
      <Schema Namespace="ShopModel.Store" Alias="Self" xmlns="http://schemas.microsoft.com/ado/2009/11/edm/ssdl">
        <EntityType Name="People"><Key><PropertyRef Name="Id" /></Key>
          <Property Name="Id" Type="int" Nullable="false" StoreGeneratedPattern="Identity" />
          <Property Name="Name" Type="nvarchar" MaxLength="80" Nullable="false" />
          <Property Name="Street" Type="nvarchar" MaxLength="100" />
        </EntityType>
        <EntityContainer Name="ShopModelStoreContainer">
          <EntitySet Name="People" EntityType="Self.People" Schema="crm" store:Type="Tables" xmlns:store="http://schemas.microsoft.com/ado/2007/12/edm/EntityStoreSchemaGenerator" />
          <EntitySet Name="PersonTag" EntityType="Self.PersonTag" Schema="crm" />
        </EntityContainer>
      </Schema>
    </edmx:StorageModels>
    <edmx:ConceptualModels>
      <Schema Namespace="ShopModel" Alias="Self" xmlns="http://schemas.microsoft.com/ado/2009/11/edm">
        <EntityContainer Name="ShopEntities">
          <EntitySet Name="People" EntityType="ShopModel.Person" />
        </EntityContainer>
        <EntityType Name="Person" Abstract="true"><Key><PropertyRef Name="Id" /></Key>
          <Property Name="Id" Type="Int32" Nullable="false" />
          <Property Name="Name" Type="String" MaxLength="80" Nullable="false" />
          <Property Name="Address" Type="ShopModel.Address" Nullable="false" />
          <NavigationProperty Name="Tags" Relationship="ShopModel.PersonTag" FromRole="Person" ToRole="Tag" />
        </EntityType>
        <EntityType Name="Employee" BaseType="ShopModel.Person">
          <Property Name="Salary" Type="Decimal" />
        </EntityType>
        <EntityType Name="Tag"><Key><PropertyRef Name="Id" /></Key>
          <Property Name="Id" Type="Int32" Nullable="false" />
          <NavigationProperty Name="People" Relationship="ShopModel.PersonTag" FromRole="Tag" ToRole="Person" />
        </EntityType>
        <ComplexType Name="Address">
          <Property Name="Street" Type="String" MaxLength="100" />
        </ComplexType>
        <Association Name="PersonTag">
          <End Role="Person" Type="ShopModel.Person" Multiplicity="*" />
          <End Role="Tag" Type="ShopModel.Tag" Multiplicity="*" />
        </Association>
      </Schema>
    </edmx:ConceptualModels>
    <edmx:Mappings>
      <Mapping Space="C-S" xmlns="http://schemas.microsoft.com/ado/2009/11/mapping/cs">
        <EntityContainerMapping StorageEntityContainer="ShopModelStoreContainer" CdmEntityContainer="ShopEntities">
          <EntitySetMapping Name="People">
            <EntityTypeMapping TypeName="IsTypeOf(ShopModel.Person)">
              <MappingFragment StoreEntitySet="People">
                <ScalarProperty Name="Id" ColumnName="Id" />
                <ScalarProperty Name="Name" ColumnName="Name" />
                <ComplexProperty Name="Address"><ScalarProperty Name="Street" ColumnName="Street" /></ComplexProperty>
              </MappingFragment>
            </EntityTypeMapping>
          </EntitySetMapping>
          <AssociationSetMapping Name="PersonTag" TypeName="ShopModel.PersonTag" StoreEntitySet="PersonTag" />
        </EntityContainerMapping>
      </Mapping>
    </edmx:Mappings>
  </edmx:Runtime>
</edmx:Edmx>"#;
        let model = read(text, "Shop.edmx").unwrap();
        let by = |n: &str| model.entities.iter().find(|e| e.name == n).unwrap();
        let person = by("ShopModel.Person");
        assert!(person.r#abstract);
        assert_eq!(person.table.as_deref(), Some("People"));
        assert_eq!(person.schema.as_deref(), Some("crm"));
        let name = &person.properties[1];
        assert_eq!(name.column_type.as_deref(), Some("nvarchar(80)"));
        assert_eq!(name.max_length, Some(80));
        assert_eq!(person.complex_properties[0].name, "Address");
        assert_eq!(person.complex_properties[0].properties[0].name, "Street");
        let tags = &person.skip_navigations[0];
        assert_eq!(tags.target, "ShopModel.Tag");
        assert_eq!(tags.join_entity.as_deref(), Some("PersonTag"));
        assert_eq!(tags.inverse.as_deref(), Some("People"));
        let employee = by("ShopModel.Employee");
        assert_eq!(employee.base_type.as_deref(), Some("ShopModel.Person"));
        assert!(!employee.keyless);
    }

    #[test]
    fn refuses_what_is_not_an_edmx() {
        let error = read("<Project />", "x.edmx").unwrap_err();
        assert_eq!(error.code, ErrorCode::InvalidData);
        assert!(read("<", "x.edmx").is_err());
    }
}
