import { describe, expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';
import { checkFile, importsOf, scanBoundaries } from './boundaries';

const src = fileURLToPath(new URL('..', import.meta.url));

describe('import boundaries (types never import each other, shell, ui or doc)', () => {
  it('app/src/types and app/src/sdk have no violations', () => {
    const v = scanBoundaries(src);
    expect(v.map(x => `${x.file}: '${x.spec}' – ${x.rule}`).join('\n')).toBe('');
  });

  it('finds static, re-export, side-effect, dynamic and require imports (not in comments)', () => {
    expect(importsOf(`import a from './a';\nimport type { B } from "../b";\nexport * from './c';\nimport './d.css';\nconst e = () => import('./e');\nrequire('./f');\n// import x from './x';\n/* import y from './y' */`))
      .toEqual(['./a', '../b', './c', './d.css', './e', './f']);
  });

  it('rejects a type importing another type, the old doc/ui code or a non-allowlisted package', () => {
    const v = checkFile('types/cladding/editor.tsx', `import { roomRows } from '../room/compute';\nimport { store } from '../../doc/store';\nimport { Plan } from '../../ui/Plan';\nimport lodash from 'lodash';\nconst m = () => import('../model/editor');`);
    expect(v.map(x => x.spec)).toEqual(['../room/compute', '../../doc/store', '../../ui/Plan', 'lodash', '../model/editor']);
  });

  it('allows sdk, contracts, core, own folder and shared libraries', () => {
    expect(checkFile('types/survey/editor.tsx', `import { z } from 'zod';\nimport * as THREE from 'three';\nimport { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';\nimport { useState } from 'react';\nimport { readPart } from '../../sdk';\nimport { L } from '../../sdk/ui';\nimport type { Json } from '../../core/model';\nimport type { DataContract } from '../../contracts/types';\nimport { READINGS } from './model';\nimport fx from './fixture.json';`)).toEqual([]);
  });

  it('sdk reaches types only from the catalog', () => {
    expect(checkFile('sdk/registry-helper.ts', `import survey from '../types/survey';`)).toHaveLength(1);
    expect(checkFile('sdk/catalog.ts', `import survey from '../types/survey';`)).toHaveLength(0);
    expect(checkFile('sdk/ui/Viewport.tsx', `import { store } from '../../doc/store';`)).toHaveLength(1);
    expect(checkFile('kernel/plan/solve.ts', `import * as THREE from 'three';\nimport { L } from '../../sdk/ui';\nimport type { PlanModel } from '../api';`)).toHaveLength(2);
    expect(checkFile('types/floorplan/compute.ts', `import { kernel } from '../../kernel';`)).toHaveLength(0);
  });

  it('the UI kit imports nothing outside sdk/ and React', () => {
    expect(checkFile('sdk/ui/kit/form.tsx', `import { useId } from 'react';\nimport { createPortal } from 'react-dom';\nimport { parseLength } from '../length';\nimport { fmtMm } from '../../expr';\nimport { I } from './icons';`)).toEqual([]);
    const v = checkFile('sdk/ui/kit/components.tsx', `import type { Freshness } from '../../../core/model';\nimport { t } from '../../../shell/i18n';\nimport * as THREE from 'three';\nimport { z } from 'zod';\nimport { k } from '../../../kernel/length';`);
    expect(v.map(x => x.spec)).toEqual(['../../../core/model', '../../../shell/i18n', '../../../shell/i18n', 'three', 'zod', '../../../kernel/length']);
    expect(checkFile('sdk/ui/kit/kit.test.tsx', `import { describe } from 'vitest';\nimport { readFileSync } from 'node:fs';\nimport { renderToStaticMarkup } from 'react-dom/server';`)).toEqual([]);
  });
});
