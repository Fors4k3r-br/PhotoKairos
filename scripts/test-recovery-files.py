"""Run with Python 3, JDK 21 on PATH and org.json JAR as first argument."""
from pathlib import Path
import os, subprocess, sys, tempfile

root = Path(__file__).resolve().parents[1]
io = (root/'android-copies/CopyIO.java').read_text(encoding='utf8')
# Exercise the shipping writer with a filesystem-backed DocumentFile double.
writer = io[io.index('    static void trace('):]
source = r'''
package br.com.photokairos.copies;
import org.json.*;
import java.io.*;
import java.nio.file.*;
import java.security.MessageDigest;
import java.util.*;

public class RecoveryFiles extends BlockJobTest {
    File base,input;
    JSONObject job;
    String mode;
    boolean crashed;
    int writes;
    static class CopyStore {
        static String fingerprint(InputStream in)throws Exception{
            try(in){return Base64.getEncoder().encodeToString(
                MessageDigest.getInstance("SHA-256").digest(in.readAllBytes()));}
        }
    }
    RecoveryFiles service=this,store=this;
    File file(int i){return input;}
    DocumentFile folder(String path){return new DocumentFile(base);}
    InputStream readBack(File f)throws Exception{return new FileInputStream(f);}
    ContentResolver getContentResolver(){return new ContentResolver();}
    class ContentResolver {
        OutputStream openOutputStream(File f,String flags)throws Exception{
            writes++;
            if(!crashed && f.getName().equals("16.jpg")){
                crashed=true;
                if(mode.equals("prefix"))Files.writeString(f.toPath(),"im");
                if(mode.equals("changed"))Files.writeString(f.toPath(),"other");
                if(mode.equals("complete"))Files.writeString(f.toPath(),"image");
                throw new Crash();
            }
            return new FileOutputStream(f);
        }
    }
    class DocumentFile {
        File f;
        DocumentFile(File f){this.f=f;}
        File getUri(){return f;}
        String getName(){return f.getName();}
        boolean isFile(){return f.isFile();}
        boolean canWrite(){return f.canWrite();}
        long length(){return f.length();}
        DocumentFile findFile(String name){
            File p=new File(f,name);
            return p.exists()?new DocumentFile(p):null;
        }
        DocumentFile createFile(String type,String name)throws Exception{
            File p=new File(f,name);
            assert p.createNewFile();
            if(!crashed && name.equals("16.jpg") && mode.startsWith("unknown")){
                crashed=true;
                if(mode.equals("unknown-full"))Files.writeString(p.toPath(),"image");
                if(mode.equals("unknown-prefix"))Files.writeString(p.toPath(),"im");
                throw new Crash();
            }
            return new DocumentFile(p);
        }
    }
    void test(String scenario,boolean pro)throws Exception{
        mode=scenario;
        base=Files.createTempDirectory(Path.of("."),"dest").toFile();
        input=new File("input");
        Files.writeString(input.toPath(),"image");
        String hash=CopyStore.fingerprint(new FileInputStream(input));
        JSONArray rows=new JSONArray();
        for(int n=1;n<=50;n++)rows.put(new JSONObject().put("folder","").put("output",n+".jpg")
            .put("hash",hash).put("mime","image/jpeg"));
        job=new JSONObject().put("allow",50).put("rows",rows);
        try{new CopyJob(job,this).execute(pro);throw new AssertionError();}
        catch(Crash stop){
            job=new JSONObject(disk);
            assert job.getJSONArray("rows").getJSONObject(14).getBoolean("verified");
            new CopyJob(job,this).execute(pro);
        }
        assert job.getString("state").equals("done");
        assert used==(pro?0:50) && holds.isEmpty() && reserves==(pro?0:6):used+" "+requests+" "+holds;
        Set<String> paths=new HashSet<>();
        for(int n=0;n<50;n++){
            JSONObject row=job.getJSONArray("rows").getJSONObject(n);
            assert row.getBoolean("ok") && paths.add(row.getString("savedAs"));
            assert Files.readString(new File(base,row.getString("savedAs")).toPath()).equals("image");
        }
        if(mode.equals("complete"))assert writes==50;
        if(mode.equals("unknown-full"))assert writes==49;
        String preserved=switch(mode){
            case "unknown-empty" -> "";
            case "unknown-prefix" -> "im";
            case "changed" -> "other";
            default -> null;
        };
        assert base.list().length==(preserved==null?50:51);
        if(preserved!=null){
            assert paths.contains("16_2.jpg");
            assert Files.readString(new File(base,"16.jpg").toPath()).equals(preserved);
        }
        assert job.getJSONArray("recoveryEvents").getJSONObject(0).getInt("photo")==16;
        System.out.println((pro?"Pro ":"Free ")+mode+" OK");
    }
    public static void main(String[] args)throws Exception{
        for(boolean pro:new boolean[]{false,true})
            for(String mode:new String[]{"unknown-empty","unknown-prefix","unknown-full","empty","prefix","changed","complete"})
                new RecoveryFiles().test(mode,pro);
    }
''' + writer
jar = str(Path(sys.argv[1]).resolve())
with tempfile.TemporaryDirectory() as tmp:
    (Path(tmp)/'RecoveryFiles.java').write_text(source,encoding='utf8')
    subprocess.run(['javac','-encoding','UTF-8','-cp',jar,'-d',tmp,root/'android-copies/CopyJob.java',
        root/'scripts/BlockJobTest.java','RecoveryFiles.java'],cwd=tmp,check=True)
    subprocess.run(['java','-ea','-cp',jar+os.pathsep+tmp,'br.com.photokairos.copies.RecoveryFiles'],cwd=tmp,check=True)
