import { describe, expect, it } from 'vitest';
import { WORKFLOWS, WORKFLOW_KEY, workflowOf } from './workflows';
import { TEMPLATES } from './templates';
import { SHELL } from './i18n/shell';

describe('workflows (entry presets)', () => {
  it('reads the workflow from the workspace settings', () => {
    expect(workflowOf({ [WORKFLOW_KEY]: 'installations' })?.template).toBe('installations');
    expect(workflowOf({})).toBeUndefined();
    expect(workflowOf(undefined)).toBeUndefined();
  });
  it('every workflow has its strings and an existing template', () => {
    for (const w of WORKFLOWS) {
      expect(SHELL[`nws.flow.${w.id}` as keyof typeof SHELL], w.id).toBeTruthy();
      expect(SHELL[`nws.flow.${w.id}.lead` as keyof typeof SHELL], w.id).toBeTruthy();
      if (w.template) expect(TEMPLATES.some(t => t.id === w.template), w.template).toBe(true);
    }
  });
});
