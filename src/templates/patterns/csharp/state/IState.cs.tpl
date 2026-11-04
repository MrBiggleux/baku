/// <summary>A state of <see cref="{{context}}"/>.</summary>
public interface I{{context}}State
{
    string Name { get; }

    void Next({{context}} context);
}
