package cafe.deuterium.chat;

import com.atom.lib.font.FontId;
import io.github.humbleui.skija.Canvas;

final class LocationText {
    static float draw(ChatAtomRuntime renderer,Canvas c,String text,FontId font,float size,int normal,float x,float y) {
        int split=text.lastIndexOf(" · ");
        if(split<0)return renderer.drawText(c,text,font,size,normal,x,y);
        String label=text.substring(split+3);
        int tint=Modes.tint(label,normal);
        if(tint==normal)return renderer.drawText(c,text,font,size,normal,x,y);
        float advance=renderer.drawText(c,text.substring(0,split+3),font,size,normal,x,y);
        return advance+renderer.drawText(c,label,font,size,tint,x+advance,y);
    }
}
