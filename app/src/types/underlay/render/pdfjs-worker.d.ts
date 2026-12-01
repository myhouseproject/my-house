// pdf.js ships no typings for its worker module; we only hand the module object to pdf.js ("fake worker").
declare module 'pdfjs-dist/build/pdf.worker.mjs' { export const WorkerMessageHandler: unknown; }
