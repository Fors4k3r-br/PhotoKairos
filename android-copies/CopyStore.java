package br.com.photokairos.copies;

import android.content.Context;
import android.util.AtomicFile;
import org.json.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import android.util.Base64;

final class CopyStore {
    final File dir;
    private final AtomicFile journal;
    CopyStore(Context c) {
        dir=new File(c.getNoBackupFilesDir(),"copies-v1");
        dir.mkdirs();
        journal=new AtomicFile(new File(dir,"job.json"));
    }
    File file(int i){return new File(dir,i+".bin");}
    JSONObject load() throws Exception {
        synchronized(CopyStore.class){
            try {return new JSONObject(new String(journal.readFully(),StandardCharsets.UTF_8));}
            catch(FileNotFoundException e){return null;}
        }
    }
    void save(JSONObject job) throws Exception {
        synchronized(CopyStore.class){
            FileOutputStream stream=journal.startWrite();
            try {
                stream.write(job.toString().getBytes(StandardCharsets.UTF_8));
                stream.getFD().sync();
                journal.finishWrite(stream);
            } catch(Exception e){journal.failWrite(stream);throw e;}
        }
    }
    void clear(){
        synchronized(CopyStore.class){
            journal.delete();
            File[] files=dir.listFiles();
            if(files!=null)for(File f:files)f.delete();
        }
    }
    static String fingerprint(InputStream input) throws Exception {
        if(input==null)throw new IOException();
        MessageDigest digest=MessageDigest.getInstance("SHA-256");
        try(InputStream in=input){
            byte[] buf=new byte[65536];
            for(int n;(n=in.read(buf))!=-1;)digest.update(buf,0,n);
        }
        return Base64.encodeToString(digest.digest(),Base64.NO_WRAP);
    }
}
