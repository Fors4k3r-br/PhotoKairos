import { readdirSync,readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export function guardFree(dir,env) {
  if (env.VITE_DEMO_REWARDS==='true') {
    if(env.PUBLICAR==='true') throw new Error('Demonstração não pode ser publicada.');
    return;
  }
  function scan(folder) {
    for(const entry of readdirSync(folder,{withFileTypes:true})) {
      const path=join(folder,entry.name);
      if(entry.isDirectory()) scan(path);
      else if(readFileSync(path).includes('photokairos-demo.appsbyfors4k3r.workers.dev'))
        throw new Error('URL de demonstração no build de produção em '+path);
    }
  }
  scan(dir);
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) guardFree('dist',process.env);
