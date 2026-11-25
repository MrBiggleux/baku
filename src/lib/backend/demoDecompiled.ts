/*
 * Demo engine: documents of assemblies (issue #78). Go to definition of `ILogger` or
 * `LogInformation` in the demo controller answers a document of Roslyn's `MetadataAsSource`
 * folder, as Roslyn LS 5.13 does (decompiled C# with its header); the PDB of
 * Microsoft.Extensions.Logging.Abstractions has SourceLink, and its original `ILogger.cs`
 * "downloads" from the simulated cache. Only depends on types (ENGINE_DEPENDENCIES,
 * vite.config.ts).
 */
import type {
  DecompiledBackend,
  DocumentOrigin,
  ExternalDocument,
  SourceDocuments,
} from '../decompiled';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const FOLDER =
  '/tmp/MetadataAsSource/5f3c2a9e41d84b7a9c3e2b7d1a0f6e48/DecompilationMetadataAsSourceFileProvider';
const ASSEMBLY = 'Microsoft.Extensions.Logging.Abstractions';
const DLL = `/home/demo/.nuget/packages/microsoft.extensions.logging.abstractions/8.0.0/lib/net8.0/${ASSEMBLY}.dll`;
const HEADER = `#region Assembly ${ASSEMBLY}, Version=8.0.0.0, Culture=neutral, PublicKeyToken=adb9793829ddae60
// ${DLL}
// Decompiled with ICSharpCode.Decompiler 9.1.0.7988
#endregion
`;
const LOG = `#if false // Decompilation log
'164' items in cache
------------------
Resolve: 'System.Runtime, Version=8.0.0.0, Culture=neutral, PublicKeyToken=b03f5f7f11d50a3a'
Found single assembly: 'System.Runtime, Version=8.0.0.0, Culture=neutral, PublicKeyToken=b03f5f7f11d50a3a'
Load from: '/usr/share/dotnet/packs/Microsoft.NETCore.App.Ref/8.0.22/ref/net8.0/System.Runtime.dll'
#endif
`;

/** Path of the decompiled `ILogger.cs` (also the target of the screenshots). */
export const DEMO_ILOGGER = `${FOLDER}/8b0e6d1c27f94a5fa3d4c6e9b2f17a35/ILogger.cs`;
const EXTENSIONS = `${FOLDER}/c41f7a2e9d3b4e6a8f05b1d2e3c4a596/LoggerExtensions.cs`;
const CACHED_ILOGGER = '/home/demo/.cache/baku/sourcelink/3f2a9c4d1e8b7a60/ILogger.cs';
const RUNTIME =
  'https://raw.githubusercontent.com/dotnet/runtime/5535e31a712343a63f5d7d796cd874e563e5ac14';
const ILOGGER_SOURCE = '/_/src/libraries/Microsoft.Extensions.Logging.Abstractions/src/ILogger.cs';

const ILOGGER = `${HEADER}
using System;

namespace Microsoft.Extensions.Logging;

//
// Summary:
//     Represents a type used to perform logging.
//
// Remarks:
//     Aggregates most logging patterns to a single method.
public interface ILogger
{
    //
    // Summary:
    //     Writes a log entry.
    //
    // Parameters:
    //   logLevel:
    //     Entry will be written on this level.
    //
    //   eventId:
    //     Id of the event.
    //
    //   state:
    //     The entry to be written. Can be also an object.
    //
    //   exception:
    //     The exception related to this entry.
    //
    //   formatter:
    //     Function to create a System.String message of the state and exception.
    //
    // Type parameters:
    //   TState:
    //     The type of the object to be written.
    void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter);

    //
    // Summary:
    //     Checks if the given logLevel is enabled.
    //
    // Parameters:
    //   logLevel:
    //     Level to be checked.
    //
    // Returns:
    //     true if enabled.
    bool IsEnabled(LogLevel logLevel);

    //
    // Summary:
    //     Begins a logical operation scope.
    //
    // Parameters:
    //   state:
    //     The identifier for the scope.
    //
    // Type parameters:
    //   TState:
    //     The type of the state to begin scope for.
    //
    // Returns:
    //     An System.IDisposable that ends the logical operation scope on dispose.
    IDisposable? BeginScope<TState>(TState state) where TState : notnull;
}
${LOG}`;

const LOGGER_EXTENSIONS = `${HEADER}
using System;
using Microsoft.Extensions.Logging.Internal;

namespace Microsoft.Extensions.Logging;

//
// Summary:
//     ILogger extension methods for common scenarios.
public static class LoggerExtensions
{
    private static readonly Func<FormattedLogValues, Exception?, string> _messageFormatter = MessageFormatter;

    public static void LogInformation(this ILogger logger, string? message, params object?[] args)
    {
        logger.Log(LogLevel.Information, message, args);
    }

    public static void LogWarning(this ILogger logger, string? message, params object?[] args)
    {
        logger.Log(LogLevel.Warning, message, args);
    }

    public static void LogError(this ILogger logger, Exception? exception, string? message, params object?[] args)
    {
        logger.Log(LogLevel.Error, exception, message, args);
    }

    public static void Log(this ILogger logger, LogLevel logLevel, EventId eventId, Exception? exception, string? message, params object?[] args)
    {
        ThrowHelper.ThrowIfNull(logger, "logger");
        logger.Log(logLevel, eventId, new FormattedLogValues(message, args), exception, _messageFormatter);
    }

    private static string MessageFormatter(FormattedLogValues state, Exception? error)
    {
        return state.ToString();
    }
}
${LOG}`;

