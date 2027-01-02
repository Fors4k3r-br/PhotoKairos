package br.com.photokairos.copies;

import android.app.*;
import android.content.*;
import android.content.pm.ServiceInfo;
import android.os.*;
import android.widget.RemoteViews;
import org.json.*;
import java.util.Locale;
import com.getcapacitor.PluginCall;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.JSObject;
import APP_NAMESPACE.R;

// Nenhuma referência à Activity, WebView ou ao plugin durante a execução.
public final class CopyService extends Service {
    static volatile CopyService current;
    static volatile PluginCall pending;
    static boolean onlyReleasing(){
        CopyService active=current;
        return active!=null && active.releasing;
    }
    static boolean busy(){return current!=null || pending!=null;}
    String id,account;
    volatile boolean stopping;
    private volatile boolean interrupted;
    volatile JSObject last=new JSObject();
    private volatile long started,base,refreshed;
    volatile CopyLink signal;
    private volatile CopyNetwork network;
    private volatile boolean waiting;
    volatile boolean authorized;
    volatile boolean releasing;
    private JSObject prior;
    final CopyRetry retry=new CopyRetry(new CopyRetry.Monitor(){
        public long now(){return SystemClock.elapsedRealtime();}
        public boolean stopRequested(){return stopping;}
        public void showWait(boolean server){
            if(!waiting)prior=last;
            waiting=true;
            JSObject p=new JSObject();
            p.put("label",prior.optString("label","Validando conta…"));
            p.put("file",prior.optString("file","—"));
            p.put("index",prior.optInt("index"));
            p.put("total",prior.optInt("total"));
            p.put("percent",prior.optInt("percent"));
            p.put("eta","Pausado");
            p.put("speed","Pausada");
            p.put("waiting",true);
            p.put("stage",stopping?"Aguardando conexão para confirmar a última operação…":server?"Aguardando resposta do servidor…":"Aguardando conexão com a internet…");
            last=p;
            main.post(CopyService.this::refresh);
        }
        public boolean offline(){return signal.offline();}
        public long version(){return signal.version();}
        public void log(String type,String action){signal.log(type,action,now());}
        public void sleepFor(long ms)throws InterruptedException {sleepFor(ms,version(),false);}
        public void sleepFor(long ms,long generation,boolean mustSettle)throws InterruptedException {
            CopyLink link=signal;
            long timeout=link.offline()?Math.min(ms,network.fallbackMs()):ms;
            synchronized(link){
                if(lost())throw new InterruptedException();
                if(link.version()==generation && (mustSettle||!stopping))link.wait(timeout);
                if(lost())throw new InterruptedException();
            }
            if(link.version()==generation)network.refresh();
        }
        public void restored(){
            waiting=false;
            last=prior;
            main.post(CopyService.this::refresh);
        }
    });
    private int initial=-1;
    private volatile int total;
    private final Runnable clock=new Runnable(){
        @Override public void run(){
            if(current!=CopyService.this)return;
            if(!waiting && total>0 && SystemClock.elapsedRealtime()-refreshed>=1000)refresh();
            main.postDelayed(this,1000);
        }
    };
    private static final String CHANNEL = "photokairos_copies";
    private static final int ACTIVE = 1830, RESULT = 1831;
    private final Handler main = new Handler(Looper.getMainLooper());
    private PowerManager.WakeLock wake;
    private NotificationManager manager;
    private PendingIntent open, cancel;

