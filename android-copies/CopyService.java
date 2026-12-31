package br.com.photokairos.copies;

import android.app.*;
import android.content.*;
import android.content.pm.ServiceInfo;
import android.os.*;
import android.widget.RemoteViews;
import android.view.View;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.JSObject;
import APP_NAMESPACE.R;

// O serviço e o plugin compartilham o processo e serializam o lote na thread principal.
// Cada autorização libera uma foto no motor existente, inclusive a verificação SAF.
public final class CopyService extends Service {
    static CopyService current;
    static CopyPlugin pending;
    private CopyPlugin owner;
    private String id;
    private static final String CHANNEL = "photokairos_copies";
    private static final int ACTIVE = 1830, RESULT = 1831;
    private final Handler main = new Handler(Looper.getMainLooper());
    private PowerManager.WakeLock wake;
    private NotificationManager manager;
    private PendingIntent open, cancel;
    private int next, total;
    private boolean stopping, queued;
    private JSObject last = new JSObject();
    private long refreshed;

    @Override public IBinder onBind(Intent intent) { return null; }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        String requested = intent == null ? null : intent.getStringExtra("id");
        if (current != null) return START_NOT_STICKY;
        if (pending == null || !pending.owns(requested)) {
            stopSelf(startId);
            return START_NOT_STICKY;
        }
        owner = pending;
        id = requested;
        next = total = 0;
        stopping = queued = false;
        last = new JSObject();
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
            heartbeat();
            owner.ready(true,visible);
        } catch (RuntimeException failure) {
            release();
            stopSelf();
            owner.ready(false,false);
        }
        return START_NOT_STICKY;
    }

    private final Runnable watchdog = () -> {
        requestCancel();
        finish("Processamento interrompido","Sem resposta do aplicativo. Confira a pasta de destino.");
    };

    private void heartbeat() {
        main.removeCallbacks(watchdog);
        main.postDelayed(watchdog, 180000);
        wake.acquire(190000);
    }

    boolean advance(int index, int count) {
        if (stopping || count <= 0 || index != next || index >= count || (total != 0 && total != count)) return false;
        total = count;
        next++;
        heartbeat();
        return true;
    }

    void update(JSObject data) {
        if (stopping) return;
        last = data;
        heartbeat();
        if (!queued) {
            queued = true;
            main.postDelayed(this::refresh, Math.max(0, refreshed+750-SystemClock.elapsedRealtime()));
        }
    }

    private void refresh() {
        queued = false;
        if (current != this) return;
        refreshed = SystemClock.elapsedRealtime();
        try { manager.notify(ACTIVE,notification()); } catch (RuntimeException ignored) {}
    }

    private NotificationCompat.Builder base() {
        return new NotificationCompat.Builder(this,CHANNEL)
            .setSmallIcon(R.drawable.ic_copy_status).setContentIntent(open)
            .setOnlyAlertOnce(true).setSilent(true).setShowWhen(false)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE);
    }

    private Notification notification() {
        String title = stopping ? "Cancelando processamento…" : last.optString("label","Preparando cópias…");
        String eta = "Tempo estimado: " + last.optString("eta","Calculando…");
        int percent = last.optInt("percent",0);
        RemoteViews expanded = new RemoteViews(getPackageName(),R.layout.copy_progress);
        expanded.setTextViewText(R.id.copy_title,title);
        expanded.setProgressBar(R.id.copy_bar,100,percent,total==0);
        expanded.setTextViewText(R.id.copy_eta,eta);
        expanded.setTextViewText(R.id.copy_elapsed,"Tempo decorrido: "+last.optString("elapsed","0 s"));
        expanded.setTextViewText(R.id.copy_speed,"Velocidade atual: "+last.optString("speed","Calculando…"));
        expanded.setTextViewText(R.id.copy_stage,"Etapa: "+last.optString("stage","Iniciando…"));
        expanded.setTextViewText(R.id.copy_file,"Arquivo: "+last.optString("file","—"));
        NotificationCompat.Builder builder = base().setOngoing(true)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .setContentTitle(title).setContentText(eta).setProgress(100,percent,total==0)
            .setStyle(new NotificationCompat.DecoratedCustomViewStyle()).setCustomBigContentView(expanded)
            .addAction(0,"Abrir aplicativo",open);
        if (!stopping) builder.addAction(0,"Cancelar",cancel);
        return builder.build();
    }

    public static final class Cancel extends BroadcastReceiver {
        @Override public void onReceive(Context context, Intent intent) {
            if (current != null && current.id.equals(intent.getAction())) current.requestCancel();
        }
    }

    private void requestCancel() {
        if (stopping) return;
        stopping = true;
        owner.cancel(id);
        refresh();
    }

    void finish(String title,String text) {
        release();
        stopSelf();
        try {
            manager.notify(RESULT,base().setContentTitle(title).setContentText(text)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(text)).setAutoCancel(true).build());
        } catch (RuntimeException ignored) {}
    }

    private void release() {
        if (current == this) current = null;
        main.removeCallbacksAndMessages(null);
        if (wake != null && wake.isHeld()) wake.release();
        if (cancel != null) cancel.cancel();
        stopForeground(true);
    }

    @Override public void onTimeout(int startId,int type) {
        requestCancel();
        finish("Tempo de processamento esgotado","Confira as fotos concluídas antes de continuar.");
    }

    @Override public void onDestroy() {
        if (current == this) { requestCancel(); release(); }
        super.onDestroy();
    }
}
