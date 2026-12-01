package io.cyberpet;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.PixelFormat;
import android.os.IBinder;
import android.provider.Settings;
import android.view.Gravity;
import android.view.WindowManager;

public final class PetOverlay extends Service implements PetWeb.Host {
    private WindowManager wm;
    private WindowManager.LayoutParams bounds;
    private double left,top;
    PetWeb web;

    @Override public int onStartCommand(Intent intent,int flags,int id) {
        if (intent!=null && "close".equals(intent.getAction())) {
            stopSelf();
            return START_NOT_STICKY;
        }
        if (!Settings.canDrawOverlays(this)) {
            stopSelf();
            return START_NOT_STICKY;
        }
        if (web!=null) return START_NOT_STICKY;
        NotificationManager notifications=getSystemService(NotificationManager.class);
        notifications.createNotificationChannel(new NotificationChannel("pet","悬浮桌宠",NotificationManager.IMPORTANCE_LOW));
        PendingIntent panel=PendingIntent.getActivity(this,0,new Intent(this,MainActivity.class),PendingIntent.FLAG_IMMUTABLE);
        PendingIntent close=PendingIntent.getService(this,1,new Intent(this,PetOverlay.class).setAction("close"),PendingIntent.FLAG_IMMUTABLE);
        startForeground(1,new Notification.Builder(this,"pet").setSmallIcon(R.drawable.pet).setContentTitle("Cyberpet")
            .setContentText("桌宠悬浮中").setContentIntent(panel).setOngoing(true)
            .addAction(new Notification.Action.Builder(null,"隐藏桌宠",close).build()).build());
        wm=getSystemService(WindowManager.class);
        bounds=new WindowManager.LayoutParams(1,1,WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE|WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,PixelFormat.TRANSLUCENT);
        bounds.gravity=Gravity.TOP|Gravity.LEFT;
        left=screenWidth();
        top=screenHeight()*.44;
        measure();
        web=new PetWeb(this,this,true);
        try { wm.addView(web,bounds); }
        catch (WindowManager.BadTokenException|SecurityException error) {
            web.dispose();
            web=null;
            stopSelf();
            return START_NOT_STICKY;
        }
        PetState.overlay=this;
        PetState.attach(web);
        PetState.system();
        return START_NOT_STICKY;
    }

    private int screenWidth() {
        if (android.os.Build.VERSION.SDK_INT>=30) return wm.getCurrentWindowMetrics().getBounds().width();
        return getResources().getDisplayMetrics().widthPixels;
    }
    private int screenHeight() {
        if (android.os.Build.VERSION.SDK_INT>=30) return wm.getCurrentWindowMetrics().getBounds().height();
        return getResources().getDisplayMetrics().heightPixels;
    }
    private void measure() {
        double size=Math.max(55,Math.min(150,PetState.settings(this).optInt("scale",100)))/100.0;
        float density=getResources().getDisplayMetrics().density;
        bounds.width=(int)Math.min(screenWidth(), 290*size*density);
        bounds.height=(int)(bounds.width*355.0/540);
        left=Math.max(0,Math.min(left,screenWidth()-bounds.width));
        top=Math.max(0,Math.min(top,screenHeight()-bounds.height-55*density));
        bounds.x=(int)left;
        bounds.y=(int)top;
    }
    void resize() {
        if (web==null) return;
        measure();
        wm.updateViewLayout(web,bounds);
    }
    @Override public void onConfigurationChanged(Configuration configuration) { super.onConfigurationChanged(configuration); resize(); }
    @Override public void action(String name,double x,double y) {
        if (name.equals("panel")) {
            startActivity(new Intent(this,MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_ACTIVITY_SINGLE_TOP));
        } else if (name.equals("move") && Double.isFinite(x) && Double.isFinite(y) && Math.abs(x)<1200 && Math.abs(y)<1200) {
            float density=getResources().getDisplayMetrics().density;
            left+=x*density;
            top+=y*density;
            resize();
        }
    }
    @Override public void onDestroy() {
        if (web!=null) {
            wm.removeView(web);
            web.dispose();
            web=null;
        }
        if (PetState.overlay==this) PetState.overlay=null;
        PetState.system();
        super.onDestroy();
    }
    @Override public IBinder onBind(Intent intent) { return null; }
}
