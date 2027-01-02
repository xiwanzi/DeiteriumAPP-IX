package cafe.deuterium.chat;

/** Full chat measures scroll from the newest message, so zero is at the bottom of the track. */
record ChatScrollbar(float right, float top, float height, float thumbHeight, float range) {
    static ChatScrollbar layout(float right, float top, float height, float content) {
        if (height <= 24 || content <= height + 4) return null;
        return new ChatScrollbar(right, top, height, Math.max(24, height * height / content), content - height);
    }

    boolean contains(float x, float y) {
        return x >= right - 11 && x <= right + 4 && y >= top && y <= top + height;
    }

    float thumbTop(float scroll) {
        return top + (height - thumbHeight) * (1 - Math.clamp(scroll / range, 0f, 1f));
    }

    float grab(float scroll, float y) {
        float offset = y - thumbTop(scroll);
        return offset >= 0 && offset <= thumbHeight ? offset : thumbHeight / 2;
    }

    float scrollAt(float y, float grabOffset) {
        float travel = height - thumbHeight;
        return range * (1 - Math.clamp((y - top - grabOffset) / travel, 0f, 1f));
    }
}
