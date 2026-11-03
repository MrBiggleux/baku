using System;

/// <summary>Presents <see cref="{{adaptee}}"/> as an <see cref="I{{target}}"/>.</summary>
public sealed class {{adaptee}}Adapter : I{{target}}
{
    private readonly {{adaptee}} _adaptee;

    public {{adaptee}}Adapter({{adaptee}} adaptee)
    {
        _adaptee = adaptee ?? throw new ArgumentNullException(nameof(adaptee));
    }

    public bool Pay(decimal amount)
    {
        var cents = (long)Math.Round(amount * 100m, MidpointRounding.AwayFromZero);
        return _adaptee.MakePayment(cents) == 0;
    }
}
