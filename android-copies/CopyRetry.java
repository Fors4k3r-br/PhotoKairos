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
        long start=monitor.now(), delay=1000;
        boolean waiting=false;
        try {
            while(true){
                if(waiting && !mustSettle && monitor.stopRequested())throw new Cancelled();
                if(waiting && monitor.now()-start>=MAX_WAIT)
                    throw new CopyJob.Pause("Sem resposta por 10 minutos. Confira a conexão e retome o lote.");
                try {return request.send();}
                catch(CopyJob.Limit | CopyJob.Pause | javax.net.ssl.SSLHandshakeException permanent){
                    throw permanent;
                }catch(IOException transientError){
                    if(!mustSettle && monitor.stopRequested())throw new Cancelled();
                    long left=MAX_WAIT-(monitor.now()-start);
                    if(left<=0)throw new CopyJob.Pause("Sem resposta por 10 minutos. Confira a conexão e retome o lote.");
                    if(!waiting){pause(start);waiting=true;}
                    monitor.showWait(transientError instanceof Busy);
                    monitor.sleepFor(Math.min(left,delay));
                    delay=Math.min(delay*2,10000L);
                }
            }
        }finally{
            if(waiting){resume();monitor.restored();}
        }
    }
}
