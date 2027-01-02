package br.com.photokairos.copies;

import android.content.Context;
import android.content.SharedPreferences;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

// Separado de CopyStore.clear(). Nenhum token, arquivo ou metadado da foto.
final class CopyReleases {
    private final SharedPreferences prefs;
    private final String prefix;
    private final String revision;
    CopyReleases(Context context,String account){
        if(account==null || account.isEmpty())throw new IllegalArgumentException();
        prefs=context.getSharedPreferences("copy_releases_v1",Context.MODE_PRIVATE);
        prefix="API_BASE/"+account+"/";
        revision="released:"+prefix;
    }
    void enqueue(String id)throws IOException{enqueue(id,1);}
    void enqueue(String id,int photos)throws IOException{
        if(photos<1||photos>10)throw new IOException();
        if(!id.equals(UUID.fromString(id).toString()))throw new IOException();
        if(!prefs.edit().putLong(prefix+id,System.currentTimeMillis()).putInt("count:"+prefix+id,photos).commit())throw new IOException();
    }
    void remove(String id)throws IOException{
        if(!id.equals(UUID.fromString(id).toString()))throw new IOException();
        if(!prefs.edit().remove(prefix+id).remove("count:"+prefix+id).putLong(revision,System.currentTimeMillis()).commit())throw new IOException();
    }
    int count(String id){return prefs.getInt("count:"+prefix+id,1);}
    boolean recent(){return System.currentTimeMillis()-prefs.getLong(revision,0)<30000L;}
    void clear()throws IOException{
        for(String op:pending())remove(op);
        prefs.edit().remove(revision).apply();
    }
    List<String> pending(){
        List<String> result=new ArrayList<>();
        for(Map.Entry<String,?> entry:prefs.getAll().entrySet()){
            String key=entry.getKey();
            if(!key.startsWith(prefix))continue;
            // Margem sobre os 15 minutos da reserva. O saldo sempre vem do servidor.
            if(System.currentTimeMillis()-(Long)entry.getValue()>20*60_000L)
                prefs.edit().remove(key).remove("count:"+key).apply();
            else result.add(key.substring(prefix.length()));
        }
        return result;
    }
}
