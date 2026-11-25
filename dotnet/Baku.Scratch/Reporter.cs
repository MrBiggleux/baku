// The EF probe's reporter, as its context creation (Contexts.cs, shared) expects it: the
// scratch keeps the messages for the errors it reports.
namespace Baku.EfProbe;

/// <summary>Messages of the EF probe's context creation, kept for the errors (Contexts.cs).</summary>
internal sealed class Reporter
{
    public List<string> Messages { get; } = [];

    public void Error(string text) => Add(text);

    public void Warning(string text) => Add(text);

    public void Info(string text) => Add(text);

#pragma warning disable CA1822 // The API Contexts.cs expects.
    public void Verbose(string text)
    {
        // Too chatty for a scratch.
        _ = text;
    }
#pragma warning restore CA1822

    private void Add(string text)
    {
        lock (Messages)
        {
            if (Messages.Count < 50)
                Messages.Add(text);
        }
    }
}
