package cafe.deuterium.gateway;

import java.util.HashSet;
import java.util.Set;

/** Per-connection state prevents an automatic fallback from replacing a remembered destination. */
final class ReconnectSession {
    final Object connection;
    final String id=java.util.UUID.randomUUID().toString();
    volatile long quitUntil, nextSample;
    volatile String initial, node="", notice="", reason="lost";
    volatile String returnSource;
    boolean permitsReturn(String target) {
        String source = returnSource;
        return source == null || source.equalsIgnoreCase(target);
    }
    private String fallbackTarget;
    private boolean fallbackStay;
    final Set<String> attempted=new HashSet<>();
    ReconnectSession(Object connection){this.connection=connection;}
    synchronized void attempting(String name){attempted.add(name.toLowerCase(java.util.Locale.ROOT));}
    synchronized boolean attempted(String name){return attempted.contains(name.toLowerCase(java.util.Locale.ROOT));}
    synchronized void fallback(String name){fallbackTarget=name;attempting(name);}
    synchronized boolean connected(String name){
        if(name.equalsIgnoreCase(fallbackTarget)){fallbackTarget=null;fallbackStay=true;return false;}
        fallbackTarget=null;fallbackStay=false;attempted.clear();attempting(name);return true;
    }
    synchronized boolean isFallbackStay(){return fallbackStay;}
}
