import {readFileSync, writeFileSync, mkdirSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';

export function install(root='android/app') {
  const source=fileURLToPath(new URL('../android-copies/',import.meta.url));
  const main=join(root,'src/main');
  const namespace=readFileSync(join(root,'build.gradle'),'utf8').match(/namespace\s+["']([\w.]+)["']/)?.[1];
  if(!namespace) throw Error('Namespace Android ausente');
  const manifest=join(main,'AndroidManifest.xml');
  let xml=readFileSync(manifest,'utf8');
  const service='br.com.photokairos.copies.CopyService';
  if(!xml.includes(service)) {
    const permissions=['FOREGROUND_SERVICE','FOREGROUND_SERVICE_DATA_SYNC','FOREGROUND_SERVICE_MEDIA_PROCESSING','POST_NOTIFICATIONS','WAKE_LOCK']
      .filter(key=>!xml.includes('"android.permission.'+key+'"'))
      .map(key=>'    <uses-permission android:name="android.permission.'+key+'"/>').join('\n');
    xml=xml.replace('<application',permissions+'\n    <application').replace('</application>',
      '    <service android:name="'+service+'" android:exported="false" android:stopWithTask="true" android:foregroundServiceType="dataSync|mediaProcessing"/>\n'+
      '        <receiver android:name="'+service+'$Cancel" android:exported="false"/>\n    </application>');
    if(!xml.includes(service+'$Cancel')) throw Error('Manifest inválido');
    writeFileSync(manifest,xml);
  }
  for (const [file,path] of Object.entries({
    'CopyPlugin.java':'java/br/com/photokairos/copies','CopyService.java':'java/br/com/photokairos/copies',
    'ic_copy_status.xml':'res/drawable','copy_progress.xml':'res/layout'
  })) {
    const dest=join(main,path,file);
    mkdirSync(dirname(dest),{recursive:true});
    writeFileSync(dest,readFileSync(join(source,file),'utf8').replace('APP_NAMESPACE',namespace));
  }
}
if(resolve(process.argv[1])===fileURLToPath(import.meta.url)) install();
