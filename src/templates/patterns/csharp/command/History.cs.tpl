using System;
using System.Collections.Generic;

/// <summary>Runs commands and keeps them for undo and redo.</summary>
public sealed class {{name}}History
{
    private readonly Stack<I{{name}}Command> _done = new Stack<I{{name}}Command>();
    private readonly Stack<I{{name}}Command> _undone = new Stack<I{{name}}Command>();

    public bool CanUndo => _done.Count > 0;

    public bool CanRedo => _undone.Count > 0;

    public void Run(I{{name}}Command command)
    {
        if (command is null)
        {
            throw new ArgumentNullException(nameof(command));
        }

        command.Execute();
        _done.Push(command);
        _undone.Clear();
    }

    public bool Undo()
    {
        if (_done.Count == 0)
        {
            return false;
        }

        var command = _done.Pop();
        command.Undo();
        _undone.Push(command);
        return true;
    }

    public bool Redo()
    {
        if (_undone.Count == 0)
        {
            return false;
        }

        var command = _undone.Pop();
        command.Execute();
        _done.Push(command);
        return true;
    }
}
