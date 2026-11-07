// The files every CoreWF conversion shares (ADR 0020, WF-M3): the activities the converted
// workflows are built with (code on the workflow's data, a call on a local service, the wait for
// one of its events), the host that replaces WF3's WorkflowRuntime and the instance store that
// replaces its SqlWorkflowPersistenceService (CoreWF has none). Checked by
// `docs/spikes/corewf.md`: lambdas need no expression compiler, a bookmark is a NativeActivity,
// the store must serialise the values (DataContractSerializer, references preserved, type names
// written) and do the owner and lock handshake, or `Unloaded` never comes.
namespace Baku.Wf3;

internal static class CoreWfSupport
{
    /// <summary>The classes of the shared files (never copied from the sources).</summary>
    public static readonly string[] Types = ["InvokeCode", "CallService", "WaitForEvent", "WorkflowHost", "FileInstanceStore"];

    /// <summary>The shared files: name and text.</summary>
    public static IEnumerable<(string FileName, string Text)> Files(string rootNamespace)
    {
        yield return ("WorkflowActivities.cs", Normalize(ActivitiesText(rootNamespace)));
        yield return ("WorkflowHost.cs", Normalize(HostText(rootNamespace)));
        yield return ("FileInstanceStore.cs", Normalize(StoreText(rootNamespace)));
    }

    /// <summary>The TODOs of a shared file (the store's), with their lines.</summary>
    public static IEnumerable<Wf3Todo> Todos(string text, string path) =>
        text.Split('\n')
            .Select((line, index) => (Line: line, Number: index + 1))
            .Where(l => l.Line.TrimStart().StartsWith(CodeWriter.TodoMarker, StringComparison.Ordinal))
            .Select(l => new Wf3Todo("persistence", path, l.Number, null, "FileInstanceStore"));

    private static string Normalize(string text) => text.Replace("\r\n", "\n", StringComparison.Ordinal);

    private const string StoreTodo =
        "FileInstanceStore keeps each instance waiting for an event or a Delay in an XML file of its folder, locked by "
        + "the host that loaded it: give it a folder that lasts (and is backed up), shared by the hosts of one machine "
        + "only; for several machines, write an InstanceStore on your database (CoreWF has no SQL store, and the tables of "
        + "WF3's SqlWorkflowPersistenceService cannot be reused). Instances already persisted by WF3 cannot move to "
        + "CoreWF: let the old host finish them while new ones start here.";

    private static string Todo(string message, int indent) =>
        string.Join("\n" + new string(' ', indent), CodeWriter.TodoLines(message, indent));

