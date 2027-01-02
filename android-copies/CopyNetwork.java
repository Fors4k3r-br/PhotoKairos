package br.com.photokairos.copies;

import android.content.Context;
import android.net.*;
import android.os.Build;
import android.os.SystemClock;

// Uma inscrição por serviço. Sem sondagens HTTP nem identificadores de rede no relatório.
final class CopyNetwork extends ConnectivityManager.NetworkCallback {
    private final ConnectivityManager manager;
    private final CopyLink link;
    private Network current;
    private boolean registered,closed;
    CopyNetwork(Context context,CopyLink link){
        this.link=link;
        manager=context.getSystemService(ConnectivityManager.class);
    }
    synchronized long fallbackMs(){return registered?10000L:2000L;}
    synchronized void start(){
        if(closed)return;
        if(Build.VERSION.SDK_INT>=24 && manager!=null)try{
            manager.registerDefaultNetworkCallback(this);
            registered=true;
        }catch(RuntimeException unavailable){link.log("callbackUnavailable","",SystemClock.elapsedRealtime());}
        refresh();
    }
    // Executado na fila, nunca de dentro de um NetworkCallback.
    synchronized void refresh(){
        if(closed)return;
        try {
            current=manager.getActiveNetwork();
            update(current==null?null:manager.getNetworkCapabilities(current));
        }catch(RuntimeException unavailable){
            link.change("unknown","unknown",SystemClock.elapsedRealtime());
        }
    }
    private void update(NetworkCapabilities caps){
        boolean valid=caps!=null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
            && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED);
        String kind=caps==null?"unknown":caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)?"vpn":
            caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)?"wifi":
            caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)?"mobile":"other";
        link.change(current==null?"offline":valid?"validated":"unvalidated",kind,SystemClock.elapsedRealtime());
    }
    @Override public synchronized void onAvailable(Network n){
        if(!closed && !n.equals(current)){current=n;update(null);}
    }
    @Override public synchronized void onCapabilitiesChanged(Network n,NetworkCapabilities caps){
        if(!closed && n.equals(current))update(caps);
    }
    @Override public synchronized void onLost(Network n){
        if(!closed && n.equals(current)){current=null;update(null);}
    }
    synchronized void stop(){
        if(closed)return;
        closed=true;
        if(registered)try{manager.unregisterNetworkCallback(this);}catch(RuntimeException ignored){}
        link.close();
    }
}
