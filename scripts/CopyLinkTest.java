package br.com.photokairos.copies;

import java.io.IOException;
import java.net.HttpURLConnection;
import java.util.*;
import java.util.concurrent.*;
import org.json.*;

// Relógio controlado para testar a fila sem acesso à rede ou ao Android.
public final class CopyLinkTest implements CopyRetry.Monitor {
    final CopyRetry retry=new CopyRetry(this);
    final CopyLink link=new CopyLink(0,null);
    long clock, validation=Long.MAX_VALUE;
    boolean cancel, cancelOnWait, waiting;
    int calls;
    final List<Long> sleeps=new ArrayList<>();
    public long now(){return clock;}
    public long version(){return link.version();}
    public boolean offline(){return link.offline();}
    public boolean stopRequested(){return cancel;}
    public void showWait(boolean server){waiting=true;}
    public void restored(){waiting=false;}
    public void log(String event,String action){link.log(event,action,clock);}
    public void sleepFor(long ms){
        assert waiting;
        sleeps.add(ms);
        if(cancelOnWait)cancel=true;
        if(clock<validation && clock+ms>=validation){
            clock=validation;
            link.change("validated","mobile",clock);
        }else clock+=ms;
    }
    JSONObject event(String name)throws Exception{
        JSONArray events=link.snapshot(clock).getJSONArray("events");
        for(int i=0;i<events.length();i++)
            if(events.getJSONObject(i).getString("event").equals(name))return events.getJSONObject(i);
        throw new AssertionError(name);
    }
    void offlineStart(String action)throws Exception{
        link.change("offline","unknown",clock);
        validation=50321;
        retry.call(action,action.equals("commit"),()->{
            assert !offline() && clock==validation;
            calls++;clock+=310;return true;
        });
        assert calls==1&&!waiting;
        assert event("attempt").getLong("sinceValidationMs")==0;
        assert event("success").getLong("durationMs")==310;
        JSONObject s=link.snapshot(clock);
        assert s.getLong("offlineMs")==50321&&s.getInt("retries")==0;
        assert s.getLong("waitMs")==50631;
        assert new CopyLink(0,s).snapshot(0).getLong("waitMs")==50631;
    }
    void lostReceipt()throws Exception{
        link.change("validated","wifi",0);
        Set<String> ledger=new HashSet<>();
        String id=UUID.randomUUID().toString();
        retry.call("commit",true,()->{
            ledger.add(id);
            if(++calls==1){
                link.change("offline","unknown",clock+=300);
                link.change("unvalidated","mobile",clock+=100);
                validation=4333;
                cancelOnWait=true;
                throw new IOException();
            }
            assert clock==validation&&cancel;return true;
        });
        JSONObject report=link.snapshot(clock);
        assert calls==2&&ledger.size()==1&&report.getInt("retries")==1;
        assert !report.toString().contains(id)&&!waiting;
    }
    void outage()throws Exception{
        link.change("unvalidated","wifi",clock);
        try{retry.call("reserve",false,()->{throw new AssertionError();});throw new AssertionError();}
        catch(CopyJob.Pause pause){assert clock==CopyRetry.MAX_WAIT&&!waiting;}
        event("timeout");
    }
    void cancellation()throws Exception{
        link.change("offline","unknown",0);
        cancelOnWait=true;
        try{retry.call("reserve",false,()->{throw new AssertionError();});throw new AssertionError();}
        catch(CopyRetry.Cancelled expected){assert !waiting&&sleeps.size()==1;}
    }
    void fallback()throws Exception{
        retry.call("status",false,()->{if(++calls<7)throw new CopyRetry.Busy();return true;});
        assert sleeps.equals(List.of(1000L,2000L,4000L,8000L,10000L,10000L));
        for(int i=0;i<200;i++)link.log("attempt","status",clock++);
        assert link.snapshot(clock).getJSONArray("events").length()==96;
    }
    void wake()throws Exception{
        link.change("offline","unknown",0);
        CountDownLatch ready=new CountDownLatch(1),disconnected=new CountDownLatch(1);
        FutureTask<Boolean> worker=new FutureTask<>(()->{
            synchronized(link){
                ready.countDown();
                while(link.offline())link.wait();
                return !link.offline();
            }
        });
        Thread thread=new Thread(worker);thread.setDaemon(true);thread.start();
        assert ready.await(2,TimeUnit.SECONDS);
        link.change("unvalidated","wifi",1);
        assert link.offline();
        link.change("validated","wifi",2);
        assert worker.get(2,TimeUnit.SECONDS);
        HttpURLConnection c=new HttpURLConnection(null){
            public void connect(){}
            public boolean usingProxy(){return false;}
            public void disconnect(){disconnected.countDown();}
        };
        assert link.begin(c);
        long version=link.version();
        link.change("validated","wifi",3);
        assert link.version()==version;
        link.change("offline","unknown",4);
        assert disconnected.await(2,TimeUnit.SECONDS)&&!link.begin(c);
        link.close();link.change("validated","wifi",5);
        assert !link.begin(c);
    }
    public static void main(String[]args)throws Exception{
        for(String action:List.of("status","reserve","commit"))new CopyLinkTest().offlineStart(action);
        new CopyLinkTest().lostReceipt();
        new CopyLinkTest().outage();
        new CopyLinkTest().cancellation();
        new CopyLinkTest().fallback();
        new CopyLinkTest().wake();
        System.out.println("OK: rede ausente, validação, recibo, prazo, cancelamento, espera progressiva, sinal, desconexão e diagnóstico");
    }
}
