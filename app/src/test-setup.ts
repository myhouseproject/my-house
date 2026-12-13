// Vitest setup: command bodies kept out of the boot chunk (sdk/define.ts lazyCommandBodies) are installed up front, as
// the app's runtime does right after a workspace opens – tests apply commands synchronously.
import './types/floorplan/commands.impl';
import './types/site/commands.impl';
import './types/cladding/commands.impl';
import './types/model/commands.impl';
import './types/underlay/commands.impl';
import './types/library/commands.impl';
import './types/sheet/commands.impl';
import './types/lighting/commands.impl';
import './types/furnishing/commands.impl';
import './types/survey/commands.impl';
import './types/kitchen/commands.impl';
import './types/documents/commands.impl';
import './types/costs/commands.impl';
import './types/photos/commands.impl';
import './types/render/commands.impl';
import './types/plumbing/commands.impl';
import './types/room/commands.impl';
import './types/section/commands.impl';
import './types/schedule/commands.impl';
