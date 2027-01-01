package br.com.photokairos.copies;

import org.json.*;
import java.io.*;
import java.util.UUID;

// Uma única gravação por vez. Cada transição é persistida antes do efeito externo seguinte.
final class CopyJob {
    interface Port {
        void persist(JSONObject job) throws Exception;
        void queueRelease(String operation) throws Exception;
        boolean reserve(String operation) throws Exception;
        void settle(String operation, boolean commit) throws Exception;
        void write(JSONObject row, int index) throws Exception;
        void remove(int index);
        void progress(int index, int total, String stage, String name);
        boolean cancelled();
    }
    static class Limit extends IOException {}
    static class Pause extends IOException { Pause(String s) {super(s);} }
    final JSONObject job;
    final Port port;
    CopyJob(JSONObject job, Port port) {this.job=job;this.port=port;}

    void save(String state,String reason) throws Exception {
        JSONArray events=job.optJSONArray("events");
        if(events==null){events=new JSONArray();job.put("events",events);}
        if(events.length()>=64)events.remove(0);
        events.put(new JSONObject().put("at",System.currentTimeMillis()).put("state",state));
        job.put("state",state).put("reason",reason);
        port.persist(job);
    }
    static boolean authorizedPro(boolean proApk,String account,JSONObject status) throws Exception {
        if(!account.equals(status.getString("accountId")))
            throw new Pause("Entre com a conta que iniciou o lote.");
        if(proApk && !status.getBoolean("unlimited"))
            throw new Pause("Este lote exige uma conta Pro.");
        return proApk;
    }

    // A resposta da reserva pode ter se perdido. Jamais cancelar uma cópia
    // verificada ou uma escrita cujo resultado ainda precise ser conferido.
    static boolean releasable(JSONObject row){
        return row.has("op") && !row.optBoolean("ok") && !row.optBoolean("verified")
            && !row.has("uri") && !row.has("candidate") && !row.has("error")
            && (!row.has("held") || row.optBoolean("held"));
    }
    void cancelRemaining() throws Exception {
        JSONArray rows=job.getJSONArray("rows");
        for(int i=0;i<rows.length();i++){
            JSONObject row=rows.getJSONObject(i);
            if(releasable(row))port.queueRelease(row.getString("op"));
        }
        save("cancelled","Cancelamento solicitado.");
        for(int i=0;i<job.getJSONArray("rows").length();i++)port.remove(i);
    }

    void execute(boolean authorizedPro) throws Exception {
        JSONArray rows=job.getJSONArray("rows");
        int remaining=job.getInt("allow");
        save("running","");
        for(int i=0;i<rows.length();i++){
            JSONObject r=rows.getJSONObject(i);
            if(r.optBoolean("ok") || r.has("error")) {port.remove(i);continue;}
            String name=r.getString("output");
            if(authorizedPro && !r.has("held"))r.put("held",false);
            if (!r.has("op")) {
                if(port.cancelled()) break;
                if(remaining<=0){save("pending","Saldo insuficiente.");return;}
                r.put("op",UUID.randomUUID().toString());
                port.persist(job);
            }
            if(port.cancelled() && releasable(r)){cancelRemaining();return;}
            String op=r.getString("op");
            if (r.optBoolean("held") && !r.optBoolean("verified") && !r.has("uri") && !r.has("candidate"))
                r.remove("held");
            if (!r.has("held")) {
                port.progress(i,rows.length(),"Confirmando saldo",name);
                try {r.put("held",port.reserve(op));}
                catch(Limit limit) {
                    r.remove("op");
                    if(port.cancelled()){
                        save("cancelled","Cancelamento solicitado.");
                        for(int k=0;k<rows.length();k++)port.remove(k);
                    }else save("pending","Saldo insuficiente.");
                    return;
                }
                port.persist(job);
            }
            if(!r.optBoolean("verified") && !r.has("failure")) {
                if(port.cancelled() && !r.has("uri") && !r.has("candidate")){
                    cancelRemaining();
                    return;
                }
                else {
                    port.progress(i,rows.length(),"Salvando na pasta",name);
                    port.write(r,i);
                    r.put("verified",true);
                }
                port.persist(job);
            }
            boolean ok=r.optBoolean("verified");
            if(r.getBoolean("held")) {
                port.progress(i,rows.length(),"Confirmando a operação",name);
                try {port.settle(op,ok);}
                catch(Limit expired) {
                    // Apenas a rejeição explícita do servidor prova que a reserva expirou
                    // sem débito. Preservar a cópia já verificada e renovar só a reserva.
                    if(!ok)throw expired;
                    r.remove("held");r.remove("op");
                    save("pending","Reserva expirada. Retome para confirmar a cópia sem gravá-la de novo.");
                    return;
                }
            }
            if(ok) {
                r.put("ok",true);
                remaining--;
                job.put("allow",remaining);
            } else r.put("error",r.getString("failure")).put("outcome","cancelled");
            port.persist(job);
            port.remove(i);
        }
        save(port.cancelled()?"cancelled":"done",port.cancelled()?"Cancelamento solicitado.":"");
        for(int i=0;i<rows.length();i++)port.remove(i);
    }
}
