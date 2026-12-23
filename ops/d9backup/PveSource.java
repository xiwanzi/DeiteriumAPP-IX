import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;

// Use the same UTF-8 Properties reader as PveNodeConfiguration. Never emit the JDBC URL.
class PveSource {
    static void check(Path node, String name) throws Exception {
        Path file=node.resolve("config/deuterium-pve-node.properties").toRealPath();
        if (!file.startsWith(node.toRealPath())) throw new IllegalArgumentException();
        Properties p=new Properties();
        try (var reader=Files.newBufferedReader(file, StandardCharsets.UTF_8)) { p.load(reader); }
        String mode=name.equals("odyssey") ? "authority" : "entry";
        if (!mode.equalsIgnoreCase(p.getProperty("mode","").trim()) ||
            !name.equals(p.getProperty("server_id","").trim()) ||
            !"odyssey".equals(p.getProperty("authority_server_id","").trim()) ||
            !"deuterium_ix".equals(p.getProperty("cluster_id","").trim()))
            throw new IllegalArgumentException();
        String jdbc=p.getProperty("jdbc_url","").trim();
        if (!jdbc.startsWith("jdbc:mysql://") || jdbc.matches("(?is).*([?&;](user|password|token)=|@).*"))
            throw new IllegalArgumentException();
        URI uri=URI.create(jdbc.substring(5));
        if (!Set.of("localhost","127.0.0.1").contains(uri.getHost()) || uri.getPort()!=3306 ||
            !"/deuterium_pve".equals(uri.getRawPath()) || uri.getRawFragment()!=null)
            throw new IllegalArgumentException();
        Set<String> options=Set.of("useUnicode","characterEncoding","sslMode",
            "allowPublicKeyRetrieval","serverTimezone");
        if (uri.getRawQuery()!=null) for(String part:uri.getRawQuery().split("&",-1)) {
            String[] kv=part.split("=",2);
            if(kv.length!=2 || !options.contains(kv[0]) || !kv[1].matches("[A-Za-z0-9%+./:_-]+"))
                throw new IllegalArgumentException();
        }
    }
    public static void main(String[] args) {
        int n=0;
        try {
            for(String node:List.of("login","amiya","odyssey","mek")) check(Path.of(args[n++]),node);
            System.out.print("OK");
        } catch (Exception e) {System.exit(20+n);}
    }
}