    @Override public IBinder onBind(Intent intent){return null;}
    @Override public int onStartCommand(Intent intent,int flags,int startId){
        if(current!=null)return START_NOT_STICKY;
        PluginCall call=pending;
        if(intent==null || call==null || !call.getString("id","").equals(intent.getStringExtra("id"))){
            stopSelf(startId);
            return START_NOT_STICKY;
        }
        id=call.getString("id");
        account=call.getString("account","");
        String token=call.getString("token","");
        boolean recovery=call.getBoolean("recovery",false);
        int limit=call.getInt("limit",0);
        interrupted=false;
        stopping=id.equals(getSharedPreferences("copy_control",MODE_PRIVATE).getString("cancel",""));
        releasing=false;
        authorized=false;
        started=retry.active(SystemClock.elapsedRealtime());
        base=refreshed=0;
        initial=-1;
        total=0;
        last=new JSObject();
        try {
            manager = getSystemService(NotificationManager.class);
            boolean visible = NotificationManagerCompat.from(this).areNotificationsEnabled();
            if (Build.VERSION.SDK_INT >= 26) {
                NotificationChannel channel = new NotificationChannel(CHANNEL,"Processamento de fotos",NotificationManager.IMPORTANCE_LOW);
                channel.setSound(null,null);
                channel.enableVibration(false);
                manager.createNotificationChannel(channel);
                visible &= manager.getNotificationChannel(CHANNEL).getImportance() != NotificationManager.IMPORTANCE_NONE;
            }
            int options = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;
            Intent launch = getPackageManager().getLaunchIntentForPackage(getPackageName());
            launch.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            open = PendingIntent.getActivity(this, ACTIVE, launch, options);
            Intent stop = new Intent(this, Cancel.class).setAction(id);
            cancel = PendingIntent.getBroadcast(this, ACTIVE, stop, options);
            manager.cancel(RESULT);
            Notification initial = notification();
            if (Build.VERSION.SDK_INT >= 29) {
                startForeground(ACTIVE,initial,Build.VERSION.SDK_INT >= 35 ?
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROCESSING : ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
            } else startForeground(ACTIVE,initial);
            wake = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK,"PhotoKairos:Copies");
            wake.setReferenceCounted(false);
            current = this;

            wake.acquire(21600000L);
            pending=null;
            main.postDelayed(clock,1000);
            new Thread(()->runJob(token,limit,recovery),"PhotoKairos-Copies").start();
            JSObject reply=new JSObject();
            reply.put("visible",visible);
            call.resolve(reply);
        }catch(RuntimeException error){
            pending=null;
            release();
            stopSelf();
            call.reject("Não foi possível iniciar. Retome o lote.");
        }
        return START_NOT_STICKY;
    }

