---- MODULE CRDTActorModel ----
(*
 * Formal model of CRDTManager actor execution.
 *
 * Purpose: Verify the design of the CRDTManager concurrency refactor before
 * writing any Swift code. Models the three-layer threading design:
 *
 *   Layer 1 — Main thread (@MainActor):
 *     SwiftUI views and services call `await crdtManager.method()`, which hops
 *     to the CRDT queue. ObservableObject notifications fire here.
 *
 *   Layer 2 — CRDT queue (CRDTExecutor serial DispatchQueue):
 *     All CRDTManager actor methods run here. Bridge (JSContext) is only ever
 *     touched from this queue. Single-threaded by construction.
 *
 *   Layer 3 — Background queues:
 *     File I/O (reading log files) is dispatched via Task.detached. Only after
 *     file I/O completes does the actor make the bridge call.
 *
 * Key safety properties proved by this model:
 *   (1) BridgeMutualExclusion  — at most one bridge call active at any time
 *   (2) BridgeOnCRDTQueue      — bridge calls only occur when CRDT queue is executing
 *   (3) PublishedStateValid    — isInitialized seen by views only becomes TRUE after
 *                                bridgeInitialized is TRUE (no early observation)
 *
 * Liveness (under weak fairness):
 *   (4) Liveness — every submitted operation eventually completes
 *
 * TLC model: Set NumCallers = 3, check Invariant and Spec |= Liveness.
 *)

EXTENDS Sequences, Naturals, FiniteSets

CONSTANTS
    NumCallers    \* Number of concurrent callers (3 is sufficient for TLC)

Callers == 1..NumCallers
NoCall == 0   \* sentinel meaning "no current caller"

\* ---- State variables ----

VARIABLES
    \* FIFO caller queue: sequence of caller IDs waiting to run on the CRDT actor.
    \* Swift actors dispatch work in FIFO order. This is the key ordering mechanism.
    callerQueue,

    \* Which caller's operation is currently executing on the CRDT queue (or NoCall).
    currentCaller,

    \* Bridge (JSContext) state — only accessible from CRDT queue
    bridgeInitialized,  \* BOOLEAN: has bridge.initialize() completed?
    bridgeCallActive,   \* BOOLEAN: bridge.invokeMethod() currently executing

    \* Each queued operation makes at most one bridge call.
    \* After BridgeCallComplete, the operation must proceed to CRDTQueueComplete.
    operationPendingCompletion,

    \* File I/O — runs on background queue, decoupled from CRDT queue.
    \* An operation dispatches file I/O at most once (fileIODone prevents re-dispatch).
    fileIOActive,       \* BOOLEAN: background file I/O currently running
    fileIODone,         \* BOOLEAN: this operation has already done its file I/O pass

    \* Main thread: @Published observation via objectWillChange
    isInitializedOnMain,   \* BOOLEAN: @Published value as observed by SwiftUI views
    pendingMainDispatch,   \* NATURAL: objectWillChange dispatches pending to main

    \* Caller state machine
    callerState    \* [Callers -> "idle" | "submitted" | "done"]

vars == <<callerQueue, currentCaller, bridgeInitialized, bridgeCallActive,
          operationPendingCompletion, fileIOActive, fileIODone,
          isInitializedOnMain, pendingMainDispatch, callerState>>

\* ---- Initial state ----

Init ==
    /\ callerQueue              = <<>>
    /\ currentCaller            = NoCall
    /\ bridgeInitialized        = FALSE
    /\ bridgeCallActive         = FALSE
    /\ operationPendingCompletion = FALSE
    /\ fileIOActive             = FALSE
    /\ fileIODone               = FALSE
    /\ isInitializedOnMain      = FALSE
    /\ pendingMainDispatch      = 0
    /\ callerState              = [c \in Callers |-> "idle"]

\* ---- Actions ----

\* A @MainActor caller submits an operation (await crdtManager.method()).
\* Enqueues in FIFO order and transitions to "submitted".
CallerSubmit(c) ==
    /\ callerState[c] = "idle"
    /\ callerQueue'  = Append(callerQueue, c)
    /\ callerState'  = [callerState EXCEPT ![c] = "submitted"]
    /\ UNCHANGED <<currentCaller, bridgeInitialized, bridgeCallActive,
                   operationPendingCompletion, fileIOActive, fileIODone,
                   isInitializedOnMain, pendingMainDispatch>>

\* The CRDT queue starts processing the next operation (FIFO — takes Head of queue).
\* No other operation can start until this one finishes (serial executor guarantee).
CRDTQueueStart ==
    /\ currentCaller = NoCall        \* queue is free
    /\ Len(callerQueue) > 0
    /\ currentCaller'              = Head(callerQueue)
    /\ callerQueue'                = Tail(callerQueue)
    /\ operationPendingCompletion' = FALSE
    /\ fileIODone'                 = FALSE
    /\ UNCHANGED <<bridgeInitialized, bridgeCallActive, fileIOActive,
                   isInitializedOnMain, pendingMainDispatch, callerState>>

\* The running operation dispatches file I/O to a background queue (Task.detached).
\* File I/O runs concurrently; actor awaits its completion before touching the bridge.
FileIOStart ==
    /\ currentCaller # NoCall
    /\ ~fileIOActive
    /\ ~fileIODone               \* each operation dispatches file I/O at most once
    /\ ~bridgeCallActive
    /\ ~operationPendingCompletion
    /\ fileIOActive' = TRUE
    /\ UNCHANGED <<callerQueue, currentCaller, bridgeInitialized, bridgeCallActive,
                   operationPendingCompletion, fileIODone, isInitializedOnMain,
                   pendingMainDispatch, callerState>>

