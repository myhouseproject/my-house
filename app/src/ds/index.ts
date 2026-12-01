// @myhouse/ds – re-export shim of the one UI kit (sdk/ui/kit, ux-v2 plan S1a). The shell keeps importing from here
// until its screens are rebuilt (S1b–S5); S7 deletes this folder. New code imports from sdk/ui/kit directly.
// The stylesheets stay here as shims too: import './tokens.css' and './ds.css' once at the entry,
// wrap the app in <div className="ds-root"> and <ToastProvider>.
export * from '../sdk/ui/kit';
