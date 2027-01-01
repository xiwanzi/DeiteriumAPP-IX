package cafe.deuterium.chat;

import net.minecraft.client.resources.language.I18n;
import net.minecraft.network.chat.Component;
import net.minecraft.network.chat.HoverEvent;
import net.minecraft.network.chat.Style;
import net.minecraft.ChatFormatting;
import net.minecraft.world.item.ItemStack;
import java.time.Instant;
import java.util.Optional;
import java.util.regex.Pattern;

/** TrChat's plain serializer leaves translatable item names as keys. Match the client-visible text. */
final class ChatLegacy {
    private static final Pattern ITEM_NAME=Pattern.compile("(?<=\\[)(?:block|item)\\.[A-Za-z0-9_.-]+");
    static String localize(String text){return ITEM_NAME.matcher(text).replaceAll(m->java.util.regex.Matcher.quoteReplacement(I18n.exists(m.group())?I18n.get(m.group()):m.group()));}
    static boolean hasItem(Component text){return text.visit((style,value)->style.getHoverEvent()!=null&&style.getHoverEvent().getAction()==HoverEvent.Action.SHOW_ITEM?Optional.of(true):Optional.empty(),Style.EMPTY).orElse(false);}

    static ItemStack hoveredStack(Style style) {
        HoverEvent event = style.getHoverEvent();
        if (event == null) return ItemStack.EMPTY;
        var item = event.getValue(HoverEvent.Action.SHOW_ITEM);
        return item == null ? ItemStack.EMPTY : item.getItemStack();
    }

    // Keep the original text intact for TrChat's out-of-order legacy/structured message match.
    static Component display(Component source) {
        if (!hasItem(source)) return source;
        var out = Component.empty();
        String plain = source.getString();
        var counted = java.util.Collections.newSetFromMap(new java.util.IdentityHashMap<HoverEvent, Boolean>());
        source.visit((style, text) -> {
            var stack = hoveredStack(style);
            if (!stack.isEmpty() && !text.isBlank()) {
                String key = stack.getItem().getDescriptionId();
                String dynamic = stack.getDescriptionId();
                String name = itemName(stack);
                // Vanilla and modded stacks can override the registry label via a data component.
                for (String id : new String[]{dynamic, key}) {
                    if (id.isBlank()) continue;
                    if (text.contains(id)) {
                        text = text.replace(id, name);
                        break;
                    }
                    if (I18n.exists(id) && text.strip().equals(I18n.get(id))) {
                        text = text.replace(text.strip(), name);
                        break;
                    }
                }
                if (stack.getCount() > 1 && text.contains(name) && counted.add(style.getHoverEvent())
                        && !Pattern.compile("(?i)(?:[x×*]\\s*" + stack.getCount() + "(?!\\d)|(?<!\\d)"
                                + stack.getCount() + "\\s*[x×*])").matcher(plain).find()) {
                    text = text.replace(name, name + " ×" + stack.getCount());
                }
            }
            out.append(Component.literal(text).setStyle(style));
            return Optional.empty();
        }, Style.EMPTY);
        return out;
    }

    static String itemName(ItemStack stack) {
        try {
            String title = ChatFormatting.stripFormatting(stack.getHoverName().getString()).strip();
            if (title.equals(stack.getItem().getDescriptionId()) && !I18n.exists(title)) {
                String fallback = "deuterium_chat.fallback." + title;
                if (I18n.exists(fallback)) return I18n.get(fallback);
                return title.substring(title.lastIndexOf('.') + 1).replace('_', ' ');
            }
            if (!title.isEmpty()) return title;
        } catch (RuntimeException missingIndex) {
            // A gun-pack reload can leave a retained chat entry without its old item definition.
        }
        return "item.tacz.modern_kinetic_gun".equals(stack.getItem().getDescriptionId()) ? "枪械" : "物品";
    }

    static ChatMessage merge(ChatMessage m,String legacy,Component original){
        String body=localize(m.content.getString());
        if(!legacy.endsWith(body))return m;
        int skip=legacy.length()-body.length();int[] at={0};var content=Component.empty();
        original.visit((style,text)->{int from=Math.max(0,skip-at[0]);at[0]+=text.length();if(from<text.length())content.append(Component.literal(text.substring(from)).setStyle(style));return Optional.empty();},Style.EMPTY);
        return new ChatMessage(m.id,m.senderId,m.name,m.channel,m.server,m.conversation,content,m.media,Instant.ofEpochMilli(m.sentMillis),m.receivedAt==0,m.system,m.reply);
    }
}
