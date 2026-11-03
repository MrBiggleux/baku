/// <summary>An existing class with another interface (amounts in cents, status codes).</summary>
public class {{adaptee}}
{
    public virtual int MakePayment(long amountInCents) => amountInCents > 0 ? 0 : 1;
}
