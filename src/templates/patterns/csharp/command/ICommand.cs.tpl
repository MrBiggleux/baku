/// <summary>An action that knows how to take itself back.</summary>
public interface I{{name}}Command
{
    void Execute();

    void Undo();
}
