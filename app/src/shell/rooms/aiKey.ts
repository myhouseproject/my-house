// The owner's own AI keys, kept only in this browser (localStorage): never in the project, a bundle or a share link.
const KEY = 'myhouse.ai.anthropicKey';
export const aiKey = (): string => { try { return localStorage.getItem(KEY) ?? ''; } catch { return ''; } };
export const setAiKey = (k: string) => { try { if (k.trim()) localStorage.setItem(KEY, k.trim()); else localStorage.removeItem(KEY); } catch { /* storage off */ } };