    private void runJob(String token,int limit,boolean recovery){
        CopyJob worker=null;
        String state="interrupted",message="Abra o aplicativo para retomar o lote.";
        int saved=0,errors=0;
        try {
            JSONObject j=new CopyStore(this).load();
            if(j==null || !id.equals(j.getString("id")) || !account.equals(j.getString("account")) ||
                j.getString("state").matches("done|cancelled"))throw new IllegalStateException();
            base=j.optLong("elapsed");
            JSONObject previous=j.optJSONObject("network");
            CopyLink link=new CopyLink(SystemClock.elapsedRealtime(),previous==null?null:previous.optJSONObject("connectivity"));
            CopyNetwork tracker=new CopyNetwork(this,link);
            synchronized(this){
                if(lost())throw new InterruptedException();
                signal=link;
                network=tracker;
            }
            tracker.start();
            CopyIO io=new CopyIO(this,j,token);
            worker=new CopyJob(j,io);
            if(recovery || !"ready".equals(j.optString("state"))){
                CopyIO.trace(j,-1,"retry_start");
                io.persist(j);
            }
            try {
                boolean pro=io.authorize();
                authorized=true;
                if(limit>0)j.put("allow",limit);
                worker.execute(pro);
            }catch(CopyRetry.Cancelled cancelled){
                // Não descartar uma cópia de uma execução anterior ainda sem recibo.
                boolean unsettled=false;
                JSONArray queue=j.getJSONArray("rows");
                for(int i=0;i<queue.length();i++){
                    JSONObject row=queue.getJSONObject(i);
                    if(!row.optBoolean("ok") && row.has("uri"))unsettled=true;
                }
                if(unsettled)throw new CopyJob.Pause("Cancelamento solicitado. Reconecte para confirmar a última cópia.");
                worker.cancelRemaining();
            }
            state=j.getString("state");
            message=j.optString("reason","");
            if(state.equals("cancelled") && !getPackageName().endsWith(".pro")){
                // A fila já terminou. Manter apenas a liberação em primeiro plano,
                // independentemente da Activity. Uma falha não reabre o lote.
                try {
                    CopyReleases releases=new CopyReleases(this,account);
                    for(String op:releases.pending()){
                        releasing=true;
                        main.post(this::refresh);
                        io.release(op);
                        releases.remove(op);
                        JSObject event=new JSObject();
                        event.put("id",id);
                        event.put("network",new JSObject(j.getJSONObject("network").toString()));
                        main.post(()->CopyPlugin.creditsReleased(event));
                    }
                }catch(Exception deferred){
                    message="Liberação pendente. Reconecte-se com a mesma conta.";
                }finally{
                    // O usuário pode ter descartado o resultado enquanto a liberação ocorria.
                    if(releasing)try{
                        synchronized(CopyStore.class){
                            JSONObject savedJob=io.store.load();
                            if(savedJob!=null && id.equals(savedJob.optString("id")))
                                io.store.save(savedJob.put("network",j.optJSONObject("network")));
                        }
                    }catch(Exception ignored){}
                }
            }
        }catch(Exception e){
            if(e instanceof CopyJob.Pause)message=e.getMessage();
            if(worker!=null)try{
                CopyIO.trace(worker.job,-1,"interrupted_"+e.getClass().getSimpleName());
                worker.save("interrupted",message);
            }catch(Exception ignored){}
        }
        if(state.equals("cancelled") || state.equals("done"))
            getSharedPreferences("copy_control",MODE_PRIVATE).edit().remove("cancel").apply();
        if(worker!=null){
            JSONArray rows=worker.job.optJSONArray("rows");
            for(int i=0;i<rows.length();i++){
                JSONObject r=rows.optJSONObject(i);
                if(r.optBoolean("ok"))saved++;
                if(r.has("error") && !"cancelled".equals(r.optString("outcome")))errors++;
            }
        }
        String title=state.equals("done")?(errors==0?"Processamento concluído":"Concluído com erros"):
            state.equals("cancelled")?"Processamento cancelado":state.equals("pending")?"Processamento parcial":"Processamento interrompido";
        String text=saved+(saved==1?" foto salva":" fotos salvas")+" · "+time(elapsed()/1000)+"  "+message;
        main.post(()->{if(current==this)finish(title,text);});
    }

