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
        default boolean supportsBlocks(){return false;}
        default int reserveBlock(String id,int count)throws Exception {throw new UnsupportedOperationException();}
        default void finishBlock(String id,int count)throws Exception {throw new UnsupportedOperationException();}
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
        JSONObject block=job.optJSONObject("block");
        if(block!=null){
            if(block.optInt("saved")>0)throw new Pause("Reconecte para confirmar as cópias salvas.");
            port.queueRelease(block.getString("id"));
            job.remove("block");
        }
        JSONArray rows=job.getJSONArray("rows");
        for(int i=0;i<rows.length();i++){
            JSONObject row=rows.getJSONObject(i);
            if(releasable(row))port.queueRelease(row.getString("op"));
        }
        save("cancelled","Cancelamento solicitado.");
        for(int i=0;i<job.getJSONArray("rows").length();i++)port.remove(i);
    }

    // A operação aberta pertence à fila, não à Activity. Só avançar após o recibo.
    private void insufficient() throws Exception {
        int saved=0;
        JSONArray rows=job.getJSONArray("rows");
        for(int i=0;i<rows.length();i++)if(rows.getJSONObject(i).optBoolean("ok"))saved++;
        save("pending","Saldo insuficiente: "+saved+" de "+rows.length()+" fotos foram processadas.");
    }

    private boolean closeBlock(JSONObject b,boolean cancel) throws Exception {
        String id=b.getString("id");
        int saved=b.optInt("saved");
        b.put("closing",true);
        port.persist(job);
        try {
            if(saved==0 && cancel)port.queueRelease(id);
            else port.finishBlock(id,saved);
        }catch(Limit expired){
            // Somente rejeição explícita permite outra operação para as cópias já verificadas.
            job.remove("block");
            save("pending","Reserva expirada. Retome para confirmar sem repetir cópias.");
            return false;
        }
        JSONArray rows=job.getJSONArray("rows"), indices=b.getJSONArray("indices");
        for(int k=0;k<saved;k++)rows.getJSONObject(indices.getInt(k)).put("ok",true);
        job.put("allow",job.getInt("allow")-saved);
        job.remove("block");
        port.persist(job);
        for(int k=0;k<saved;k++)port.remove(indices.getInt(k));
        return true;
    }

    private void blocks() throws Exception {
        JSONArray rows=job.getJSONArray("rows");
        save("running","");
        int cursor=0;
        while(true){
            JSONObject b=job.optJSONObject("block");
            if(b==null){
                JSONArray next=new JSONArray();
                int cap=Math.min(10,job.getInt("allow"));
                while(cursor<rows.length()){
                    JSONObject row=rows.getJSONObject(cursor);
                    if(!row.optBoolean("ok")&&!row.has("error")){
                        if(next.length()>=cap)break;
                        next.put(cursor);
                    }
                    cursor++;
                }
                if(next.length()==0){
                    if(cursor<rows.length()&&!port.cancelled()){insufficient();return;}
                    break;
                }
                JSONObject first=rows.getJSONObject(next.getInt(0));
                if(port.cancelled()&&!first.has("uri")&&!first.has("verified")&&!first.has("candidate"))break;
                b=new JSONObject().put("indices",next).put("id",UUID.randomUUID().toString());
                job.put("block",b);
                port.persist(job);
            }
            JSONArray indices=b.getJSONArray("indices");
            String id=b.getString("id");
            int saved=b.optInt("saved");
            // Na retomada, liquide primeiro as fotos já verificadas. Não estenda
            // uma reserva do dia anterior a uma nova gravação.
            if(saved>0)b.put("closing",true);
            if(!b.optBoolean("closing")){
                int first=indices.getInt(0);
                port.progress(first,rows.length(),"Confirmando saldo",rows.getJSONObject(first).getString("output"));
                int granted;
                try {granted=port.reserveBlock(id,indices.length());}
                catch(Limit exhausted){
                    job.remove("block");
                    insufficient();
                    return;
                }
                if(granted<1||granted>indices.length()||granted<saved||
                    (b.has("granted") && granted!=b.getInt("granted")))throw new Pause("Confira a reserva antes de retomar.");
                b.put("granted",granted);
                port.persist(job);
                while(saved<granted){
                    int i=indices.getInt(saved);
                    JSONObject row=rows.getJSONObject(i);
                    if(port.cancelled()&&!row.has("uri")&&!row.has("candidate")&&!row.optBoolean("verified"))break;
                    port.progress(i,rows.length(),"Salvando na pasta",row.getString("output"));
                    if(!row.optBoolean("verified")){
                        try {port.write(row,i);}
                        catch(Exception problem){
                            // Uma URI em gravação exige conferência na retomada.
                            if(!closeBlock(b,false))return;
                            throw problem;
                        }
                        row.put("verified",true);
                    }
                    b.put("saved",++saved);
                    if(saved==granted)b.put("closing",true);
                    port.persist(job);
                }
            }
            boolean partial=saved==b.optInt("granted") && saved<indices.length();
            int last=indices.getInt(Math.max(0,saved-1));
            port.progress(last,rows.length(),"Confirmando a operação",rows.getJSONObject(last).getString("output"));
            if(!closeBlock(b,port.cancelled()))return;
            if(port.cancelled())break;
            if(partial){insufficient();return;}
        }
        if(port.cancelled())cancelRemaining();
        else {
            save("done","");
            for(int i=0;i<rows.length();i++)port.remove(i);
        }
    }

    void execute(boolean authorizedPro) throws Exception {
        if(job.has("block")&&!port.supportsBlocks())throw new Pause("Reconecte ao servidor compatível com este lote.");
        if(!authorizedPro && port.supportsBlocks()){
            boolean legacy=false;
            JSONArray list=job.getJSONArray("rows");
            for(int i=0;i<list.length();i++)if(list.getJSONObject(i).has("op"))legacy=true;
            if(!legacy){blocks();return;}
        }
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