const ORIGINAL = `// Licensed to the .NET Foundation under one or more agreements.
// The .NET Foundation licenses this file to you under the MIT license.

using System;

namespace Microsoft.Extensions.Logging
{
    /// <summary>
    /// Represents a type used to perform logging.
    /// </summary>
    /// <remarks>Aggregates most logging patterns to a single method.</remarks>
    public interface ILogger
    {
        /// <summary>
        /// Writes a log entry.
        /// </summary>
        /// <param name="logLevel">Entry will be written on this level.</param>
        /// <param name="eventId">Id of the event.</param>
        /// <param name="state">The entry to be written. Can be also an object.</param>
        /// <param name="exception">The exception related to this entry.</param>
        /// <param name="formatter">Function to create a <see cref="string"/> message of the <paramref name="state"/> and <paramref name="exception"/>.</param>
        /// <typeparam name="TState">The type of the object to be written.</typeparam>
        void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter);

        /// <summary>
        /// Checks if the given <paramref name="logLevel"/> is enabled.
        /// </summary>
        /// <param name="logLevel">Level to be checked.</param>
        /// <returns><c>true</c> if enabled.</returns>
        bool IsEnabled(LogLevel logLevel);

        /// <summary>
        /// Begins a logical operation scope.
        /// </summary>
        /// <param name="state">The identifier for the scope.</param>
        /// <typeparam name="TState">The type of the state to begin scope for.</typeparam>
        /// <returns>An <see cref="IDisposable"/> that ends the logical operation scope on dispose.</returns>
        IDisposable? BeginScope<TState>(TState state) where TState : notnull;
    }
}
`;

const ORIGIN = {
  assembly: ASSEMBLY,
  version: '8.0.0.0',
  file: DLL,
  decompiler: 'ICSharpCode.Decompiler 9.1.0.7988',
};

const DOCUMENTS: Record<string, ExternalDocument> = {
  [DEMO_ILOGGER]: {
    text: ILOGGER,
    origin: { ...ORIGIN, kind: 'decompiled', typeName: 'Microsoft.Extensions.Logging.ILogger' },
  },
  [EXTENSIONS]: {
    text: LOGGER_EXTENSIONS,
    origin: {
      ...ORIGIN,
      kind: 'decompiled',
      typeName: 'Microsoft.Extensions.Logging.LoggerExtensions',
    },
  },
  [CACHED_ILOGGER]: {
    text: ORIGINAL,
    origin: {
      kind: 'source-link',
      assembly: ASSEMBLY,
      version: '8.0.0.0',
      file: DLL,
      typeName: 'Microsoft.Extensions.Logging.ILogger',
      url: `${RUNTIME}/src/libraries/Microsoft.Extensions.Logging.Abstractions/src/ILogger.cs`,
    },
  },
};

/** Symbols of the demo files whose definition is in an assembly: its document and name. */
const TARGETS: Record<string, [path: string, name: string]> = {
  ILogger: [DEMO_ILOGGER, 'ILogger'],
  LogInformation: [EXTENSIONS, 'LogInformation'],
};

/** Location of a symbol of an assembly, as Roslyn answers it (`null`: not one of them). */
export function demoAssemblyLocation(word: string) {
  const target = TARGETS[word];
  if (!target) return null;
  const [path, name] = target;
  const text = DOCUMENTS[path].text;
  const at = text.search(new RegExp(`(?:interface|class|void) ${name}\\b`));
  const start = text.indexOf(name, at);
  const before = text.slice(0, start);
  const line = before.split('\n').length - 1;
  const character = start - before.lastIndexOf('\n') - 1;
  const range = { start: { line, character }, end: { line, character: character + name.length } };
  return { uri: `file://${path}`, path, range };
}

/** A document written by the demo assembly explorer (demoAssemblies.ts), readable like the others. */
export function registerDemoDocument(path: string, document: ExternalDocument) {
  DOCUMENTS[path] = document;
}

export const demoDecompiled: DecompiledBackend = {
  async read(path) {
    const found = DOCUMENTS[path];
    if (!found) throw { code: 'outside-workspace', subject: path };
    return structuredClone(found);
  },
  async sourceLinkDocuments(_tabId, _root, origin): Promise<SourceDocuments> {
    await sleep(150);
    if (origin.typeName !== 'Microsoft.Extensions.Logging.ILogger')
      throw { code: 'source-link-missing', subject: origin.assembly, detail: 'no document mapped' };
    return {
      pdb: 'embedded',
      documents: [
        {
          name: ILOGGER_SOURCE,
          url: `${RUNTIME}/src/libraries/Microsoft.Extensions.Logging.Abstractions/src/ILogger.cs`,
          host: 'raw.githubusercontent.com',
          allowed: true,
        },
      ],
    };
  },
  async sourceLinkFetch(_url, _name, _origin: DocumentOrigin) {
    await sleep(300);
    return CACHED_ILOGGER;
  },
  async setDecompiledSources() {},
};
