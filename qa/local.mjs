import { source, listen } from './site.mjs';

// node qa/local.mjs <community root> <soulmori pages> [port] [rally pages]
const address = await listen(source(), Number(process.argv[4] ?? 0));
console.log(new URL('/bloom-community/', address).href);
