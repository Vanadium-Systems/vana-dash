package systems.vanadium.dash;

import android.app.NotificationManager;
import android.os.Handler;
import android.os.Looper;
import android.service.notification.StatusBarNotification;

import androidx.annotation.NonNull;

import com.capacitorjs.plugins.pushnotifications.MessagingService;
import com.google.firebase.messaging.RemoteMessage;

import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Closes a notification read on another device, and rings for an incoming call. Both have to
 * happen here: the WebView is not running when the app is closed.
 */
public class NotificationMessagingService extends MessagingService {
    // Grace period for the foreground web app to pick up the call over SSE/WebSocket before
    // falling back to the native incoming call notification.
    private static final long FOREGROUND_FALLBACK_MS = 2_000L;
    private static final Handler MAIN_HANDLER = new Handler(Looper.getMainLooper());
    private static final ConcurrentHashMap<String, Runnable> PENDING_FOREGROUND_CALLS = new ConcurrentHashMap<>();

    static void cancelPendingForegroundCall(String callId) {
        if (callId == null) return;
        Runnable pending = PENDING_FOREGROUND_CALLS.remove(callId);
        if (pending != null) MAIN_HANDLER.removeCallbacks(pending);
    }

    static void cancelAllPendingForegroundCalls() {
        for (String callId : PENDING_FOREGROUND_CALLS.keySet()) {
            cancelPendingForegroundCall(callId);
        }
    }

    @Override
    public void onMessageReceived(@NonNull RemoteMessage message) {
        Map<String, String> data = message.getData();
        String type = data.get("type");
        if ("close".equals(type)) {
            String tag = data.get("tag");
            close(tag);
            // Answered, declined or ended somewhere else.
            if (tag != null && tag.startsWith("call-")) {
                String callId = tag.substring("call-".length());
                cancelPendingForegroundCall(callId);
                IncomingCallActivity.finishFor(callId);
            }
            return;
        }
        if ("call".equals(type)) {
            if (!MainActivity.isForeground()) {
                CallNotifications.showIncoming(this, data);
                return;
            }
            // With the app on screen, give the web UI a brief window to ring via SSE/WebSocket;
            // if it does not confirm by starting ring/call, show the native notification as fallback.
            String callId = data.get("callId");
            if (!CallNotifications.isCallId(callId)) return;
            Map<String, String> payload = new HashMap<>(data);
            Runnable fallback = () -> {
                PENDING_FOREGROUND_CALLS.remove(callId);
                CallNotifications.showIncoming(getApplicationContext(), payload);
            };
            Runnable previous = PENDING_FOREGROUND_CALLS.put(callId, fallback);
            if (previous != null) MAIN_HANDLER.removeCallbacks(previous);
            MAIN_HANDLER.postDelayed(fallback, FOREGROUND_FALLBACK_MS);
            return;
        }
        super.onMessageReceived(message);
    }

    private void close(String tag) {
        if (tag == null) return;
        NotificationManager manager = getSystemService(NotificationManager.class);
        for (StatusBarNotification shown : manager.getActiveNotifications()) {
            if (tag.equals(shown.getTag())) manager.cancel(tag, shown.getId());
        }
    }
}
