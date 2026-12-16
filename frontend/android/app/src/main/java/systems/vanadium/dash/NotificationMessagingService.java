package systems.vanadium.dash;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.service.notification.StatusBarNotification;

import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.app.Person;

import com.capacitorjs.plugins.pushnotifications.MessagingService;
import com.google.firebase.messaging.RemoteMessage;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Closes a notification read on another device, rings for an incoming call, and groups chat
 * notifications per conversation using MessagingStyle with launcher badge counts.
 */
public class NotificationMessagingService extends MessagingService {
    // Grace period for the foreground web app to pick up the call over SSE/WebSocket before
    // falling back to the native incoming call notification.
    private static final long FOREGROUND_FALLBACK_MS = 2_000L;
    private static final Handler MAIN_HANDLER = new Handler(Looper.getMainLooper());
    private static final ConcurrentHashMap<String, Runnable> PENDING_FOREGROUND_CALLS = new ConcurrentHashMap<>();

    static final String CHANNEL_MESSAGES = "chat_messages";
    private static final String GROUP_CHAT_MESSAGES = "vana_chat_messages";
    private static final String CHAT_TAG_PREFIX = "chat-";
    private static final String MESSAGES_URL_PREFIX = "/messages/";
    private static final int MAX_STORED_MESSAGES = 10;

    private static final ConcurrentHashMap<String, List<ChatMessageEntry>> CONVERSATION_MESSAGES =
        new ConcurrentHashMap<>();

    private static final class ChatMessageEntry {
        final String senderName;
        final String body;
        final long timestamp;

        ChatMessageEntry(String senderName, String body, long timestamp) {
            this.senderName = senderName;
            this.body = body;
            this.timestamp = timestamp;
        }
    }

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

