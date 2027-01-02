package br.com.photokairos.copies;

import org.json.*;
import java.util.*;

// Mede o protocolo da fila Java real com transporte e destino simulados.
// Não inclui as consultas de autorização e de interface.
public final class MeasureCopies implements CopyJob.Port {
    private final Set<String> held=new HashSet<>();
    private final Set<Integer> files=new HashSet<>();
    private int reserved,committed;
    public void persist(JSONObject data){}
    public boolean reserve(String id){
        if(!held.add(id))throw new AssertionError();
        reserved++;
        return true;
    }
    public void settle(String id,boolean completed){
        if(!completed || !held.remove(id))throw new AssertionError();
        committed++;
    }
    public void write(JSONObject row,int index)throws Exception{
        if(!held.contains(row.getString("op")) || !files.add(index))throw new AssertionError();
    }
    public void remove(int i){}
    public void progress(int i,int n,String stage,String name){}
    public void queueRelease(String op){throw new AssertionError();}
    public boolean cancelled(){return false;}
    public static void main(String[] args)throws Exception{
        for(int size:new int[]{32,50,100}){
            MeasureCopies port=new MeasureCopies();
            JSONArray rows=new JSONArray();
            for(int i=0;i<size;i++)rows.put(new JSONObject().put("output",i+".jpg"));
            JSONObject job=new JSONObject().put("allow",size).put("rows",rows);
            new CopyJob(job,port).execute(false);
            if(port.files.size()!=size || !port.held.isEmpty() || !"done".equals(job.getString("state")))throw new AssertionError();
            System.out.printf("%d fotos, %d reservas, %d confirmações%n",size,port.reserved,port.committed);
        }
    }
}
