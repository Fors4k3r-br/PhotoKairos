package br.com.photokairos.copies;
import org.json.*;
import java.util.*;
import java.io.IOException;

// Interrompe a fila antes/depois da persistência, da escrita e dos recibos.
public class BlockJobTest implements CopyJob.Port {
    static class Crash extends Error {}
    int fault=-1,tick,limit=999,cancelAt=999,failAt=999,throwAt=999,used,reserves;
    boolean cancelOnReserve;
    String disk;
    JSONObject current;
    Map<String,Integer> holds=new HashMap<>(), receipts=new HashMap<>();
    Set<Integer> files=new HashSet<>();
    List<Integer> requests=new ArrayList<>();
    void point(){if(++tick==fault)throw new Crash();}
    public void persist(JSONObject j){point();current=j;disk=j.toString();point();}
    public void progress(int i,int total,String s,String name){}
    public boolean supportsBlocks(){return true;}
    public boolean reserve(String id){throw new AssertionError();}
    public void settle(String id,boolean ok){throw new AssertionError();}
    public void remove(int i){}
    public void queueRelease(String id){holds.remove(id);}
    public boolean cancelled(){return files.size()>=cancelAt || cancelOnReserve&&reserves>0;}
    public int reserveBlock(String id,int count)throws Exception{
        point();
        assert count>0&&count<=10&&!receipts.containsKey(id);
        if(!holds.containsKey(id)){
            assert holds.isEmpty();
            if(++reserves==failAt)throw new IOException();
            if(limit<=used)throw new CopyJob.Limit();
            requests.add(count);
            holds.put(id,Math.min(count,limit-used));
        }
        point();
        return holds.get(id);
    }
    public void finishBlock(String id,int saved){
        point();
        if(receipts.containsKey(id)){assert receipts.get(id)==saved;return;}
        assert holds.remove(id)>=saved;
        receipts.put(id,saved);used+=saved;
        point();
    }
    public void write(JSONObject row,int index)throws Exception{
        point();
        assert holds.size()==1;
        if(index==throwAt)throw new IOException();
        if(!row.has("uri")){
            assert !files.contains(index);
            row.put("uri","test:"+index);
            persist(current);
        }
        if(!files.add(index))assert row.getString("uri").equals("test:"+index);
        point();
    }
    JSONObject run(int size)throws Exception{
        JSONArray rows=new JSONArray();
        for(int i=0;i<size;i++)rows.put(new JSONObject().put("output",i+".jpg"));
        disk=new JSONObject().put("allow",size).put("rows",rows).toString();
        while(true){
            JSONObject job=new JSONObject(disk);current=job;
            if(job.optString("state").equals("done"))return job;
            try{new CopyJob(job,this).execute(false);return job;}
            catch(Crash c){fault=-1;}
        }
    }
    void check(int n){assert files.size()==n && used==n && holds.isEmpty();}
    public static void main(String[]args)throws Exception{
        for(int n:new int[]{32,50,100}){
            BlockJobTest t=new BlockJobTest();
            assert t.run(n).getString("state").equals("done");
            t.check(n);assert t.reserves==(n+9)/10 && t.receipts.size()==t.reserves;
            System.out.println(n+" fotos "+t.requests+" commits "+t.receipts.size());
        }
        BlockJobTest base=new BlockJobTest();base.run(13);
        for(int f=1;f<=base.tick;f++){
            BlockJobTest t=new BlockJobTest();t.fault=f;t.run(13);t.check(13);
        }
        BlockJobTest t=new BlockJobTest();t.limit=15;
        assert t.run(32).getString("reason").contains("15 de 32");t.check(15);
        t=new BlockJobTest();t.cancelAt=13;
        assert t.run(32).getString("state").equals("cancelled");t.check(13);
        t=new BlockJobTest();t.cancelOnReserve=true;t.run(32);t.check(0);
        t=new BlockJobTest();t.failAt=3;
        try{t.run(32);throw new AssertionError();}catch(IOException ok){t.check(20);}
        t=new BlockJobTest();t.throwAt=4;
        try{t.run(32);throw new AssertionError();}catch(IOException ok){t.check(4);}
        System.out.println("OK blocos Java, "+base.tick+" interrupções, saldo parcial, cancelamento e falhas");
    }
}
