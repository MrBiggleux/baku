using System.Security.Cryptography;
using Baku.WorkspaceHost.Protocol;

namespace Baku.WorkspaceHost;

/// <summary>
/// A strong name key file (<c>.snk</c>) for the Signing section of the properties, as
/// <c>sn -k</c> writes it on every system: an RSA key pair in the CryptoAPI <c>PRIVATEKEYBLOB</c>
/// format (blob header, <c>RSA2</c> public key header, then the key's numbers in little endian).
/// </summary>
internal static class StrongNameKey
{
    private const byte PrivateKeyBlob = 0x07;
    private const byte BlobVersion = 0x02;
    private const int SignatureAlgorithm = 0x00002400; // CALG_RSA_SIGN
    private const int Rsa2 = 0x32415352; // "RSA2"

    /// <summary>A new key pair of <paramref name="bits"/> bits, as a <c>.snk</c> file's bytes.</summary>
    public static byte[] Create(int bits = 1024)
    {
        using var rsa = RSA.Create(bits);
        var key = rsa.ExportParameters(includePrivateParameters: true);
        using var stream = new MemoryStream();
        using var writer = new BinaryWriter(stream);
        writer.Write(PrivateKeyBlob);
        writer.Write(BlobVersion);
        writer.Write((ushort)0);
        writer.Write(SignatureAlgorithm);
        writer.Write(Rsa2);
        writer.Write(bits);
        var exponent = new byte[4];
        key.Exponent!.CopyTo(exponent, 4 - key.Exponent!.Length);
        writer.Write((uint)(exponent[0] << 24 | exponent[1] << 16 | exponent[2] << 8 | exponent[3]));
        void Number(byte[]? bigEndian, int length)
        {
            var bytes = new byte[length];
            var source = bigEndian ?? [];
            // Right-aligned, then reversed: little endian, zero-padded.
            source.CopyTo(bytes, length - source.Length);
            Array.Reverse(bytes);
            writer.Write(bytes);
        }
        Number(key.Modulus, bits / 8);
        Number(key.P, bits / 16);
        Number(key.Q, bits / 16);
        Number(key.DP, bits / 16);
        Number(key.DQ, bits / 16);
        Number(key.InverseQ, bits / 16);
        Number(key.D, bits / 8);
        writer.Flush();
        return stream.ToArray();
    }

    /// <summary>Writes a new key next to a project (<c>&lt;name&gt;.snk</c>, never over a file); answers its path.</summary>
    public static CreateKeyResult Write(CreateKeyParams request)
    {
        if (string.IsNullOrWhiteSpace(request.Path) || string.IsNullOrWhiteSpace(request.Name))
            throw new RpcException(RpcErrorCodes.InvalidParams, "missing path or name");
        var name = request.Name.Trim();
        if (name.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0)
            throw new RpcException(RpcErrorCodes.InvalidParams, $"invalid file name: {name}");
        if (!name.EndsWith(".snk", StringComparison.OrdinalIgnoreCase))
            name += ".snk";
        var directory = Path.GetDirectoryName(Path.GetFullPath(request.Path))!;
        var target = Path.Combine(directory, name);
        if (File.Exists(target))
            throw new RpcException(RpcErrorCodes.InvalidParams, $"already exists: {target}");
        File.WriteAllBytes(target, Create());
        return new CreateKeyResult(target, name);
    }
}

/// <summary>Parameters of <c>project/createKey</c>: the project, and the key file's name.</summary>
internal sealed record CreateKeyParams(string Path, string Name);

/// <summary>The key written: its full path, and its name relative to the project.</summary>
internal sealed record CreateKeyResult(string Path, string Name);
