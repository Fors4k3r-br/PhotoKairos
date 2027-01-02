package br.com.photokairos.copies;

import android.content.*;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import android.content.pm.PackageManager;
import androidx.documentfile.provider.DocumentFile;
import org.json.*;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;

final class CopyIO implements CopyJob.Port {
    final CopyService service;
    final JSONObject job;
    final CopyStore store;
    final String token;
    CopyIO(CopyService s,JSONObject j,String t){service=s;job=j;token=t;store=new CopyStore(s);}
    @Override public void persist(JSONObject data) throws Exception {
        if(service.lost())throw new IOException();
        if(!"running".equals(data.optString("state")))recordLink();
        store.save(data.put("elapsed",service.elapsed()));
    }
    @Override public void queueRelease(String op)throws Exception {
        if(!service.getPackageName().endsWith(".pro"))
            new CopyReleases(service,job.getString("account")).enqueue(op,
                job.has("block")?job.getJSONObject("block").optInt("granted",1):1);
    }
    @Override public void remove(int i){store.file(i).delete();}
    @Override public boolean cancelled(){return service.stopping;}
    @Override public void progress(int index,int total,String stage,String file){service.progress(index,total,stage,file);}

    private JSONObject api(String action,String op) throws Exception {
        return api(action,op,0);
    }
    private JSONObject api(String action,String op,int count) throws Exception {
        // Uma cópia já gravada precisa do recibo mesmo se o restante for cancelado.
        try {
            return service.retry.call(action,action.equals("commit") || action.equals("cancel"), () -> {
                if(service.lost())throw new InterruptedException();
                HttpURLConnection c=(HttpURLConnection)new URL("API_BASE/api/"+action).openConnection();
                if(!service.signal.begin(c)){
                    c.disconnect();
                    throw new IOException();
                }
                long started=android.os.SystemClock.elapsedRealtime();
                try {
                    c.setConnectTimeout(15000);
                    c.setReadTimeout(20000);
                    c.setInstanceFollowRedirects(false);
                    c.setUseCaches(false);
                    c.setRequestProperty("Authorization","Bearer "+token);
                    if(op!=null){
                        c.setRequestMethod("POST");
                        c.setRequestProperty("Content-Type","application/json");
                        c.setDoOutput(true);
                        try(OutputStream out=c.getOutputStream()){
                            JSONObject body=new JSONObject().put("operationId",op);
                            if(count>0)body.put("photoCount",count);
                            out.write(body.toString().getBytes(StandardCharsets.UTF_8));
                        }
                    }
                    int code=c.getResponseCode();
                    if(code>=500 || code==429 || code==408)throw new CopyRetry.Busy();
                    if(code==409 && action.equals("cancel")){
                        // O pedido de reserva pode nem ter chegado ao servidor.
                        try(InputStream stream=c.getErrorStream()){
                            if(stream!=null && "operation-id-conflict".equals(new JSONObject(
                                new BufferedReader(new InputStreamReader(stream,StandardCharsets.UTF_8)).readLine()).optString("error")))
                                throw new NoReservation();
                        }
                    }
                    if(code==401)throw new CopyJob.Pause("Entre novamente para retomar.");
                    if(code==409 && (action.equals("reserve") || action.equals("commit"))){
                        try(BufferedReader r=new BufferedReader(new InputStreamReader(c.getErrorStream()))){
                            if("daily-quota-exceeded".equals(new JSONObject(r.readLine()).optString("error")))throw new CopyJob.Limit();
                        }
                    }
                    if(code!=200)throw new CopyJob.Pause("Operação não confirmada. Confira o saldo e a pasta antes de retomar.");
                    try(BufferedReader r=new BufferedReader(new InputStreamReader(c.getInputStream(),StandardCharsets.UTF_8))){
                        String body=r.readLine();
                        if(body==null || body.isEmpty())throw new EOFException();
                        try{return new JSONObject(body);}
                        catch(JSONException incomplete){throw new IOException(incomplete);}
                    }
                }finally{
                    service.signal.end(c);
                    c.disconnect();
                    // Contar cada tentativa, inclusive falhas. Não persistir parâmetros.
                    JSONObject network=job.optJSONObject("network");
                    if(network==null){network=new JSONObject();job.put("network",network);}
                    JSONObject calls=network.optJSONObject("calls");
                    if(calls==null){calls=new JSONObject();network.put("calls",calls);}
                    calls.put(action,calls.optInt(action)+1);
                    long ms=android.os.SystemClock.elapsedRealtime()-started;
                    JSONObject times=network.optJSONObject("byTypeMs");
                    if(times==null){times=new JSONObject();network.put("byTypeMs",times);}
                    times.put(action,times.optLong(action)+ms);
                    network.put("requestMs",network.optLong("requestMs")+ms);
                }
            });
        }finally{recordLink();}
    }
    private void recordLink(){
        try{
            JSONObject network=job.optJSONObject("network");
            if(network==null){network=new JSONObject();job.put("network",network);}
            network.put("connectivity",service.signal.snapshot(android.os.SystemClock.elapsedRealtime()));
        }catch(JSONException ignored){}
    }
    static final class NoReservation extends CopyJob.Pause {
        NoReservation(){super("Reserva não localizada.");}
    }
    void release(String op)throws Exception {
        try{settle(op,false);}
        catch(NoReservation absent){
            // A primeira solicitação pode ainda estar em trânsito.
            Thread.sleep(1500);
            try{settle(op,false);}catch(NoReservation again){return;}
        }
    }
    private boolean blocks;
    @Override public boolean supportsBlocks(){return blocks;}
    @Override public int reserveBlock(String id,int count)throws Exception {
        JSONObject r=api("reserve",id,count);
        if(!r.optBoolean("ok")||!(r.opt("reserved") instanceof Number))throw new CopyJob.Pause("Confira a reserva.");
        return r.getInt("reserved");
    }
    @Override public void finishBlock(String id,int count)throws Exception {
        if(count==0){settle(id,false);return;}
        JSONObject r=api("commit",id,count);
        if(!r.optBoolean("ok")||r.optInt("chargedPhotos")!=count)throw new CopyJob.Pause("Confira o saldo do lote.");
    }
    boolean authorize() throws Exception {
        JSONObject s=api("status",null);
        blocks=s.optInt("blockSize")==10 && !s.optBoolean("unlimited") && !service.getPackageName().endsWith(".pro");
        return CopyJob.authorizedPro(service.getPackageName().endsWith(".pro"),
            job.getString("account"),s);
    }
    @Override public boolean reserve(String op) throws Exception {
        JSONObject r=api("reserve",op);
        if(!r.getBoolean("ok"))throw new IOException();
        if(r.optBoolean("unlimited"))return false;
        if(!r.optBoolean("reserved"))throw new IOException();
        if(service.getPackageName().endsWith(".pro")){
            settle(op,false);
            throw new CopyJob.Pause("Confira a licença Pro.");
        }
        return true;
    }
    @Override public void settle(String op,boolean commit) throws Exception {
        JSONObject r=api(commit?"commit":"cancel",op);
        if(!r.optBoolean("ok") || !(commit?r.optInt("chargedPhotos")==1:r.optBoolean("cancelled")))throw new IOException();
    }