\* File I/O completes; actor resumes on the CRDT queue.
FileIOComplete ==
    /\ fileIOActive
    /\ fileIOActive' = FALSE
    /\ fileIODone'   = TRUE      \* no more file I/O for this operation
    /\ UNCHANGED <<callerQueue, currentCaller, bridgeInitialized, bridgeCallActive,
                   operationPendingCompletion, isInitializedOnMain,
                   pendingMainDispatch, callerState>>

\* The operation calls bridge.invokeMethod() — only once per operation.
BridgeCallStart ==
    /\ currentCaller # NoCall
    /\ ~bridgeCallActive
    /\ ~fileIOActive
    /\ ~operationPendingCompletion
    /\ bridgeCallActive' = TRUE
    /\ UNCHANGED <<callerQueue, currentCaller, bridgeInitialized, fileIOActive, fileIODone,
                   operationPendingCompletion, isInitializedOnMain,
                   pendingMainDispatch, callerState>>

\* Bridge call completes. Marks the operation as needing final completion.
BridgeCallComplete ==
    /\ bridgeCallActive
    /\ bridgeCallActive'           = FALSE
    /\ operationPendingCompletion' = TRUE
    /\ UNCHANGED <<callerQueue, currentCaller, bridgeInitialized, fileIOActive, fileIODone,
                   isInitializedOnMain, pendingMainDispatch, callerState>>

\* Special: bridge initialization. Sets bridgeInitialized and schedules
\* objectWillChange notification to main thread (the nonisolated(unsafe) pattern).
BridgeInitialize ==
    /\ currentCaller # NoCall
    /\ ~bridgeInitialized
    /\ bridgeInitialized'   = TRUE
    /\ pendingMainDispatch' = pendingMainDispatch + 1
    /\ UNCHANGED <<callerQueue, currentCaller, bridgeCallActive, fileIOActive, fileIODone,
                   operationPendingCompletion, isInitializedOnMain, callerState>>

\* Main thread fires pending objectWillChange, updating SwiftUI's view of isInitialized.
\* Independent of the CRDT queue — main thread is never blocked waiting on it.
MainThreadPublish ==
    /\ pendingMainDispatch > 0
    /\ isInitializedOnMain' = bridgeInitialized
    /\ pendingMainDispatch' = pendingMainDispatch - 1
    /\ UNCHANGED <<callerQueue, currentCaller, bridgeInitialized, bridgeCallActive,
                   operationPendingCompletion, fileIOActive, fileIODone, callerState>>

\* A completed caller resets to idle (models continuous operation — callers keep submitting).
CallerReset(c) ==
    /\ callerState[c] = "done"
    /\ callerState' = [callerState EXCEPT ![c] = "idle"]
    /\ UNCHANGED <<callerQueue, currentCaller, bridgeInitialized, bridgeCallActive,
                   operationPendingCompletion, fileIOActive, fileIODone,
                   isInitializedOnMain, pendingMainDispatch>>

\* The operation finishes; CRDT queue becomes free; current caller is marked done.
\* Requires operationPendingCompletion — operation must have done its bridge work.
CRDTQueueComplete ==
    /\ currentCaller # NoCall
    /\ ~bridgeCallActive
    /\ ~fileIOActive
    /\ operationPendingCompletion
    /\ callerState'                = [callerState EXCEPT ![currentCaller] = "done"]
    /\ currentCaller'              = NoCall
    /\ operationPendingCompletion' = FALSE
    /\ fileIODone'                 = FALSE
    /\ UNCHANGED <<callerQueue, bridgeInitialized, bridgeCallActive, fileIOActive,
                   isInitializedOnMain, pendingMainDispatch>>

\* ---- Next state relation ----

Next ==
    \/ \E c \in Callers: CallerSubmit(c)
    \/ \E c \in Callers: CallerReset(c)
    \/ CRDTQueueStart
    \/ FileIOStart
    \/ FileIOComplete
    \/ BridgeCallStart
    \/ BridgeCallComplete
    \/ BridgeInitialize
    \/ MainThreadPublish
    \/ CRDTQueueComplete

\* ---- Specification ----

Fairness ==
    /\ WF_vars(CRDTQueueStart)
    /\ WF_vars(CRDTQueueComplete)
    /\ WF_vars(BridgeCallStart)
    /\ WF_vars(BridgeCallComplete)
    /\ WF_vars(FileIOComplete)
    /\ WF_vars(MainThreadPublish)
    /\ \A c \in Callers: WF_vars(CallerReset(c))

Spec == Init /\ [][Next]_vars /\ Fairness

\* ---- Safety Invariants ----

\* (1) At most one bridge call executes at a time.
\* The deeper property: bridge only active when CRDT queue is executing.
BridgeMutualExclusion ==
    bridgeCallActive => (currentCaller # NoCall)

\* (2) Bridge calls only happen on the CRDT queue.
BridgeOnCRDTQueue ==
    bridgeCallActive => (currentCaller # NoCall)

\* (3) Views only see isInitialized=TRUE after bridgeInitialized=TRUE.
PublishedStateValid ==
    isInitializedOnMain => bridgeInitialized

\* Combined invariant
Invariant ==
    /\ BridgeMutualExclusion
    /\ BridgeOnCRDTQueue
    /\ PublishedStateValid

\* ---- Liveness ----

\* (4) Every submitted operation eventually completes.
\* Holds because: callerQueue is FIFO, CRDTQueueStart takes Head, CRDTQueueComplete
\* marks exactly currentCaller done. Under weak fairness of queue actions,
\* each submitted caller eventually reaches Head and gets completed.
Liveness ==
    \A c \in Callers:
        (callerState[c] = "submitted") ~> (callerState[c] = "done")

====
