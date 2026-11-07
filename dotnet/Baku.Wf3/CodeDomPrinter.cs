// A small CodeDOM → C# printer (decision W7: CodeDOM has no C# provider on .NET) for the XAML
// serialisation of CodeDOM in `.rules` files: the expressions and statements rules use. Any
// other node is printed as `/* unsupported: <element> */`, never guessed.
using System.Globalization;
using System.Text;
using System.Xml.Linq;
using Microsoft.CodeAnalysis.CSharp;

namespace Baku.Wf3;

internal static class CodeDomPrinter
{
    // C# precedence, higher binds tighter.
    private const int Primary = 15;
    private const int Unary = 13;
    private const int Assignment = 1;

    public static string Expression(XElement? element) => element is null ? "/* unsupported: empty */" : Print(element).Text;

    /// <summary>A rule action as a C# statement (with its `;`).</summary>
    public static string Action(XElement action)
    {
        switch (action.Name.LocalName)
        {
            case "RuleStatementAction":
                var statement = Member(action, "CodeDomStatement")?.Elements().FirstOrDefault();
                return statement is null ? Unsupported("RuleStatementAction") : Statement(statement);
            case "RuleHaltAction":
                return "Halt();";
            case "RuleUpdateAction":
                return $"Update({SymbolDisplay.FormatLiteral(action.Attribute("Path")?.Value ?? "", true)});";
            default:
                return Unsupported(action.Name.LocalName);
        }
    }

    public static string Statement(XElement statement)
    {
        switch (statement.Name.LocalName)
        {
            case "CodeAssignStatement":
                return $"{Expression(Child(statement, "Left"))} = {Expression(Child(statement, "Right"))};";
            case "CodeExpressionStatement":
                return $"{Expression(Child(statement, "Expression"))};";
            default:
                return Unsupported(statement.Name.LocalName);
        }
    }

    /// <summary>Fields and properties an expression reads (their names).</summary>
    public static void CollectReads(XElement expression, ISet<string> reads)
    {
        foreach (var element in expression.DescendantsAndSelf())
        {
            if (MemberName(element) is { } name)
                reads.Add(name);
        }
    }

    /// <summary>Fields and properties an action writes: the target of an assignment, an `Update` path.</summary>
    public static void CollectWrites(XElement action, ISet<string> writes)
    {
        if (action.Name.LocalName == "RuleUpdateAction" && action.Attribute("Path")?.Value is { } path)
        {
            var segments = path.Split('/', StringSplitOptions.RemoveEmptyEntries).Where(s => s != "*" && s != "this").ToList();
            if (segments.Count > 0)
                writes.Add(segments[^1]);
            return;
        }
        var statement = Member(action, "CodeDomStatement")?.Elements().FirstOrDefault();
        if (statement?.Name.LocalName != "CodeAssignStatement")
            return;
        var left = Child(statement, "Left");
        // `this.items[i] = …` writes `items`.
        while (left is not null && left.Name.LocalName is "CodeIndexerExpression" or "CodeArrayIndexerExpression")
            left = Child(left, "TargetObject");
        if (left is not null && MemberName(left) is { } name)
            writes.Add(name);
    }

    private static string? MemberName(XElement element) => element.Name.LocalName switch
    {
        "CodeFieldReferenceExpression" => element.Attribute("FieldName")?.Value,
        "CodePropertyReferenceExpression" => element.Attribute("PropertyName")?.Value,
        _ => null,
    };

