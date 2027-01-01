package br.com.photokairos.copies;

import java.io.IOException;
import java.util.*;
import org.json.*;

// Executa a fila usada pelo serviço com um provedor e um servidor idempotentes.
public final class CopyJobTest implements CopyJob.Port {
    String disk,crash;
    boolean cancel,pro;
    int saves;
    Set<String> files=new HashSet<>(),charged=new HashSet<>(),held=new HashSet<>();
    CopyJobTest(String crash,int allow){
        this.crash=crash;
        JSONArray rows=new JSONArray();
        for(int i=0;i<30;i++)rows.put(new JSONObject().put("output",i+".jpg"));
        disk=new JSONObject().put("allow",allow).put("rows",rows).toString();
    }
    void fail(String at) throws IOException {
        if(at.equals(crash)){crash="";throw new IOException("process lost");}
    }
    public void persist(JSONObject value)throws Exception {
        disk=value.toString();
        fail("checkpoint"+(++saves));
    }
    public boolean reserve(String op)throws Exception {
        if(pro)return false;
        if(crash.equals("limit"))throw new CopyJob.Limit();
        held.add(op);
        fail("reserve");
        if(crash.equals("cancel"))cancel=true;
        return true;
    }
    public void settle(String op,boolean commit)throws Exception {
        if(crash.equals("expiry")){crash="";held.remove(op);throw new CopyJob.Limit();}
        assert held.remove(op)||charged.contains(op);
        if(commit)charged.add(op);
        fail("commit");
    }
    public void write(JSONObject row,int index)throws Exception {
        if(index==17)fail("17");
        if(!row.has("uri")){
            assert files.add(row.getString("output"));
            row.put("uri","saved");
            JSONObject obj=new JSONObject(disk);
            obj.getJSONArray("rows").put(index,row);
            disk=obj.toString();
        }
        fail("write");
    }
    public void remove(int i){}
    public void progress(int i,int n,String stage,String name){}
    public boolean cancelled(){return cancel;}
    void run()throws Exception {new CopyJob(new JSONObject(disk),this).execute();}
    void complete()throws Exception {
        run();
        assert files.size()==30 && held.isEmpty() && charged.size()==(pro?0:30);
        assert new JSONObject(disk).getString("state").equals("done");
    }
    public static void main(String[] args)throws Exception {
        List<String> faults=new ArrayList<>(List.of("reserve","write","commit","17"));
        for(int i=1;i<=122;i++)faults.add("checkpoint"+i);
        for(String at:faults){
            CopyJobTest test=new CopyJobTest(at,30);
            try{test.run();}catch(IOException expected){}
            if(at.equals("17"))assert test.files.size()==17;
            test.complete();
        }
        for(String mode:List.of("cancel","expiry","limit","partial","pro")){
            CopyJobTest test=new CopyJobTest(mode,mode.equals("partial")?10:30);
            test.pro=mode.equals("pro");
            test.run();
            JSONObject state=new JSONObject(test.disk);
            if(mode.equals("cancel")){
                assert state.getString("state").equals("cancelled") && test.held.isEmpty() && test.files.isEmpty();
                continue;
            }
            if(!test.pro)assert state.getString("state").equals("pending");
            if(mode.equals("partial"))assert test.files.size()==10 && test.charged.size()==10;
            test.disk=state.put("allow",30).toString();
            test.crash="";
            test.complete();
        }
        System.out.println("OK fila Java: 126 falhas simuladas, limite, cancelamento, expiração, Pro e retomada parcial");
    }
}