    private static string ActivitiesText(string rootNamespace) => $$"""
        // Converted by Baku (Windows Workflow Foundation 3 → CoreWF): the activities the converted workflows are built with.

        using System.Activities;

        namespace {{rootNamespace}};

        /// <summary>
        /// Runs code on the workflow's data: a WF3 <c>CodeActivity</c> (its <c>ExecuteCode</c> handler), a
        /// <c>PolicyActivity</c> (its rule set), a handler WF3 called before or after an activity.
        /// </summary>
        /// <typeparam name="TData">The workflow's data.</typeparam>
        public sealed class InvokeCode<TData> : CodeActivity
        {
            private readonly Action<TData> code;

            public InvokeCode(Action<TData> code) => this.code = code;

            /// <summary>The workflow's data.</summary>
            [RequiredArgument]
            public InArgument<TData> Data { get; set; } = new();

            protected override void Execute(CodeActivityContext context) => code(Data.Get(context));
        }

        /// <summary>Runs code on the workflow's data and a value of the workflow (an exception caught by a fault handler).</summary>
        /// <typeparam name="TData">The workflow's data.</typeparam>
        /// <typeparam name="TValue">The value's type.</typeparam>
        public sealed class InvokeCode<TData, TValue> : CodeActivity
        {
            private readonly Action<TData, TValue> code;

            public InvokeCode(Action<TData, TValue> code) => this.code = code;

            /// <summary>The workflow's data.</summary>
            [RequiredArgument]
            public InArgument<TData> Data { get; set; } = new();

            /// <summary>The value given to the code.</summary>
            public InArgument<TValue> Value { get; set; } = new();

            protected override void Execute(CodeActivityContext context) => code(Data.Get(context), Value.Get(context));
        }

        /// <summary>
        /// Calls a local service (it was a <c>CallExternalMethodActivity</c>): the service is an extension of the
        /// instance, added by the host (<see cref="WorkflowHost{TData}.AddExtension(object)"/>) where WF3's
        /// <c>ExternalDataExchangeService</c> held it.
        /// </summary>
        /// <typeparam name="TService">The local service's interface.</typeparam>
        /// <typeparam name="TData">The workflow's data.</typeparam>
        public sealed class CallService<TService, TData> : CodeActivity
            where TService : class
        {
            private readonly Action<TService, TData> call;

            public CallService(Action<TService, TData> call) => this.call = call;

            /// <summary>The workflow's data.</summary>
            [RequiredArgument]
            public InArgument<TData> Data { get; set; } = new();

            protected override void CacheMetadata(CodeActivityMetadata metadata)
            {
                base.CacheMetadata(metadata);
                // The instance does not start without the service.
                metadata.RequireExtension<TService>();
            }

            protected override void Execute(CodeActivityContext context) =>
                call(context.GetExtension<TService>(), Data.Get(context));
        }

        /// <summary>
        /// Waits for an event of a local service (it was a <c>HandleExternalEventActivity</c>): a bookmark named after
        /// the event, which the host resumes with the event's arguments
        /// (<see cref="WorkflowHost{TData}.ResumeAsync"/>). The instance is idle meanwhile, so it can be saved and
        /// unloaded; then the arguments go to the <c>Invoked</c> handler and to <see cref="NativeActivity{TResult}.Result"/>.
        /// </summary>
        /// <typeparam name="TData">The workflow's data.</typeparam>
        /// <typeparam name="TArgs">The event's arguments.</typeparam>
        public sealed class WaitForEvent<TData, TArgs> : NativeActivity<TArgs>
        {
            private readonly Action<TData, TArgs>? invoked;

            public WaitForEvent(string bookmarkName, Action<TData, TArgs>? invoked = null)
            {
                BookmarkName = bookmarkName;
                this.invoked = invoked;
            }

            /// <summary>The name of the bookmark: the event (<c>IOrderService.OrderApproved</c>).</summary>
            public string BookmarkName { get; }

            /// <summary>The workflow's data.</summary>
            [RequiredArgument]
            public InArgument<TData> Data { get; set; } = new();

            protected override bool CanInduceIdle => true;

            protected override void Execute(NativeActivityContext context) => context.CreateBookmark(BookmarkName, OnResumed);

            private void OnResumed(NativeActivityContext context, Bookmark bookmark, object value)
            {
                var args = value is TArgs typed
                    ? typed
                    : throw new InvalidOperationException($"{BookmarkName} was resumed with {value?.GetType().Name ?? "null"}, not {typeof(TArgs).Name}.");
                invoked?.Invoke(Data.Get(context), args);
                Result.Set(context, args);
            }
        }

        """;