    private static (string Text, int Precedence) Print(XElement element)
    {
        switch (element.Name.LocalName)
        {
            case "CodeThisReferenceExpression":
                return ("this", Primary);
            case "CodeBaseReferenceExpression":
                return ("base", Primary);
            case "CodeFieldReferenceExpression":
                return (Access(element, element.Attribute("FieldName")?.Value), Primary);
            case "CodePropertyReferenceExpression":
                return (Access(element, element.Attribute("PropertyName")?.Value), Primary);
            case "CodeEventReferenceExpression":
                return (Access(element, element.Attribute("EventName")?.Value), Primary);
            case "CodeMethodReferenceExpression":
                return (Access(element, element.Attribute("MethodName")?.Value), Primary);
            case "CodeArgumentReferenceExpression":
                return (element.Attribute("ParameterName")?.Value ?? "", Primary);
            case "CodeVariableReferenceExpression":
                return (element.Attribute("VariableName")?.Value ?? "", Primary);
            case "CodeTypeReferenceExpression":
                return (TypeOf(element, "Type"), Primary);
            case "CodeTypeOfExpression":
                return ($"typeof({TypeOf(element, "Type")})", Primary);
            case "CodeMethodInvokeExpression":
            {
                var method = Child(element, "Method");
                var target = method is null ? Unsupported("CodeMethodInvokeExpression") : Print(method).Text;
                return ($"{target}({Arguments(element, "Parameters")})", Primary);
            }
            case "CodeObjectCreateExpression":
                return ($"new {TypeOf(element, "CreateType")}({Arguments(element, "Parameters")})", Primary);
            case "CodeIndexerExpression":
            case "CodeArrayIndexerExpression":
                return ($"{Operand(Child(element, "TargetObject"), Primary)}[{Arguments(element, "Indices")}]", Primary);
            case "CodeCastExpression":
                return ($"({TypeOf(element, "TargetType")}){Operand(Child(element, "Expression"), Unary)}", Unary);
            case "CodeDirectionExpression":
            {
                var direction = element.Attribute("Direction")?.Value switch
                {
                    "Out" => "out ",
                    "Ref" => "ref ",
                    _ => "",
                };
                return (direction + Operand(Child(element, "Expression"), Unary), Primary);
            }
            case "CodePrimitiveExpression":
                return (Primitive(element), Primary);
            case "CodeBinaryOperatorExpression":
                return Binary(element);
            default:
                return (Unsupported(element.Name.LocalName), Primary);
        }
    }

    private static (string Text, int Precedence) Binary(XElement element)
    {
        var (op, precedence) = element.Attribute("Operator")?.Value switch
        {
            "Add" => ("+", 11),
            "Subtract" => ("-", 11),
            "Multiply" => ("*", 12),
            "Divide" => ("/", 12),
            "Modulus" => ("%", 12),
            "Assign" => ("=", Assignment),
            "IdentityInequality" => ("!=", 8),
            "IdentityEquality" => ("==", 8),
            "ValueEquality" => ("==", 8),
            "BitwiseOr" => ("|", 5),
            "BitwiseAnd" => ("&", 7),
            "BooleanOr" => ("||", 3),
            "BooleanAnd" => ("&&", 4),
            "LessThan" => ("<", 9),
            "LessThanOrEqual" => ("<=", 9),
            "GreaterThan" => (">", 9),
            "GreaterThanOrEqual" => (">=", 9),
            var other => ($"/* unsupported: {other} */", 0),
        };
        // Left-associative: a right operand of the same precedence needs parentheses.
        var left = Operand(Child(element, "Left"), precedence);
        var right = Operand(Child(element, "Right"), precedence + 1);
        return ($"{left} {op} {right}", precedence);
    }

    private static string Operand(XElement? element, int minimum)
    {
        if (element is null)
            return Unsupported("empty");
        var (text, precedence) = Print(element);
        return precedence < minimum ? $"({text})" : text;
    }

    private static string Access(XElement element, string? member)
    {
        var target = Child(element, "TargetObject");
        return target is null ? member ?? "" : $"{Operand(target, Primary)}.{member}";
    }

    private static string Arguments(XElement element, string member) =>
        string.Join(", ", (Member(element, member)?.Elements() ?? []).Select(e => Print(e).Text));

    /// <summary>`<CodePrimitiveExpression.Value><ns1:Double>0.05</ns1:Double></…>` as a C# literal.</summary>
    private static string Primitive(XElement element)
    {
        var value = Member(element, "Value")?.Elements().FirstOrDefault();
        if (value is null)
        {
            var attribute = element.Attribute("Value")?.Value;
            return attribute is null || IsNullMarkup(attribute) ? "null" : SymbolDisplay.FormatLiteral(attribute, true);
        }
        var text = value.Value;
        var invariant = CultureInfo.InvariantCulture;
        return value.Name.LocalName switch
        {
            "String" => SymbolDisplay.FormatLiteral(text, true),
            "Char" => text.Length == 1 ? SymbolDisplay.FormatLiteral(text[0], true) : Unsupported("Char"),
            "Boolean" => bool.TryParse(text, out var b) ? (b ? "true" : "false") : Unsupported("Boolean"),
            "Int32" => text.Trim(),
            "Int64" => text.Trim() + "L",
            "UInt32" => text.Trim() + "u",
            "UInt64" => text.Trim() + "UL",
            "Int16" => $"(short){text.Trim()}",
            "UInt16" => $"(ushort){text.Trim()}",
            "Byte" => $"(byte){text.Trim()}",
            "SByte" => $"(sbyte){text.Trim()}",
            "Decimal" => decimal.TryParse(text, NumberStyles.Number, invariant, out var m) ? m.ToString(invariant) + "m" : Unsupported("Decimal"),
            "Double" => double.TryParse(text, NumberStyles.Float, invariant, out var d) ? Real(d.ToString("R", invariant), "") : Unsupported("Double"),
            "Single" => float.TryParse(text, NumberStyles.Float, invariant, out var f) ? Real(f.ToString("R", invariant), "f") : Unsupported("Single"),
            "NullExtension" or "Null" => "null",
            var other => Unsupported(other),
        };
    }

