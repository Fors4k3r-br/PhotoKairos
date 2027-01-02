package br.com.photokairos.copies;

import org.json.*;
import java.net.HttpURLConnection;

// O callback só atualiza este estado. Apenas a fila executa operações HTTP.
final class CopyLink {
    private final JSONArray events=new JSONArray();
    private final long origin;
    private String state="unknown", transport="unknown";
    private long version, offlineAt=-1, validatedAt=-1, waitingAt=-1, sentAt=-1;
    private long offlineMs, waitMs;
    private int waits, retries;
    private HttpURLConnection flight;
    private boolean closed;
    CopyLink(long now,JSONObject previous){
        origin=now;
        if(previous!=null){
            JSONArray old=previous.optJSONArray("events");
            if(old!=null)for(int i=Math.max(0,old.length()-95);i<old.length();i++)events.put(old.optJSONObject(i));
            waits=previous.optInt("waits"); retries=previous.optInt("retries");
            waitMs=previous.optLong("waitMs");offlineMs=previous.optLong("offlineMs");
        }
        event("monitorStarted","",now);
    }
    private JSONObject event(String type,String action,long now){
        JSONObject e=new JSONObject();
        try {
            e.put("at",System.currentTimeMillis()).put("offsetMs",now-origin).put("event",type);
            if(!action.isEmpty())e.put("action",action);
            if(events.length()>=96)events.remove(0);
            events.put(e);
        }catch(JSONException ignored){}
        return e;
    }
    synchronized boolean offline(){return state.equals("offline")||state.equals("unvalidated");}
    synchronized long version(){return version;}
    synchronized void change(String next,String kind,long now){
        if(closed||next.equals(state)&&kind.equals(transport))return;
        boolean wasDown=offline();
        state=next; transport=kind; version++;
        try {event(next,"",now).put("transport",kind);}catch(JSONException ignored){}
        if(offline()){
            if(!wasDown)offlineAt=now;
            validatedAt=-1;
            abortFlight();
        }else if(wasDown){
            offlineMs+=now-offlineAt;
            offlineAt=-1;
            if(next.equals("validated"))validatedAt=now;
        }
        notifyAll();
    }
    synchronized void log(String type,String action,long now){
        if(closed)return;
        if(type.equals("waiting")){
            waits++; waitingAt=now;
        }else if(type.equals("retry"))retries++;
        JSONObject e=event(type,action,now);
        try {
            if(type.equals("attempt")){
                sentAt=now;
                if(validatedAt>=0){
                    e.put("sinceValidationMs",now-validatedAt);
                    validatedAt=-1;
                }
            }
            if(sentAt>=0 && (type.equals("success")||type.equals("failure")||type.equals("busy")||type.equals("rejected"))){
                e.put("durationMs",now-sentAt);sentAt=-1;
            }
            if(type.equals("waitEnded")&&waitingAt>=0){
                waitMs+=now-waitingAt;
                e.put("durationMs",now-waitingAt);
                waitingAt=-1;
            }
        }catch(JSONException ignored){}
    }
    synchronized JSONObject snapshot(long now)throws JSONException{
        return new JSONObject().put("state",state).put("transport",transport)
            .put("waits",waits).put("retries",retries)
            .put("offlineMs",offlineMs+(offlineAt<0?0:now-offlineAt))
            .put("waitMs",waitMs+(waitingAt<0?0:now-waitingAt))
            .put("events",new JSONArray(events.toString()));
    }
    synchronized boolean begin(HttpURLConnection c){
        if(closed||offline())return false;
        flight=c;return true;
    }
    synchronized void end(HttpURLConnection c){if(flight==c)flight=null;}
    private void abortFlight(){
        HttpURLConnection stale=flight;
        flight=null;
        if(stale!=null)new Thread(()->{
            try{stale.disconnect();}catch(RuntimeException ignored){}
        },"PhotoKairos-Disconnect").start();
    }
    synchronized void close(){closed=true;abortFlight();notifyAll();}
}
