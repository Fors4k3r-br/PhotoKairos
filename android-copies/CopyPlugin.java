package br.com.photokairos.copies;

import android.Manifest;
import android.content.Intent;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import com.getcapacitor.*;
import com.getcapacitor.annotation.*;

@CapacitorPlugin(name="PhotoKairosCopies", permissions={
    @Permission(alias="notifications", strings={Manifest.permission.POST_NOTIFICATIONS})
})
public class CopyPlugin extends Plugin {
    private final Handler main = new Handler(Looper.getMainLooper());
    private String owned;

    @PluginMethod public void start(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") == PermissionState.PROMPT) {
            requestPermissionForAlias("notifications", call, "permissionResult");
        } else permissionResult(call);
    }

    @PermissionCallback private void permissionResult(PluginCall call) {
        main.post(() -> {
            String id = call.getString("id");
            if (id == null || owned != null || CopyService.current != null || CopyService.pending != null) {
                call.reject("Serviço ocupado.");
                return;
            }
            owned = id;
            CopyService.pending = this;
            Runnable timeout = () -> {
                if (CopyService.pending == this && id.equals(owned)) ready(false,false);
            };
            waiting = call;
            main.postDelayed(timeout, 10000);
            try {
                Intent intent = new Intent(getContext(), CopyService.class).putExtra("id", id);
                if (Build.VERSION.SDK_INT >= 26) getContext().startForegroundService(intent);
                else getContext().startService(intent);
            } catch (RuntimeException e) { ready(false,false); }
        });
    }

    private PluginCall waiting;
    boolean owns(String id) { return id != null && id.equals(owned); }
    void ready(boolean started, boolean visible) {
        CopyService.pending = null;
        if (!started) owned = null;
        JSObject result = new JSObject();
        result.put("visible",visible);
        if (started) waiting.resolve(result);
        else waiting.reject("Não foi possível iniciar o serviço.");
        waiting = null;
    }

    void cancel(String id) {
        JSObject event = new JSObject();
        event.put("id", id);
        notifyListeners("cancel", event);
    }

    @PluginMethod public void advance(PluginCall call) {
        main.post(() -> {
            CopyService s = CopyService.current;
            JSObject result = new JSObject();
            result.put("allowed", s != null && owns(call.getString("id")) &&
                s.advance(call.getInt("index", -1), call.getInt("total", 0)));
            call.resolve(result);
        });
    }

    @PluginMethod public void progress(PluginCall call) {
        main.post(() -> {
            CopyService s = CopyService.current;
            if (s != null && owns(call.getString("id"))) s.update(call.getData());
            call.resolve();
        });
    }

    @PluginMethod public void finish(PluginCall call) {
        main.post(() -> {
            if (owns(call.getString("id"))) {
                if (CopyService.current != null)
                    CopyService.current.finish(call.getString("title"),call.getString("text"));
                owned = null;
            }
            call.resolve();
        });
    }

    @Override protected void handleOnDestroy() {
        if (CopyService.pending == this) ready(false,false);
        if (owned != null && CopyService.current != null)
            CopyService.current.finish("Processamento interrompido","Confira os arquivos na pasta de destino.");
        owned = null;
    }
}
