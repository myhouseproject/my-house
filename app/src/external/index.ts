// @myhouse/external – data-source connectors (authoring mode "External connector"). Platform module: the shell
// installs the service at boot (shell/sources/install.ts); component types use the port in contracts/external.ts.
export * from './types';
export { createExternalSources, connectors, connectorOf, registerConnector, SOURCES_KEY, SECRETS_KEY, type SourceManager } from './registry';
export { registerSourceBinding, sourceBindings, type SourceBinding } from './bindings';
export { createHttp, CorsBlockedError, HttpError, withQuery } from './http';
export { importGeoFile, ACCEPT, FORMATS_PL } from './files';
export { writeKml, writeKmz, parseKml, parseKmz } from './files/kml';
