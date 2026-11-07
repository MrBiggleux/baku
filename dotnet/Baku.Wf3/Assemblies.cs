// Types of referenced assemblies (`Reference` items with a `HintPath`), read with
// System.Reflection.Metadata: never loaded nor run (decision W3). Only what a custom activity
// needs: its base type, its dependency properties and whether it overrides `Execute`.
using System.Collections.Immutable;
using System.Reflection;
using System.Reflection.Metadata;
using System.Reflection.PortableExecutable;

namespace Baku.Wf3;

/// <summary>A type definition read from an assembly.</summary>
internal sealed class AssemblyType
{
    public required string FullName { get; init; }
    public required string Name { get; init; }
    /// <summary>Full name of the base type (`System.Workflow.ComponentModel.Activity`).</summary>
    public string? BaseType { get; init; }
    public required string AssemblyPath { get; init; }
    public List<Wf3Field> DependencyProperties { get; } = [];
    public bool OverridesExecute { get; set; }
}

internal sealed class Assemblies
{
    private readonly Dictionary<string, AssemblyType> byFullName = new(StringComparer.Ordinal);
    private readonly Dictionary<string, List<AssemblyType>> byName = new(StringComparer.Ordinal);
    private readonly HashSet<string> read = new(StringComparer.OrdinalIgnoreCase);

    public void Add(string path, List<Wf3Problem> problems)
    {
        if (!read.Add(path) || !File.Exists(path))
            return;
        try
        {
            using var stream = File.OpenRead(path);
            using var pe = new PEReader(stream);
            if (!pe.HasMetadata)
                return;
            var reader = pe.GetMetadataReader();
            foreach (var handle in reader.TypeDefinitions)
                AddType(reader, reader.GetTypeDefinition(handle), path);
        }
        catch (Exception e) when (e is BadImageFormatException or IOException or UnauthorizedAccessException or InvalidOperationException)
        {
            problems.Add(new Wf3Problem(path, $"The assembly cannot be read: {e.Message}"));
        }
    }