    /// <summary>A double keeps a decimal point (`1.0`), so the C# literal stays a double.</summary>
    private static string Real(string text, string suffix) =>
        text.Contains('.', StringComparison.Ordinal) || text.Contains('E', StringComparison.Ordinal) || text.Contains("Infinity", StringComparison.Ordinal) || text == "NaN"
            ? text + suffix
            : text + ".0" + suffix;

    /// <summary>A type of an attribute (`System.Console, mscorlib, …`) or of a `CodeTypeReference` child.</summary>
    private static string TypeOf(XElement element, string member)
    {
        if (element.Attribute(member)?.Value is { } written)
            return TypeName(written);
        var reference = Member(element, member)?.Elements().FirstOrDefault();
        if (reference?.Attribute("BaseType")?.Value is { } baseType)
            return TypeName(baseType);
        return Unsupported(element.Name.LocalName + "." + member);
    }

    /// <summary>
    /// A CLR type name (assembly-qualified, generic arity and `[[…]]` arguments) as C#:
    /// `System.Collections.Generic.List`1[[System.Int32, mscorlib]]` → `System.Collections.Generic.List<int>`.
    /// </summary>
    internal static string TypeName(string clr)
    {
        var position = 0;
        return ParseType(clr.Trim(), ref position);
    }

    private static string ParseType(string text, ref int position)
    {
        var name = new StringBuilder();
        while (position < text.Length && text[position] is not (',' or '[' or ']'))
            name.Append(text[position++]);
        var typeName = name.ToString().Trim().Replace('+', '.');
        var arguments = new List<string>();
        var arrays = "";
        while (position < text.Length && text[position] == '[')
        {
            if (position + 1 < text.Length && text[position + 1] == '[')
            {
                position++; // the outer [
                while (position < text.Length && text[position] == '[')
                {
                    position++;
                    arguments.Add(ParseType(text, ref position));
                    SkipAssembly(text, ref position);
                    if (position < text.Length && text[position] == ']')
                        position++;
                    if (position < text.Length && text[position] == ',')
                        position++;
                }
                if (position < text.Length && text[position] == ']')
                    position++;
            }
            else
            {
                var close = text.IndexOf(']', position);
                if (close < 0)
                    break;
                arrays += "[" + new string(',', text[(position + 1)..close].Count(c => c == ',')) + "]";
                position = close + 1;
            }
        }
        var tick = typeName.IndexOf('`', StringComparison.Ordinal);
        if (tick >= 0)
            typeName = typeName[..tick];
        var result = Keyword(typeName);
        if (arguments.Count > 0)
            result += "<" + string.Join(", ", arguments) + ">";
        return result + arrays;
    }

    /// <summary>Skips `, Assembly, Version=…` up to the `]` closing a generic argument.</summary>
    private static void SkipAssembly(string text, ref int position)
    {
        while (position < text.Length && text[position] != ']')
            position++;
    }

    private static string Keyword(string type) => type switch
    {
        "System.Boolean" => "bool",
        "System.Byte" => "byte",
        "System.SByte" => "sbyte",
        "System.Char" => "char",
        "System.Int16" => "short",
        "System.UInt16" => "ushort",
        "System.Int32" => "int",
        "System.UInt32" => "uint",
        "System.Int64" => "long",
        "System.UInt64" => "ulong",
        "System.Single" => "float",
        "System.Double" => "double",
        "System.Decimal" => "decimal",
        "System.String" => "string",
        "System.Object" => "object",
        "System.Void" => "void",
        _ => type,
    };

    private static bool IsNullMarkup(string value) =>
        value.StartsWith('{') && value.EndsWith(":Null}", StringComparison.Ordinal);

    private static string Unsupported(string element) => $"/* unsupported: {element} */";

    /// <summary>`<Owner.Member>` of a CodeDOM element.</summary>
    private static XElement? Member(XElement owner, string member) =>
        owner.Elements().FirstOrDefault(e => e.Name.LocalName == $"{owner.Name.LocalName}.{member}");

    /// <summary>The single element inside `<Owner.Member>`.</summary>
    private static XElement? Child(XElement owner, string member) => Member(owner, member)?.Elements().FirstOrDefault();
}
