using System;

public sealed class {{item}}Command : I{{name}}Command
{
    private readonly {{receiver}} _receiver;
    private string _before = string.Empty;

    public {{item}}Command({{receiver}} receiver)
    {
        _receiver = receiver ?? throw new ArgumentNullException(nameof(receiver));
    }

    public void Execute()
    {
        // Keep what Undo needs, then act. TODO: the change of "{{item}}".
        _before = _receiver.Text;
    }

    public void Undo() => _receiver.Text = _before;
}