    private void AddType(MetadataReader reader, TypeDefinition type, string path)
    {
        if ((type.Attributes & TypeAttributes.ClassSemanticsMask) == TypeAttributes.Interface)
            return;
        var name = reader.GetString(type.Name);
        var ns = reader.GetString(type.Namespace);
        if (name == "<Module>")
            return;
        var fullName = ns.Length == 0 ? name : $"{ns}.{name}";
        var definition = new AssemblyType
        {
            FullName = fullName,
            Name = name,
            BaseType = type.BaseType.IsNil ? null : TypeName(reader, type.BaseType),
            AssemblyPath = path,
        };
        var provider = new SignatureNames();
        var properties = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var handle in type.GetProperties())
        {
            var property = reader.GetPropertyDefinition(handle);
            properties[reader.GetString(property.Name)] = property.DecodeSignature(provider, null).ReturnType;
        }
        foreach (var handle in type.GetFields())
        {
            var field = reader.GetFieldDefinition(handle);
            if ((field.Attributes & FieldAttributes.Static) == 0)
                continue;
            var fieldName = reader.GetString(field.Name);
            if (field.DecodeSignature(provider, null) == "System.Workflow.ComponentModel.DependencyProperty"
                && fieldName.EndsWith("Property", StringComparison.Ordinal))
            {
                var dpName = fieldName[..^"Property".Length];
                definition.DependencyProperties.Add(new Wf3Field(dpName, properties.GetValueOrDefault(dpName, "object"), true));
            }
        }
        foreach (var handle in type.GetMethods())
        {
            var method = reader.GetMethodDefinition(handle);
            // An override is virtual and reuses its slot (a `new virtual` method has NewSlot).
            if (reader.GetString(method.Name) == "Execute"
                && (method.Attributes & MethodAttributes.Virtual) != 0
                && (method.Attributes & MethodAttributes.NewSlot) == 0)
                definition.OverridesExecute = true;
        }
        byFullName.TryAdd(fullName, definition);
        if (!byName.TryGetValue(name, out var list))
            byName[name] = list = [];
        list.Add(definition);
    }

    public AssemblyType? Find(string written)
    {
        var name = Catalog.StripGlobal(written);
        if (byFullName.TryGetValue(name, out var exact))
            return exact;
        return !name.Contains('.', StringComparison.Ordinal) && byName.TryGetValue(name, out var list) && list.Count == 1 ? list[0] : null;
    }

    private static string TypeName(MetadataReader reader, EntityHandle handle) => handle.Kind switch
    {
        HandleKind.TypeDefinition => FullName(reader, reader.GetTypeDefinition((TypeDefinitionHandle)handle)),
        HandleKind.TypeReference => FullName(reader, reader.GetTypeReference((TypeReferenceHandle)handle)),
        HandleKind.TypeSpecification => reader.GetTypeSpecification((TypeSpecificationHandle)handle).DecodeSignature(new SignatureNames(), null),
        _ => "object",
    };

    internal static string FullName(MetadataReader reader, TypeDefinition type)
    {
        var name = reader.GetString(type.Name);
        if (type.GetDeclaringType() is { IsNil: false } outer)
            return $"{FullName(reader, reader.GetTypeDefinition(outer))}.{name}";
        var ns = reader.GetString(type.Namespace);
        return ns.Length == 0 ? name : $"{ns}.{name}";
    }

    internal static string FullName(MetadataReader reader, TypeReference type)
    {
        var name = reader.GetString(type.Name);
        if (type.ResolutionScope.Kind == HandleKind.TypeReference)
            return $"{FullName(reader, reader.GetTypeReference((TypeReferenceHandle)type.ResolutionScope))}.{name}";
        var ns = reader.GetString(type.Namespace);
        return ns.Length == 0 ? name : $"{ns}.{name}";
    }

    /// <summary>Signatures decoded as C# type names (`string`, `List<int>`, `Order[]`).</summary>
    private sealed class SignatureNames : ISignatureTypeProvider<string, object?>
    {
        public string GetPrimitiveType(PrimitiveTypeCode typeCode) => typeCode switch
        {
            PrimitiveTypeCode.Boolean => "bool",
            PrimitiveTypeCode.Byte => "byte",
            PrimitiveTypeCode.SByte => "sbyte",
            PrimitiveTypeCode.Char => "char",
            PrimitiveTypeCode.Int16 => "short",
            PrimitiveTypeCode.UInt16 => "ushort",
            PrimitiveTypeCode.Int32 => "int",
            PrimitiveTypeCode.UInt32 => "uint",
            PrimitiveTypeCode.Int64 => "long",
            PrimitiveTypeCode.UInt64 => "ulong",
            PrimitiveTypeCode.Single => "float",
            PrimitiveTypeCode.Double => "double",
            PrimitiveTypeCode.String => "string",
            PrimitiveTypeCode.Object => "object",
            PrimitiveTypeCode.Void => "void",
            PrimitiveTypeCode.IntPtr => "nint",
            PrimitiveTypeCode.UIntPtr => "nuint",
            _ => typeCode.ToString(),
        };

        public string GetTypeFromDefinition(MetadataReader reader, TypeDefinitionHandle handle, byte rawTypeKind) =>
            FullName(reader, reader.GetTypeDefinition(handle));

        public string GetTypeFromReference(MetadataReader reader, TypeReferenceHandle handle, byte rawTypeKind) =>
            FullName(reader, reader.GetTypeReference(handle));

        public string GetTypeFromSpecification(MetadataReader reader, object? genericContext, TypeSpecificationHandle handle, byte rawTypeKind) =>
            reader.GetTypeSpecification(handle).DecodeSignature(this, genericContext);

        public string GetSZArrayType(string elementType) => elementType + "[]";
        public string GetArrayType(string elementType, ArrayShape shape) => $"{elementType}[{new string(',', shape.Rank - 1)}]";
        public string GetByReferenceType(string elementType) => "ref " + elementType;
        public string GetPointerType(string elementType) => elementType + "*";
        public string GetPinnedType(string elementType) => elementType;
        public string GetFunctionPointerType(MethodSignature<string> signature) => "delegate*";
        public string GetGenericMethodParameter(object? genericContext, int index) => $"!!{index}";
        public string GetGenericTypeParameter(object? genericContext, int index) => $"!{index}";
        public string GetModifiedType(string modifier, string unmodifiedType, bool isRequired) => unmodifiedType;

        public string GetGenericInstantiation(string genericType, ImmutableArray<string> typeArguments)
        {
            var tick = genericType.IndexOf('`', StringComparison.Ordinal);
            return $"{(tick >= 0 ? genericType[..tick] : genericType)}<{string.Join(", ", typeArguments)}>";
        }
    }
}