    long activeMs(){return Math.max(0,retry.active(SystemClock.elapsedRealtime())-started);}
    long elapsed(){return base+activeMs();}
    static String time(long seconds){
        return seconds<60?seconds+" s":seconds/60+" min "+seconds%60+" s";
    }
    void progress(int index,int count,String stage,String file){
        if(initial<0)initial=index;
        total=count;
        double done=index+(stage.startsWith("Conferindo")?.85:stage.startsWith("Confirmando a")?.95:stage.startsWith("Salvando")?.35:0);
        double speed=(done-initial)*1000/Math.max(1,activeMs());
        int percent=(int)(100*done/count);
        JSObject data=new JSObject();
        data.put("percent",percent);
        data.put("index",index+1);
        data.put("total",count);
        data.put("label","Foto "+(index+1)+" de "+count+" · "+percent+"%");
        data.put("file",file);
        data.put("stage",stage);
        boolean stable=speed>0 && activeMs()>=1000;
        data.put("eta",stable?"Cerca de "+time(Math.max(1,Math.round((count-done)/speed))):"Calculando…");
        data.put("elapsed",time(elapsed()/1000));
        data.put("speed",stable?String.format(new Locale("pt","BR"),"%.1f %s",speed>=1?speed:speed*60,speed>=1?"fotos/s":"fotos/min"):"Calculando…");
        last=data;
        if(SystemClock.elapsedRealtime()-refreshed>=650){
            refreshed=SystemClock.elapsedRealtime();
            main.post(this::refresh);
        }
    }
    private void refresh(){
        if(current==this)try{manager.notify(ACTIVE,notification());}catch(RuntimeException ignored){}
    }
    private NotificationCompat.Builder base() {
        return new NotificationCompat.Builder(this,CHANNEL)
            .setSmallIcon(R.drawable.ic_copy_status).setContentIntent(open)
            .setOnlyAlertOnce(true).setSilent(true).setShowWhen(false)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE);
    }

    private Notification notification() {
        JSObject last=this.last;
        if(releasing)return base().setOngoing(true).setContentTitle("Processamento cancelado")
            .setContentText("Aguardando liberação do crédito…").addAction(0,"Abrir aplicativo",open).build();
        String title = stopping ? "Cancelando processamento…" : last.optString("label","Preparando cópias…");
        String eta = last.optBoolean("waiting") ? last.optString("stage") : "Tempo estimado: " + last.optString("eta","Calculando…");
        int percent = last.optInt("percent",0);
        RemoteViews expanded = new RemoteViews(getPackageName(),R.layout.copy_progress);
        expanded.setTextViewText(R.id.copy_title,title);
        expanded.setProgressBar(R.id.copy_bar,100,percent,total==0);
        expanded.setTextViewText(R.id.copy_eta,last.optBoolean("waiting")?"Tempo estimado: pausado":eta);
        expanded.setTextViewText(R.id.copy_elapsed,"Tempo decorrido: "+time(elapsed()/1000));
        expanded.setTextViewText(R.id.copy_speed,"Velocidade atual: "+last.optString("speed","Calculando…"));
        expanded.setTextViewText(R.id.copy_stage,"Etapa: "+last.optString("stage","Iniciando…"));
        expanded.setTextViewText(R.id.copy_file,"Arquivo: "+last.optString("file","—"));
        RemoteViews compact=new RemoteViews(getPackageName(),R.layout.copy_progress);
        for(int view:new int[]{R.id.copy_speed,R.id.copy_file,R.id.copy_elapsed,R.id.copy_stage})
            compact.setViewVisibility(view,android.view.View.GONE);
        compact.setTextViewText(R.id.copy_title,title);
        compact.setTextViewText(R.id.copy_eta,eta);
        compact.setProgressBar(R.id.copy_bar,100,percent,total==0);
        NotificationCompat.Builder builder = base().setOngoing(true)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .setContentTitle(title).setContentText(eta)
            .setStyle(new NotificationCompat.DecoratedCustomViewStyle()).setCustomContentView(compact).setCustomBigContentView(expanded)
            .addAction(0,"Abrir aplicativo",open);
        if (!stopping) builder.addAction(0,"Cancelar",cancel);
        return builder.build();
    }

    public static final class Cancel extends BroadcastReceiver {
        @Override public void onReceive(Context context, Intent intent) {
            if (current != null && current.id.equals(intent.getAction())) current.requestCancel();
        }
    }

    void requestCancel() {
        if (stopping) return;
        stopping = true;
        if(signal!=null)synchronized(signal){signal.notifyAll();}
        getSharedPreferences("copy_control",MODE_PRIVATE).edit().putString("cancel",id).apply();
        refresh();
    }

    boolean lost(){return interrupted || current!=this;}
    void finish(String title,String text) {
        release();
        stopSelf();
        try {
            manager.notify(RESULT,base().setContentTitle(title).setContentText(text)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(text)).setAutoCancel(true).build());
        } catch (RuntimeException ignored) {}
    }

    private synchronized void release() {
        if (current == this) current = null;
        if(network!=null)network.stop();
        main.removeCallbacksAndMessages(null);
        if (wake != null && wake.isHeld()) wake.release();
        if (cancel != null) cancel.cancel();
        stopForeground(true);
    }

    @Override public void onTimeout(int startId,int type) {
        interrupted=true;
        finish("Tempo de processamento esgotado","Confira as fotos concluídas antes de continuar.");
    }

    @Override public void onDestroy() {
        if (current == this) { interrupted=true; release(); }
        super.onDestroy();
    }
}
