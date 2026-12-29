package app.cheapgeist.phone;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/** Every quarter of an hour, asks the computer whether anything is waiting for the person. */
public class NoticeJob extends JobService {
    private static final int ID = 7;

    static void schedule(Context c) {
        JobScheduler jobs = (JobScheduler) c.getSystemService(Context.JOB_SCHEDULER_SERVICE);
        if (jobs.getPendingJob(ID) != null) return;
        jobs.schedule(new JobInfo.Builder(ID, new ComponentName(c, NoticeJob.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setPeriodic(15 * 60 * 1000)
                .setPersisted(true)
                .build());
    }

    static void cancel(Context c) {
        ((JobScheduler) c.getSystemService(Context.JOB_SCHEDULER_SERVICE)).cancel(ID);
    }

    @Override
    public boolean onStartJob(final JobParameters params) {
        new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    look();
                } catch (Exception e) {
                    // The computer is off or out of reach. The next run tries again.
                } finally {
                    jobFinished(params, false);
                }
            }
        }).start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        return false;
    }

    private void look() throws Exception {
        Link link = MainActivity.saved(this);
        if (link == null) return;
        SharedPreferences prefs = MainActivity.prefs(this);
        long after = prefs.getLong("after", 0);
        HttpURLConnection c = (HttpURLConnection) new URL(link.base + "/notices?after=" + after).openConnection();
        c.setConnectTimeout(8000);
        c.setReadTimeout(8000);
        c.setInstanceFollowRedirects(false);
        c.setRequestProperty("Authorization", "Bearer " + link.key);
        if (c.getResponseCode() != 200) return;
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        InputStream in = c.getInputStream();
        byte[] buf = new byte[4096];
        for (int n; (n = in.read(buf)) > 0 && out.size() < 200000; ) out.write(buf, 0, n);
        in.close();
        JSONObject answer = new JSONObject(out.toString("UTF-8"));
        JSONArray list = answer.getJSONArray("notices");
        long newest = after;
        for (int i = 0; i < list.length(); i++) {
            JSONObject n = list.getJSONObject(i);
            newest = Math.max(newest, n.getLong("id"));
            // The first look after linking only notes where things stand.
            if (after > 0) show(n.getString("title"), n.optString("text"), n.optString("chat", null), (int) (n.getLong("id") % 100000));
        }
        prefs.edit().putLong("after", Math.max(newest, after > 0 ? after : answer.optLong("last", 1))).apply();
    }

    private void show(String title, String text, String chat, int id) {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        nm.createNotificationChannel(new NotificationChannel("news", getString(R.string.channel), NotificationManager.IMPORTANCE_DEFAULT));
        Intent open = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        if (chat != null) open.putExtra("chat", chat).setData(Uri.parse("chat:" + Uri.encode(chat)));
        Notification n = new Notification.Builder(this, "news")
                .setSmallIcon(R.drawable.notice)
                .setContentTitle(title)
                .setContentText(text)
                .setStyle(new Notification.BigTextStyle().bigText(text))
                .setAutoCancel(true)
                .setContentIntent(PendingIntent.getActivity(this, id, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT))
                .build();
        nm.notify(id, n);
    }
}