    private static string HostText(string rootNamespace) => $$"""
        // Converted by Baku (Windows Workflow Foundation 3 → CoreWF): runs the converted workflows, as WF3's WorkflowRuntime did.

        using System.Activities;
        using System.Activities.Hosting;
        using System.Activities.Runtime.DurableInstancing;
        using System.Collections.Concurrent;

        namespace {{rootNamespace}};

        /// <summary>
        /// Starts, resumes and saves the instances of one converted workflow with CoreWF's
        /// <see cref="WorkflowApplication"/> (one per instance in memory), where WF3 had one <c>WorkflowRuntime</c>:
        /// <list type="bullet">
        /// <item>the local services are extensions of every instance (<see cref="AddExtension(object)"/>);</item>
        /// <item>an event of a local service resumes the instance's bookmark (<see cref="ResumeAsync"/>);</item>
        /// <item>with a <see cref="Store"/>, an idle instance is saved and unloaded, then loaded again by the next
        /// event (from this host or another one) or when its <c>Delay</c> is due (<see cref="WakeTimers"/>);
        /// without one, it stays in memory and is lost when the process stops.</item>
        /// </list>
        /// The events are raised on a thread of the workflow: do not block it.
        /// </summary>
        /// <typeparam name="TData">The workflow's data, given to <see cref="Start"/> and returned when it completes.</typeparam>
        public abstract class WorkflowHost<TData>
            where TData : class
        {
            private readonly ConcurrentDictionary<Guid, WorkflowApplication> loaded = new();
            private readonly ConcurrentDictionary<Guid, TaskCompletionSource> unloading = new();
            private readonly ConcurrentDictionary<Guid, TaskCompletionSource<TData>> completions = new();
            private readonly List<Action<WorkflowInstanceExtensionManager>> extensions = [];
            private readonly SemaphoreSlim loading = new(1, 1);

            protected WorkflowHost(InstanceStore? store) => Store = store;

            /// <summary>Where idle instances are saved (null: they stay in memory).</summary>
            public InstanceStore? Store { get; }

            /// <summary>What an idle instance becomes when there is a store: unloaded (the default) or saved and kept in memory.</summary>
            public PersistableIdleAction IdleAction { get; set; } = PersistableIdleAction.Unload;

            /// <summary>An instance completed (it was <c>WorkflowRuntime.WorkflowCompleted</c>): its data.</summary>
            public event Action<Guid, TData>? Completed;

            /// <summary>An instance ended with an exception or a <c>TerminateWorkflow</c> (it was <c>WorkflowTerminated</c>).</summary>
            public event Action<Guid, Exception>? Terminated;

            /// <summary>An instance waits for an event or a timer (it was <c>WorkflowIdled</c>).</summary>
            public event Action<Guid>? Idle;

            /// <summary>An instance was saved and left memory (it was <c>WorkflowUnloaded</c>).</summary>
            public event Action<Guid>? Unloaded;

            /// <summary>Adds an extension to every instance: a local service, shared by all of them.</summary>
            public void AddExtension(object extension) => extensions.Add(manager => manager.Add(extension));

            /// <summary>Adds an extension created for each instance (a timer extension, a tracking participant).</summary>
            public void AddExtension<T>(Func<T> create)
                where T : class => extensions.Add(manager => manager.Add(create));

            /// <summary>The workflow's activities (a new tree for every instance).</summary>
            protected abstract Activity CreateWorkflow();

            /// <summary>Starts an instance (it was <c>CreateWorkflow</c> then <c>Start</c>) and returns its identifier.</summary>
            public Guid Start(TData data)
            {
                ArgumentNullException.ThrowIfNull(data);
                var application = Create(new Dictionary<string, object> { ["Data"] = data });
                var instanceId = application.Id;
                Completion(instanceId);
                loaded[instanceId] = application;
                application.Run();
                return instanceId;
            }

            /// <summary>
            /// The data of an instance once it completes in this host (an exception when it is terminated). The results
            /// of the instances completed here stay in memory.
            /// </summary>
            public Task<TData> WhenCompletedAsync(Guid instanceId) => Completion(instanceId).Task;

            /// <summary>
            /// Resumes the bookmark <paramref name="bookmarkName"/> of an instance with <paramref name="value"/> (an event
            /// of a local service and its arguments), loading the instance from the store when it is not in memory.
            /// </summary>
            public async Task ResumeAsync(Guid instanceId, string bookmarkName, object? value)
            {
                // Never on the thread of a WorkflowApplication event: it refuses calls from there.
                await Task.Yield();
                for (var attempt = 1; ; attempt++)
                {
                    var (application, _) = await GetAsync(instanceId).ConfigureAwait(false);
                    try
                    {
                        var result = await Task.Factory.FromAsync(
                            (callback, state) => application.BeginResumeBookmark(bookmarkName, value, callback, state),
                            application.EndResumeBookmark, null).ConfigureAwait(false);
                        if (result != BookmarkResumptionResult.Success)
                            throw new InvalidOperationException($"The workflow instance {instanceId} does not wait for {bookmarkName} ({result}).");
                        return;
                    }
                    catch (WorkflowApplicationUnloadedException) when (attempt < 3)
                    {
                        // Unloaded meanwhile: load it again.
                        loaded.TryRemove(new KeyValuePair<Guid, WorkflowApplication>(instanceId, application));
                    }
                }
            }

            /// <summary>
            /// Wakes the saved instances that wait in a <c>Delay</c>: those due are loaded and run now, the others when
            /// their timer is due (while this process runs). Call it when the host starts. Returns how many there are.
            /// </summary>
            public int WakeTimers()
            {
                if (Store is not FileInstanceStore files)
                    return 0;
                var timers = files.Timers();
                foreach (var (instanceId, due) in timers)
                    _ = WakeAsync(instanceId, due);
                return timers.Count;
            }

            private async Task<(WorkflowApplication Application, bool Loaded)> GetAsync(Guid instanceId)
            {
                if (loaded.TryGetValue(instanceId, out var application))
                    return (application, false);
                if (Store is null)
                    throw new InvalidOperationException($"The workflow instance {instanceId} is not in this host, which has no instance store.");
                await loading.WaitAsync().ConfigureAwait(false);
                try
                {
                    if (loaded.TryGetValue(instanceId, out application))
                        return (application, false);
                    if (unloading.TryGetValue(instanceId, out var unload))
                        await unload.Task.ConfigureAwait(false);
                    application = Create(null);
                    await Task.Factory.FromAsync(
                        (callback, state) => application.BeginLoad(instanceId, callback, state),
                        application.EndLoad, null).ConfigureAwait(false);
                    Completion(instanceId);
                    loaded[instanceId] = application;
                    return (application, true);
                }
                finally
                {
                    loading.Release();
                }
            }

            private async Task WakeAsync(Guid instanceId, DateTime due)
            {
                for (var wait = due - DateTime.UtcNow; wait > TimeSpan.Zero; wait = due - DateTime.UtcNow)
                    await Task.Delay(wait < TimeSpan.FromDays(1) ? wait : TimeSpan.FromDays(1)).ConfigureAwait(false);
                // In memory meanwhile (its timer extension runs it), or saved since with another timer (woken then).
                if (loaded.ContainsKey(instanceId)
                    || (Store is FileInstanceStore files && (files.TimerOf(instanceId) is not { } current || current > DateTime.UtcNow.AddSeconds(1))))
                    return;
                try
                {
                    var (application, justLoaded) = await GetAsync(instanceId).ConfigureAwait(false);
                    // Loaded here: run it, its timer extension resumes the Delay.
                    if (justLoaded)
                        application.Run();
                }
                catch (InstancePersistenceException)
                {
                    // Completed, or loaded by another host meanwhile: that host runs it.
                }
            }

            private TaskCompletionSource<TData> Completion(Guid instanceId) =>
                completions.GetOrAdd(instanceId, _ => new TaskCompletionSource<TData>(TaskCreationOptions.RunContinuationsAsynchronously));

            private WorkflowApplication Create(IDictionary<string, object>? inputs)
            {
                var application = inputs is null
                    ? new WorkflowApplication(CreateWorkflow())
                    : new WorkflowApplication(CreateWorkflow(), inputs);
                foreach (var add in extensions)
                    add(application.Extensions);
                application.Idle = e => Idle?.Invoke(e.InstanceId);
                application.Completed = e =>
                {
                    loaded.TryRemove(e.InstanceId, out _);
                    var completion = Completion(e.InstanceId);
                    switch (e.CompletionState)
                    {
                        case ActivityInstanceState.Closed:
                            var data = (TData)e.Outputs["Data"];
                            completion.TrySetResult(data);
                            Completed?.Invoke(e.InstanceId, data);
                            break;
                        case ActivityInstanceState.Faulted:
                            completion.TrySetException(e.TerminationException);
                            Terminated?.Invoke(e.InstanceId, e.TerminationException);
                            break;
                        default:
                            completion.TrySetCanceled();
                            break;
                    }
                };
                // WF3 terminated an instance on an unhandled exception.
                application.OnUnhandledException = _ => UnhandledExceptionAction.Terminate;
                application.Aborted = e =>
                {
                    loaded.TryRemove(e.InstanceId, out _);
                    Completion(e.InstanceId).TrySetException(e.Reason);
                    Terminated?.Invoke(e.InstanceId, e.Reason);
                };
                if (Store is not null)
                {
                    application.InstanceStore = Store;
                    application.PersistableIdle = e =>
                    {
                        if (IdleAction == PersistableIdleAction.Unload)
                            unloading[e.InstanceId] = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
                        return IdleAction;
                    };
                    application.Unloaded = e =>
                    {
                        loaded.TryRemove(e.InstanceId, out _);
                        if (unloading.TryRemove(e.InstanceId, out var unload))
                            unload.TrySetResult();
                        Unloaded?.Invoke(e.InstanceId);
                        if (Store is FileInstanceStore files && files.TimerOf(e.InstanceId) is { } due)
                            _ = WakeAsync(e.InstanceId, due);
                    };
                }
                return application;
            }
        }

        """;