    // Mesma seleção do original usada por PhotoKairosSAFPlugin.beginReadFile.
    // O provedor pode ocultar GPS na leitura de uma URI de documento normal.
    private InputStream readBack(Uri uri) throws IOException {
        ContentResolver resolver=service.getContentResolver();
        Uri read=uri;
        if(Build.VERSION.SDK_INT>=29 && ContentResolver.SCHEME_CONTENT.equals(uri.getScheme())){
            boolean granted=service.checkSelfPermission(android.Manifest.permission.ACCESS_MEDIA_LOCATION)
                ==PackageManager.PERMISSION_GRANTED;
            try{
                Uri media=MediaStore.AUTHORITY.equals(uri.getAuthority())?uri:MediaStore.getMediaUri(service,uri);
                if(media!=null)read=granted?MediaStore.setRequireOriginal(media):media;
            }catch(RuntimeException unsupported){read=uri;}
        }
        try{return resolver.openInputStream(read);}
        catch(SecurityException|UnsupportedOperationException denied){
            if(uri.equals(read))throw denied;
            return resolver.openInputStream(uri);
        }
    }

    private DocumentFile folder(String path) throws Exception {
        DocumentFile dir=DocumentFile.fromTreeUri(service,Uri.parse(job.getString("tree")));
        if(dir==null || !dir.canWrite())throw new CopyJob.Pause("Acesso à pasta indisponível. Confira as permissões.");
        for(String part:path.split("/")){
            if(part.isEmpty())continue;
            if(part.equals(".")||part.equals(".."))throw new IOException();
            DocumentFile child=dir.findFile(part);
            if(child==null)child=dir.createDirectory(part);
            if(child==null || !child.isDirectory())throw new IOException();
            dir=child;
        }
        return dir;
    }
    // Persistir o nome antes da criação e a URI antes de abrir o fluxo. Nunca
    // substituir um arquivo encontrado apenas pelo nome em uma recuperação.
    @Override public void write(JSONObject row,int i) throws Exception {
        File input=store.file(i);
        String hash=row.getString("hash");
        if(!hash.equals(CopyStore.fingerprint(new FileInputStream(input))))throw new CopyJob.Pause("Cópia temporária inválida.");
        String path=row.getString("folder"), name=row.getString("output");
        DocumentFile dir=folder(path);
        ContentResolver resolver=service.getContentResolver();
        DocumentFile target;
        if(!row.has("uri")){
            String candidate=row.optString("candidate",name);
            if(row.has("candidate")){
                if(dir.findFile(candidate)!=null)throw new CopyJob.Pause("Destino ambíguo após interrupção. Confira a pasta.");
            }else{
                int dot=name.lastIndexOf('.');
                for(int n=2;dir.findFile(candidate)!=null;n++){
                    if(n>10000)throw new IOException();
                    candidate=dot>0?name.substring(0,dot)+"_"+n+name.substring(dot):name+"_"+n;
                }
                row.put("candidate",candidate);
                persist(job);
            }
            target=dir.createFile(row.getString("mime"),candidate);
            if(target==null)throw new IOException();
            row.put("uri",target.getUri().toString());
            String actual=target.getName();
            row.put("savedAs",(path.isEmpty()?"":path+"/")+(actual==null?candidate:actual));
            persist(job);
        }else{
            target=dir.findFile(new File(row.getString("savedAs")).getName());
            if(target==null || !target.getUri().toString().equals(row.getString("uri")))
                throw new CopyJob.Pause("O arquivo mudou de local. Confira a pasta de destino.");
            if(hash.equals(CopyStore.fingerprint(readBack(target.getUri()))))return;
            // Se a escrita foi interrompida, só reconstruir um prefixo comprovado.
            try(InputStream partial=readBack(target.getUri());InputStream src=new BufferedInputStream(new FileInputStream(input))){
                byte[] buf=new byte[65536];
                for(int n;(n=partial.read(buf))!=-1;)for(int k=0;k<n;k++)
                    if(src.read()!=(buf[k]&255))throw new CopyJob.Pause("A cópia foi alterada. Arquivo preservado.");
            }
        }
        try(InputStream in=new FileInputStream(input);OutputStream out=resolver.openOutputStream(target.getUri(),"rwt")){
            if(out==null)throw new IOException();
            byte[] buf=new byte[131072];
            for(int n;(n=in.read(buf))!=-1;)out.write(buf,0,n);
            out.flush();
        }
        progress(i,job.getJSONArray("rows").length(),"Conferindo a cópia",name);
        if(!hash.equals(CopyStore.fingerprint(readBack(target.getUri()))))
            throw new CopyJob.Pause("Não foi possível confirmar a integridade da cópia.");
    }
}
