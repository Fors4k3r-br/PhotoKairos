package br.com.photokairos.copies;

import java.io.IOException;
import java.util.*;
import org.json.*;

// Executa a fila usada pelo serviço com um provedor e um servidor idempotentes.
public final class CopyJobTest implements CopyJob.Port {
    String disk,crash;
    boolean cancel,pro;
    int saves;
    Clock network;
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
    final Set<String> pendingReleases=new HashSet<>();
    public void queueRelease(String op){
        assert !charged.contains(op);
        pendingReleases.add(op);
    }
    void reconnect(){
        for(String op:pendingReleases)held.remove(op);
        pendingReleases.clear();
    }
    public boolean reserve(String op)throws Exception {
        if(pro)throw new AssertionError("Consulta por foto no Pro");
        if(crash.equals("limit"))throw new CopyJob.Limit();
        if(network!=null && files.size()==5){
            return network.retry.call(false,()->{
                held.add(op);
                if(++network.attempts<8)throw new IOException();
                return true;
            });
        }
        held.add(op);
        fail("reserve");
        if(crash.equals("cancel"))cancel=true;
        return true;
    }
    public void settle(String op,boolean commit)throws Exception {
        if(crash.equals("expiry")){crash="";held.remove(op);throw new CopyJob.Limit();}
        if(network!=null && files.size()==6){
            network.retry.call(true,()->{
                assert held.remove(op)||charged.contains(op);
                assert commit;
                charged.add(op);
                if(++network.attempts<11)throw new IOException();
                return true;
            });
            return;
        }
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
    void run()throws Exception {new CopyJob(new JSONObject(disk),this).execute(pro);}
    void complete()throws Exception {
        run();
        assert files.size()==30 && held.isEmpty() && charged.size()==(pro?0:30);
        assert new JSONObject(disk).getString("state").equals("done");
    }
    static final class Clock implements CopyRetry.Monitor {
        long time=5000;
        boolean stop,stopDuringSleep,waiting;
        int attempts;
        final CopyRetry retry=new CopyRetry(this);
        public long now(){return time;}
        public boolean stopRequested(){return stop;}
        public void showWait(boolean server){waiting=true;}
        public void sleepFor(long delay){
            assert waiting && delay<=10000;
            time+=delay;
            assert retry.active(time)==5000;
            if(stopDuringSleep)stop=true;
        }
        public void restored(){waiting=false;}
    }

    static void testNetwork() throws Exception {
        JSONObject account=new JSONObject().put("accountId","A").put("unlimited",true);
        assert CopyJob.authorizedPro(true,"A",account);
        assert !CopyJob.authorizedPro(false,"A",account);
        try{CopyJob.authorizedPro(true,"B",account);throw new AssertionError();}
        catch(CopyJob.Pause expected){}
        account.put("unlimited",false);
        try{CopyJob.authorizedPro(true,"A",account);throw new AssertionError();}
        catch(CopyJob.Pause expected){}

        for(boolean receipt:List.of(true,false)){
            Clock c=new Clock();
            c.stopDuringSleep=true;
            try{
                c.retry.call(receipt,()->{
                    if(++c.attempts==1)throw new IOException();
                    return true;
                });
                assert receipt && c.attempts==2;
            }catch(CopyRetry.Cancelled expected){assert !receipt && c.attempts==1;}
            assert !c.waiting;
        }
        CopyJobTest batch=new CopyJobTest("",30);
        batch.network=new Clock();
        batch.complete();
        assert batch.network.attempts==11 && batch.charged.size()==30;
        CopyJobTest stopped=new CopyJobTest("",30);
        stopped.network=new Clock();
        stopped.network.stopDuringSleep=true;
        CopyJob job=new CopyJob(new JSONObject(stopped.disk),stopped);
        try{job.execute(false);throw new AssertionError();}
        catch(CopyRetry.Cancelled expected){job.cancelRemaining();}
        assert stopped.held.size()==1 && stopped.held.equals(stopped.pendingReleases);
        stopped.reconnect();
        assert stopped.held.isEmpty();
        JSONObject row=new JSONObject().put("op","x");
        assert CopyJob.releasable(row);
        for(String key:List.of("ok","verified","uri","candidate","error")){
            assert !CopyJob.releasable(new JSONObject(row.toString()).put(key,true));
        }
        assert !CopyJob.releasable(row.put("held",false));
        assert stopped.files.size()==5 && stopped.charged.size()==5;
        assert new JSONObject(stopped.disk).getString("state").equals("cancelled");
        Clock outage=new Clock();
        try{outage.retry.call(false,()->{throw new CopyRetry.Busy();});throw new AssertionError();}
        catch(CopyJob.Pause expected){assert outage.time>=5000+CopyRetry.MAX_WAIT;}
        assert !outage.waiting;
        Clock denied=new Clock();
        try{denied.retry.call(false,()->{throw new CopyJob.Limit();});throw new AssertionError();}
        catch(CopyJob.Limit expected){assert denied.time==5000;}

        // O servidor já debitou a foto, mas a resposta só chega depois da reconexão.
        Clock c=new Clock();
        Set<String> receipts=new HashSet<>();
        String op=UUID.randomUUID().toString();
        int count=c.retry.call(true,()->{
            receipts.add(op);
            if(++c.attempts<8)throw new IOException();
            return receipts.size();
        });
        assert c.time>35000 && count==1 && !c.waiting;
        assert c.retry.active(c.time+2000)==7000;
        System.out.println("OK reconexão, relógio, recibos, cancelamento, limite de espera e licença");
    }

    public static void main(String[] args)throws Exception {
        testNetwork();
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
                assert test.pendingReleases.size()==1;
                test.reconnect();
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
