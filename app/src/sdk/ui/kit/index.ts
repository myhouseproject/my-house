// @myhouse/sdk/ui/kit – the one UI kit for the shell and every editor (ux-v2 plan S1a, spec §12).
// Stylesheets: tokens.css then kit.css, once at the entry (the shell loads them through the ds/ shims).
// Rule (sdk/boundaries.ts): the kit imports nothing outside sdk/ and React, so shell and component types may both
// import it. The component gallery (./Gallery) is not exported here – it is loaded lazily by Settings.
export * from './tokens';
export * from './icons';
export * from './strings';
export * from './components';
export * from './form';
export * from './state';
export * from './collections';
export * from './props';
