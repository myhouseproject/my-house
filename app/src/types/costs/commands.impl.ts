// Cost estimate commands – bodies (update) of the commands in commands.ts (the catalogue). A lazy chunk (boot budget).
import { body } from '../../sdk';
import { ExtraLine, nextExtraId } from './model';
import { bodies, read, write } from './commands';
import type * as C from './commands';

type P<K extends keyof typeof C> = (typeof C)[K] extends { apply: (c: never, p: never, payload: infer X) => unknown } ? X : never;
const defined = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;

const impl = {
  'costs.setPrice': body<P<'setPrice'>>({ update: (_c, parts, p) => {
    const d = read(parts), prices = { ...d.prices };
    if (p.amount === null) delete prices[p.key]; else if (p.amount !== undefined) prices[p.key] = Math.round(p.amount * 100) / 100;
    const rest = d.excluded.filter(k => k !== p.key);
    const excluded = p.excluded === undefined ? d.excluded : p.excluded ? [...rest, p.key] : rest;
    const vatOf = { ...d.vatOf };
    if (p.vat === null) delete vatOf[p.key]; else if (p.vat !== undefined) vatOf[p.key] = p.vat;
    return write(parts, { ...d, prices, excluded, vatOf });
  } }),
  'costs.setVat': body<P<'setVat'>>({ update: (_c, parts, p) => write(parts, { ...read(parts), vat: p.rate }) }),
  'costs.putLine': body<P<'putLine'>>({ update: (_c, parts, { remove, link, ...p }) => {
    const d = read(parts);
    if (!p.id) return write(parts, { ...d, extra: [...d.extra, ExtraLine.parse({ ...p, ...(link ? { link } : {}), id: nextExtraId(d) })] });
    if (!d.extra.some(x => x.id === p.id)) throw new Error(`Unknown line ${p.id}`);
    const put = (x: ExtraLine): ExtraLine => { const y = { ...x, ...defined(p) }; if (link === null) delete y.link; else if (link) y.link = link; return y; };
    return write(parts, { ...d, extra: remove ? d.extra.filter(x => x.id !== p.id) : d.extra.map(x => (x.id === p.id ? put(x) : x)) });
  } }),
};
bodies.install(impl);
