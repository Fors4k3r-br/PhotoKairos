package br.com.photokairos.copies;

import java.io.IOException;

// O serviço mantém a mesma operação. Nunca repetir uma escrita SAF por falha HTTP.
final class CopyRetry {
    interface Request<T> { T send() throws Exception; }
    interface Monitor {
        long now();
        boolean stopRequested();
        void showWait(boolean server);
        void sleepFor(long ms) throws InterruptedException;
        void restored();
        default long version(){return 0;}
        default boolean offline(){return false;}
        default void log(String type,String action){}
        default void sleepFor(long ms,long generation,boolean mustSettle)throws InterruptedException {sleepFor(ms);}
    }
    static final class Busy extends IOException {}
    static final class Cancelled extends Exception {}
    static final long MAX_WAIT = 10 * 60_000L;
    final Monitor monitor;
    private long pausedAt=-1, excluded;
    CopyRetry(Monitor monitor){this.monitor=monitor;}

    synchronized long active(long now){
        return (pausedAt<0 ? now : pausedAt)-excluded;
    }
    private synchronized void pause(long at){pausedAt=at;}
    private synchronized void resume(){
        excluded+=monitor.now()-pausedAt;
        pausedAt=-1;
    }

    <T> T call(boolean mustSettle, Request<T> request) throws Exception {
        return call("",mustSettle,request);
    }
    <T> T call(String action,boolean mustSettle, Request<T> request) throws Exception {
        long start=monitor.now(), delay=1000;
        boolean waiting=false, attempted=false;
        try {
            while(true){
                if(!mustSettle && monitor.stopRequested())throw new Cancelled();
                long left=MAX_WAIT-(monitor.now()-start);
                if(left<=0)throw timeout(action);
                long generation=monitor.version();
                if(monitor.offline()){
                    if(!waiting){
                        pause(monitor.now());waiting=true;
                        monitor.log("waiting",action);
                    }
                    monitor.showWait(false);
                    // O prazo apenas revalida o estado local caso o Android omita o evento.
                    monitor.sleepFor(Math.min(left,10000),generation,mustSettle);
                    delay=1000;
                    continue;
                }
                if(attempted)monitor.log("retry",action);
                attempted=true;
                monitor.log("attempt",action);
                try {
                    T receipt=request.send();
                    monitor.log("success",action);
                    return receipt;
                }catch(CopyJob.Limit | CopyJob.Pause | javax.net.ssl.SSLHandshakeException permanent){
                    monitor.log("rejected",action);throw permanent;
                }catch(IOException transientError){
                    boolean busy=transientError instanceof Busy;
                    monitor.log(busy?"busy":"failure",action);
                    if(!mustSettle && monitor.stopRequested())throw new Cancelled();
                    left=MAX_WAIT-(monitor.now()-start);
                    if(left<=0)throw timeout(action);
                    if(!waiting){
                        pause(start);waiting=true;
                        monitor.log("waiting",action);
                    }
                    monitor.showWait(busy);
                    if(!monitor.offline()){
                        monitor.sleepFor(Math.min(left,delay),generation,mustSettle);
                        delay=Math.min(delay*2,10000L);
                    }
                }
            }
        }finally{
            if(waiting){resume();monitor.log("waitEnded",action);monitor.restored();}
        }
    }
    private CopyJob.Pause timeout(String action){
        monitor.log("timeout",action);
        return new CopyJob.Pause("Sem resposta por 10 minutos. Confira a conexão e retome o lote.");
    }
}