    private static string StoreText(string rootNamespace) => $$"""
        // Converted by Baku (Windows Workflow Foundation 3 → CoreWF): an instance store for the converted workflows (CoreWF has none).

        using System.Activities.DurableInstancing;
        using System.Activities.Runtime.DurableInstancing;
        using System.Globalization;
        using System.Reflection;
        using System.Runtime.ExceptionServices;
        using System.Runtime.Serialization;
        using System.Xml;
        using System.Xml.Linq;

        namespace {{rootNamespace}};

        /// <summary>
        /// Keeps the idle workflow instances in a folder, one XML file per instance (<c>{id}.xml</c>), where WF3's
        /// <c>SqlWorkflowPersistenceService</c> kept them in a database. An instance is locked by the owner that saved or
        /// loaded it (each <see cref="System.Activities.WorkflowApplication"/>) until it is unloaded or completes, so
        /// another host loads it only then; a lock left by a process that stopped is released. The instance's state is
        /// serialised with <see cref="DataContractSerializer"/>, references preserved and type names written, so the
        /// workflow's data must be serialisable (<c>[Serializable]</c> or <c>[DataContract]</c>). A completed instance
        /// is deleted.
        /// </summary>
        public sealed class FileInstanceStore : InstanceStore
        {
            {{Todo(StoreTodo, 4)}}
            private static readonly XName TimerExpirationTime = XName.Get("TimerExpirationTime", "urn:schemas-microsoft-com:System.Activities/4.0/properties");

            /// <summary>One command at a time in this process, whatever the store.</summary>
            private static readonly object Gate = new();

            /// <summary>The owners of this process: a lock of this process held by another one is stale.</summary>
            private static readonly HashSet<Guid> LiveOwners = [];

            /// <summary>The instances each owner of this store holds.</summary>
            private readonly Dictionary<Guid, HashSet<Guid>> locks = [];

            public FileInstanceStore(string directory)
            {
                Directory = Path.GetFullPath(directory);
                System.IO.Directory.CreateDirectory(Directory);
            }

            /// <summary>The folder of the instance files.</summary>
            public string Directory { get; }

            /// <summary>When the next <c>Delay</c> of a saved instance is due (UTC), or null.</summary>
            public DateTime? TimerOf(Guid instanceId)
            {
                lock (Gate)
                {
                    var path = PathOf(instanceId);
                    return File.Exists(path) ? Timer(Load(path).Root!) : null;
                }
            }

            /// <summary>The saved instances, not locked, that wait in a <c>Delay</c>, and when it is due (UTC).</summary>
            public IReadOnlyList<(Guid InstanceId, DateTime Due)> Timers()
            {
                var timers = new List<(Guid, DateTime)>();
                lock (Gate)
                {
                    foreach (var path in System.IO.Directory.EnumerateFiles(Directory, "*.xml"))
                    {
                        var root = Load(path).Root!;
                        if (Timer(root) is { } due && !IsLocked(root, Guid.Empty) && Guid.TryParse(Path.GetFileNameWithoutExtension(path), out var id))
                            timers.Add((id, due));
                    }
                }
                return timers;
            }

            protected override IAsyncResult BeginTryCommand(InstancePersistenceContext context, InstancePersistenceCommand command, TimeSpan timeout, AsyncCallback callback, object state)
            {
                // The commands run synchronously: files are small and local.
                Done done;
                try
                {
                    done = new Done(Execute(context, command), null, state);
                }
                catch (Exception e)
                {
                    done = new Done(false, e, state);
                }
                callback?.Invoke(done);
                return done;
            }

            protected override bool EndTryCommand(IAsyncResult result)
            {
                var done = (Done)result;
                if (done.Error is not null)
                    ExceptionDispatchInfo.Throw(done.Error);
                return done.Handled;
            }

            private bool Execute(InstancePersistenceContext context, InstancePersistenceCommand command)
            {
                lock (Gate)
                {
                    switch (command)
                    {
                        case CreateWorkflowOwnerCommand:
                            var owner = Guid.NewGuid();
                            LiveOwners.Add(owner);
                            locks[owner] = [];
                            context.BindInstanceOwner(owner, owner);
                            return true;
                        case LoadWorkflowCommand load:
                            Load(context, load);
                            return true;
                        case SaveWorkflowCommand save:
                            Save(context, save);
                            return true;
                        case DeleteWorkflowOwnerCommand:
                            // The owner goes: so do its locks.
                            var deleted = context.InstanceView.InstanceOwner.InstanceOwnerId;
                            if (locks.Remove(deleted, out var held))
                            {
                                foreach (var id in held)
                                    Unlock(id, deleted);
                            }
                            LiveOwners.Remove(deleted);
                            return true;
                        default:
                            // Instance keys, runnable instances: not supported.
                            return false;
                    }
                }
            }

            private void Load(InstancePersistenceContext context, LoadWorkflowCommand command)
            {
                var id = context.InstanceView.InstanceId;
                var owner = context.InstanceView.InstanceOwner.InstanceOwnerId;
                var path = PathOf(id);
                if (!File.Exists(path))
                    throw new InstanceNotReadyException(command.Name, id);
                var document = Load(path);
                var root = document.Root!;
                if (IsLocked(root, owner))
                    throw new InstanceLockedException(command.Name, id, Guid.Parse((string)root.Attribute("lockOwner")!), null);
                var version = (long)root.Attribute("version")! + 1;
                Lock(root, owner, version);
                Write(document, path);
                locks[owner].Add(id);
                context.BindAcquiredLock(version);
                context.LoadedInstance(InstanceState.Initialized, ReadValues(root.Element("data")), ReadValues(root.Element("metadata")), null, null);
            }

            private void Save(InstancePersistenceContext context, SaveWorkflowCommand command)
            {
                var id = context.InstanceView.InstanceId;
                var owner = context.InstanceView.InstanceOwner.InstanceOwnerId;
                var path = PathOf(id);
                var document = File.Exists(path)
                    ? Load(path)
                    : new XDocument(new XElement("instance", new XAttribute("id", id), new XAttribute("version", 0L)));
                var root = document.Root!;
                if (!context.InstanceView.IsBoundToLock)
                {
                    // First save of a new instance: it takes the lock.
                    if (IsLocked(root, owner))
                        throw new InstanceLockedException(command.Name, id, Guid.Parse((string)root.Attribute("lockOwner")!), null);
                    var version = (long)root.Attribute("version")! + 1;
                    Lock(root, owner, version);
                    locks[owner].Add(id);
                    context.BindAcquiredLock(version);
                }
                else if ((long)root.Attribute("version")! != context.InstanceVersion || (string?)root.Attribute("lockOwner") != owner.ToString())
                {
                    throw new InstanceLockLostException(command.Name, id);
                }

                if (command.CompleteInstance)
                {
                    File.Delete(path);
                    locks[owner].Remove(id);
                    context.CompletedInstance();
                    return;
                }

                // What the runtime reads back; write-only values are for queries, the timer's due time is kept apart.
                var data = new Dictionary<XName, InstanceValue>();
                DateTime? timer = null;
                foreach (var (name, value) in command.InstanceData)
                {
                    if (value.IsDeletedValue)
                        continue;
                    if (name == TimerExpirationTime && value.Value is DateTime due)
                        timer = due.ToUniversalTime();
                    if (!value.Options.HasFlag(InstanceValueOptions.WriteOnly))
                        data[name] = value;
                }
                var metadata = ReadValues(root.Element("metadata"));
                foreach (var (name, value) in command.InstanceMetadataChanges)
                {
                    if (value.IsDeletedValue)
                        metadata.Remove(name);
                    else if (!value.Options.HasFlag(InstanceValueOptions.WriteOnly))
                        metadata[name] = value;
                }
                root.Element("data")?.Remove();
                root.Element("metadata")?.Remove();
                root.Add(WriteValues("data", data), WriteValues("metadata", metadata));
                root.SetAttributeValue("timer", timer?.ToString("o", CultureInfo.InvariantCulture));
                if (command.UnlockInstance)
                {
                    Lock(root, Guid.Empty, context.InstanceVersion);
                    locks[owner].Remove(id);
                }
                Write(document, path);
                context.PersistedInstance(data);
                foreach (var (name, value) in command.InstanceMetadataChanges)
                    context.WroteInstanceMetadataValue(name, value);
            }

            private void Unlock(Guid id, Guid owner)
            {
                var path = PathOf(id);
                if (!File.Exists(path))
                    return;
                var document = Load(path);
                var root = document.Root!;
                if ((string?)root.Attribute("lockOwner") != owner.ToString())
                    return;
                Lock(root, Guid.Empty, (long)root.Attribute("version")!);
                Write(document, path);
            }

            private static void Lock(XElement root, Guid owner, long version)
            {
                var free = owner == Guid.Empty;
                root.SetAttributeValue("version", version);
                root.SetAttributeValue("lockOwner", free ? null : owner);
                root.SetAttributeValue("lockProcess", free ? null : Environment.ProcessId);
                root.SetAttributeValue("lockMachine", free ? null : Environment.MachineName);
            }

            /// <summary>Locked by another owner that still runs (of this process, of a process still running, of another machine).</summary>
            private static bool IsLocked(XElement root, Guid owner)
            {
                if ((string?)root.Attribute("lockOwner") is not { } text || !Guid.TryParse(text, out var holder) || holder == owner)
                    return false;
                if (LiveOwners.Contains(holder) || (string?)root.Attribute("lockMachine") != Environment.MachineName)
                    return true;
                if ((int?)root.Attribute("lockProcess") is not { } process || process == Environment.ProcessId)
                    return false;
                try
                {
                    using var running = System.Diagnostics.Process.GetProcessById(process);
                    return !running.HasExited;
                }
                catch (ArgumentException)
                {
                    return false;
                }
            }

            private static DateTime? Timer(XElement root) =>
                (string?)root.Attribute("timer") is { } text ? DateTime.Parse(text, CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind) : null;

            private string PathOf(Guid id) => Path.Combine(Directory, id.ToString("D") + ".xml");

            private static XDocument Load(string path) => XDocument.Load(path, LoadOptions.PreserveWhitespace);

            private static void Write(XDocument document, string path)
            {
                // Written aside then moved: a crash never leaves half a file.
                var temporary = path + ".tmp";
                document.Save(temporary, SaveOptions.DisableFormatting);
                File.Move(temporary, path, overwrite: true);
            }

            private static DataContractSerializer Serializer() => new(typeof(Dictionary<string, object?>), new DataContractSerializerSettings
            {
                PreserveObjectReferences = true,
                DataContractResolver = new TypeNameResolver(),
            });

            private static XElement WriteValues(string name, Dictionary<XName, InstanceValue> values)
            {
                using var stream = new MemoryStream();
                Serializer().WriteObject(stream, values.ToDictionary(v => v.Key.ToString(), v => v.Value.Value));
                stream.Position = 0;
                return new XElement(name, XElement.Load(stream, LoadOptions.PreserveWhitespace));
            }

            private static Dictionary<XName, InstanceValue> ReadValues(XElement? element)
            {
                if (element?.Elements().FirstOrDefault() is not { } content)
                    return [];
                using var reader = XmlReader.Create(new StringReader(content.ToString(SaveOptions.DisableFormatting)));
                var values = (Dictionary<string, object?>)Serializer().ReadObject(reader)!;
                return values.ToDictionary(v => XName.Get(v.Key), v => new InstanceValue(v.Value));
            }

            /// <summary>Writes the type of every value (what NetDataContractSerializer did on .NET Framework).</summary>
            private sealed class TypeNameResolver : DataContractResolver
            {
                public override bool TryResolveType(Type type, Type? declaredType, DataContractResolver knownTypeResolver, out XmlDictionaryString? typeName, out XmlDictionaryString? typeNamespace)
                {
                    var dictionary = new XmlDictionary();
                    typeName = dictionary.Add(XmlConvert.EncodeLocalName(type.FullName!));
                    typeNamespace = dictionary.Add(type.Assembly.GetName().Name!);
                    return true;
                }

                public override Type? ResolveName(string typeName, string? typeNamespace, Type? declaredType, DataContractResolver knownTypeResolver) =>
                    Type.GetType($"{XmlConvert.DecodeName(typeName)}, {typeNamespace}", FindAssembly, null, throwOnError: false)
                    ?? knownTypeResolver.ResolveName(typeName, typeNamespace, declaredType, null!);

                private static Assembly? FindAssembly(AssemblyName name)
                {
                    var loaded = AppDomain.CurrentDomain.GetAssemblies().FirstOrDefault(a => AssemblyName.ReferenceMatchesDefinition(name, a.GetName()));
                    if (loaded is not null)
                        return loaded;
                    try
                    {
                        return Assembly.Load(name);
                    }
                    catch (IOException)
                    {
                        return null;
                    }
                }
            }

            private sealed class Done(bool handled, Exception? error, object? state) : IAsyncResult
            {
                private ManualResetEvent? wait;

                public bool Handled => handled;

                public Exception? Error => error;

                public object? AsyncState => state;

                public WaitHandle AsyncWaitHandle => wait ??= new ManualResetEvent(true);

                public bool CompletedSynchronously => true;

                public bool IsCompleted => true;
            }
        }

        """;
}
