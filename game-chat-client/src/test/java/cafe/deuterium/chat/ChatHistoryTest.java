package cafe.deuterium.chat;

import com.google.gson.*;
import java.util.*;
import java.io.*;
import java.util.zip.GZIPOutputStream;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class ChatHistoryTest {
    @Test void rosterCacheExpiresAndCannotFollowAnotherSession() throws Exception {
        var first=new ChatHistory.Roster();
        var second=new ChatHistory.Roster();
        var one=page(10,3); var two=page(100,5);
        assertSame(one,first.get(0,()->one));
        assertSame(one,first.get(44_999_999_999L,()->fail("unnecessary poll")));
        assertSame(two,second.get(5,()->two));
        assertThrows(IOException.class,()->first.get(45_000_000_000L,()->{throw new IOException();}));
        assertSame(two,first.get(45_000_000_001L,()->two));
    }
    private static JsonObject page(int newest, int count) {
        var rows = new JsonArray();
        for (int i=0; i<count; i++) {
            var row = new JsonObject(); row.addProperty("messageId", ""+(newest-i)); rows.add(row);
        }
        var result = new JsonObject(); result.add("messages",rows); return result;
    }
    @Test void firstAndResetLoadOriginalHistory() throws Exception {
        assertEquals(page(117,100), ChatHistory.read("", n -> page(117,n)));
    }
    @Test void everyOverlapBoundaryAndMissingAnchor() throws Exception {
        for (int n=0; n<110; n++) {
            int newest=100+n;
            List<Integer> calls=new ArrayList<>();
            var result=ChatHistory.read("100", count->{calls.add(count);return page(newest,count);});
            assertEquals(n<6 ? List.of(6) : List.of(6,100),calls);
            assertEquals(""+newest,ChatHistory.head(result.getAsJsonObject().getAsJsonArray("messages")));
            assertEquals(page(newest,n<6 ? 6 : 100),result);
        }
    }
    @Test void emptyAndShortHistoryUseOneCallAndFailurePropagates() throws Exception {
        for (int n=0;n<6;n++) {
            var small=page(11,n);
            assertSame(small,ChatHistory.read("missing", count->{assertEquals(6,count);return small;}));
        }
        assertThrows(IOException.class,()->ChatHistory.read("lost", count->{
            if (count==100) throw new IOException(); return page(60,6);
        }));
    }
    static byte[] compress(byte[] value) throws Exception {
        var stream=new ByteArrayOutputStream();
        try(var gzip=new GZIPOutputStream(stream)){gzip.write(value);}
        return stream.toByteArray();
    }
    @Test void compressedAndUncompressedHaveSameDataAndStrictBounds() throws Exception {
        byte[] input=page(120,100).toString().getBytes(java.nio.charset.StandardCharsets.UTF_8);
        assertSame(input,ChatHistory.decode(input,"identity"));
        assertArrayEquals(input,ChatHistory.decode(compress(input),"gzip"));
        assertThrows(IOException.class,()->ChatHistory.decode(compress(new byte[(4<<20)+1]),"gzip"));
        assertThrows(IOException.class,()->ChatHistory.decode(new byte[4],"gzip"));
        assertThrows(IOException.class,()->ChatHistory.decode(input,"zstd"));
    }
}
