// The text of a generated C# file, line by line (4 spaces per level, `\n` line ends), with the
// `// TODO(wf3): …` comments it holds: their lines are known once the file is complete, so the
// conversion reports exactly where each manual step is.
using System.Text;

namespace Baku.Wf3;

/// <summary>A manual step (decision W8) before its line is known.</summary>
internal sealed record PendingTodo(string Code, string Message, string? Activity = null, string? Detail = null);

internal sealed class CodeWriter
{
    public const string TodoMarker = "// TODO(wf3): ";

    /// <summary>Comments are wrapped at this column.</summary>
    private const int Width = 110;

    private readonly List<string> lines = [];
    private readonly List<(int Index, PendingTodo Todo)> todos = [];
    private int depth;

    /// <summary>A line written so far awaits something (the enclosing method must be `async`).</summary>
    public bool HasAwait { get; private set; }

    public int LineCount => lines.Count;

    private string Indent => new(' ', depth * 4);

    public CodeWriter Line(string text = "")
    {
        lines.Add(text.Length == 0 ? "" : Indent + text);
        if (text.Contains("await ", StringComparison.Ordinal))
            HasAwait = true;
        return this;
    }

    /// <summary>A `//` comment, wrapped.</summary>
    public CodeWriter Comment(string text)
    {
        foreach (var line in Wrap(text, Indent.Length + 3))
            Line("// " + line);
        return this;
    }

    /// <summary>A `// TODO(wf3): …` comment (wrapped: the next lines start with `//   `), recorded with its line.</summary>
    public CodeWriter Todo(PendingTodo todo)
    {
        todos.Add((lines.Count, todo));
        foreach (var line in TodoLines(todo.Message, Indent.Length))
            Line(line);
        return this;
    }

    /// <summary>The lines of a TODO comment written at column `indent`.</summary>
    public static IEnumerable<string> TodoLines(string message, int indent)
    {
        var wrapped = Wrap(message, indent + TodoMarker.Length);
        yield return TodoMarker + wrapped[0];
        foreach (var line in wrapped.Skip(1))
            yield return "//   " + line;
    }

    public CodeWriter Todo(string code, string message, string? activity = null, string? detail = null) =>
        Todo(new PendingTodo(code, message, activity, detail));

    /// <summary>`text` then `{`, one level deeper.</summary>
    public CodeWriter Open(string text)
    {
        Line(text);
        Line("{");
        depth++;
        return this;
    }

    public CodeWriter Close(string text = "}")
    {
        depth--;
        Line(text);
        return this;
    }

    /// <summary>The lines of another writer at the current level.</summary>
    public CodeWriter Append(CodeWriter other)
    {
        var offset = lines.Count;
        foreach (var line in other.lines)
            lines.Add(line.Length == 0 ? "" : Indent + line);
        foreach (var (index, todo) in other.todos)
            todos.Add((offset + index, todo));
        HasAwait |= other.HasAwait;
        return this;
    }

    /// <summary>The lines of another writer at the current level, `prefix` before its first line (`Then = `).</summary>
    public CodeWriter Append(CodeWriter other, string prefix)
    {
        var start = lines.Count;
        Append(other);
        if (lines.Count > start)
            lines[start] = Indent + prefix + lines[start].TrimStart(' ');
        return this;
    }

    /// <summary>`text` at the end of the last line (`,` after an item, `;` after an expression).</summary>
    public CodeWriter Suffix(string text)
    {
        lines[^1] += text;
        return this;
    }

    /// <summary>The lines of another writer one level deeper (a `case` section).</summary>
    public CodeWriter Indented(CodeWriter other)
    {
        depth++;
        Append(other);
        depth--;
        return this;
    }

    /// <summary>
    /// Lines of text (already indented relative to the current level). A line starting with
    /// the TODO marker takes the next of `pending`, in order.
    /// </summary>
    public CodeWriter Lines(IEnumerable<string> text, Queue<PendingTodo>? pending = null)
    {
        foreach (var line in text)
        {
            if (pending is { Count: > 0 } && line.TrimStart().StartsWith(TodoMarker, StringComparison.Ordinal))
                todos.Add((lines.Count, pending.Dequeue()));
            lines.Add(line.Length == 0 ? "" : Indent + line);
        }
        return this;
    }

    /// <summary>The last line written is empty (or there is none).</summary>
    public bool EndsWithBlank => lines.Count == 0 || lines[^1].Length == 0;

    public string Text()
    {
        var text = new StringBuilder();
        foreach (var line in lines)
            text.Append(line).Append('\n');
        return text.ToString();
    }

    public List<Wf3Todo> Todos(string file) =>
        [.. todos.Select(t => new Wf3Todo(t.Todo.Code, file, t.Index + 1, t.Todo.Activity, t.Todo.Detail))];

    /// <summary>`text` cut into lines of at most `Width - start` characters (words are never cut).</summary>
    private static List<string> Wrap(string text, int start)
    {
        var max = Math.Max(40, Width - start);
        var result = new List<string>();
        var line = new StringBuilder();
        foreach (var word in text.Split(' ', StringSplitOptions.RemoveEmptyEntries))
        {
            if (line.Length > 0 && line.Length + 1 + word.Length > max)
            {
                result.Add(line.ToString());
                line.Clear();
            }
            if (line.Length > 0)
                line.Append(' ');
            line.Append(word);
        }
        result.Add(line.ToString());
        return result;
    }
}
