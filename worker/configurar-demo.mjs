import { readFileSync, writeFileSync } from 'node:fs';
const prodFile = new URL('wrangler.toml', import.meta.url);
let prod = process.env.PHOTOKAIROS_PRODUCTION_D1_ID?.toLowerCase();
try {
  prod = readFileSync(prodFile,'utf8').match(/^\s*database_id\s*=\s*["']([a-f0-9-]+)["']/im)?.[1]?.toLowerCase() || prod;
} catch (err) { if (err.code !== 'ENOENT') throw err; }
if (!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(prod || ''))
  throw Error('Configure o D1 real em wrangler.toml ou PHOTOKAIROS_PRODUCTION_D1_ID antes de criar a demonstração.');
const uuid = process.argv[2]?.trim().toLowerCase();
if (!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(uuid || '') ||
    prod === uuid) {
  throw Error('Informe o UUID do novo D1 photokairos-demo-db. O UUID de produção está bloqueado.');
}
const config = readFileSync(new URL('wrangler.demo.toml.example',import.meta.url),'utf8');
writeFileSync(new URL('wrangler.demo.toml',import.meta.url),
  config.replace('SUBSTITUA_PELO_UUID_DO_D1_DE_TESTES', uuid),{flag:'wx'});
console.log('Criado wrangler.demo.toml para photokairos-demo. Confira o UUID antes das migrações.');
