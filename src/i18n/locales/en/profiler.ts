import type { Messages } from '../../index';

/** Profiler (ADR 0012): live counters, CPU flame graph, GC heap snapshots, AI analysis. */
export const profiler: Messages['profiler'] = {
  group: 'Profiling',
  command: 'Profiling: open the profiler',
  commandRun: 'Profiling: run and profile the startup project',
  runAndProfile: 'Run and profile',
  runAndProfileTip:
    'Runs the startup project (as Ctrl+F5 does), then follows its process as soon as it starts',
  waitingRun: 'Starting {name}…',
  cancelRun: 'Cancel',
  runNotFound: 'The process of the program started was not found: choose it in the list.',
  title: 'Profiler',
  process: '.NET process',
  chooseProcess: 'Choose a .NET process',
  chooseHint:
    '.NET applications running on this machine (debugging, run without debugging, a terminal) appear in the list; .NET Core 3.0 or newer.',
  noProcess: 'No .NET process running',
  noProcessHint: 'Start your application (F5 or run without debugging), then refresh the list.',
  unsupported: {
    group: 'Not supported',
    title: '.NET processes seen but not profilable',
    reasons: {
      netfx: '.NET Framework',
      'other-user': 'another user',
      'diagnostics-disabled': 'diagnostics disabled',
      container: 'container',
      'other-tmpdir': 'another TMPDIR',
      unreachable: 'no port found',
    },
    explain: {
      netfx:
        '.NET Framework process: it has no EventPipe, and sampling it would need ETW with administrator rights (outside the profiler’s scope).',
      'other-user':
        'Started by another user: its diagnostics port does not open to Baku. Start it with your account.',
      'diagnostics-disabled':
        'Started with DOTNET_EnableDiagnostics=0: its diagnostics port is closed. Start it again without that variable.',
      container:
        'In a container or a sandbox: its diagnostics port is in another /tmp than Baku’s.',
      'other-tmpdir':
        'Started with another TMPDIR ({detail}): its diagnostics port is in that folder. Start Baku with the same TMPDIR.',
      unreachable:
        'No diagnostics port found: the process is still starting, or it is a .NET Core older than 3.0.',
    },
  },
  refresh: 'Refresh the list of processes',
  view: 'Profiler view',
  views: { counters: 'Counters', cpu: 'CPU', memory: 'Memory' },
  attaching: 'Connecting to the process…',
  attachFailed: 'This process cannot be followed',
  ended: 'The process ended: the last values stay shown.',
  climbing: '+{value} MB/min',
  climbingTip:
    'Steady growth over the last minute: take two memory snapshots to see what keeps it.',
  analyse: 'Analyse with AI',
  aiTip:
    'Sends a summary (not the whole profile) to the assistant, which finds the code responsible and proposes the fix',
  aiOff: 'Turn AI on in Settings › AI to analyse the profile',
  counters: {
    'cpu-usage': 'CPU',
    'working-set': 'Process memory',
    'gc-heap-size': 'Managed heap (GC)',
    'alloc-rate': 'Allocations',
    'time-in-gc': 'Time in GC',
    'gen-0-gc-count': 'Gen 0 GCs',
    'gen-1-gc-count': 'Gen 1 GCs',
    'gen-2-gc-count': 'Gen 2 GCs',
    'exception-count': 'Exceptions',
    'threadpool-thread-count': 'Thread pool threads',
    'threadpool-queue-length': 'Thread pool queue',
    'monitor-lock-contention-count': 'Lock contentions',
  },
  gpu: {
    process: 'GPU (process)',
    device: 'GPU (device)',
    memory: 'GPU memory: {value} MB',
    sources: {
      windows: 'Windows “GPU Engine” counters: the load of the process’s busiest engine',
      nvidia: 'nvidia-smi: the whole card’s load (and the process’s memory if it computes on it)',
      amd: 'amdgpu (gpu_busy_percent): the whole card’s load',
      macos: 'ioreg (IOAccelerator): the whole GPU’s load',
    },
  },
  metrics: {
    title: 'Metrics (.NET 8 or newer)',
    add: 'Add a meter (System.Diagnostics.Metrics)',
    remove: 'Remove {name}',
    hint: 'Add a meter to follow its instruments: HTTP request duration by route (Microsoft.AspNetCore.Hosting), Kestrel connections, HttpClient calls, EF Core queries…',
    waiting: 'Waiting for measurements: a meter publishes once the application uses it.',
    p95: 'p95',
  },
  cpu: {
    record: 'Record',
    stop: 'Stop',
    recordJs: 'Profile {name}',
    recordJsTip:
      'Records a CPU profile of the JavaScript session being debugged (Node or a page), with its source maps',
    recordingJs: 'Recording {name}: {seconds} s',
    recording: 'Recording: {seconds} s, {samples} samples',
    summary: '{seconds} s recorded, {samples} samples',
    hint: 'Record while the application does what is slow (a request, a job): the flame graph shows where the time goes.',
    failed: 'CPU profiling failed',
    mode: 'Profile view',
    modes: { flame: 'Flame graph', tree: 'Call tree', hotspots: 'Hot spots' },
  },
  memory: {
    take: 'Take a snapshot',
    snapshots: 'Heap snapshots',
    hint: 'Take a snapshot, use the application, then take another: the comparison shows the types that grow (a leak). Each snapshot runs a full GC in the process.',
    failed: 'The memory snapshot failed',
    single: '{size} in the heap, {objects} objects.',
    sampled: 'Large heap: the numbers are estimates.',
    compared: '{seconds} s between the two snapshots: {before} → {after}.',
    suspects: 'Leak suspects: {types}.',
    noSuspect: 'No suspicious growth.',
    type: 'Type',
    count: 'Objects',
    size: 'Size',
    countDelta: 'Δ objects',
    sizeDelta: 'Δ size',
  },
  flame: {
    all: 'All',
    total: 'Total',
    self: 'Self',
    calls: 'Calls',
    samples: 'Samples',
    errors: 'Errors',
    name: 'Method',
    expand: 'Expand',
    collapse: 'Collapse',
  },
  errors: {
    processNotFound: 'Process {subject} no longer exists.',
    attachFailed:
      'This process cannot be reached: ended, started by another user, .NET Framework, or DOTNET_EnableDiagnostics=0.',
    unsupportedRuntime: 'This .NET runtime cannot be profiled (.NET Core 3.0 or newer).',
    gcdumpFailed: 'The heap snapshot failed.',
    counterSessionBusy: 'Another tool already follows the counters of this process.',
    other: 'Profiling failed ({subject}).',
  },
};