    static void clearChatNotifications(Context context, String conversationId) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (conversationId != null && !conversationId.isEmpty()) {
            CONVERSATION_MESSAGES.remove(conversationId);
            if (manager == null) return;
            String tag = CHAT_TAG_PREFIX + conversationId;
            manager.cancel(tag, conversationId.hashCode());
            for (StatusBarNotification shown : manager.getActiveNotifications()) {
                if (tag.equals(shown.getTag())) {
                    manager.cancel(tag, shown.getId());
                }
            }
            return;
        }
        CONVERSATION_MESSAGES.clear();
        if (manager == null) return;
        for (StatusBarNotification shown : manager.getActiveNotifications()) {
            String tag = shown.getTag();
            if (tag != null && tag.startsWith(CHAT_TAG_PREFIX)) {
                manager.cancel(tag, shown.getId());
            }
        }
    }

    @Override
    public void onMessageReceived(@NonNull RemoteMessage message) {
        Map<String, String> data = message.getData();
        String type = data.get("type");
        if ("close".equals(type)) {
            String tag = data.get("tag");
            close(tag);
            if (tag != null && tag.startsWith(CHAT_TAG_PREFIX)) {
                CONVERSATION_MESSAGES.remove(tag.substring(CHAT_TAG_PREFIX.length()));
            }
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

        String conversationId = resolveConversationId(message, data);
        if ("message".equals(type) || "chat".equals(type) || conversationId != null) {
            if (conversationId != null && !conversationId.isEmpty()) {
                showChatNotification(message, data, conversationId);
                return;
            }
        }

        super.onMessageReceived(message);
    }

    private void showChatNotification(RemoteMessage message, Map<String, String> data, String conversationId) {
        ensureMessageChannel();

        RemoteMessage.Notification remoteNotif = message.getNotification();
        String title = firstNonEmpty(
            data.get("title"),
            remoteNotif != null ? remoteNotif.getTitle() : null,
            getString(R.string.app_name)
        );
        String senderName = firstNonEmpty(
            data.get("senderName"),
            title,
            getString(R.string.app_name)
        );
        String body = firstNonEmpty(
            data.get("body"),
            remoteNotif != null ? remoteNotif.getBody() : null,
            ""
        );
        String url = safeMessageUrl(data.get("url"), conversationId);

        List<ChatMessageEntry> history = CONVERSATION_MESSAGES.computeIfAbsent(
            conversationId,
            key -> new ArrayList<>()
        );
        List<ChatMessageEntry> snapshot;
        synchronized (history) {
            history.add(new ChatMessageEntry(senderName, body, System.currentTimeMillis()));
            while (history.size() > MAX_STORED_MESSAGES) {
                history.remove(0);
            }
            snapshot = new ArrayList<>(history);
        }

        Person self = new Person.Builder().setName(getString(R.string.app_name)).build();
        NotificationCompat.MessagingStyle style = new NotificationCompat.MessagingStyle(self);
        String conversationTitle = firstNonEmpty(data.get("conversationTitle"), title, null);
        if (conversationTitle != null) {
            style.setConversationTitle(conversationTitle);
        }
        for (ChatMessageEntry entry : snapshot) {
            Person sender = new Person.Builder().setName(entry.senderName).build();
            style.addMessage(entry.body, entry.timestamp, sender);
        }

        int unreadCount = parsePositiveInt(data.get("unreadCount"));
        if (unreadCount <= 0) {
            unreadCount = parsePositiveInt(data.get("badge"));
        }
        int badgeCount = unreadCount > 0 ? unreadCount : snapshot.size();

        Intent openIntent = new Intent(this, MainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP)
            .putExtra("url", url);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        PendingIntent contentIntent = PendingIntent.getActivity(this, conversationId.hashCode(), openIntent, flags);

        Notification notification = new NotificationCompat.Builder(this, CHANNEL_MESSAGES)
            .setSmallIcon(getApplicationInfo().icon)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(style)
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(contentIntent)
            .setGroup(GROUP_CHAT_MESSAGES)
            .setGroupSummary(false)
            .setNumber(badgeCount)
            .build();

        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager != null) {
            manager.notify(CHAT_TAG_PREFIX + conversationId, conversationId.hashCode(), notification);
        }
    }

    private void ensureMessageChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager == null) return;
        NotificationChannel channel = new NotificationChannel(
            CHANNEL_MESSAGES,
            getString(R.string.channel_messages),
            NotificationManager.IMPORTANCE_HIGH
        );
        channel.setShowBadge(true);
        channel.enableVibration(true);
        manager.createNotificationChannel(channel);
    }

    private String resolveConversationId(RemoteMessage message, Map<String, String> data) {
        String id = firstNonEmpty(data.get("conversationId"), data.get("threadId"), null);
        if (id != null) return id;

        String tag = data.get("tag");
        if (tag == null && message.getNotification() != null) {
            tag = message.getNotification().getTag();
        }
        if (tag != null && tag.startsWith(CHAT_TAG_PREFIX) && tag.length() > CHAT_TAG_PREFIX.length()) {
            return tag.substring(CHAT_TAG_PREFIX.length());
        }

        String url = data.get("url");
        if (url != null && url.startsWith(MESSAGES_URL_PREFIX) && url.length() > MESSAGES_URL_PREFIX.length()) {
            String rest = url.substring(MESSAGES_URL_PREFIX.length());
            int cut = rest.length();
            int slash = rest.indexOf('/');
            int query = rest.indexOf('?');
            if (slash >= 0 && slash < cut) cut = slash;
            if (query >= 0 && query < cut) cut = query;
            String candidate = rest.substring(0, cut);
            if (!candidate.isEmpty()) return candidate;
        }
        return null;
    }

    private String safeMessageUrl(String url, String conversationId) {
        if (url != null && url.startsWith("/") && !url.startsWith("//")) return url;
        return MESSAGES_URL_PREFIX + conversationId;
    }

    private int parsePositiveInt(String value) {
        if (value == null || value.isEmpty()) return 0;
        try {
            int parsed = Integer.parseInt(value.trim());
            return Math.max(parsed, 0);
        } catch (NumberFormatException ignored) {
            return 0;
        }
    }

    private String firstNonEmpty(String a, String b, String fallback) {
        if (a != null && !a.isEmpty()) return a;
        if (b != null && !b.isEmpty()) return b;
        return fallback;
    }

    private void close(String tag) {
        if (tag == null) return;
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager == null) return;
        for (StatusBarNotification shown : manager.getActiveNotifications()) {
            if (tag.equals(shown.getTag())) manager.cancel(tag, shown.getId());
        }
    }
}
