// Vitest setup: command bodies kept out of the boot chunk (sdk/define.ts lazyCommandBodies) are installed up front, as
// the app's runtime does right after a workspace opens – tests apply commands synchronously.
import './types/floorplan/commands.impl';
