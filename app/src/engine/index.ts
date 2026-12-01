// @myhouse/engine – public API. See ENGINE_NOTES.md at the repository root.
export { createEngine, definitionHash } from './engine';
export type { EngineEx, EngineOptions, EngineResultEx, EvaluateOptions } from './engine';
export { canonicalJson, hashValue, sha256Text, shortHash, CanonicalJsonError } from './canonical';
export { buildGraph, nodeId, wouldCycleIn, resolveSource } from './graph';
export type { GraphIndex, PortNode, NodeId } from './graph';
export { InThreadExecutor, createWorkerExecutor, serveComputeWorker, isAbort } from './scheduler';
export type { ComputeExecutor, ComputeTask, ComputeResult, MessageEndpoint } from './scheduler';
export { diffPayload } from './diff';
export type { PayloadDiff } from './diff';
export { verifyDependsOn, verifyComponent } from './verify';
export type { DependsOnMismatch } from './verify';
export { createCellDb } from './cells';
export { bridge, adapt, createAdapterRegistry, defaultAdapters } from './adapters';
