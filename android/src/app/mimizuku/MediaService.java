package app.mimizuku;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.drawable.Icon;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.URL;

/**
 * Media notification and controls (lock screen, headphones). The page plays the sound; this service
 * keeps the app alive while it does, and passes the buttons on to the page.
 */
public class MediaService extends Service {
    private static final String CHANNEL = "playback";
    private static final int ID = 1;
    private static final long KEEP_PAUSED_MS = 15 * 60 * 1000;
    private static final int ART_PX = 512;

    private static MediaService running;
    private static JSONObject state;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable stop = this::stopSelf;
    private MediaSession session;
    private String artUrl = "";
    private Bitmap art;

    static boolean isRunning() {
        return running != null;
    }

    /** New state from the page. Main thread only. The service starts with the first playback. */
    static void update(Context context, String json) {
        try {
            state = new JSONObject(json);
        } catch (JSONException e) {
            return;
        }
        if (running != null) running.show();
        else if (state.optBoolean("playing")) context.startForegroundService(new Intent(context, MediaService.class));
    }

    private final BroadcastReceiver unplugged = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            page("pause", 0);
        }
    };

    @Override
    public void onCreate() {
        running = this;
        getSystemService(NotificationManager.class).createNotificationChannel(
                new NotificationChannel(CHANNEL, "Playback", NotificationManager.IMPORTANCE_LOW));
        session = new MediaSession(this, "Mimizuku");
        session.setCallback(new MediaSession.Callback() {
            @Override public void onPlay() { page("play", 0); }
            @Override public void onPause() { page("pause", 0); }
            @Override public void onStop() { page("pause", 0); }
            @Override public void onSkipToNext() { page("next", 0); }
            @Override public void onSkipToPrevious() { page("previous", 0); }
            @Override public void onSeekTo(long ms) { page("seek", ms / 1000.0); }
        });
        session.setActive(true);
        registerReceiver(unplugged, new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY), RECEIVER_NOT_EXPORTED);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int id) {
        if (intent != null && intent.getAction() != null) page(intent.getAction(), 0);
        show();
        return START_NOT_STICKY;
    }

    private static void page(String action, double seconds) {
        if (MainActivity.current != null) MainActivity.current.js("mimizuku.media('" + action + "'," + seconds + ")");
    }

    private void show() {
        JSONObject s = state != null ? state : new JSONObject();
        boolean playing = s.optBoolean("playing");
        loadArt(s.optString("artwork"));
        session.setMetadata(new MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE, s.optString("title"))
                .putString(MediaMetadata.METADATA_KEY_ARTIST, s.optString("artist"))
                .putLong(MediaMetadata.METADATA_KEY_DURATION, (long) (s.optDouble("duration", 0) * 1000))
                .putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, art)
                .build());
        session.setPlaybackState(new PlaybackState.Builder()
                .setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE
                        | PlaybackState.ACTION_SKIP_TO_NEXT | PlaybackState.ACTION_SKIP_TO_PREVIOUS | PlaybackState.ACTION_SEEK_TO)
                .setState(playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED,
                        (long) (s.optDouble("position", 0) * 1000), playing ? (float) s.optDouble("speed", 1) : 0f)
                .build());
        PendingIntent open = PendingIntent.getActivity(this, 0,
                new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE);
        Notification n = new Notification.Builder(this, CHANNEL)
                .setSmallIcon(playing ? R.drawable.play : R.drawable.pause)
                .setContentTitle(s.optString("title"))
                .setContentText(s.optString("artist"))
                .setLargeIcon(art)
                .setContentIntent(open)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setOngoing(playing)
                .addAction(action(R.drawable.previous, "Previous Line", "previous"))
                .addAction(playing ? action(R.drawable.pause, "Pause", "pause") : action(R.drawable.play, "Play", "play"))
                .addAction(action(R.drawable.next, "Next Line", "next"))
                .setStyle(new Notification.MediaStyle().setMediaSession(session.getSessionToken()).setShowActionsInCompactView(0, 1, 2))
                .build();
        startForeground(ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        // Still there after a pause, to resume from the lock screen, but not forever.
        handler.removeCallbacks(stop);
        if (!playing) handler.postDelayed(stop, KEEP_PAUSED_MS);
    }

    private Notification.Action action(int icon, String label, String name) {
        PendingIntent intent = PendingIntent.getService(this, 0,
                new Intent(this, MediaService.class).setAction(name), PendingIntent.FLAG_IMMUTABLE);
        return new Notification.Action.Builder(Icon.createWithResource(this, icon), label, intent).build();
    }

    private void loadArt(String url) {
        if (url.equals(artUrl)) return;
        artUrl = url;
        art = null;
        if (!url.startsWith("https://")) return;
        new Thread(() -> {
            Bitmap image = download(url);
            handler.post(() -> {
                if (running != this || !url.equals(artUrl) || image == null) return;
                art = image;
                show();
            });
        }).start();
    }

    private static Bitmap download(String url) {
        try (InputStream in = new URL(url).openStream()) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            in.transferTo(out);
            byte[] data = out.toByteArray();
            BitmapFactory.Options o = new BitmapFactory.Options();
            o.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(data, 0, data.length, o);
            o.inSampleSize = Math.max(1, Integer.highestOneBit(Math.max(1, Math.max(o.outWidth, o.outHeight) / ART_PX)));
            o.inJustDecodeBounds = false;
            return BitmapFactory.decodeByteArray(data, 0, data.length, o);
        } catch (Exception e) {
            return null;
        }
    }

    @Override
    public void onTaskRemoved(Intent intent) {
        stopSelf(); // the app was swiped away
    }

    @Override
    public void onDestroy() {
        running = null;
        if (MainActivity.current != null) MainActivity.current.updateVisibility();
        handler.removeCallbacksAndMessages(null);
        unregisterReceiver(unplugged);
        session.release();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
