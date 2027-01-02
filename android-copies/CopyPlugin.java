package br.com.photokairos.copies;

import android.Manifest;
import android.content.Intent;
import android.os.*;
import android.util.Base64;
import com.getcapacitor.*;
import com.getcapacitor.annotation.*;
import org.json.*;
import java.io.*;
import java.util.UUID;

@CapacitorPlugin(name="PhotoKairosCopies", permissions={
    @Permission(alias="notifications", strings={Manifest.permission.POST_NOTIFICATIONS})
})
public class CopyPlugin extends Plugin {
    private static volatile java.lang.ref.WeakReference<CopyPlugin> listener=new java.lang.ref.WeakReference<>(null);
    @Override public void load(){listener=new java.lang.ref.WeakReference<>(this);}
    static void creditsReleased(JSObject event){
        CopyPlugin plugin=listener.get();
        if(plugin!=null)plugin.notifyListeners("creditsReleased",event);
    }

    private final Handler main=new Handler(Looper.getMainLooper());
    private String preparing;
    private CopyStore store(){return new CopyStore(getContext());}

    @PluginMethod public void prepare(PluginCall call) {
        try {
            CopyStore db=store();
            JSONObject old=db.load();
            if(CopyService.busy() || (old!=null && !old.optString("state").matches("done|cancelled")))
                throw new IOException();
            db.clear();
            preparing=UUID.randomUUID().toString();
            JSObject result=new JSObject();
            result.put("id",preparing);
            call.resolve(result);
        } catch(Exception e){call.reject("Há um lote em andamento. Retome-o antes de iniciar outro.");}
    }
    @PluginMethod public void append(PluginCall call) {
        try {
            if(preparing==null || !preparing.equals(call.getString("id")))throw new IOException();
            File f=store().file(call.getInt("index",-1));
            long offset=call.getData().getLong("offset");
            if(offset!=f.length())throw new IOException();
            try(FileOutputStream out=new FileOutputStream(f,true)){
                out.write(Base64.decode(call.getString("chunk"),Base64.DEFAULT));
                if(call.getBoolean("last",false))out.getFD().sync();
            }
            call.resolve();
        }catch(Exception e){call.reject("Confira o espaço livre para preparar as cópias.");}
    }
    @PluginMethod public void seal(PluginCall call) {
        try {
            CopyStore db=store();
            if(preparing==null || !preparing.equals(call.getString("id")) || CopyService.busy())throw new IOException();
            JSONObject j=call.getData().getJSONObject("job");
            JSONArray rows=j.getJSONArray("rows");
            if(j.has("block")||rows.length()==0 || !j.getString("tree").startsWith("content://"))throw new IOException();
            for(int i=0;i<rows.length();i++){
                JSONObject row=rows.getJSONObject(i);
                if(row.has("op")||row.has("uri")||row.has("held")||row.has("verified"))throw new IOException();
                if(!row.has("error") && (row.getLong("size")<=0 || db.file(i).length()!=row.getLong("size")))throw new IOException();
            }
            db.save(j.put("id",preparing).put("state","ready").put("elapsed",0));
            preparing=null;
            call.resolve();
        }catch(Exception e){call.reject("Não foi possível confirmar a preparação do lote.");}
    }
    @PluginMethod public void discard(PluginCall call){
        try {
            if(CopyService.busy() && !CopyService.onlyReleasing())throw new IOException();
            JSONObject j=store().load();
            if(j!=null && (!j.getString("id").equals(call.getString("id")) ||
                    !j.getString("account").equals(call.getString("account"))))throw new IOException();
            if(j==null && preparing!=null && !preparing.equals(call.getString("id")))throw new IOException();
            preparing=null;
            store().clear();
            call.resolve();
        }catch(Exception e){call.reject("Não foi possível encerrar este lote.");}
    }
    @PluginMethod public void releases(PluginCall call){
        try {
            String account=call.getString("account","");
            CopyReleases store=new CopyReleases(getContext(),account);
            if(call.getBoolean("deleted",false)){
                store.clear();
            }else if(call.getString("confirmed")!=null)store.remove(call.getString("confirmed"));
            CopyService s=CopyService.current;
            JSObject reply=new JSObject();
            reply.put("active",s!=null && s.releasing && account.equals(s.account));
            java.util.List<String> ops=store.pending();
            int photos=0;
            for(String id:ops)photos+=store.count(id);
            reply.put("operations",new JSONArray(ops));
            reply.put("photos",photos);
            reply.put("recent",store.recent());
            call.resolve(reply);
        }catch(Exception e){call.reject("Não foi possível consultar as liberações.");}
    }

    // Antes de validar a conta, a interface recebe apenas a existência da fila.
    @PluginMethod public void hasPending(PluginCall call){
        try {
            JSONObject j=CopyService.busy()?null:store().load();
            boolean pending=j!=null && j.optString("state").matches("ready|running|interrupted")
                    && !CopyService.busy();
            JSObject reply=new JSObject();
            reply.put("pending",pending);
            call.resolve(reply);
        }catch(Exception error){call.reject("Não foi possível consultar a fila local.");}
    }

    @PluginMethod public void status(PluginCall call){
        try {
            JSObject reply=new JSObject();
            CopyService s=CopyService.current;
            if(s!=null && !s.releasing && s.account.equals(call.getString("account"))){
                reply.put("active",true);
                reply.put("authorized",s.authorized);
                reply.put("id",s.id);
                JSObject data=new JSObject(s.last.toString());
                data.put("elapsed",CopyService.time(s.elapsed()/1000));
                reply.put("progress",data);
            }else {
                JSONObject j=store().load();
                if(j!=null && j.getString("account").equals(call.getString("account"))) {
                    j.remove("tree");
                    j.remove("block");
                    JSONArray rows=j.getJSONArray("rows");
                    for(int i=0;i<rows.length();i++)
                        for(String key:new String[]{"uri","hash","op","held","candidate"})rows.getJSONObject(i).remove(key);
                    reply.put("job",j);
                } else if(j!=null)reply.put("other",true);
            }
            call.resolve(reply);
        }catch(Exception e){call.reject("Não foi possível consultar o lote salvo.");}
    }
    @PluginMethod public void cancel(PluginCall call){
        main.post(()->{
            CopyService s=CopyService.current;
            if(s!=null && s.id.equals(call.getString("id")))s.requestCancel();
            call.resolve();
        });
    }

    @PluginMethod public void start(PluginCall call) {
        if(Build.VERSION.SDK_INT>=33 && getPermissionState("notifications")==PermissionState.PROMPT)
            requestPermissionForAlias("notifications",call,"permissionResult");
        else permissionResult(call);
    }
    @PermissionCallback private void permissionResult(PluginCall call) {
        main.post(()->{
            if(CopyService.busy()){call.reject("Serviço ocupado.");return;}
            CopyService.pending=call;
            main.postDelayed(()->{
                if(CopyService.pending==call){
                    CopyService.pending=null;
                    call.reject("Serviço indisponível. Retome o lote.");
                }
            },10000);
            try {
                Intent intent=new Intent(getContext(),CopyService.class).putExtra("id",call.getString("id"));
                if(Build.VERSION.SDK_INT>=26)getContext().startForegroundService(intent);
                else getContext().startService(intent);
            } catch(RuntimeException e){
                CopyService.pending=null;
                call.reject("Abra o aplicativo para retomar o lote.");
            }
        });
    }
}
